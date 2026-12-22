# Wine Rec

## Pointers

- See README.md for setup, architecture, and usage.
- See DEPLOYMENT.md before any deploy or hosted-service work.
- See the vault note 10 Projects/Wine Rec.md for designs and decisions.

## Rules

- `main/` and `worker/` each have their own copy of `packages/` and of much of `src/`; when you change logic that exists in both, change both.

## Deployment and approvals

This is Russell Algeo's personal project. He is its only user; it has no other users or customers. Agents working for Russell may commit, merge and push to this repo's deploy branch (`master`), and let it deploy, without asking him first each time. After each push, tell Russell what was pushed so he is aware; no approval is needed. Still ask him first before changing or deleting Production data, force-pushing or rewriting history, or anything that costs money.
