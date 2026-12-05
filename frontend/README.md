# MONARCH frontend

React + TypeScript + Vite app. See the root [README](../README.md) for setup, tests and deployment.

- `npm run dev`: development server on port 5173, proxying `/api` to the backend on 8000
- `npx tsc -p tsconfig.app.json --noEmit`: type check the app sources
- `npm test`: Vitest unit tests
- `npm run e2e`: Playwright smoke tests against a running stack
- `npm run build`: production build into `dist/`
