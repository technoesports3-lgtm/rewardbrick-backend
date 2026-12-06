interface CacheEntry<T> {
    value: T;
    freshUntil: number;
    staleUntil: number;
    refreshing: boolean;
}

interface WrapOptions {
    /** How long the value is considered fresh (ms). */
    staleMs?: number;
}

class TtlCache {
    private readonly store = new Map<string, CacheEntry<unknown>>();
    private readonly maxEntries: number;

    constructor(maxEntries = 5000) {
        this.maxEntries = maxEntries;
    }

    get<T>(key: string): T | undefined {
        const entry = this.store.get(key);
        if (!entry) return undefined;
        if (Date.now() > entry.staleUntil) {
            this.store.delete(key);
            return undefined;
        }
        return entry.value as T;
    }

    set<T>(key: string, value: T, ttlMs: number, staleMs = 0): void {
        const now = Date.now();
        if (this.store.size >= this.maxEntries && !this.store.has(key)) {
            this.prune(now);
        }
        this.store.set(key, {
            value,
            freshUntil: now + Math.max(0, ttlMs),
            staleUntil: now + Math.max(0, ttlMs) + Math.max(0, staleMs),
            refreshing: false,
        });
    }

    delete(key: string): void {
        this.store.delete(key);
    }

    clear(): void {
        this.store.clear();
    }

    /**
     * Returns cached data when fresh. When stale (within staleMs) returns the
     * stale value immediately and refreshes in the background. Otherwise
     * awaits the loader.
     */
    async wrap<T>(
        key: string,
        ttlMs: number,
        loader: () => Promise<T>,
        options: WrapOptions = {}
    ): Promise<T> {
        const now = Date.now();
        const entry = this.store.get(key) as CacheEntry<T> | undefined;

        if (entry) {
            if (now <= entry.freshUntil) {
                return entry.value;
            }
            if (now <= entry.staleUntil) {
                if (!entry.refreshing) {
                    entry.refreshing = true;
                    void loader()
                        .then((value) => this.set(key, value, ttlMs, options.staleMs))
                        .catch((error: Error) => {
                            console.error(`[CACHE] Background refresh for "${key}" failed:`, error.message);
                        })
                        .finally(() => {
                            const current = this.store.get(key) as CacheEntry<T> | undefined;
                            if (current) current.refreshing = false;
                        });
                }
                return entry.value;
            }
            this.store.delete(key);
        }

        const value = await loader();
        this.set(key, value, ttlMs, options.staleMs);
        return value;
    }

    private prune(now: number): void {
        for (const [key, entry] of this.store) {
            if (now > entry.staleUntil) this.store.delete(key);
        }
        if (this.store.size >= this.maxEntries) this.store.clear();
    }
}

export const cache = new TtlCache();
export type { TtlCache };
