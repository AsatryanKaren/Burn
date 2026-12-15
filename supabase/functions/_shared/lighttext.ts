// The owner changes the message and name of their home after it was created
// (update-light-text). Pure helpers: input checks and the moderation decision.
// Contract: docs/ARCHITECTURE.md "POST update-light-text".

import { ErrorCode } from "./errors.ts";
import { normalizeOrderCode } from "./codes.ts";
import { charLength, LIGHT_TEXT_MAX, normalizeText, SIGNATURE_MAX } from "./validation.ts";
import { initialModeration, moderate } from "./moderation.ts";
import type { ModerationStatus } from "./types.ts";

export interface LightTextInput {
  /** null when the code is missing or malformed (answered as 404, like update-room). */
  code: string | null;
  text: string;
  light_signature: string;
}

type Fail = { ok: false; code: string; message: string };

/** Same rules as the message and name in create-order: message 1–60, name 1–30 characters. */
export function validateLightTextInput(body: unknown): { ok: true; value: LightTextInput } | Fail {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, code: ErrorCode.INVALID_JSON, message: "Request body must be a JSON object." };
  }
  const b = body as Record<string, unknown>;
  const text = normalizeText(b.text);
  if (text === "") return { ok: false, code: ErrorCode.TEXT_REQUIRED, message: "A message is required." };
  if (charLength(text) > LIGHT_TEXT_MAX) {
    return { ok: false, code: ErrorCode.TEXT_TOO_LONG, message: `Message must be at most ${LIGHT_TEXT_MAX} characters.` };
  }
  const light_signature = normalizeText(b.light_signature);
  if (light_signature === "") return { ok: false, code: ErrorCode.SIGNATURE_REQUIRED, message: "Name is required." };
  if (charLength(light_signature) > SIGNATURE_MAX) {
    return { ok: false, code: ErrorCode.SIGNATURE_TOO_LONG, message: `Signature must be at most ${SIGNATURE_MAX} characters.` };
  }
  return { ok: true, value: { code: normalizeOrderCode(b.code), text, light_signature } };
}

export type LightTextDecision =
  | { ok: true; moderation: ModerationStatus; reason: string | null }
  | { ok: false; status: 400; code: string; message: string };

/**
 * The new texts are checked as in create-order. Rejected texts are refused (400).
 * A home that a person hid or rejected (moderation hidden | rejected) never becomes
 * visible by itself again: its new text waits for a person (pending).
 */
export function lightTextDecision(
  input: { text: string; light_signature: string },
  current: ModerationStatus,
  autoApprove: boolean,
): LightTextDecision {
  const mod = moderate({ text: input.text, light_signature: input.light_signature, room: true });
  if (mod.decision === "rejected") {
    return mod.field === "signature"
      ? { ok: false, status: 400, code: ErrorCode.SIGNATURE_REJECTED, message: "This signature can't be accepted. Please change it." }
      : { ok: false, status: 400, code: ErrorCode.TEXT_REJECTED, message: "This text can't be accepted. Please rephrase it." };
  }
  let moderation = initialModeration(mod, autoApprove);
  if (moderation === "approved" && (current === "hidden" || current === "rejected")) moderation = "pending";
  return { ok: true, moderation, reason: mod.reason };
}
