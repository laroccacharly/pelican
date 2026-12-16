export const day = 86_400_000;
export const publishTimeout = "750 millis";
export const progressInterval = 1000;
export const charactersPerToken = 4;
export const stallGrace = 60_000;
export const generationTimeout = 300_000;
export const requestTimeout = 15_000;
export const maxTokens = 32_768;
export const openRouter = "https://openrouter.ai/api/v1";
// How much of OpenRouter's refusal a gallery card shows.
export const maxReasonLength = 300;
// Retries after transient responses (429, 5xx) or a failed result write.
export const retries = 3;
export const retryDelay = "1 second";
// A longer Retry-After is not waited for: the attempt fails, and gives its slot back.
export const maxRetryAfter = "20 seconds";
