/**
 * Lightweight in-memory TTL cache & in-flight request deduplicator for Firestore reads.
 * Speeds up tab switching (stale-while-revalidate feel) and cuts duplicate network reads.
 */

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const valueCache = new Map<string, CacheEntry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();

export function getCachedValue<T>(key: string): T | null {
  const entry = valueCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    return null;
  }
  return entry.value as T;
}

export async function cachedFetch<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttlMs = 60_000
): Promise<T> {
  const cached = getCachedValue<T>(key);
  if (cached !== null) {
    return cached;
  }

  const pending = inFlight.get(key);
  if (pending) {
    return pending as Promise<T>;
  }

  const promise = fetcher()
    .then((result) => {
      valueCache.set(key, {
        value: result,
        expiresAt: Date.now() + Math.max(1_000, ttlMs),
      });
      return result;
    })
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, promise);
  return promise;
}

export function invalidateCache(keyPrefix?: string): void {
  if (!keyPrefix) {
    valueCache.clear();
    return;
  }
  for (const key of valueCache.keys()) {
    if (key.startsWith(keyPrefix)) {
      valueCache.delete(key);
    }
  }
}

/**
 * Computes a fast O(n) fingerprint of a record list so idle IndexedDB cache writes
 * are skipped when nothing in the collection actually changed.
 */
export function computeCollectionFingerprint(items: Array<{ id?: string; updatedAt?: unknown; status?: unknown }>): string {
  const len = items.length;
  if (len === 0) return '0';
  let hash = len * 2654435761;
  const sampleStep = len > 40 ? Math.floor(len / 20) : 1;
  for (let i = 0; i < len; i += sampleStep) {
    const item = items[i];
    const sig = `${item?.id ?? ''}:${String(item?.updatedAt ?? '')}:${String(item?.status ?? '')}`;
    for (let j = 0; j < sig.length; j += 1) {
      hash = ((hash << 5) - hash + sig.charCodeAt(j)) | 0;
    }
  }
  const last = items[len - 1];
  return `${len}:${hash >>> 0}:${last?.id ?? ''}:${String(last?.updatedAt ?? '')}`;
}
