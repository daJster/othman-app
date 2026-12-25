# AGENTS.md

## Contributor & Git policy

Read `CONTRIBUTING.md` before starting work. It defines assignment records,
one-branch/one-worktree isolation, shared-file ownership, commit/push/merge/
deploy permissions, PR evidence fields, cleanup rules, and the scope boundaries
(demo meetings/progress, local photos, deferred Stage 9). The full P9.3 rewrite
of this file remains deferred.

## Request layer

Every HTTP command lives in one registry, `src/api/endpoints.ts`, with its cache
key, fetching strategy and invalidation rule. Screens read it through
`useApiQuery` / `useApiMutation`; client-local transport state is Zustand, server
state is TanStack Query. See [`docs/api.md`](docs/api.md) before adding a request
or a `staleTime`.

## Feature control

Every route and write capability has a dotted feature key in
`src/features/flags/registry.ts` (`meetings`, `meetings.create`,
`quran.records`, `admin.members.edit`). A superadmin can move any of them to
`read-only`, `maintenance` or `off` from `/admin/features`; the mock server
stores the document and refuses writes in a restricted area. Inheritance is the
dotted key itself, most restrictive wins. See
[`docs/features.md`](docs/features.md) before adding a screen — a new page needs
a registry path and two locale keys, nothing else.

## Swipe

Two primitives: `SwipePager` (a list whose neighbours are mounted, so the strip
follows the finger 1:1) and `Swipeable` (one component with left/right **or**
top/bottom actions and per-side motion states). Physical direction, never
language-derived. See [`docs/gestures.md`](docs/gestures.md).

## Dev environment (authoritative)

Parts of this file still describe a retired Vite/web-only layout. The app is
**Expo SDK 58 + Expo Router**, with the web target as a static export. Real
commands and the emulator loop are in
[`docs/dev-environment.md`](docs/dev-environment.md):

- `npm start` - one Metro on **:8081** serving web and the native dev client,
  wired to the mock backend (run `npm run mock` if it is not up)
- `npm run dev` — the mock backend on **:9000** + Metro together
- `npm run mock` — the mock backend alone (`server/README.md`)
- `npm run test:server` — backend integration tests (Node's own runner)
- `npm run phone` — `adb reverse` + launch the dev client on the emulator
- `npm run phone:shot` / `phone:logs` — screenshot and logcat for verification
- `npm run verify` — typecheck, core purity, i18n audit, lint, format, Jest

Jest **is** configured (`npm test`); the "no test framework" note below is stale.

## Commands

| Command                | Description                                         |
| ---------------------- | --------------------------------------------------- |
| `npm run dev`          | Mock backend on **:9000** + Metro on **:8081**      |
| `npm run mock`         | Mock backend only (`server/README.md`)              |
| `npm run test:server`  | Mock backend integration tests (Node runner)        |
| `npm run build`        | Vite build (outputs to `dist/`)                     |
| `npm run deploy`       | Firebase hosting deploy (`dist/` → `kuttab-othman`) |
| `npm run lint`         | ESLint                                              |
| `npm run format`       | Prettier format                                     |
| `npm run format:check` | Check formatting                                    |

**No test framework is configured.**

## Build & Deploy

- Firebase hosting serves `dist/` (Vite output)
- Entry point: `index.html` (Vite entry, root level) — no other `index.html` exists
- `root/index.html` hardcodes `lang="ar" dir="rtl" class="dark"` — these are overridden at runtime by i18n but the defaults matter for first paint
- Build artifact `dist/` is gitignored

## Tech Stack

- **React 19** + **Vite 8** + **TypeScript** (strict mode, `verbatimModuleSyntax`)
- **Tailwind v4** (via `@tailwindcss/vite`, no `tailwind.config.js` needed — minimal `src/tailwind.config.js` exists but only has `darkMode: 'class'`)
- **shadcn/ui** style components in `src/components/ui/` — uses Radix primitives + CVA variants
- **React Router v7** — routes defined as `route` objects, code-split via `lazy`
- **Firebase** (Auth, Firestore, Functions, Analytics) — env vars `VITE_FIREBASE_*` in `.env`
- **i18next** + `react-i18next` — Arabic/English, RTL auto-switches on `languageChanged`

## TypeScript

- Use `import type { ... }` for type-only imports
- No `enum` or `namespace` — use `erasableSyntaxOnly` alternatives
- `@/*` alias points to `src/`

## Prettier

- `tabWidth: 4`, `singleQuote: true`, `semi: true`, `printWidth: 80`
- Includes `prettier-plugin-tailwind-css` — format will sort Tailwind classes

## Routing

- `src/router/routes.tsx` defines all routes
- Route modules export `{ path, element }` objects
- Auth-protected routes wrapped in auth guard in router config
- Two layout wrappers: `MainLayout` (nav + footer) and `MinimalLayout` (clean/print)

## Authentication

- `AuthProvider` in `src/providers/` wraps the app in `App.tsx`
- Uses `onAuthStateChanged` + `fetchAccountData()` (Firestore profile merge)
- Context exposes `{ account, loading, error }`

## i18n & RTL

- `src/i18n/i18n.ts` initializes i18next and sets `document.dir` on `languageChanged`
- `ar` → RTL, `en` → LTR
- Translation files: `src/i18n/locales/{ar,en}/common.json`

## Firebase

- Exports: `auth`, `db`, `analytics`, `functions`, `googleAuthProvider`, `facebookAuthProvider`
- `.env` is gitignored — needs `VITE_FIREBASE_*` vars to work

## Project Structure

```
src/
├── components/ui/    # shadcn-style Radix + CVA components
├── firebase/         # Firebase init + auth/db/meetings helpers
├── hooks/            # Shared React hooks
├── i18n/             # i18next setup + locale files
├── layouts/          # MainLayout, MinimalLayout
├── lib/              # utils.ts (cn(), etc.)
├── pages/            # Route pages with route.tsx exports
├── providers/        # AuthProvider, ThemeProvider, etc.
├── router/           # routes.tsx + guards
└── types/            # Shared TypeScript types
```

## Key Gotchas

- **Root `index.html`** is the Vite entry — modifying it changes the dev/build experience
- **Dark mode**: default class applied in HTML, toggled via `ThemeProvider`
- **PWA**: served from `public/js/` (manifest + service worker in `public/js/`)
- **`src/pages/` route files** export `{ path, element }` — NOT default exports

## Agent skills

### Issue tracker

Issues and specs live as markdown files under `.scratch/<feature>/` in this repo. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage roles, used unchanged. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
