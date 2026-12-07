# Porting an existing dashboard (from Vercel or anywhere else)

The usual case: a dashboard already runs on Vercel and now has to run on our Kubernetes cluster.
It moves into **two** repositories created from the DAI templates, `<slug>-backend` and
`<slug>-frontend`. This file is identical in both.

> **The rule:** port the code to this stack; never bring the old stack along. The Express +
> Sequelize backend and React + Vite frontend are the mandatory IT boilerplate. Do not keep
> Next.js, do not copy an old `Dockerfile`, `vercel.json` or `.env`, and do not commit the old
> project's git history. The Dockerfiles and pipelines here already work; the old app's code is
> what changes.

A prompt that works, in the new repositories: *"Port the dashboard in `C:\path\to\old-app` into
this repository, following PORTING.md."* Claude Code then follows the steps below.

## 1. Inventory first, code second

Before writing anything, read the old app and write down (in the reply, for a human to confirm):

- every page and route, and every API route or server action
- every environment variable, and which ones are secrets
- every data source and external service, with its hostname (each one needs a firewall rule on
  the cluster: say so)
- everything Vercel-specific, using the table below, with its replacement
- how users sign in today (NextAuth / Auth.js / MSAL / none), and the callback URL registered
  with IT

Stop there and ask for confirmation. Anything in the "Ask first" column needs the DAI Platform
Team, so raise it before porting, not after.

## 2. What maps to what

| In the old app | In these templates | Ask first? |
|---|---|---|
| Next.js pages / `app/**/page.tsx` | Frontend: `src/pages/<page>/index.jsx` + a `<Route>` in `App.jsx` | |
| Server components that fetch data | Backend endpoint + a TanStack Query hook in the frontend (`src/hooks/api/`) | |
| `app/api/**/route.ts`, `pages/api/*` | Backend: router → controller → service (`CONVENTIONS.md`) | |
| Server Actions | `POST` endpoints in the backend; the frontend calls them with `api` | |
| `middleware.ts` auth checks | Nothing to write: the backend's sign-in middleware already guards every route | |
| NextAuth / Auth.js / MSAL with Microsoft Entra | Already built in: `SIGN_IN=sso` (README, "Sign-in"). Delete the old login code. The callback URL changes to `<AUTH_URL>/<slug>/api/auth/callback`: request it from IT | IT, for the new redirect URIs |
| Username-and-password login | Not allowed. Microsoft SSO (`SIGN_IN=sso`) instead | |
| `NEXT_PUBLIC_*` variables | Backend environment variables, served to the frontend through an endpoint. Never `VITE_*` | |
| `process.env.*` in server code | Backend `.env.example` (secrets marked `__SECRET__replace_me`) | |
| `unstable_cache`, `revalidate`, ISR, `fetch` cache options | `#helpers/Cache` with `CACHE_TTL_SECONDS` | |
| Prisma / Drizzle / raw `pg` | Sequelize models + migrations (`db/migrations/`), `DATABASE_HOST` set | Platform Team, for the database |
| Vercel Postgres / Neon / Supabase | Our Postgres (`DATABASE_HOST`). The data itself has to be moved too | Platform Team |
| Vercel Blob, S3-like uploads | Object storage from the Platform Team. Never the container's disk | Platform Team |
| Vercel KV / Upstash Redis | `#helpers/Cache` for caching; anything else, ask | Platform Team |
| Vercel Cron (`crons` in `vercel.json`) | Not part of these templates. Keep the job's logic as a backend endpoint or script; the schedule becomes a Kubernetes CronJob or an Airflow DAG in the infra repo. Never an in-process scheduler (it runs once per replica) | Platform Team |
| Edge runtime / edge functions | Ordinary Node.js in the backend | |
| `next/image` | `<img>` with sized assets in `public/assets/` | |
| `vercel.json` rewrites, redirects, headers | `nginx/default.conf.template` in the frontend | Platform Team reviews |
| Vercel Analytics / Speed Insights | Remove. Usage tracking is OpenPanel: the `apply-event-tracking` skill (frontend) | |
| Charts, tables, filters, UI components | Rebuild with the template's Chakra UI components (`FRONTEND_STANDARDS.md`); chart libraries need approval like any new dependency | |
| `.env.local` with real values | Your local `.env` only. Never committed; real values go to the Platform Team through the secure channel | |

## 3. Port in this order

1. **Backend first.** One endpoint per data need of the screens, aggregated in SQL, cached with
   a TTL. Each gets a controller test. `npm test` and `npm run lint` pass.
2. **Frontend next.** Pages call those endpoints through hooks; every string goes into both
   `locales/en` and `locales/id`. `npm run lint`, `npm run test:run`, `npm run build` pass.
3. **Run both locally** (README, "Run locally") and compare screen by screen against the Vercel
   version: same numbers for the same filters.
4. **Run it the way production runs it:** `verify.sh` in both repositories.

## 4. Going live

1. Raise the Deployment Request for both repositories (backend README). Include the new SSO
   redirect URIs, every external service the inventory found, and any "Ask first" item.
2. Deploy to staging (push to `staging`) and compare it with Vercel again, with real users.
3. Production: merge `staging` into `main` and press play on `deploy-production` in both repos.
4. **Then retire Vercel:** point users to the new URL, disable the Vercel project, and ask IT
   to remove the old Vercel redirect URIs from the app registration. Until then both run, so
   nobody loses access during the move.

## What not to do

- Do not run Next.js in the frontend container "to save time": the image, pipeline and nginx
  setup assume a Vite build, and the stack is mandatory.
- Do not keep the old login next to the new one, and do not add a "skip login locally" switch.
- Do not port a feature that silently depends on Vercel (cron, blob, KV) without its
  replacement agreed: it will build, deploy, and then quietly not run.
