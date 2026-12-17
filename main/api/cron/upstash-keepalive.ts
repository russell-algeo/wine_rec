import { runUpstashKeepalive } from "../../src/upstash-keepalive.js";
import {
  sendJson,
  sendMethodNotAllowed,
  type VercelRequestLike,
  type VercelResponseLike,
} from "../../src/vercel-utils.js";

// Weekly Vercel cron (see main/vercel.json) that keeps the free Upstash Redis
// database from being archived for inactivity.
export default async function handler(req: VercelRequestLike, res: VercelResponseLike) {
  if (req.method !== "GET") {
    return sendMethodNotAllowed(res, "GET", req.method);
  }

  try {
    const result = await runUpstashKeepalive(req.headers);
    if (result.status === 200) {
      console.log("Upstash keepalive", JSON.stringify(result.body));
    } else if (result.status !== 401) {
      console.error("Upstash keepalive failed", result.body.message);
    }
    return sendJson(res, result.status, result.body);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Keepalive failed";
    console.error("Upstash keepalive failed", message);
    return sendJson(res, 500, { ok: false, message });
  }
}
