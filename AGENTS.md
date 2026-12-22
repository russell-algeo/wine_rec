# Wine Rec

Read [README.md](README.md) first, and [DEPLOYMENT.md](DEPLOYMENT.md) before any deploy or hosted-service work.

## Build and test

- Install: `npm ci` in both `main/` and `worker/` (Node 24).
- All checks: `bash scripts/check.sh`. No secrets or `.env` needed. CI runs the same script on every push to `master`, and main's Vercel build runs the tests before deploying.
- Run locally without hosted services, from `main/`: `npm run dev:isolated`, and `npm run dev:isolated:web` in a second terminal.

## Architecture

- `main/`: web client (`web/`), public API and coordinator (`api/`, `src/`). Vercel project `wine-rec`.
- `worker/`: chunk worker that enriches wines from the queue. Vercel project `wine-rec-chunk-worker`.
- `ios/`: SwiftUI app that calls the main API.
- `shared/`: local-only fixtures, uploads and helper scripts; never deployed.
- An upload goes to the main API, which keeps state in Redis and queues signed jobs through QStash to the coordinator and the worker.

## Conventions

- TypeScript throughout. `main/` and `worker/` each have their own copy of `packages/` and of much of `src/`; when you change logic that exists in both, change both.

## Deployment and approvals

This is Russell Algeo's personal project. He is its only user; it has no other users or customers. Agents working for Russell may commit, merge and push to this repo's deploy branch (`master`), and let it deploy, without asking him first each time. After each push, tell Russell what was pushed so he is aware; no approval is needed. Still ask him first before changing or deleting Production data, force-pushing or rewriting history, or anything that costs money.
