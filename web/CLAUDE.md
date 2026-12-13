# web/CLAUDE.md

React 19 + Vite + TypeScript. No state library; hooks only.

- All HTTP calls go through `src/api.ts`. Types in `src/types.ts` mirror `internal/booking/types.go`.
- Live data comes from SSE (`EventSource`) via `src/useEventStream.ts`. Never poll.
- The countdown is computed locally from `expiresAt`; the server never sends "seconds left".
- Show the server's error message on failure (seats taken, hold expired, invalid code).
- `npm run dev` proxies `/api` to `localhost:8081`.
