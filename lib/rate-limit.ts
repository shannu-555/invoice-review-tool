export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

interface Bucket {
  timestamps: number[];
}

// NOTE: In-memory store for demo purposes. On serverless platforms (e.g. Vercel),
// each cold start or warm instance keeps its own isolated map and resets when recycled.
const globalForRateLimit = globalThis as unknown as {
  __extractRateLimitStore?: Map<string, Bucket>;
};

const store =
  globalForRateLimit.__extractRateLimitStore ??
  new Map<string, Bucket>();
globalForRateLimit.__extractRateLimitStore = store;

export const DEFAULT_RATE_LIMIT = 20;
export const DEFAULT_WINDOW_MS = 60 * 60 * 1000; // 1 hour

export function checkRateLimit(
  key: string,
  options: {
    limit?: number;
    windowMs?: number;
    now?: number;
    storeMap?: Map<string, Bucket>;
  } = {},
): RateLimitResult {
  const limit = options.limit ?? DEFAULT_RATE_LIMIT;
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const now = options.now ?? Date.now();
  const targetStore = options.storeMap ?? store;

  const cutoff = now - windowMs;

  // Periodic cleanup to keep memory bounded
  if (targetStore.size > 500) {
    for (const [k, b] of targetStore.entries()) {
      const fresh = b.timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) {
        targetStore.delete(k);
      } else {
        b.timestamps = fresh;
      }
    }
  }

  const bucket = targetStore.get(key) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

  if (bucket.timestamps.length >= limit) {
    const oldest = bucket.timestamps[0];
    const retryAfterMs = Math.max(1000, oldest + windowMs - now);
    targetStore.set(key, bucket);
    return {
      allowed: false,
      limit,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
    };
  }

  bucket.timestamps.push(now);
  targetStore.set(key, bucket);

  return {
    allowed: true,
    limit,
    remaining: Math.max(0, limit - bucket.timestamps.length),
    retryAfterSeconds: 0,
  };
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}
