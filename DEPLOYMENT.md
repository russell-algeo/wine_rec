# Vercel deployment runbook

How Wine Rec is deployed, configured, tested on Preview and rolled back. It covers what stays true; for the current deployment, look at Vercel and the live repository.

| I want to... | Go to |
|---|---|
| Know what a push does and what needs approval | [Deployment safety](#deployment-safety) |
| See the parts and their settings | [Architecture](#architecture), [Environment](#environment) |
| Test before deploying | [Build and check](#build-and-check) |
| Test on a Preview | [Preview tests on the shared Upstash](#preview-tests-on-the-shared-upstash) |
| Make uploads private, or undo it | [Private uploads](#private-uploads) |

## Deployment safety

**A push to `master` deploys both projects to Production.** Agents may push and let it deploy without asking, then tell Russell what was pushed (`AGENTS.md`, "Deployment and approvals").

**These need Russell's approval right before the action:** changing Vercel environment settings or aliases, deploying by hand with the CLI, and testing against outside providers. Don't use `--prod`, `--yes`, `--force` or inline environment values to get around that. Don't pull remote environments into `.env` files unless the destination, the handling and the risk of exposing secrets were approved.

**What stops a bad deploy:**

| Project | Stops on | Doesn't notice |
|---|---|---|
| `wine-rec` | A failing test: `vercel-build` runs `npm run test:build-gate`, which is `npm test` with the environment cleared, so tests never see Production credentials | A type error in the API code; only `scripts/check.sh` checks that |
| `wine-rec-chunk-worker` | A type error: `vercel-build` runs `npm run typecheck` | A failing test in `main/`. The worker has no tests of its own |

- The two build independently, so one can go live while the other fails. Vercel builds one at a time here, so either may wait about 10 minutes for the other.
- GitHub Actions (`.github/workflows/tests.yml`) runs `scripts/check.sh`, the same tests plus both type checks, on every push to `master`.
- The worker project builds only `master` and `wine-rec-shared-preview-20261111`, through its Ignored Build Step setting; other branches are cancelled. To build a worker Preview from another branch, set `ignoreCommand` in that branch's `worker/vercel.json`. It overrides the setting for that branch only. Don't merge it.
- **To undo a bad deploy,** roll that project back to its previous Production deployment in Vercel; the two projects roll back separately. This moves the Production alias, so it needs Russell's approval. Afterwards, check that the next push goes live by itself. After one rollback, Vercel had stopped assigning the Production address, and the next deploy had to be promoted by hand.
- Keep the address `https://wine-rec.vercel.app`. The iPhone app uses it.

## Architecture

| Folder | Role | Vercel project | Production address |
| --- | --- | --- | --- |
| `main/` | Web app, public API, coordinator | `wine-rec` | https://wine-rec.vercel.app |
| `worker/` | Wine lookups | `wine-rec-chunk-worker` | https://wine-rec-chunk-worker.vercel.app |
| `ios/` | iPhone app | none; it uses the `wine-rec` address | |

Both projects belong to the Vercel team `russell-algeos-projects` and run Node 24.x in region `iad1`. `shared/` is local material and never deployed.

### How a request flows

1. An app sends an image, PDF or link to the API in `main/`.
2. The API records the analysis in Upstash Redis and queues a signed job in QStash.
3. The coordinator (`main/api/coordinator`) reads the list and queues the wines.
4. The worker (`worker/api/chunk-worker`) looks them up. QStash flow control, retries and handing off when time runs out keep the work bounded.
5. Results are saved and served by the API in `main/`.

Both projects check QStash's signature before accepting a job. Worker failures come back through signed calls to `api/worker-failure`.

**Always set `CHUNK_WORKER_BASE_URL`.** `main/api/chunk-worker` can process jobs too, so leaving it out silently moves the work into the main project, with different isolation and capacity.

### Limits

- `main/api/coordinator.ts` and `worker/api/chunk-worker.ts` may run for 300 s, and everything else for 60 s. The worker sets `"fluid": true` because Vercel's Hobby plan allows 300 s only with Fluid compute.
- With Fluid, several invocations can share one instance and one Chromium. They take turns through `VivinoBrowser`.
- A worker starts new wines for up to 170 s by default (`SERVERLESS_WORKER_TIME_BUDGET_MS`), then hands off. One wine's lookup stops starting searches 60 s after its first result (`VIVINO_LOOKUP_BUDGET_MS`), or after 7 searches (`VIVINO_LOOKUP_MAX_SEARCHES`), again by default.
- Each `vercel.json` sets `npm install`, `npm run vercel-build` and the output folder (`dist` for main, `.` for the worker). The coordinator's bundle includes the Tesseract files.
- The `wine-rec` deployment also exposes worker-compatible routes. The worker's exposes only `chunk-worker` and `worker-failure`.

## Environment

Never retrieve, print, commit or copy environment values into this repo. The Vercel CLI can list names and scopes. Change them only with approval.

### Main application: `wine-rec`

- **Queue and state:** `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `QSTASH_URL`, `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY`
- **Reaching the worker:** `CHUNK_WORKER_BASE_URL`, `CHUNK_WORKER_VERCEL_AUTOMATION_BYPASS_SECRET`
- **Uploads:** `BLOB_READ_WRITE_TOKEN`. For private uploads only: `BLOB_UPLOAD_ACCESS` and `BLOB_PRIVATE_READ_WRITE_TOKEN` ([Private uploads](#private-uploads))
- **OCR and browser:** `OCR_PROVIDER`, `OCR_SPACE_API_KEY`, `CHROMIUM_PACK_URL`
- **Lookups:** `WINE_PROFILE_PROVIDER_ORDER`, `ENABLE_VIVINO_DIRECT`, `VIVINO_DIRECT_DELAY_MS`, `VIVINO_DIRECT_MAX_RETRIES`, `VIVINO_DIRECT_BACKOFF_MS`, `VIVINO_DIRECT_FETCH_TASTES`
- **Capacity:** `ANALYSIS_CANDIDATE_CONCURRENCY`, `SERVERLESS_WORKER_MAX_PARALLEL`, `SERVERLESS_WORKER_INITIAL_JITTER_MAX_SECONDS`
- **Upstash keepalive (optional, Production only, not set):** `CRON_SECRET`. When set, Vercel sends it with the weekly cron and the route requires it. See the README, "Keeping the Upstash database active".

`VERCEL_URL` comes from Vercel. The code uses it as the coordinator's address, and as the worker's only when `CHUNK_WORKER_BASE_URL` is missing. The worker address and its bypass secret must belong to the same environment.

### Dedicated worker: `wine-rec-chunk-worker`

The same **queue and state**, **uploads**, **OCR and browser** and **lookups** variables, plus:

- **Time budget:** `SERVERLESS_WORKER_TIME_BUDGET_MS`
- **After Vivino refuses access (optional):** `VIVINO_BLOCK_RETRY_DELAY_SECONDS` (default 300), `VIVINO_BLOCK_RETRY_LIMIT` (default 2). A smoke-test Preview doesn't hand off

Several capacity settings exist only in Production. Keep it that way, and don't assume a Preview has them.

## Linking the CLI

Link each project folder separately, and only to the existing project of the same name:

```bash
cd main && vercel link           # wine-rec
cd ../worker && vercel link      # wine-rec-chunk-worker
```

Check the project name and folder before accepting. Linking only creates the ignored `.vercel/project.json`; it doesn't deploy or change anything. Never copy another clone's `.vercel` folder or credentials, and never run `vercel` from the repository root (the folder that holds `main/` and `worker/`), where it could create a third project.

## Build and check

Run these before deploying:

```bash
bash scripts/check.sh            # tests and type checks, after npm ci in main/ and worker/
cd main && npm run vercel-build
cd ../worker && npm run vercel-build
```

For a change that affects deployment, also test the whole flow outside Production:

1. Confirm the addresses of the main Preview and its worker Preview, and that `CHUNK_WORKER_BASE_URL` points at that worker.
2. Submit an analysis with a representative test image that isn't private.
3. Check that it reaches the coordinator, queues the wines, gets the worker's results and returns an answer.
4. If it stalls or fails, read both projects' logs.
5. Judge Vivino matching separately. A rule-based estimate shows the fallback works, not that Vivino does.

`shared/scripts/benchmark-preview-analysis.sh` can send a test analysis to an address you give it. It doesn't check the routing in step 1.

## Preview tests on the shared Upstash

A Preview uses Production's Redis credential, memory, command and bandwidth allowance and QStash account. Setting `WINE_REC_NAMESPACE=preview:<label>` on both projects, with `WINE_REC_PREVIEW_ROLE=app` or `worker`, keeps its keys apart but isn't an access limit. **Never claim that a Preview test can't affect Production.** Code: `main/src/deployment-scope.ts`, `main/src/preview-publish-budget.ts`.

**Settings every Preview needs**

- The same fixed `WINE_REC_NAMESPACE` on both projects. A Preview refuses to start without it. Production must leave it unset, and refuses to start with it.
- `CHUNK_WORKER_BASE_URL` on the app must be the worker's immutable deployment address. The code rejects aliases and branch addresses.

**Two kinds of Preview**

- **Smoke test (the default):** one worker, no handoffs, retries or callbacks. Both projects need the same `WINE_REC_PREVIEW_PUBLISH_LIMIT` (1 to 6) and `WINE_REC_PREVIEW_EXPIRES_AT` (within 24 hours, written exactly like `2026-12-24T18:00:00.000Z`). Each analysis uses two of those publications, one for the coordinator and one for the worker. One with an uncertain result counts as spent. The limit and the time are fixed when first used: changing them later makes publishing fail and doesn't reset the count. A crash or a Redis outage can still leave a job to clean up by hand. It doesn't prove reliability.
- **Like Production:** set `WINE_REC_PREVIEW_PRODUCTION_PARITY=true` on both. This removes the publication limit and turns retries and handoffs back on, so your own usage checks are the only protection for Production's quota. Also give the Preview Production's capacity settings (`SERVERLESS_WORKER_MAX_PARALLEL`, `SERVERLESS_WORKER_INITIAL_JITTER_MAX_SECONDS`), and the worker `CHUNK_WORKER_VERCEL_AUTOMATION_BYPASS_SECRET` so its handoffs reach the protected Preview. Keys stay in the namespace.

**Before testing**

- Check each deployment's real project, environment and reviewed commit. An address alone doesn't prove it's a Preview.
- Get Russell's approval for each batch of tests. An allowance left over from an earlier batch doesn't carry over.
- Before each image, confirm that the app and worker deployments are the intended pair and that no earlier job or retry is pending.
- Use only approved test images that aren't private, one analysis at a time. Their Blob links are public.

**Protect Production's QStash quota.** Before each image:

1. Check the account's usage in the US region. Production's traffic counts in the same total.
2. Leave at least 990 of the 1,000 daily attempts for Production: stop if the account's total so far, plus the most the test could still use, is over 10.
3. Also stop if usage can't be reconciled, or if limits, cost or access have changed.

Check again after each image. Don't assume the count resets at midnight. An image that ran is used up, so don't retry it. Trust the usage counters, not the code, because the vendor could still deliver a message twice.

**Cleaning up**

- Record the exact job, message and Blob ids. Once the job has ended and the queue is quiet, delete only those. Never use SCAN, FLUSH, prefix listing or any queue-wide or Blob-wide cleanup, and don't touch older uploads.
- Never delete or reset `qstash-smoke-budget:v1`, not even during cleanup or a rollback.
- Redis keys expire after 24 hours, but Blob objects don't. If a cleanup fails, sort it out rather than covering it with another upload.
- Don't change the namespace, addresses, code or credentials until queued work has finished. Changing them isn't a safe rollback.

Offline proofs, on a temporary local Valkey (`VALKEY_SERVER_BIN` required): `main/scripts/test-redis-namespace.py`, `main/scripts/test-preview-budget.py`.

## Private uploads

New uploads can go to private Vercel Blob storage. Deploying the code doesn't turn this on.

- `BLOB_UPLOAD_ACCESS=private` makes the coordinator upload privately and queue only `uploads/<job-id>`. The worker checks that the path matches its job and rejects mixed references.
- Leaving it unset, or `public`, keeps today's public links. Any other value fails, and a private upload or read never falls back to public.
- Private uploads use their own credential, `BLOB_PRIVATE_READ_WRITE_TOKEN`, which must belong to a **private store**. Leave `BLOB_READ_WRITE_TOKEN` on the public store, for public uploads and rollback. Changing the setting doesn't convert the existing public store.
- Older jobs with public links or embedded images still work. A private job is always read privately, whatever the current setting.
- The worker reads the wines from Redis, not the image, so don't give it the private store's credential unless a verified code path needs it. Keep the source the same in both folders.
- Turning this on is no reason to reveal Blob links, fetch or move older images, replace the shared public credential or remove the public store.

### Trying it on a Preview

First get approval for the exact commit, the paired Preview projects, a new private Preview store, settings limited to that branch, the test images, and deleting only the new test objects. Check the free plan's limits at that time, and don't accept a paid upgrade.

1. Leave Production alone. Use a separate private store and a separate Preview Redis database that only this pair shares.
2. Limit the private token (`BLOB_PRIVATE_READ_WRITE_TOKEN`) and `BLOB_UPLOAD_ACCESS=private` to that main Preview branch. Don't connect the store to all environments. Keep the public credential and Production's settings.
3. If the worker's Preview is cancelled by the Ignored Build Step, use its **Redeploy** dialog and untick **Use project's Ignore Build Step** for that one build. Don't change the setting itself. Check that the target is Preview and the commit is right before submitting anything. Don't redeploy the old Production worker, and don't assume an API override of `projectSettings` is temporary.
4. Once the worker Preview is ready, set `CHUNK_WORKER_BASE_URL`, the protection bypass, signed QStash callbacks and the pair's own Preview Redis. Use `ENABLE_VIVINO_DIRECT=false`, `WINE_PROFILE_PROVIDER_ORDER=rule-based` and `OCR_PROVIDER=tesseract-js`.
5. Submit only the approved images. Check private upload and read, no public read of the raw image, the coordinator-to-worker path, cancellation, the displayed result and older queued jobs. A rule-based result tests the pipeline, not Vivino.
6. Check where objects were stored and what the queue referenced. If cleanup was approved, delete only the recorded test objects once jobs and retries are finished. No wildcard deletes.

### Rolling back

A queued private job needs the credential and the exact main deployment that created it. Keep that deployment, credential, store and signing setup until all its jobs and retries are finished, and don't switch the credential to another store meanwhile.

**Two things that look like a rollback but aren't:** going back to code from before private uploads, and only setting `BLOB_UPLOAD_ACCESS=public`. Public uploads fail if `BLOB_READ_WRITE_TOKEN` points at a private store. Going back needs a public store's credential and Russell's approval of the privacy change, with the private-capable deployment kept for unfinished jobs. Prefer a known build that supports private uploads. Setting an invalid `OCR_PROVIDER` isn't a way to pause the app.

### Nothing deletes uploads automatically

Private storage doesn't add an expiry. Uploaded images stay until someone deletes them, and Vercel's deployment retention doesn't touch them. After some failed or uncertain jobs the image is kept on purpose, for a person to check (`createUploadAnalysis` in `main/src/api-handlers.ts`). Deleting older uploads or adding a schedule needs a separate decision.
