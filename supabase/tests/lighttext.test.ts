import { test } from "node:test";
import assert from "node:assert/strict";
import { lightTextDecision, validateLightTextInput } from "../functions/_shared/lighttext.ts";
import { ErrorCode } from "../functions/_shared/errors.ts";

const code = (r: { ok: boolean; code?: string }) => (r.ok ? null : r.code);

test("light text: same limits as create-order", () => {
  assert.equal(code(validateLightTextInput(null)), ErrorCode.INVALID_JSON);
  assert.equal(code(validateLightTextInput([])), ErrorCode.INVALID_JSON);
  assert.equal(code(validateLightTextInput({ text: "  ", light_signature: "Ani" })), ErrorCode.TEXT_REQUIRED);
  assert.equal(code(validateLightTextInput({ text: "ա".repeat(61), light_signature: "Ani" })), ErrorCode.TEXT_TOO_LONG);
  assert.equal(code(validateLightTextInput({ text: "Hi", light_signature: "" })), ErrorCode.SIGNATURE_REQUIRED);
  assert.equal(code(validateLightTextInput({ text: "Hi", light_signature: "ա".repeat(31) })), ErrorCode.SIGNATURE_TOO_LONG);
  const r = validateLightTextInput({ code: "bad", text: "  Happy   New Year ", light_signature: " Ani " });
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual(r.value, { code: null, text: "Happy New Year", light_signature: "Ani" });
});

test("light text: clean text is approved when auto-approve is on", () => {
  assert.deepEqual(lightTextDecision({ text: "Happy New Year", light_signature: "Ani" }, "approved", true),
    { ok: true, moderation: "approved", reason: null });
  const off = lightTextDecision({ text: "Happy New Year", light_signature: "Ani" }, "approved", false);
  assert.ok(off.ok && off.moderation === "pending");
});

test("light text: a home a person hid stays waiting for a person", () => {
  for (const current of ["hidden", "rejected"] as const) {
    const d = lightTextDecision({ text: "Happy New Year", light_signature: "Ani" }, current, true);
    assert.ok(d.ok && d.moderation === "pending", current);
  }
});

test("light text: contacts are hidden", () => {
  const d = lightTextDecision({ text: "call +374 91 123456", light_signature: "Ani" }, "approved", true);
  assert.ok(d.ok && d.moderation === "hidden");
});
