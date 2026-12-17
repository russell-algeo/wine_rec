import { describe, expect, it, vi } from "vitest";
import { isAuthorizedCron, KEEPALIVE_KEY, runUpstashKeepalive, VERCEL_CRON_USER_AGENT } from "./upstash-keepalive.js";

function fakeRedis(initial: string | null = null) {
  let value: string | null = initial;
  return {
    get: vi.fn(async () => value),
    set: vi.fn(async (_key: string, next: string) => { value = next; return "OK"; }),
  };
}

const now = () => new Date("2026-12-17T16:00:00.000Z");
const cron = { "user-agent": VERCEL_CRON_USER_AGENT };

describe("upstash keepalive", () => {
  it("without CRON_SECRET accepts only Vercel's cron user agent", async () => {
    const redis = fakeRedis();
    for (const headers of [{}, { "user-agent": "Mozilla/5.0" }, { authorization: "Bearer x" }]) {
      expect((await runUpstashKeepalive(headers, { secret: undefined, redis, now })).status).toBe(401);
    }
    expect(redis.get).not.toHaveBeenCalled();
    expect((await runUpstashKeepalive(cron, { secret: undefined, redis, now })).status).toBe(200);
  });

  it("with CRON_SECRET requires the exact bearer token, even from the cron user agent", async () => {
    const redis = fakeRedis();
    for (const headers of [cron, { ...cron, authorization: "Bearer wrong" }, { authorization: "s3cret" }, { authorization: ["Bearer nope"] }]) {
      expect((await runUpstashKeepalive(headers, { secret: "s3cret", redis, now })).status).toBe(401);
    }
    expect(redis.set).not.toHaveBeenCalled();
    expect((await runUpstashKeepalive({ authorization: "Bearer s3cret" }, { secret: "s3cret", redis, now })).status).toBe(200);
  });

  it("writes the timestamp and reads it back", async () => {
    const redis = fakeRedis("2026-12-16T16:00:00.000Z");
    const result = await runUpstashKeepalive(cron, { secret: undefined, redis, now });
    expect(result).toEqual({
      status: 200,
      body: { ok: true, key: KEEPALIVE_KEY, previous: "2026-12-16T16:00:00.000Z", wrote: "2026-12-17T16:00:00.000Z" },
    });
    expect(redis.set).toHaveBeenCalledWith(KEEPALIVE_KEY, "2026-12-17T16:00:00.000Z");
  });

  it("reports a failed read-back", async () => {
    const redis = { get: vi.fn(async () => null), set: vi.fn(async () => "OK") };
    expect((await runUpstashKeepalive(cron, { secret: undefined, redis, now })).status).toBe(500);
  });

  it("compares the bearer header exactly", () => {
    expect(isAuthorizedCron({ authorization: "Bearer abc" }, "abc")).toBe(true);
    expect(isAuthorizedCron({ authorization: "Bearer abcd" }, "abc")).toBe(false);
  });
});
