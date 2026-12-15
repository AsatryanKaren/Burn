// POST room-gift — gifts between homes (migration 0023).
// Body:
//   { "action": "give", "cell_id": 4321, "item": "g_globe", "code": "<giver's home key>" }
//       -> { "ok": true, "id": 17, "already": bool }   (once per giver home per room)
//   { "action": "open", "gift_id": 17, "room": {...}, "code": "<owner's home key>" }
//       -> { "ok": true, "item": "g_globe" }            (the room, with the item placed, is saved)
//
// Contract: docs/ARCHITECTURE.md "Gifts between homes (migration 0023)".
//   400 INVALID_JSON, ACTION_INVALID, CELL_INVALID, GIFT_INVALID, ROOM_INVALID (not counted against limits)
//   429 RATE_LIMITED (30 per IP hash per hour)
//   give: 403 HOME_REQUIRED, 400 OWN_HOME, 404 NOT_LIT, 409 GIFTS_FULL
//   open: 404 NOT_FOUND (unknown key, or not a gift of this home), 409 ORDER_NOT_EDITABLE,
//         400 ROOM_INVALID (the room holds gifts that were not opened)

import { getConfig } from "../_shared/env.ts";
import { browserEndpoint, jsonResponse, readJson } from "../_shared/http.ts";
import { ApiError, ErrorCode } from "../_shared/errors.ts";
import { giftSenderDecision, giveDecision, openDecision, validateGiftInput } from "../_shared/gifts.ts";
import { checkRoomEditable, ROOM_EDITABLE_STATUSES } from "../_shared/validation.ts";
import { findOrderByCode, giveRoomGift, openRoomGift, updateOrderRoom } from "../_shared/db.ts";
import { enforceRateLimit, requestIpHash } from "../_shared/ratelimit.ts";

const cfg = getConfig();

Deno.serve(browserEndpoint(["POST"], cfg.cors, async (req) => {
  const v = validateGiftInput(await readJson(req));
  if (!v.ok) throw new ApiError(400, v.code, v.message);
  const input = v.value;

  await enforceRateLimit("roomGift", await requestIpHash(req, cfg.ipHashSalt));

  if (input.action === "give") {
    const sender = giftSenderDecision(input.code ? await findOrderByCode(input.code) : null, input.cell_id);
    if (!sender.ok) throw new ApiError(sender.status, sender.code, sender.message);
    const d = giveDecision(await giveRoomGift(input.cell_id, sender.senderId, input.item));
    if (!d.ok) throw new ApiError(d.status, d.code, d.message);
    return jsonResponse(d.body);
  }

  const order = input.code ? await findOrderByCode(input.code) : null;
  const editable = checkRoomEditable(order);
  if (!editable.ok) throw new ApiError(editable.status, editable.code, editable.message);
  if (order!.status !== "paid" || order!.cell_id === null) throw new ApiError(404, ErrorCode.NOT_FOUND, "Gift not found.");

  const d = openDecision(await openRoomGift(order!.id, input.gift_id), input.room);
  if (!d.ok) throw new ApiError(d.status, d.code, d.message);
  const saved = await updateOrderRoom(order!.id, input.room, ROOM_EDITABLE_STATUSES);
  if (!saved) throw new ApiError(409, ErrorCode.ORDER_NOT_EDITABLE, "This room can no longer be changed.");
  return jsonResponse({ ok: true, item: d.item });
}));
