import { timingSafeEqual } from "node:crypto";
import { scopedRedisKey } from "./deployment-scope.js";
import { getHeaderValue } from "./vercel-utils.js";

// Upstash archives free-tier databases that get no traffic for a few weeks.
// A weekly Vercel cron calls this to make one real write and read so the
// Production database always counts as active. It touches only this key.
export const KEEPALIVE_KEY = "keepalive:upstash";

type KeepaliveRedis = {
  get(key: string): Promise<unknown>;
  set(key: string, value: string): Promise<unknown>;
};

export type KeepaliveResult =
  | { status: 200; body: { ok: true; key: string; previous: string | null; wrote: string } }
  | { status: 401 | 500; body: { ok: false; message: string } };

// Vercel sends `Authorization: Bearer <CRON_SECRET>` on cron invocations when the
// project has CRON_SECRET set; then only that header is accepted. Without
// CRON_SECRET, only Vercel's cron user agent is accepted. That stops crawlers
// and stray visits, but a user agent can be copied, so set CRON_SECRET in Vercel
// to make the check strict. Either way a call costs three Redis commands.
export const VERCEL_CRON_USER_AGENT = "vercel-cron/1.0";

export function isAuthorizedCron(
  headers: { authorization?: string | string[] | undefined; "user-agent"?: string | string[] | undefined },
  secret: string | undefined,
): boolean {
  if (!secret) return getHeaderValue(headers["user-agent"]) === VERCEL_CRON_USER_AGENT;
  const given = Buffer.from(getHeaderValue(headers.authorization) ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function runUpstashKeepalive(
  headers: Parameters<typeof isAuthorizedCron>[0],
  options: { secret?: string | undefined; redis?: KeepaliveRedis; now?: () => Date } = {},
): Promise<KeepaliveResult> {
  const secret = "secret" in options ? options.secret : process.env.CRON_SECRET;
  if (!isAuthorizedCron(headers, secret)) return { status: 401, body: { ok: false, message: "Unauthorized" } };

  const redis = options.redis ?? (await import("./store/redis-client.js")).redis;
  const key = scopedRedisKey(KEEPALIVE_KEY);
  const wrote = (options.now ?? (() => new Date()))().toISOString();
  const previous = await redis.get(key);
  await redis.set(key, wrote);
  const readBack = await redis.get(key);
  if (readBack !== wrote) {
    return { status: 500, body: { ok: false, message: "Keepalive read-back did not match the write" } };
  }
  return { status: 200, body: { ok: true, key, previous: previous == null ? null : String(previous), wrote } };
}
