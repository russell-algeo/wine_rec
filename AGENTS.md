# Project Guidelines

Mirror of CLAUDE.md, for agents that read AGENTS.md (such as Codex). Keep both files, and change them together.

## Planning (superpowers skills: writing-plans, brainstorming, executing-plans)

- When using superpowers planning skills, do NOT write the resulting design docs or implementation plans to markdown files by default.
- Plans may be shared in the chat window for review.
- Only write plans to a `.md` file if:
  - The user explicitly asks for it, or
  - The task is complex enough that a persistent written plan is genuinely necessary for safe execution.
- Do NOT commit plans or design docs to git unless the user explicitly asks.

## Deployment and approvals
This is Russell Algeo's personal project. He is its only user; it has no other users or customers. Agents working for Russell may commit, merge and push to this repo's deploy branch, and let it deploy, without asking him first each time. After each push, tell Russell what was pushed so he is aware; no approval is needed. Still ask him first before changing or deleting Production data, force-pushing or rewriting history, or anything that costs money.

## Checks
Run every pass/fail check with `bash scripts/check.sh` (after `npm ci` in `main/` and `worker/`). CI runs the same script on every push to `master`, and main's Vercel build runs the tests before deploying.
