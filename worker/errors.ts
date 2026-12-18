import { Data } from "effect";
import { maxReasonLength } from "./constants";
export class ProviderError extends Data.TaggedError("ProviderError")<{ message: string }> {}
export const unauthorized = "Unauthorized.";
export const invalidId = "Invalid evaluation ID.";
export const missingEval = "Evaluation not found.";
export const missingDrawing = "Drawing not found.";
export const activeEval = "Evaluation is still queued or running.";
export const invalidPage = "Invalid page.";
export const invalidSorting = "Invalid sort or order.";
export const invalidSvg = "No valid SVG returned.";
export const interrupted = "Generation interrupted.";
export const timedOut = "Generation timed out.";
export const failed = "OpenRouter generation failed.";
export const refused = (status: number, reason: string) =>
  `OpenRouter returned HTTP ${status}.${reason === "" ? "" : ` ${reason.slice(0, maxReasonLength)}`}`;
export const turnstileRejected = "Verification failed. Try again.";
export const turnstileUnavailable = "Verification is unavailable right now. Try again in a moment.";
