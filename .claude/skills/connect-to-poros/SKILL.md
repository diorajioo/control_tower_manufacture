---
name: connect-to-poros
description: >-
  Put a web dashboard behind Poros, the DAI dashboard hub that signs people in and
  decides who may open each dashboard. The dashboard drops its own login, serves
  everything under /<slug>/, and verifies Poros's signed X-Platform-Token on every
  request. Any stack: Express or other Node backends, FastAPI, Streamlit, Next.js,
  Vite/React frontends, one container or a frontend plus a backend container.
  Includes a zero-dependency local stand-in for the Poros gateway and a check that
  proves the token verification works, plus the Content-Security-Policy and the
  security checklist every dashboard passes before production behind Poros. Use
  whenever a dashboard is built for, moved behind, made ready for production behind
  or debugged behind Poros — "connect to Poros", "pasang ke poros", "sambungkan
  dashboard ke poros", "pindahkan dashboard ini ke poros", "hapus SSO, pakai poros",
  "kenapa dashboard 401 di poros", "CSP violation di poros", "dashboard siap
  production di poros?", "run this locally without Poros".
  Not for building Poros itself, and not for dashboards that keep their own
  Microsoft SSO.
---

# Connect a dashboard to Poros

Poros is the only sign-in for DAI dashboards and the gateway in front of them. A
dashboard behind Poros has **no login of its own**. Every request reaches it through
the Poros gateway with a short-lived signed token; the dashboard verifies that token
and reads who the user is from it.

Answer in the language the user asked in, unless the user's own instructions say otherwise.

The people you do this for are often data analysts, not engineers: plain words, one step at
a time. The same flow for them to read is `docs/connect-to-poros.md` in the repository (it
comes with the DAI templates; its master copy is `docs/connect-to-poros.md` in
`paragon-is/dai/infra`). Point them to it, and keep what you tell them consistent with it.

| File | Role |
|---|---|
| `references/stacks.md` | Copy-ready code per stack: backend verification, frontend settings, nginx for two containers |
| `poros-dev.mjs` | Local stand-in for the gateway (`node poros-dev.mjs …`), and `--check`, which proves the verification works. Node ≥ 18, no dependencies. **Dev only, never deploy it** |

## How it works

```
browser ─> Poros gateway ──(same path, + X-Platform-Token)──> dashboard Service
               │  checks the session cookie and whether this person may open this dashboard
               └─ signs a 5-minute RS256 token for this dashboard only (aud = slug)
```

- The browser never sees the token. The gateway adds a fresh one to every request.
- The dashboard's slug is its base path: `https://<poros-host>/<slug>/…` reaches the
  dashboard as `/<slug>/…`. The gateway does **not** strip it.
- Poros decides **who may enter**. What they may do inside (Viewer, Editor, the
  dashboard's own Admin…) stays in the dashboard's own users table ("entry only"). Ignore
  the token's `role` claim.
- **Moving behind Poros changes the sign-in, nothing else.** The dashboard keeps its roles,
  its role checks and its own pages for managing them. Someone who was an Admin in the
  dashboard before the move opens it through Poros and is still its Admin (step 3).

## The contract

Poros reuses Atrium's gateway, so this is Atrium's contract. If `poros-backend` documents
different values, its docs win; update this table, then the code.

| What | Value |
|---|---|
| Token header | `X-Platform-Token`, RS256 JWT. The gateway overwrites any value the client sent |
| Claims to use | `sub` (Entra object id, stable key), `email` (lower-case), `name` (display only) |
| Claims to verify | signature via JWKS, `alg` = `RS256` only, `iss`, `aud` = slug, `exp` (30 s leeway) |
| Settings (env, server side only) | `PLATFORM_JWKS_URL`, `PLATFORM_ISSUER`, `PLATFORM_AUDIENCE` (= slug). Not secret, but **never** behind `VITE_` or `NEXT_PUBLIC_` |
| Headers to ignore | `X-Forwarded-User`, `X-Forwarded-Email`, `Remote-User`, `X-Platform-User`: always blank. Never read identity from any header except the verified token |
| Missing or invalid token | `401` JSON. Never a redirect |
| Poros's keys unreachable | `503` JSON, not 401 (a 401 makes the frontend reload in a loop) |
| Cookies | Scoped to `/<slug>/`: the gateway rewrites every `Set-Cookie` Path under `/<slug>/` (`Path=/` becomes `/<slug>/`), drops cookies from the answer to `/<slug>` without the slash, and hides `Clear-Site-Data`. Set `Path=/<slug>/` yourself; never use a `__Host-` cookie or the names `poros_session` / `poros_tx` |
| Sign out | top-level form `POST /auth/logout` |
| Poros pill (switcher + idle warning) | `<script src="/_portal/bar.js" defer></script>` on every page. **Required**: without it an active user is signed out after 60 idle minutes with no warning. It sits bottom right and owns Alt+K. A CSP of the dashboard's own must allow `script-src 'self'`, `connect-src 'self'` and `form-action 'self'`; it needs no `'unsafe-inline'` |
| Health | `GET /healthz` at the container root, no token, no database. Register `/<slug>/api/healthz` (or the Streamlit path) as the health path in Poros |
| Content-Security-Policy | **Required before production.** Every page the dashboard serves sends the enforcing policy in `references/stacks.md` ("Content-Security-Policy"): scripts only from the dashboard's own files, no inline script, no `eval`, data sent only back to the same origin. The gateway also adds a `Content-Security-Policy-Report-Only` header to every dashboard answer; both report to Poros (`/api/csp-report`) |

## Why the security rules are strict

Every dashboard is served on the Poros origin (`<poros-host>/<slug>/`). A script that runs in a
dashboard page can therefore call Poros's own API **as the person viewing it**, and read the
other dashboards that person can open. If that person is an Admin, the script can act as an
Admin. Poros accepts this (it keeps the `<poros-host>/<slug>` address) on four conditions, decided
by the platform owner on 2026-11-13 (`poros-backend/docs/spec/SPEC-gateway.md`, "Deploy
prerequisites"):

1. **Every release is security-tested before production**, not only the first one.
2. **No script from another origin at run time**: no CDN `<script>`, no third-party tag or
   widget, no analytics snippet from outside (OpenPanel is self-hosted on its own path: follow
   apply-event-tracking). Every library comes from npm/pip through a **committed lockfile**, and
   the dependency audit in CI (`npm audit` / `pip-audit`) has no High or Critical finding.
3. **Only teams that pass that testing build dashboards.** No vendor dashboard without review.
4. **The enforcing Content-Security-Policy is in place**, and the Poros logs show no violation
   for the dashboard (see "Before production").

## Steps

1. **Read the repo first.** Find the stack, the backend entry point, where the current
   login lives (MSAL, NextAuth/Auth.js, `st.login()`, Passport, Keycloak), how the app
   identifies users, and whether it is one container or two. Ask for the slug if
   `CLAUDE.md` does not say it. The slug is lower-case letters, digits and hyphens, and is
   fixed once the dashboard is live.
2. **Backend:** verify the token on every request, from `references/stacks.md` for the
   stack. Return 401 / 503 as in the contract. Leave `/healthz` and
   `/<slug>/api/healthz` open, and nothing else.
3. **Users, roles unchanged:** keep the app's own users/roles table and every role check
   as they are; only where the identity comes from changes. Add `GET /<slug>/api/me`
   returning `{ sub, email, name }` plus the role from that table. Find the person in
   this order:
   - by `sub` (Poros's `sub` is the Entra `oid`, the same in every app);
   - not found: by `email`, case-insensitive, **only** among rows whose stored id is
     empty or is not an `oid` (an `oid` is a GUID, shaped like
     `3f2b8c1e-5d4a-4b6f-9e21-7c0d1a2b3c4d`). Found: store `sub` in that row, once. Their role stays;
   - not found: create a row with the default role (e.g. Viewer). Poros already decided
     who may enter.

   Never re-link a row that already holds an `oid` by email: a reused mailbox (a new
   `john.smith@`) must not inherit a leaver's role. If other tables point at the old id
   (author, owner columns), re-key them in the same transaction. A role list kept by
   email (e.g. an `ADMIN_EMAILS` setting) keeps working unchanged. First find out which
   id the old login stored, and tell the user: `profile.oid`, `idTokenClaims.oid` and
   MSAL's `account.localAccountId` are the `oid`; NextAuth's default Azure AD provider
   (`profile.sub`) and MSAL's `idTokenClaims.sub` are a per-app id that never matches.
4. **Base path:** serve every page, asset and API route under `/<slug>/`. No
   root-absolute URLs (`/api/x` reaches Poros, not this app).
5. **Frontend:** remove any auth header and token storage, reload the page on 401, add
   the Poros bar, make Sign out a form POST to `/auth/logout`, and prefix every
   `localStorage` key with `<slug>.` (all dashboards share one origin).
6. **Content-Security-Policy:** send the enforcing policy from `references/stacks.md` on every
   page (nginx, Express, FastAPI or Next.js). Replace every CDN `<script>` with the npm package,
   move inline `<script>` blocks into files, and switch a library that needs `eval` to its strict
   build (Plotly: `plotly.js-strict-dist`). Never add `'unsafe-inline'` or `'unsafe-eval'` to
   `script-src` to make a warning go away.
7. **Remove the old login** (see below), and every `AZURE_*` / `AUTH_*` setting from
   code and `.env.example`.
8. **Settings:** add the three `PLATFORM_*` variables to `.env.example` with local values
   (see "Run it locally"). Update `CLAUDE.md` "Project specifics": `Sign-in: behind
   Poros`, `Slug: <slug>`.
9. **Prove it:** run the app with the local settings, then run `--check` (below). All
   cases must pass. Then run the repo's own tests. Open every page through the stand-in with
   the browser's developer tools open: the Console must show no `Content-Security-Policy`
   violation.
10. **Walk the user through Poros**, one screen at a time. Give each step, then wait until
    they say it is done (or what they see instead) before the next. Use Poros's own labels,
    in bold, and give every value ready to paste. If they have no **New** button in
    **Explore**, they are not a Maintainer yet: stop, a Poros Admin gives that role.

    First ask which Poros. They are separate, each with its own dashboards and access, so a
    dashboard is added and given access in each:

    | | Poros | Deployed from |
    |---|---|---|
    | Staging | `https://poros-staging.paradev.io` | branch `staging` |
    | Production | `https://poros.pti-cosmetics.com` | `staging` merged into `main`, manual pipeline |

    Production only once it works on staging and "Before production" holds.
    1. Open that Poros › **Explore** (sidebar).
    2. Open the collection the dashboard belongs in (also listed in the sidebar). None fits:
       **New** › **Collection**, a name, **Create collection**; suggest a second owner so the
       collection is never stuck.
    3. In the collection: **New** › **Dashboard**. **New** › **Dashboard** greyed out means
       they do not own that collection: another collection, or ask its owners.
    4. Fill in **Name**, **Description** (needed before Live), **Path** `<slug>`, **Service in
       the cluster** and **Health path** (values below). **Save**. It is a Draft: only its
       editors see it. Not ported yet (still on Vercel or elsewhere): **Temporary link**
       with its current address instead; it goes Live with only a description, access works
       the same, and **Open dashboard** takes the people let in there. Clear it once the
       Poros version is deployed (the Poros checks must pass then).
    5. **Access** (the dashboard's access card › **Open Access**): **Import CSV** for the
       current users, **Add people**, **Add to an access group**, or **Everyone signed in**
       for dashboards with nothing sensitive. People can be added before their first
       sign-in. Do not do this yourself; never pick who gets access for them.
    6. Not online yet: before merging, the DAI Platform team puts the Poros settings in
       that environment's ConfigMap (developers cannot change ConfigMaps; for a new
       dashboard they go in its Deployment Request): `SIGN_IN=poros` where the app has it,
       `PLATFORM_ISSUER=<that Poros's origin>`,
       `PLATFORM_JWKS_URL=<that Poros's origin>/.well-known/jwks.json`,
       `PLATFORM_AUDIENCE=<slug>`. Give them the exact names this app reads. Then they merge
       (staging: to `staging`; production: `staging` into `main`, then run the production
       pipeline). Already online with its own login: stop after step 5 and plan the
       switch-over with them ("Moving an existing dashboard").
    7. Once deployed: **Edit dashboard** › **Check again**; both Poros checks (**Service
       reachable**, **Health check**) must be green. Poros has no boxes to tick for the
       integration: you proved it with `poros-dev.mjs --check`, so say what you proved
       (base path, token, Poros bar, default role, tracking).
    8. **Visibility** › **Live** › **Save**. If **Live** is greyed out, Poros lists what is
       missing (the Poros checks or a description). Then remind them of "Before
       production".

    The values. Developers usually have no cluster access, so work them out from this
    repository and print them exactly:
    - **Service in the cluster** `<Service>.<namespace>.svc.cluster.local:<port>`, from
      `.gitlab-ci.yml`: `NAME_SERVICE_SVC` in the `deploy-staging` job,
      `NAMESPACE_SERVICE_STAGING` and `PORT_SVC` (monorepo-style CI: the component's staging
      Service name, `namespace_staging` and `port_svc`). With a frontend and a backend, the
      frontend's Service. Production Poros: the production Service name (no `-staging`) and
      `NAMESPACE_SERVICE_PRODUCTION`. Example:
      `control-tower-manufacture-staging-svc.ct-manufaktur.svc.cluster.local:3000`.
    - **Health path**: a path on that Service that answers 200 without a token. `/healthz`
      when the container answers it at its root (the templates' nginx, an API with the
      contract route, Next.js with a rewrite of `/healthz`); otherwise the path that does
      (`/<slug>/healthz` for Next.js with a base path, `/<slug>/_stcore/health` for
      Streamlit). Test it locally before you say it.

    If Poros refuses the address ("Poros may not contact this address"), the namespace is
    not on Poros's allow-list: the DAI Platform team adds it (in a shared namespace such as
    `dai`, `<service>.<namespace>`), so a new namespace's Deployment Request asks for it,
    together with a NetworkPolicy that lets namespace `poros` in. Also tell them the old OAuth
    redirect URIs to send to IT for removal. Behind Poros there is **no OAuth callback path**
    to register.

## Before production

A dashboard goes to production behind Poros only when all of these hold. Tell the user which
ones are still open; do not tick them yourself.

- [ ] Security testing passed for **this** release (the team's pentest or review process).
- [ ] No script, stylesheet or font is loaded from another origin at run time (search the
  build output and `index.html` for `http://` and `https://` in `src=` / `href=`).
- [ ] Lockfile committed; the CI dependency audit has no High or Critical finding.
- [ ] Roles carried over: on staging, someone who had a role before the move (an Admin of
  the dashboard, say) opened it through Poros and still has that role, without being
  added again.
- [ ] The enforcing `Content-Security-Policy` header is on every page (check one page's
  response headers in the browser's Network tab).
- [ ] On staging, after using every page for a while, Poros's backend logs show no line for
  this dashboard. The lines look like
  `CSP violation {"mode":"report","dashboard":"<slug>","directive":"script-src-elem","blocked":"https://cdn.example.net",...}`.
  The DAI Platform team (or anyone with log access to the `poros` namespace) can search for
  `"dashboard":"<slug>"`. `mode: enforce` is a violation your own policy blocked: the page is
  probably broken there. `mode: report` is one the gateway's Report-Only policy saw.

## Moving an existing dashboard

Delete, don't disable: login and callback routes, MSAL / NextAuth / Auth.js / Passport /
Keycloak setup, `st.login()` and `.streamlit/secrets.toml` auth entries, refresh-token
endpoints, tokens in `localStorage`, "if not logged in, redirect" guards, and the Axios
interceptor that adds `Authorization`. List the OAuth redirect URIs that were registered
so IT can remove them after the cut-over.

Before the cut-over, the dashboard's current users must be given access in Poros
(the owners do it on Poros's Access page, or with its CSV import). Remind the user;
do not do it yourself. Their roles do not move: they stay in the dashboard's table and
carry over through step 3. Nothing about roles goes into Poros.

**The switch-over order.** The deployed Poros version accepts only requests that come
through Poros, so while the dashboard's own Ingress still exists, everyone reaching it that
way gets 401. So:
1. Draft in Poros and access given first (step 10, 1–5), while the old login still works.
   Do not merge yet.
2. A time agreed with the DAI Platform team, outside working hours.
3. In one go: the Platform team puts the Poros settings in the ConfigMap (step 10.6) ›
   merge and deploy › **Check again** and **Live** in Poros › the Platform team deletes the
   dashboard's own Ingress on the Poros host (the reconcile job never deletes it by itself).

Staging and production each get their own switch-over, at their own agreed time. Once it is
done, the old `AZURE_*` / `AUTH_*` settings can be removed from the ConfigMap and Secret.

With **apply-event-tracking**: identify the user from `/<slug>/api/me` with `id = sub`.
Do not fire `user_logged_in` (sign-in happens in Poros, not here). On Sign out,
`await trackUserLoggedOut()`, then submit the logout form.

## Rules that are easy to break

- **Verify in the backend, on every request.** That is where the data is. A frontend
  check is UX only. Without a NetworkPolicy, any pod can call the backend directly with
  any headers, so the signature is the only thing that cannot be forged.
- **Never add a bypass** ("if `APP_ENV=local`, skip the check", a hard-coded dev user,
  `verify: false`). It ships to production eventually. Use `poros-dev.mjs` locally.
- **Never cache the token or the user across requests** (except Streamlit, which
  verifies once per session; see stacks.md). A stored token expires after 5 minutes.
- **No state change on `GET`.** The gateway's CSRF guard only covers
  POST/PUT/PATCH/DELETE.
- **No CORS.** Everything is same-origin. Remove `cors()` or `CORSMiddleware`.
- **Cookies live under `/<slug>/`.** Every dashboard shares the Poros origin, so the gateway moves
  each cookie the dashboard sets under its own path; a cookie meant for `/` (or for another
  dashboard) will not come back. Redirect `/<slug>` to `/<slug>/`: cookies set on that one answer
  are dropped. `Clear-Site-Data` never reaches the browser.
- **No script from another origin, no inline script, no `eval`.** A script running in a
  dashboard page acts as the person viewing it, in Poros too ("Why the security rules are
  strict"). The Content-Security-Policy enforces it; never loosen the policy to silence it.
- **No Ingress of the dashboard's own on the Poros host.** It would bypass sign-in.
- **No iframes.** Poros links with top-level navigation. The pill does nothing inside a frame.

## Run it locally

`poros-dev.mjs` stands in for the gateway: it strips identity headers, adds a fresh
signed token to every request (WebSockets included, so Streamlit and Vite HMR work), and
serves its public key.

```bash
# 1. the app, with these settings in .env
PLATFORM_JWKS_URL=http://localhost:8090/.well-known/jwks.json
PLATFORM_ISSUER=http://localhost:8090
PLATFORM_AUDIENCE=<slug>

# 2. the stand-in, in front of the app (app on 8080 here)
node .claude/skills/connect-to-poros/poros-dev.mjs --target http://localhost:8080 --aud <slug>
# open http://localhost:8090/<slug>/
```

```powershell
# 2. the same in PowerShell
node .claude\skills\connect-to-poros\poros-dev.mjs --target http://localhost:8080 --aud <slug>
```

Options: `--port 8090`, `--email`, `--name` (who you are signed in as). When the app runs
in Docker, set `PLATFORM_JWKS_URL=http://host.docker.internal:8090/.well-known/jwks.json`
and keep `PLATFORM_ISSUER=http://localhost:8090`. The Poros bar does not load locally;
that is expected.

## Prove it: `--check`

```bash
node .claude/skills/connect-to-poros/poros-dev.mjs --target http://localhost:8080 --aud <slug> --check /<slug>/api/me
```

With the app running and pointed at the stand-in's settings, this calls the app
directly and expects: health path 200 without a token; `/<slug>/api/me` 401 without a
token, 2xx with a valid one, and 401 for a token for another dashboard, an expired one,
a wrong issuer, an unknown key and `alg: none`. Exit code 0 only when every case passes.
Use `--health <path>` when the health path is not `/healthz`. It runs as well in CI as
it does on a laptop.
