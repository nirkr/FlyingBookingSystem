---
description: Bring up the Docker stack and run the api and e2e test layers
---

1. Run `docker compose up --build -d` and wait until `curl -s localhost:8080/api/flights` returns JSON.
2. Run `make api` (e2e/api.sh: one booking, one cancel, SSE), then `make e2e` (Playwright S-01…S-08, one per spec requirement, headless).
3. Report each check as pass or fail, with the failing output verbatim. Leave the stack running unless asked to stop it.
