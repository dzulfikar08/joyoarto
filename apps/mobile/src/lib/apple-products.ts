// Loading Joyo Pro's App Store products robustly (pure, no React Native). StoreKit can answer with an empty list or an
// error right after launch, on a slow network, or while the Sandbox warms up (App Review, 21 Dec 2026, guideline 2.1(b):
// "the products could not be found"). So the ids still missing are asked for again a few times before the paywall gives
// up, and the paywall then offers "Try again" instead of a dead button.

export type LoadedProducts<P> = {
  /** Product per requested id; null when StoreKit never returned it. */
  byId: Record<string, P | null>;
  /** How many StoreKit requests were made. */
  attempts: number;
  /** The last error StoreKit threw, if any attempt failed. */
  lastError: unknown;
};

export type LoadOptions = {
  /** Wait before each retry (ms). Its length is the number of retries. */
  delaysMs?: readonly number[];
  sleep?: (ms: number) => Promise<void>;
};

export const PRODUCT_RETRY_DELAYS_MS = [700, 1500, 3000] as const;

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Asks `fetch` for `ids`, then again for the ids still missing (after each delay), until all are found or the delays run
 * out. Throws only when nothing was found and every attempt failed, so the caller can show the error; a partial answer
 * is returned as is (the missing ones are null).
 */
export async function loadProducts<P extends { id: string }>(
  ids: readonly string[],
  fetch: (ids: string[]) => Promise<readonly (P | null | undefined)[]>,
  { delaysMs = PRODUCT_RETRY_DELAYS_MS, sleep = defaultSleep }: LoadOptions = {},
): Promise<LoadedProducts<P>> {
  const byId: Record<string, P | null> = Object.fromEntries(ids.map((id) => [id, null]));
  let attempts = 0;
  let lastError: unknown = null;
  let failures = 0;
  for (let i = 0; i <= delaysMs.length; i++) {
    const missing = ids.filter((id) => byId[id] === null);
    if (missing.length === 0) break;
    if (i > 0) await sleep(delaysMs[i - 1]!);
    attempts++;
    try {
      for (const p of await fetch(missing)) {
        if (p && p.id in byId) byId[p.id] = p;
      }
    } catch (error) {
      lastError = error;
      failures++;
    }
  }
  if (failures === attempts && ids.every((id) => byId[id] === null) && lastError !== null) throw lastError;
  return { byId, attempts, lastError };
}

/** True when every plan has its product (the answer may be cached). */
export function allProductsLoaded(data: Record<string, unknown> | undefined | null): boolean {
  return !!data && Object.values(data).every((p) => p !== null && p !== undefined);
}
