// POST update-light-text — the owner changes the message and name of their home.
// Body: { "code": "...", "text": "...", "light_signature": "..." } -> { "ok": true, "shown": boolean }
//
// The order code is the capability (as in update-room).
// Contract: docs/ARCHITECTURE.md "POST update-light-text".
//   400 INVALID_JSON, TEXT_REQUIRED, TEXT_TOO_LONG, SIGNATURE_REQUIRED, SIGNATURE_TOO_LONG,
//       TEXT_REJECTED, SIGNATURE_REJECTED (same checks as create-order)
//   404 NOT_FOUND (unknown or malformed code)
//   409 ORDER_NOT_EDITABLE (not a light, or status not awaiting_launch | pending | paid)
//   429 RATE_LIMITED (20 per IP hash per hour)
// shown: false when the new text waits for a person (moderation pending or hidden).

import { getConfig } from "../_shared/env.ts";
import { browserEndpoint, jsonResponse, readJson } from "../_shared/http.ts";
import { ApiError, ErrorCode } from "../_shared/errors.ts";
import { checkRoomEditable, ROOM_EDITABLE_STATUSES } from "../_shared/validation.ts";
import { lightTextDecision, validateLightTextInput } from "../_shared/lighttext.ts";
import { findOrderByCode, updateOrderLightText } from "../_shared/db.ts";
import { enforceRateLimit, requestIpHash } from "../_shared/ratelimit.ts";

const cfg = getConfig();

Deno.serve(browserEndpoint(["POST"], cfg.cors, async (req) => {
  const v = validateLightTextInput(await readJson(req));
  if (!v.ok) throw new ApiError(400, v.code, v.message);
  const input = v.value;
  if (!input.code) throw new ApiError(404, ErrorCode.NOT_FOUND, "Order not found.");

  const ipHash = await requestIpHash(req, cfg.ipHashSalt);
  await enforceRateLimit("lightText", ipHash);

  const order = await findOrderByCode(input.code);
  const editable = checkRoomEditable(order);
  if (!editable.ok) throw new ApiError(editable.status, editable.code, editable.message);

  const d = lightTextDecision(input, order!.moderation, cfg.autoApprove);
  if (!d.ok) throw new ApiError(d.status, d.code, d.message);

  const updated = await updateOrderLightText(order!.id, {
    text: input.text, light_signature: input.light_signature, moderation: d.moderation, moderation_reason: d.reason,
  }, ROOM_EDITABLE_STATUSES);
  if (!updated) throw new ApiError(409, ErrorCode.ORDER_NOT_EDITABLE, "This home can no longer be changed.");

  return jsonResponse({ ok: true, shown: d.moderation === "approved" });
}));
