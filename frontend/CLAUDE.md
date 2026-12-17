# frontend/CLAUDE.md

React 19 + Vite + TypeScript. No state library; hooks only.

- All HTTP calls go through `src/api.ts`. Types in `src/types.ts` mirror `backend/internal/booking/types.go`.
- Live data comes from SSE (`EventSource`) via `src/useEventStream.ts`. Never poll.
- The countdown is computed locally from `expiresAt`; the server never sends "seconds left".
- Show the server's error message on failure (seats taken, hold expired, invalid code).
- `npm run dev` proxies `/api` to `localhost:8081`.
- Flow: `App.tsx` owns the step; each step is one component in `src/components`, built from `ui.tsx` primitives (`Card`, `Field`, `StepFooter`).
- The Lab (`src/lab`, `#lab`) runs scenarios against the live API. It uses `http()` from `api.ts`, which returns the status instead of throwing.
- User actions go through `useAction().run`; one-off loads through `useAsync`. Formatting lives in `src/format.ts`.
