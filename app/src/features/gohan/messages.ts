import type { TripText } from "../trip/language";
import type { GohanFailure } from "./model";

const messages = {
  disabled: "gohanErrorDisabled",
  connect: "gohanErrorConnect",
  forbidden: "gohanErrorForbidden",
  unavailable: "gohanErrorUnavailable",
  quota: "gohanErrorQuota",
  invalid: "gohanErrorInvalid",
  conflict: "gohanErrorConflict",
  uncertain: "gohanErrorUncertain",
  missing: "gohanErrorMissing",
} as const;

export function failureText(error: GohanFailure, text: TripText): string {
  return text(messages[error]);
}
