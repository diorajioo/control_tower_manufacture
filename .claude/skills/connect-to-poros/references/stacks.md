# Code per stack

Every backend snippet does the same thing: verify signature (JWKS, cached, refetched on an
unknown `kid` so a Poros key rotation needs no restart), `alg` RS256 only, `iss`, `aud`,
`exp` with 30 s leeway; 401 for a bad token, 503 when Poros's keys cannot be fetched;
`/healthz` and `/<slug>/api/healthz` open. Pin the library versions like every other
dependency.

## Node: Express (`jose` ≥ 5)

```js
// src/poros.js
import { createRemoteJWKSet, jwtVerify } from "jose";

const JWKS = createRemoteJWKSet(new URL(process.env.PLATFORM_JWKS_URL));
const SLUG = process.env.PLATFORM_AUDIENCE;
const OPEN = new Set(["/healthz", `/${SLUG}/api/healthz`]); // container probe + Poros health check

export async function porosAuth(req, res, next) {
  if (OPEN.has(req.path)) return next();
  try {
    const { payload } = await jwtVerify(req.get("x-platform-token") ?? "", JWKS, {
      algorithms: ["RS256"],
      issuer: process.env.PLATFORM_ISSUER,
      audience: SLUG,
      clockTolerance: 30,
      requiredClaims: ["sub", "email"],
    });
    req.user = { sub: payload.sub, email: payload.email, name: payload.name };
    next();
  } catch (e) {
    // jose's own errors carry an ERR_J… code; a failed key fetch does not (or is ERR_JWKS_TIMEOUT).
    const outage = !String(e?.code).startsWith("ERR_J") || e.code === "ERR_JWKS_TIMEOUT";
    res.status(outage ? 503 : 401).json({ error: outage ? "identity provider unreachable" : "unauthenticated" });
  }
}
```

```js
// src/app.js
import express from "express";
import { porosAuth } from "./poros.js";

const SLUG = process.env.PLATFORM_AUDIENCE;
const app = express();
app.use(porosAuth); // before every route, static files included
app.get(["/healthz", `/${SLUG}/api/healthz`], (_req, res) => res.json({ status: "ok" }));
app.get(`/${SLUG}/api/me`, async (req, res) => {
  // const row = await User.findOrCreateBySub(req.user); // your own table decides the role
  res.json({ ...req.user /*, role: row.role */ });
});
app.use(`/${SLUG}/api`, (_req, res) => res.status(404).json({ error: "not found" })); // a mistyped API path must not get index.html

// One container: Express also serves the built frontend. Leave STATIC_DIR unset when nginx does.
if (process.env.STATIC_DIR) {
  app.use(`/${SLUG}`, express.static(process.env.STATIC_DIR, { index: false }));
  app.get(`/${SLUG}/{*splat}`, (_req, res) => res.sendFile("index.html", { root: process.env.STATIC_DIR })); // Express 5 syntax; Express 4: `/${SLUG}/*`
}
app.listen(Number(process.env.PORT), "0.0.0.0");
```

Sequelize: give the users table a unique `sub` column. On each request, find by `sub`;
if none, find by `email` among rows whose `sub` is null or not an `oid` (not a GUID) and
set `sub` once, keeping the role; else create with the default role (SKILL.md, step 3).

Other Node servers (Fastify, Hono, Nest): the same `jwtVerify` call in an `onRequest`
hook or guard.

## Python: FastAPI (`pyjwt[crypto]` ≥ 2.8)

```python
import os
import jwt
from fastapi import Depends, FastAPI, Header, HTTPException

JWKS = jwt.PyJWKClient(os.environ["PLATFORM_JWKS_URL"], cache_jwk_set=True, lifespan=300)
SLUG = os.environ["PLATFORM_AUDIENCE"]


def poros_user(x_platform_token: str = Header(default="")) -> dict:
    # Sync def: FastAPI runs it in a thread, so the (cached) key fetch never blocks the loop.
    if not x_platform_token:
        raise HTTPException(401, "unauthenticated")
    try:
        key = JWKS.get_signing_key_from_jwt(x_platform_token).key
        return jwt.decode(
            x_platform_token, key, algorithms=["RS256"], audience=SLUG,
            issuer=os.environ["PLATFORM_ISSUER"], leeway=30,
            options={"require": ["exp", "iat", "iss", "aud", "sub", "email"]},
        )
    except jwt.PyJWKClientConnectionError:
        raise HTTPException(503, "identity provider unreachable")
    except jwt.PyJWTError:
        raise HTTPException(401, "unauthenticated")


app = FastAPI()
api = FastAPI(dependencies=[Depends(poros_user)])  # every route under /<slug>/api needs a token


@app.get("/healthz")
@app.get(f"/{SLUG}/api/healthz")
def healthz():
    return {"status": "ok"}


@api.get("/me")
def me(user: dict = Depends(poros_user)):
    return {"sub": user["sub"], "email": user["email"], "name": user.get("name")}


app.mount(f"/{SLUG}/api", api)
```

If FastAPI sits behind its own nginx that strips the prefix, keep the prefix on the
health route Poros calls, or register the health path that reaches FastAPI.

## Python: Streamlit (≥ 1.37)

Streamlit runs on one WebSocket, and `st.context.headers` holds that handshake's headers.
Verify **once per session** and keep the claims (the token itself expires; the session
was checked by the gateway at the handshake).

```python
import os
import jwt
import streamlit as st

@st.cache_resource
def _jwks():
    return jwt.PyJWKClient(os.environ["PLATFORM_JWKS_URL"], cache_jwk_set=True, lifespan=300)

def poros_user() -> dict:
    if "poros_user" not in st.session_state:
        token = st.context.headers.get("X-Platform-Token", "")
        try:
            key = _jwks().get_signing_key_from_jwt(token).key
            st.session_state.poros_user = jwt.decode(
                token, key, algorithms=["RS256"], leeway=30,
                audience=os.environ["PLATFORM_AUDIENCE"], issuer=os.environ["PLATFORM_ISSUER"],
            )
        except jwt.PyJWTError:
            st.error("Your Poros session could not be verified. Reload the page.")
            st.stop()
    return st.session_state.poros_user
```

- `server.baseUrlPath=<slug>` (env `STREAMLIT_SERVER_BASE_URL_PATH`).
- Health path in Poros: `/<slug>/_stcore/health`.
- Remove `st.login()` and its `[auth]` block in `.streamlit/secrets.toml`.
- Keep one replica: session state lives in pod memory.
- The Poros bar: Streamlit has no `index.html`; ask the DAI Platform team.

## Next.js

- `basePath: "/<slug>"` in `next.config`.
- Verify in every route handler and server component that reads data, with the Node
  `jwtVerify` call above on `(await headers()).get("x-platform-token")`. Middleware alone
  is not enough (it can be skipped by matcher mistakes).
- Remove NextAuth / Auth.js and its `/api/auth/*` routes.
- The Poros bar goes in the root layout: `<Script src="/_portal/bar.js" strategy="afterInteractive" />`.

## Frontend: Vite + React (+ Axios, TanStack Query, Zustand)

```js
// vite.config.js: base from the server-side env, NOT a VITE_ variable
export default defineConfig({
  base: `/${process.env.PLATFORM_AUDIENCE}/`,
  server: { proxy: { [`/${process.env.PLATFORM_AUDIENCE}/api`]: "http://localhost:3000" } }, // your backend port
});
```

Run the Vite dev server behind `poros-dev.mjs` (`--target http://localhost:5173`) and open
the app through the stand-in, so API calls carry a token.

```jsx
// Router
<BrowserRouter basename={import.meta.env.BASE_URL}>
```

```js
// api.js: no Authorization header; the gateway adds the token
const api = axios.create({ baseURL: `${import.meta.env.BASE_URL}api` });
api.interceptors.response.use(undefined, (err) => {
  if (err.response?.status === 401) window.location.reload(); // back through Poros: sign-in, then here again
  return Promise.reject(err);
});

// TanStack Query: never retry a 401 (the reload handles it)
new QueryClient({ defaultOptions: { queries: {
  retry: (n, err) => err?.response?.status !== 401 && n < 3,
} } });

// Zustand persist: every dashboard shares this origin's localStorage
persist(store, { name: `${import.meta.env.BASE_URL.replaceAll("/", "")}.filters` });
```

```html
<!-- index.html -->
<script src="/_portal/bar.js" defer></script>
```

```js
// Sign out from your own menu (a fetch would not navigate)
async function signOut() {
  // await trackUserLoggedOut(); // with apply-event-tracking
  const f = Object.assign(document.createElement("form"), { method: "post", action: "/auth/logout" });
  document.body.append(f);
  f.submit();
}
```

Never put user data or tokens in `localStorage`: any dashboard on the origin can read it.

## Two containers: nginx frontend + backend

Poros knows one Service address per dashboard: here, the nginx one. nginx serves the
build and forwards the API **with the path unchanged**, so the backend code is the same
as in the one-container setup. nginx passes `X-Platform-Token` through by default.

```nginx
# /etc/nginx/templates/default.conf.template (the official image fills ${...} from env)
server {
  listen ${PORT};
  root /usr/share/nginx/html;              # the build is copied to /usr/share/nginx/html/${SLUG}/

  location = /healthz { return 200 "ok\n"; }
  location /${SLUG}/api/ { proxy_pass ${BACKEND_URL}; }   # no path after the port: keeps /${SLUG}/api/...
  location /${SLUG}/ { try_files $uri /${SLUG}/index.html; }
}
```

- `BACKEND_URL` (for example `http://<backend-service>:3000`) comes from env, never
  hard-coded. Add `SLUG`, `PORT`, `BACKEND_URL` to `.env.example`.
- Only the backend verifies the token. nginx serving static files without a check is
  fine: the gateway already decided who gets in, and the pages hold no data.
- Health path in Poros: `/<slug>/api/healthz`. It goes through nginx to the backend, so it
  checks both.
- Each container keeps its own `/healthz` for its Kubernetes probes.

## Content-Security-Policy (required before production)

Send this header on **every page** the dashboard serves (HTML answers; on API answers it does no
harm). Why: every dashboard shares the Poros origin, so a foreign script in a dashboard page acts
as the viewer in Poros too (SKILL.md, "Why the security rules are strict").

```
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' <CSP_CONNECT_SRC>; worker-src 'self' blob:; frame-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; report-uri /api/csp-report
```

- `<CSP_CONNECT_SRC>`: from a `CSP_CONNECT_SRC` setting, empty unless the dashboard sends data to
  another origin. With apply-event-tracking it is the OpenPanel host
  (`https://openpanel.pti-cosmetics.com`). Never a hostname written in the code (CLAUDE.md rule 3).
- `style-src 'unsafe-inline'` stays: Chakra/Emotion and most chart libraries write inline styles,
  and styles cannot run code. `script-src` never gets `'unsafe-inline'` or `'unsafe-eval'`.
- `report-uri /api/csp-report` is Poros's endpoint (same origin). Behind `poros-dev.mjs` it answers
  404; that is expected. Read violations in the browser Console locally, in Poros's logs on staging.
- The Poros pill needs nothing more: it is a `'self'` script that calls `'self'`.

**nginx** (the frontend container of two, or the frontend template): at **server** level, next to
the other `add_header` lines. An `add_header` inside a `location` drops every server-level one for
that location, so do not add any there.

```nginx
add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ${CSP_CONNECT_SRC}; worker-src 'self' blob:; frame-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; report-uri /api/csp-report" always;
```

In the Dockerfile: `ENV CSP_CONNECT_SRC=""` and add `CSP_CONNECT_SRC` to `NGINX_ENVSUBST_FILTER`,
so an unset value renders empty instead of a literal `${CSP_CONNECT_SRC}`. Add it to
`.env.example` and the ConfigMap.

**Express** (one container serving the build):

```js
const CSP = `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ${process.env.CSP_CONNECT_SRC ?? ""}; worker-src 'self' blob:; frame-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; report-uri /api/csp-report`;
app.use((_req, res, next) => { res.setHeader("Content-Security-Policy", CSP); next(); }); // before express.static
```

**FastAPI** (when it serves pages):

```python
CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
       "img-src 'self' data: blob:; font-src 'self' data:; "
       f"connect-src 'self' {os.environ.get('CSP_CONNECT_SRC', '')}; worker-src 'self' blob:; "
       "frame-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'self'; "
       "form-action 'self'; report-uri /api/csp-report")

@app.middleware("http")
async def csp(request, call_next):
    response = await call_next(request)
    response.headers["Content-Security-Policy"] = CSP
    return response
```

**Next.js**: it writes inline scripts, so `script-src 'self'` alone breaks it. Follow Next.js's own
"Content Security Policy" guide (a nonce made per request in middleware): `script-src 'self'
'nonce-<n>' 'strict-dynamic'`, the rest as above. Never `'unsafe-inline'` for scripts.

**Streamlit**: it cannot set response headers. The gateway's Report-Only policy still watches it;
for enforcement, ask the DAI Platform team. Meanwhile: no `st.components.v1.html` or custom
component that loads a script from a CDN.

**What breaks and how to fix it**

| Console says | Fix |
|---|---|
| `script-src` blocked `https://cdn…` | Install the library from npm and import it; delete the `<script>` tag |
| `script-src` blocked `inline` | Move the inline `<script>` into a file under `src/` (or the nonce, in Next.js) |
| `script-src` blocked `eval` | Use the library's strict build (Plotly: `plotly.js-strict-dist`); never add `'unsafe-eval'` |
| `connect-src` blocked `https://…` | A call to another origin: move it to the backend (the browser calls `/<slug>/api`), or, for OpenPanel only, set `CSP_CONNECT_SRC` |
| `font-src` / `style-src` blocked `fonts.googleapis.com` | Self-host the font (`@fontsource/<font>` from npm) |
| `img-src` blocked `https://…` | Serve the image from the dashboard, or through its backend |
