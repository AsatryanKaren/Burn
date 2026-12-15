// Gifts between homes (room-gift, migration 0023). Pure module.
// Contract: docs/ARCHITECTURE.md "Gifts between homes (migration 0023)".
//
// A home owner leaves a wrapped gift (one of ROOM_GIFT_ITEMS) in another lit
// home, once per sender home per room. The owner of that home opens it, and
// the item joins their room like any other piece of decor.

import { ErrorCode } from "./errors.ts";
import type { Result, RoomGiftItem, RoomLayout } from "./types.ts";
import { isGiftItem, isLightProduct, parseCellId, validateRoom } from "./validation.ts";
import { HOME_CODE_RE } from "./warmth.ts";

export const GIFT_ACTIONS = ["give", "open"] as const;
export type GiftAction = (typeof GIFT_ACTIONS)[number];

/** At most this many wrapped (unopened) gifts wait in one room. */
export const GIFTS_MAX_WAITING = 40;

export type GiftInput =
  | { action: "give"; cell_id: number; item: RoomGiftItem; code?: string }
  | { action: "open"; gift_id: number; room: RoomLayout; code?: string };

/**
 * Body checks, in this order: object (INVALID_JSON), action (ACTION_INVALID),
 *   give: cell_id (CELL_INVALID), item (GIFT_INVALID)
 *   open: gift_id (GIFT_INVALID: a positive integer), room (ROOM_INVALID, shape only)
 * A missing or malformed `code` is not an error here: give answers
 * 403 HOME_REQUIRED, open 404 NOT_FOUND.
 */
export function validateGiftInput(body: unknown): Result<GiftInput> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, code: ErrorCode.INVALID_JSON, message: "Request body must be a JSON object." };
  }
  const b = body as Record<string, unknown>;
  if (typeof b.action !== "string" || !(GIFT_ACTIONS as readonly string[]).includes(b.action)) {
    return { ok: false, code: ErrorCode.ACTION_INVALID, message: 'action must be "give" or "open".' };
  }
  const code = typeof b.code === "string" && HOME_CODE_RE.test(b.code) ? b.code : undefined;
  if (b.action === "give") {
    const cell_id = parseCellId(b.cell_id);
    if (cell_id === null) return { ok: false, code: ErrorCode.CELL_INVALID, message: "This plot is not on the map." };
    if (!isGiftItem(b.item)) return { ok: false, code: ErrorCode.GIFT_INVALID, message: "Unknown gift." };
    const value: GiftInput = { action: "give", cell_id, item: b.item };
    if (code) value.code = code;
    return { ok: true, value };
  }
  const id = b.gift_id;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) {
    return { ok: false, code: ErrorCode.GIFT_INVALID, message: "Unknown gift." };
  }
  const room = validateRoom(b.room, "any");
  if (!room.ok) return room;
  const value: GiftInput = { action: "open", gift_id: id, room: room.value };
  if (code) value.code = code;
  return { ok: true, value };
}

/** The giver's order, as far as this check needs it. */
export interface GiftSender { id: number; status: string; product: string; cell_id: number | null }

/**
 * Who may give: only the owner of a paid home (a light order with a plot), and
 * never to their own home.
 *   no code / unknown / unpaid / not a home -> 403 HOME_REQUIRED
 *   the sender's own plot                   -> 400 OWN_HOME
 */
export function giftSenderDecision(
  sender: GiftSender | null,
  cellId: number,
): { ok: true; senderId: number } | { ok: false; status: 400 | 403; code: string; message: string } {
  if (!sender || sender.status !== "paid" || !isLightProduct(sender.product) || sender.cell_id === null) {
    return { ok: false, status: 403, code: ErrorCode.HOME_REQUIRED, message: "Only home owners can leave gifts." };
  }
  if (sender.cell_id === cellId) {
    return { ok: false, status: 400, code: ErrorCode.OWN_HOME, message: "You can't leave a gift in your own home." };
  }
  return { ok: true, senderId: sender.id };
}

type Fail = { ok: false; status: 400 | 404 | 409 | 500; code: string; message: string };
const internal: Fail = { ok: false, status: 500, code: ErrorCode.INTERNAL, message: "Something went wrong. Please try again." };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;

/**
 * Maps the answer of room_give_gift to the HTTP answer:
 *   { ok: true, id, already }          -> 200 { ok, id, already }
 *   { ok: false, error: NOT_LIT }      -> 404 NOT_LIT
 *   { ok: false, error: OWN_HOME }     -> 400 OWN_HOME
 *   { ok: false, error: GIFTS_FULL }   -> 409 GIFTS_FULL
 *   anything else                      -> 500 INTERNAL
 */
export function giveDecision(rpc: unknown): { ok: true; body: { ok: true; id: number; already: boolean } } | Fail {
  if (!isObj(rpc)) return internal;
  if (rpc.ok === false) {
    if (rpc.error === "NOT_LIT") return { ok: false, status: 404, code: ErrorCode.NOT_LIT, message: "This plot is not lit." };
    if (rpc.error === "OWN_HOME") return { ok: false, status: 400, code: ErrorCode.OWN_HOME, message: "You can't leave a gift in your own home." };
    if (rpc.error === "GIFTS_FULL") return { ok: false, status: 409, code: ErrorCode.GIFTS_FULL, message: "This home has too many unopened gifts." };
    return internal;
  }
  if (rpc.ok !== true || !isId(rpc.id) || typeof rpc.already !== "boolean") return internal;
  return { ok: true, body: { ok: true, id: rpc.id, already: rpc.already } };
}

/**
 * Maps the answer of room_open_gift, then checks the new room against the
 * owner's opened gifts:
 *   { ok: true, item, opened: { item: n } } -> ok (room holds no more gifts than opened)
 *                                              or 400 ROOM_INVALID
 *   { ok: false, error: NOT_FOUND }         -> 404 NOT_FOUND (not a gift of this home)
 *   anything else                           -> 500 INTERNAL
 */
export function openDecision(rpc: unknown, room: RoomLayout): { ok: true; item: RoomGiftItem; opened: Partial<Record<RoomGiftItem, number>> } | Fail {
  if (!isObj(rpc)) return internal;
  if (rpc.ok === false && rpc.error === "NOT_FOUND") {
    return { ok: false, status: 404, code: ErrorCode.NOT_FOUND, message: "Gift not found." };
  }
  if (rpc.ok !== true || !isGiftItem(rpc.item) || !isObj(rpc.opened)) return internal;
  const opened: Partial<Record<RoomGiftItem, number>> = {};
  for (const [k, n] of Object.entries(rpc.opened)) {
    if (isGiftItem(k) && typeof n === "number" && Number.isInteger(n) && n > 0) opened[k] = n;
  }
  const again = validateRoom(room, opened);
  if (!again.ok) return { ok: false, status: 400, code: again.code, message: again.message };
  return { ok: true, item: rpc.item, opened };
}

/** room_gift_counts answer -> { item: n } of the opened gifts (anything odd counts as none). */
export function openedCounts(rpc: unknown): Partial<Record<RoomGiftItem, number>> {
  const out: Partial<Record<RoomGiftItem, number>> = {};
  if (!isObj(rpc)) return out;
  for (const [k, n] of Object.entries(rpc)) {
    if (isGiftItem(k) && typeof n === "number" && Number.isInteger(n) && n > 0) out[k] = n;
  }
  return out;
}
