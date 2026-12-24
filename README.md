# Wine Rec

Reads a wine list from a photo, screenshot, PDF or link and ranks the wines against Russell's taste, as a web app and an iPhone app for Russell.

## Status

Live at https://wine-rec.vercel.app; Production branch `master`, which deploys on every push.

## How it works

1. **Upload:** the web or iPhone app sends the list to the API in `main/`, which stores it and queues a job.
2. **Read:** the coordinator turns a web upload into text (OCR). The iPhone app reads photos on the phone and sends the text. The coordinator then picks out the wines.
3. **Look up:** the worker finds each wine on Vivino in a hidden browser. Wines without a confident match get a rule-based estimate.
4. **Rank:** the app scores the wines against the taste profile and shows them.

```mermaid
flowchart LR
  app["Web or iPhone app"] --> api["API (main/)"]
  api -->|job| q["QStash queue"]
  q --> coord["Coordinator (main/): read the list"]
  coord -->|wines| q
  q --> worker["Worker (worker/): look up wines"]
  worker <--> viv["Vivino"]
  coord --> redis[("Upstash Redis")]
  worker --> redis
  redis -->|results| api
```

## Layout

- `main/`: the web app (`main/web`), the API and the coordinator. Vercel project `wine-rec`.
- `worker/`: the wine lookup worker. Vercel project `wine-rec-chunk-worker`.
- `ios/`: the SwiftUI iPhone app.
- `shared/`: local data, test images and helper scripts. Never deployed.

`main/` and `worker/` each have their own copy of `packages/` and much of `src/`. Change both when logic exists in both.

## Setup

**To try it without any accounts,** use the isolated mode under "Usage". It only needs `npm ci` in `main/`.

**To run it with the hosted services:**

1. Copy `.env.example` to `.env` in the repository root; `main/` and `worker/` share it. Fill in the Upstash Redis and QStash values, and add `BLOB_READ_WRITE_TOKEN`, which isn't in the example. **With Production's values, a local run writes to Production's database and uses its QStash quota,** and copying them needs Russell's approval. Queueing also needs `WORKER_URL`, an address that QStash can reach.
2. Run `npm install` in `main/` and in `worker/`.
3. Run `npx playwright install chromium` once, in `main/`.

The example uses Tesseract.js for OCR, which needs no key. If `tesseract` is installed, `OCR_PROVIDER=tesseract` uses that instead.

The iPhone app needs full Xcode: [ios/README.md](ios/README.md).

## Usage

```bash
# Isolated: no accounts or hosted services. From main/, in two terminals:
npm run dev:isolated
npm run dev:isolated:web       # open http://127.0.0.1:5173

# With the hosted services. From main/, in two terminals:
npm run dev:api:watch
npm run dev:web                # open http://localhost:5173

# All tests and type checks, from the repository root, after npm ci in main/ and worker/
bash scripts/check.sh
```

## Operations

- **Deploy:** review the change, run `bash scripts/check.sh`, then push to `master`. No pull request is needed. Both Vercel projects deploy. A failing test stops the `wine-rec` deploy, but not the worker's.
- **Roll back, environment settings and Vercel details:** [DEPLOYMENT.md](DEPLOYMENT.md).
- **Logs:** each Vercel project's runtime logs.
- **"Job stop unconfirmed" in the logs:** the job may still be running, and other workers may pick it up. Recover it by hand, and don't restart lookups automatically. Design: `stopJobForProviderBlock` in `main/src/api-handlers.ts`.

**Before you act**

- **A Preview shares Production's Redis database and QStash quota.** Its namespace prevents name clashes but doesn't separate access. Before any Preview test or cleanup, follow [DEPLOYMENT.md](DEPLOYMENT.md#preview-tests-on-the-shared-upstash). Never SCAN, FLUSH or bulk-delete, and never reset the `qstash-smoke-budget:v1` hash.
- **Never work around a Vivino refusal** with proxies, changing IP addresses or extra retries. The only retry allowed is the built-in handoff.
- `master` can't be force-pushed or deleted; a GitHub ruleset blocks both. Changing Vercel settings or aliases, manual deploys, tests against outside providers, changing Production data and anything that costs money need Russell's approval first ([Deployment safety](DEPLOYMENT.md#deployment-safety)).

## More

| Read | For |
|---|---|
| [DEPLOYMENT.md](DEPLOYMENT.md) | Vercel projects, environment, checks, Preview tests, private uploads, rollback |
| [ios/README.md](ios/README.md) | iPhone app setup and CI |
| [AGENTS.md](AGENTS.md) | Rules for agents, and what needs approval |
| Vault `10 Projects/Wine Rec.md` | History and decisions, including removed integrations and future ideas |

## Isolated mode

It uses the bundled Tesseract.js, the normal parsing and ranking code and an in-memory store. It doesn't read `.env` or contact Vivino, Blob, Redis or QStash, and the web app says so on screen. Results disappear when the API restarts.

- Good test images are in `shared/test/fixtures/`. PDFs don't work with Tesseract, so use an image.
- To test a link, serve saved HTML on this computer: `python3 -m http.server 8080 --bind 127.0.0.1 --directory <folder>`, then enter `http://127.0.0.1:8080/menu.html`. Outside links and redirects are blocked, and pages aren't rendered in a browser.
- Its recommendations are estimates. It doesn't test Vivino matching, the queue or storage.

## Local development notes

- The API listens on `127.0.0.1` by default. To reach it from a phone on the same network, set `HOST=0.0.0.0`.
- Some agent sandboxes, such as Codex's, can't open local ports. Run the API in a normal terminal.
- `npm run worker:watch` in `worker/` starts an older SQLite worker. The normal API doesn't use it.

## When Vivino refuses access

On a 401, a 403 or a challenge page, that worker stops asking Vivino and hands the remaining wines to a fresh worker 5 minutes later, at most twice (`VIVINO_BLOCK_RETRY_*` in [DEPLOYMENT.md](DEPLOYMENT.md#dedicated-worker-wine-rec-chunk-worker)). If that doesn't work, those wines get estimates. When browser lookups are disabled, every wine does.

The race-condition tests for stopping a job are in `main/src/store/job-store.terminal.test.ts`. They are optional and need extra setup, so check that they ran and weren't skipped.

## Photo uploads in the web app

Tapping **Next** starts the upload in the background. Results shows its progress, and **Try again** if it fails.

**Photos of 4 MiB or less are sent untouched.** Only larger ones are shrunk. Keep that rule: re-encoding lost wines on dense lists. Code: `main/web/src/photo-upload.ts` and `trackEagerUpload` in `App.tsx`.

## Keeping the Upstash database active

Upstash archives a free database after about 30 days without requests. So a weekly Vercel cron in Production (Thursdays, in the hour after 16:00 UTC) calls `/api/cron/upstash-keepalive`, which writes and reads back one key (`main/src/upstash-keepalive.ts`).

- **Check it or run it by hand:** the `wine-rec` project's Cron Jobs settings on Vercel, or search the logs for `Upstash keepalive`.
- **Make it strict:** without `CRON_SECRET`, the route trusts Vercel's user agent, which can be copied. Adding a random `CRON_SECRET` to Production and redeploying fixes that. It changes Production settings, so it needs Russell's approval.
