import { Redis } from 'ioredis';
import {
  FLAG_REMOVAL_THRESHOLD,
  MAX_ACTIVE_WISPS,
  WISP_TTL_SECONDS,
  type Wisp,
} from './types.js';

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds?: number;
  reason?: string;
}

export interface FlagResult {
  found: boolean;
  removed: boolean;
  flagCount: number;
}

export interface WispStore {
  readonly kind: 'redis' | 'memory';
  getActiveWisps(): Promise<Wisp[]>;
  getActiveCount(): Promise<number>;
  createWisp(wisp: Wisp): Promise<void>;
  deleteWisp(id: string): Promise<boolean>;
  checkAndRecordPostRateLimit(ipHash: string): Promise<RateLimitResult>;
  checkOEmbedRateLimit(ipHash: string): Promise<RateLimitResult>;
  flagWisp(id: string, ipHash: string): Promise<FlagResult>;
  close(): Promise<void>;
}

const ACTIVE_SET_KEY = 'wisps:active';
const wispKey = (id: string) => `wisp:${id}`;
const flagKey = (id: string) => `wisp:flags:${id}`;
const postWindowKey = (ipHash: string) => `rl:post:${ipHash}`;
const oembedWindowKey = (ipHash: string) => `rl:oembed:${ipHash}`;

const COOLDOWN_MS = 2 * 60 * 1000; // 1 wisp every 2 minutes
const DAILY_WINDOW_MS = 24 * 60 * 60 * 1000; // max 5 per 24 hours
const MAX_POSTS_PER_DAY = 5;
const OEMBED_WINDOW_MS = 60 * 1000; // max 15 previews per minute
const MAX_OEMBED_PER_MIN = 15;

class RedisWispStore implements WispStore {
  readonly kind = 'redis' as const;
  private redis: Redis;

  constructor(redisUrl: string) {
    this.redis = new Redis(redisUrl, {
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
      tls: redisUrl.startsWith('rediss://') ? {} : undefined,
    });

    this.redis.on('error', (err) => {
      console.error('[Redis] connection error:', err.message);
    });
  }

  async getActiveWisps(): Promise<Wisp[]> {
    const now = Date.now();
    // Prune expired IDs from the Sorted Set
    await this.redis.zremrangebyscore(ACTIVE_SET_KEY, '-inf', now);

    // Fetch the latest MAX_ACTIVE_WISPS IDs (highest expiresAt = newest)
    const ids = await this.redis.zrange(ACTIVE_SET_KEY, -MAX_ACTIVE_WISPS, -1);
    if (ids.length === 0) return [];

    const keys = ids.map(wispKey);
    const rawValues = await this.redis.mget(...keys);

    const wisps: Wisp[] = [];
    const staleIds: string[] = [];

    for (let i = 0; i < ids.length; i++) {
      const raw = rawValues[i];
      if (!raw) {
        staleIds.push(ids[i]);
        continue;
      }
      try {
        const parsed = JSON.parse(raw) as Wisp;
        if (parsed.expiresAt > now) {
          wisps.push(parsed);
        } else {
          staleIds.push(ids[i]);
        }
      } catch {
        staleIds.push(ids[i]);
      }
    }

    if (staleIds.length > 0) {
      await this.redis.zrem(ACTIVE_SET_KEY, ...staleIds);
    }

    // Sort newest first
    wisps.sort((a, b) => b.createdAt - a.createdAt);
    return wisps;
  }

  async getActiveCount(): Promise<number> {
    const now = Date.now();
    await this.redis.zremrangebyscore(ACTIVE_SET_KEY, '-inf', now);
    const total = await this.redis.zcard(ACTIVE_SET_KEY);
    return Math.min(total, MAX_ACTIVE_WISPS);
  }

  async createWisp(wisp: Wisp): Promise<void> {
    const ttlSeconds = Math.max(1, Math.ceil((wisp.expiresAt - Date.now()) / 1000));
    const pipeline = this.redis.pipeline();
    pipeline.set(wispKey(wisp.id), JSON.stringify(wisp), 'EX', ttlSeconds);
    pipeline.zadd(ACTIVE_SET_KEY, wisp.expiresAt, wisp.id);
    await pipeline.exec();
  }

  async deleteWisp(id: string): Promise<boolean> {
    const pipeline = this.redis.pipeline();
    pipeline.del(wispKey(id));
    pipeline.zrem(ACTIVE_SET_KEY, id);
    pipeline.del(flagKey(id));
    const results = await pipeline.exec();
    const deletedCount = Number(results?.[0]?.[1] ?? 0);
    return deletedCount > 0;
  }

  async checkAndRecordPostRateLimit(ipHash: string): Promise<RateLimitResult> {
    const key = postWindowKey(ipHash);
    const now = Date.now();
    const dayAgo = now - DAILY_WINDOW_MS;

    // Prune timestamps older than 24h and read remaining timestamps
    await this.redis.zremrangebyscore(key, '-inf', dayAgo);
    const entries = await this.redis.zrange(key, 0, -1, 'WITHSCORES');

    const timestamps: number[] = [];
    for (let i = 1; i < entries.length; i += 2) {
      timestamps.push(Number(entries[i]));
    }

    // Check 2-minute cooldown against most recent post
    if (timestamps.length > 0) {
      const latest = timestamps[timestamps.length - 1];
      const elapsed = now - latest;
      if (elapsed < COOLDOWN_MS) {
        const retryAfterSeconds = Math.ceil((COOLDOWN_MS - elapsed) / 1000);
        return {
          allowed: false,
          retryAfterSeconds,
          reason: `Please wait ${formatWait(retryAfterSeconds)} before dropping another wisp.`,
        };
      }
    }

    // Check 24-hour cap (5 wisps/day)
    if (timestamps.length >= MAX_POSTS_PER_DAY) {
      const oldest = timestamps[0];
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + DAILY_WINDOW_MS - now) / 1000));
      return {
        allowed: false,
        retryAfterSeconds,
        reason: `You've reached the daily limit of ${MAX_POSTS_PER_DAY} wisps. Try again in ${formatWait(retryAfterSeconds)}.`,
      };
    }

    // Record this post
    const member = `${now}-${Math.random().toString(36).slice(2, 8)}`;
    const pipeline = this.redis.pipeline();
    pipeline.zadd(key, now, member);
    pipeline.expire(key, WISP_TTL_SECONDS);
    await pipeline.exec();

    return { allowed: true };
  }

  async checkOEmbedRateLimit(ipHash: string): Promise<RateLimitResult> {
    const key = oembedWindowKey(ipHash);
    const now = Date.now();
    const windowStart = now - OEMBED_WINDOW_MS;

    await this.redis.zremrangebyscore(key, '-inf', windowStart);
    const count = await this.redis.zcard(key);
    if (count >= MAX_OEMBED_PER_MIN) {
      return {
        allowed: false,
        retryAfterSeconds: 30,
        reason: 'Too many song lookups. Please wait a moment.',
      };
    }

    const member = `${now}-${Math.random().toString(36).slice(2, 8)}`;
    const pipeline = this.redis.pipeline();
    pipeline.zadd(key, now, member);
    pipeline.expire(key, 120);
    await pipeline.exec();

    return { allowed: true };
  }

  async flagWisp(id: string, ipHash: string): Promise<FlagResult> {
    const exists = await this.redis.exists(wispKey(id));
    if (!exists) {
      return { found: false, removed: false, flagCount: 0 };
    }

    const fKey = flagKey(id);
    await this.redis.sadd(fKey, ipHash);
    await this.redis.expire(fKey, WISP_TTL_SECONDS);
    const flagCount = await this.redis.scard(fKey);

    if (flagCount >= FLAG_REMOVAL_THRESHOLD) {
      await this.deleteWisp(id);
      return { found: true, removed: true, flagCount };
    }

    return { found: true, removed: false, flagCount };
  }

  async close(): Promise<void> {
    await this.redis.quit();
  }
}

/**
 * In-memory TTL fallback store for local development when REDIS_URL is unset.
 * Mirrors the exact TTL, Sorted Set, rate-limit, and flag semantics of RedisWispStore.
 */
class MemoryWispStore implements WispStore {
  readonly kind = 'memory' as const;
  private wisps = new Map<string, Wisp>();
  private flags = new Map<string, Set<string>>();
  private postTimestamps = new Map<string, number[]>();
  private oembedTimestamps = new Map<string, number[]>();

  private pruneExpired(): void {
    const now = Date.now();
    for (const [id, wisp] of this.wisps.entries()) {
      if (wisp.expiresAt <= now) {
        this.wisps.delete(id);
        this.flags.delete(id);
      }
    }
  }

  async getActiveWisps(): Promise<Wisp[]> {
    this.pruneExpired();
    return Array.from(this.wisps.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, MAX_ACTIVE_WISPS);
  }

  async getActiveCount(): Promise<number> {
    this.pruneExpired();
    return Math.min(this.wisps.size, MAX_ACTIVE_WISPS);
  }

  async createWisp(wisp: Wisp): Promise<void> {
    this.wisps.set(wisp.id, wisp);
  }

  async deleteWisp(id: string): Promise<boolean> {
    this.flags.delete(id);
    return this.wisps.delete(id);
  }

  async checkAndRecordPostRateLimit(ipHash: string): Promise<RateLimitResult> {
    const now = Date.now();
    const dayAgo = now - DAILY_WINDOW_MS;
    const recent = (this.postTimestamps.get(ipHash) || []).filter((ts) => ts > dayAgo);

    if (recent.length > 0) {
      const latest = recent[recent.length - 1];
      const elapsed = now - latest;
      if (elapsed < COOLDOWN_MS) {
        const retryAfterSeconds = Math.ceil((COOLDOWN_MS - elapsed) / 1000);
        return {
          allowed: false,
          retryAfterSeconds,
          reason: `Please wait ${formatWait(retryAfterSeconds)} before dropping another wisp.`,
        };
      }
    }

    if (recent.length >= MAX_POSTS_PER_DAY) {
      const oldest = recent[0];
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + DAILY_WINDOW_MS - now) / 1000));
      return {
        allowed: false,
        retryAfterSeconds,
        reason: `You've reached the daily limit of ${MAX_POSTS_PER_DAY} wisps. Try again in ${formatWait(retryAfterSeconds)}.`,
      };
    }

    recent.push(now);
    this.postTimestamps.set(ipHash, recent);
    return { allowed: true };
  }

  async checkOEmbedRateLimit(ipHash: string): Promise<RateLimitResult> {
    const now = Date.now();
    const windowStart = now - OEMBED_WINDOW_MS;
    const recent = (this.oembedTimestamps.get(ipHash) || []).filter((ts) => ts > windowStart);

    if (recent.length >= MAX_OEMBED_PER_MIN) {
      return {
        allowed: false,
        retryAfterSeconds: 30,
        reason: 'Too many song lookups. Please wait a moment.',
      };
    }

    recent.push(now);
    this.oembedTimestamps.set(ipHash, recent);
    return { allowed: true };
  }

  async flagWisp(id: string, ipHash: string): Promise<FlagResult> {
    this.pruneExpired();
    if (!this.wisps.has(id)) {
      return { found: false, removed: false, flagCount: 0 };
    }

    let set = this.flags.get(id);
    if (!set) {
      set = new Set<string>();
      this.flags.set(id, set);
    }
    set.add(ipHash);

    const flagCount = set.size;
    if (flagCount >= FLAG_REMOVAL_THRESHOLD) {
      await this.deleteWisp(id);
      return { found: true, removed: true, flagCount };
    }

    return { found: true, removed: false, flagCount };
  }

  async close(): Promise<void> {
    // Nothing to close
  }
}

function formatWait(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins < 60) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
}

export function createStore(): WispStore {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (redisUrl) {
    console.log('[Store] Using Redis store');
    return new RedisWispStore(redisUrl);
  }
  console.warn(
    '[Store] REDIS_URL not set — using in-memory TTL store (suitable for local dev only)',
  );
  return new MemoryWispStore();
}
