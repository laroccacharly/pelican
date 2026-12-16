export const day = 86_400_000;
export const generationTimeout = 300_000;
export const requestTimeout = 15_000;
export const maxTokens = 32_768;
export const openRouter = "https://openrouter.ai/api/v1";
// How much of OpenRouter's refusal a gallery card shows.
export const maxReasonLength = 300;
// Retries of a request OpenRouter answered with a transient status (429, 5xx) or lost on its way.
export const retries = 3;
export const retryDelay = "1 second";
// A longer Retry-After is not waited for: the attempt fails, and gives its slot back.
export const maxRetryAfter = "20 seconds";
