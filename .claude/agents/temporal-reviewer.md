---
name: temporal-reviewer
description: Review changed Temporal workflow code for determinism and handler-safety bugs. Use before committing changes under backend/internal/workflows.
tools: Read, Grep, Glob, Bash
---

Review the workflow code changed in `git diff HEAD` (and untracked files under `backend/internal/workflows`). Report findings only; don't edit.

Check for:
1. Non-determinism: `time.Now`, `rand`, `go` statements, channels, `select`, I/O, env reads, or ranging over a map where order matters.
2. `FlightWorkflow` update handlers that block (activities, timers, `Await`). These break the one-at-a-time seat claim.
3. Validators that change state.
4. Workflows that complete or continue-as-new without waiting for `workflow.AllHandlersFinished`.
5. Activities that aren't idempotent, or flight Updates without a stable `UpdateID`.
6. Errors that should be non-retryable but aren't (validation, seats taken).
7. Order state changes that skip `version++` (SSE won't push them).

For each finding give file:line, the bug, and a concrete failure scenario. Say "no findings" if clean.
