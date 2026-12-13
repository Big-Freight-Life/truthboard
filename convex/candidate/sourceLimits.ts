export const MAX_SOURCES_PER_CANDIDATE = 50;
export const MAX_SOURCE_BYTES = 1_048_576;
export const MAX_EXCERPTS_PER_SOURCE = 200;
export const MAX_EXCERPT_CHARS = 8_000;
export const MAX_STORED_CHARS = 500_000;
export const FETCH_TIMEOUT_MS = 10_000;
export const MAX_REDIRECTS = 3;
/** A source can be refreshed at most this often (Provisional, Ray to confirm). */
export const REFRESH_COOLDOWN_MS = 60_000;
/** A fetch that has not reported back after this long is treated as lost and the source can be refreshed. */
export const PENDING_TIMEOUT_MS = 300_000;
/** New sources per candidate per rolling day, counting removed ones, so add-and-remove cannot loop fetches. */
export const MAX_NEW_SOURCES_PER_DAY = 100;
