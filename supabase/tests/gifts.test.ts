import { test } from "node:test";
import assert from "node:assert/strict";
import {
  giftSenderDecision,
  giveDecision,
  openDecision,
  openedCounts,
  validateGiftInput,
} from "../functions/_shared/gifts.ts";
import { giftsOverAllowance, ROOM_GIFT_ITEMS, validateRoom } from "../functions/_shared/validation.ts";
import { ErrorCode } from "../functions/_shared/errors.ts";
import type { RoomItem, RoomLayout } from "../functions/_shared/types.ts";

const room = (items: RoomItem[]): RoomLayout => ({ v: 1, wall: "cream", floor: "oak", glow: true, items });
const code = (r: { ok: boolean; code?: string }) => (r.ok ? null : r.code);

test("gift items: ten, all prefixed g_", () => {
  assert.equal(ROOM_GIFT_ITEMS.length, 10);
  for (const g of ROOM_GIFT_ITEMS) assert.ok(g.startsWith("g_"));
});

test("validateRoom: gift items need an allowance", () => {
  const r = room([["tree", 0, 0, 0], ["g_globe", 2, 2, 0]]);
  assert.equal(code(validateRoom(r)), ErrorCode.ROOM_INVALID); // create-order: none allowed
  assert.equal(validateRoom(r, "any").ok, true);
  assert.equal(validateRoom(r, { g_globe: 1 }).ok, true);
  assert.equal(code(validateRoom(r, { g_gata: 1 })), ErrorCode.ROOM_INVALID);
  const two = room([["g_globe", 1, 1, 0], ["g_globe", 3, 3, 0]]);
  assert.equal(code(validateRoom(two, { g_globe: 1 })), ErrorCode.ROOM_INVALID);
  assert.equal(validateRoom(two, { g_globe: 2 }).ok, true);
  assert.equal(code(validateRoom(room([["g_nope" as never, 1, 1, 0]]), "any")), ErrorCode.ROOM_INVALID);
});

test("giftsOverAllowance: names the first extra gift", () => {
  assert.equal(giftsOverAllowance([["sofa", 0, 0, 0]]), null);
  assert.equal(giftsOverAllowance([["g_santa", 0, 0, 0]], {}), "g_santa");
  assert.equal(giftsOverAllowance([["g_santa", 0, 0, 0]], "any"), null);
});

test("validateGiftInput: give", () => {
  assert.deepEqual(validateGiftInput({ action: "give", cell_id: 12, item: "g_gata", code: "abcd1234efgh" }), {
    ok: true, value: { action: "give", cell_id: 12, item: "g_gata", code: "abcd1234efgh" },
  });
  // a malformed code is dropped (HOME_REQUIRED later), not an input error
  assert.deepEqual(validateGiftInput({ action: "give", cell_id: "12", item: "g_gata", code: "x" }), {
    ok: true, value: { action: "give", cell_id: 12, item: "g_gata" },
  });
  assert.equal(code(validateGiftInput(null)), ErrorCode.INVALID_JSON);
  assert.equal(code(validateGiftInput([])), ErrorCode.INVALID_JSON);
  assert.equal(code(validateGiftInput({ action: "take" })), ErrorCode.ACTION_INVALID);
  assert.equal(code(validateGiftInput({ action: "give", cell_id: -1, item: "g_gata" })), ErrorCode.CELL_INVALID);
  assert.equal(code(validateGiftInput({ action: "give", cell_id: 1, item: "sofa" })), ErrorCode.GIFT_INVALID);
});

test("validateGiftInput: open", () => {
  const r = room([["g_wreath", 0, 0, 0]]);
  const v = validateGiftInput({ action: "open", gift_id: 5, room: r, code: "abcd1234efgh" });
  assert.equal(v.ok, true);
  assert.equal(code(validateGiftInput({ action: "open", gift_id: 0, room: r })), ErrorCode.GIFT_INVALID);
  assert.equal(code(validateGiftInput({ action: "open", gift_id: 1.5, room: r })), ErrorCode.GIFT_INVALID);
  assert.equal(code(validateGiftInput({ action: "open", gift_id: "5", room: r })), ErrorCode.GIFT_INVALID);
  assert.equal(code(validateGiftInput({ action: "open", gift_id: 5, room: { v: 3 } })), ErrorCode.ROOM_INVALID);
});

test("giftSenderDecision: only paid homes, not your own", () => {
  const home = { id: 9, status: "paid", product: "light", cell_id: 100 };
  assert.deepEqual(giftSenderDecision(home, 200), { ok: true, senderId: 9 });
  assert.equal(code(giftSenderDecision(null, 200)), ErrorCode.HOME_REQUIRED);
  assert.equal(code(giftSenderDecision({ ...home, status: "pending" }, 200)), ErrorCode.HOME_REQUIRED);
  assert.equal(code(giftSenderDecision({ ...home, product: "burn" }, 200)), ErrorCode.HOME_REQUIRED);
  assert.equal(code(giftSenderDecision({ ...home, cell_id: null }, 200)), ErrorCode.HOME_REQUIRED);
  const own = giftSenderDecision(home, 100);
  assert.equal(code(own), ErrorCode.OWN_HOME);
  assert.equal(own.ok ? 0 : own.status, 400);
});

test("giveDecision: maps the RPC answer", () => {
  assert.deepEqual(giveDecision({ ok: true, id: 3, already: false }), { ok: true, body: { ok: true, id: 3, already: false } });
  const s = (x: unknown) => { const d = giveDecision(x); return d.ok ? 200 : [d.status, d.code]; };
  assert.deepEqual(s({ ok: false, error: "NOT_LIT" }), [404, ErrorCode.NOT_LIT]);
  assert.deepEqual(s({ ok: false, error: "OWN_HOME" }), [400, ErrorCode.OWN_HOME]);
  assert.deepEqual(s({ ok: false, error: "GIFTS_FULL" }), [409, ErrorCode.GIFTS_FULL]);
  assert.deepEqual(s({ ok: false, error: "INVALID_ARGS" }), [500, ErrorCode.INTERNAL]);
  assert.deepEqual(s({ ok: true, id: "3", already: false }), [500, ErrorCode.INTERNAL]);
  assert.deepEqual(s(null), [500, ErrorCode.INTERNAL]);
});

test("openDecision: room may hold only opened gifts", () => {
  const r = room([["g_globe", 1, 1, 0]]);
  const ok = openDecision({ ok: true, item: "g_globe", already: false, opened: { g_globe: 1 } }, r);
  assert.equal(ok.ok, true);
  const extra = openDecision({ ok: true, item: "g_gata", already: false, opened: { g_gata: 1 } }, r);
  assert.equal(code(extra), ErrorCode.ROOM_INVALID);
  assert.equal(code(openDecision({ ok: false, error: "NOT_FOUND" }, r)), ErrorCode.NOT_FOUND);
  assert.equal(code(openDecision({ ok: true, item: "sofa", opened: {} }, r)), ErrorCode.INTERNAL);
});

test("openedCounts: keeps only gift items with positive counts", () => {
  assert.deepEqual(openedCounts({ g_globe: 2, sofa: 1, g_gata: 0, g_santa: "1" }), { g_globe: 2 });
  assert.deepEqual(openedCounts(null), {});
});
