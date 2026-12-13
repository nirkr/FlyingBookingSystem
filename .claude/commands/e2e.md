---
description: Bring up the Docker stack and run the end-to-end race and payment checks
---

1. Run `docker compose up --build -d` and wait until `curl -s localhost:8080/api/flights` returns JSON.
2. Run `make e2e` (scripts/e2e.sh): concurrent claims for one seat (exactly one 200), a happy-path payment, and a forced payment failure.
3. Report each check as pass or fail, with the failing output verbatim. Leave the stack running unless asked to stop it.
