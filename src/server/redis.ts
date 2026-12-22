import { randomUUID } from "node:crypto";
import { Redis } from "@upstash/redis";
import { Ratelimit } from "@upstash/ratelimit";
import { env } from "./env";
import { log } from "./log";
import { Lock, RateLimit } from "./models";

/** The part of the Upstash client this app uses. */
export type RedisLike = {
  get(key: string): Promise<unknown>;
  set(key: string, value: string, options: { ex: number; nx?: boolean }): Promise<unknown>;
  incr(key: string): Promise<number>;
  eval(script: string, keys: string[], args: string[]): Promise<unknown>;
  ping(): Promise<unknown>;
};

let override: RedisLike | null | undefined;
let client: Redis | null | undefined;
export const setRedis = (r: RedisLike | null | undefined) => void (override = r); // used by tests

export function redis(): RedisLike | null {
  if (override !== undefined) return override;
  if (client === undefined) {
    const { UPSTASH_REDIS_REST_URL: url, UPSTASH_REDIS_REST_TOKEN: token } = env();
    client = url && token ? new Redis({ url, token, automaticDeserialization: false, retry: { retries: 1 } }) : null;
  }
  return client as RedisLike | null;
}

const prefix = () => env().REDIS_KEY_PREFIX ?? `ecommerce:${env().APP_ENV}:`;
const failed = (operation: string, error: any) => log("error", "redis_failure", { operation, message: error?.message });

/**
 * Read-through cache. Every key carries a global version, so one increment
 * invalidates everything after a change. MongoDB stays the source of truth.
 */
export async function cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
  const store = env().CACHE_ENABLED ? redis() : null;
  if (!store) return load();
  let full = "";
  try {
    full = `${prefix()}cache:${(await store.get(`${prefix()}version`)) ?? 0}:${key}`;
    const hit = await store.get(full);
    if (typeof hit === "string") return JSON.parse(hit);
  } catch (error) {
    failed("read", error);
    return load();
  }
  const value = await load();
  await store.set(full, JSON.stringify(value ?? null), { ex: ttl }).catch((error) => failed("write", error));
  return value;
}

export async function invalidateCache() {
  await redis()?.incr(`${prefix()}version`).catch((error) => failed("invalidate", error));
}

let upstash: Redis | undefined;

/** Returns seconds to wait when the limit is exceeded, otherwise 0. */
export async function limitExceeded(key: string, max: number, windowSeconds: number): Promise<number> {
  const { UPSTASH_REDIS_REST_URL: url, UPSTASH_REDIS_REST_TOKEN: token, RATE_LIMIT_ENABLED, APP_ENV } = env();
  if (!RATE_LIMIT_ENABLED && APP_ENV !== "production") return 0;
  if (url && token && override === undefined) {
    try {
      upstash ??= new Redis({ url, token, retry: { retries: 1 } });
      const limiter = new Ratelimit({ redis: upstash, limiter: Ratelimit.fixedWindow(max, `${windowSeconds} s`), prefix: `${prefix()}rate` });
      const result = await limiter.limit(key);
      return result.success ? 0 : Math.max(1, Math.ceil((result.reset - Date.now()) / 1000));
    } catch (error) {
      failed("rate_limit", error); // never skip the limit: fall through to MongoDB
    }
  }
  const window = windowSeconds * 1000;
  const bucket = Math.floor(Date.now() / window);
  const doc = await RateLimit.findOneAndUpdate(
    { key: `${key}:${bucket}` },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((bucket + 1) * window) } },
    { upsert: true, returnDocument: "after" },
  );
  return doc!.count > max ? Math.max(1, Math.ceil(((bucket + 1) * window - Date.now()) / 1000)) : 0;
}

const RELEASE = `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`;

/**
 * Runs work only if nobody else holds the lock. MongoDB holds the authoritative
 * lock; Redis is a fast first check. Money and stock never depend on locks alone.
 */
export async function withLock<T>(name: string, ttlSeconds: number, work: () => Promise<T>): Promise<{ ran: false } | { ran: true; value: T }> {
  const owner = randomUUID();
  const store = redis();
  const key = `${prefix()}lock:${name}`;
  let inRedis = false;
  if (store) {
    try {
      if (!(await store.set(key, owner, { nx: true, ex: ttlSeconds }))) return { ran: false };
      inRedis = true;
    } catch (error) {
      failed("lock", error);
    }
  }
  try {
    try {
      await Lock.findOneAndUpdate(
        { key: name, expiresAt: { $lt: new Date() } },
        { owner, expiresAt: new Date(Date.now() + ttlSeconds * 1000) },
        { upsert: true },
      );
    } catch (error: any) {
      if (error?.code === 11000) return { ran: false }; // held by someone else
      throw error;
    }
    try {
      return { ran: true, value: await work() };
    } finally {
      await Lock.deleteOne({ key: name, owner });
    }
  } finally {
    if (inRedis) await store!.eval(RELEASE, [key], [owner]).catch((error) => failed("unlock", error));
  }
}
