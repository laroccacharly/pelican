import { Data } from "effect";
export class ProviderError extends Data.TaggedError("ProviderError")<{ message: string }> {}
export const invalidSvg = "No valid SVG returned.";
export const interrupted = "Generation interrupted.";
export const timedOut = "Generation timed out.";
export const failed = "OpenRouter generation failed.";
export const turnstileRejected = "Verification failed. Try again.";
export const turnstileUnavailable = "Verification is unavailable right now. Try again in a moment.";
