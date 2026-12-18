# Security — Control Tower Manufacturing

> Reusable across all Control Tower dashboards (Manufacturing, Supply Chain, Finance, etc.)
> Last updated: 2026-09-09

---

## 1. Threat Model

| Actor | Vector | Risk |
|-------|--------|------|
| Unauthenticated browser | Direct API call | Reads live KPI data |
| Authenticated user (wrong plant) | URL manipulation | Cross-plant data leakage |
| Prompt injection via chat | Crafted user message | AI runs unauthorized SQL |
| Compromised AI API key | Leaked GROQ_API_KEY | Unauthorized LLM usage, cost explosion |
| Snowflake credential leak | Leaked .env | Full warehouse read access |
| Log aggregation | Server logs | PII or sensitive values in plaintext |

---

## 2. Authentication & Authorization

### Rules

- **Every API route** must call `getServerSession(authOptions)` before touching data.
- Session check must be the **first** statement in the handler body.
- Return `401 Unauthorized` (not 403) — do not confirm resource existence to unauthenticated callers.

### Dashboard access list — **Implemented** (`lib/auth/access.ts`, since 2026-11-03)

- Settings → Admin → **Dashboard access**: *Everyone at Paracorp* (any account that signs in through the Entra app) or *Only people on the list*. Admins always have access.
- **Admins** = `ADMIN_EMAILS` (server config, not removable in the page) ∪ admins added in Settings. No admin anywhere → every signed-in account is admin (old behaviour). The person saving always stays admin, so the last admin cannot lock themselves out; another admin can remove them.
- Enforced in `lib/auth/auth.ts`: the `signIn` callback refuses accounts without access (→ `/login?error=AccessDenied`, which explains it), and the `jwt` callback checks again on every session read, so a removed person is signed out within 30 s (per-pod cache) instead of at the end of the 7-day session.
- Stored in the notification store (Vercel Blob or `NOTIF_STORE_DIR` file) under `access`. A failed read keeps the last state the pod loaded; a pod that never loaded it falls back to *Everyone* (the Entra tenant still applies).
- API: `GET / PUT /api/settings/access` (admins only). Every admin check is async — `await isServerAdmin(...)` (`lib/auth/serverAdmin.ts` → `isAdmin`).

### Plant-level isolation

- The `plant` filter from the query string must be sanitized before hitting Snowflake:
  ```ts
  function sanitizePlant(p?: string): string {
    if (!p || p === "All Plant") return "";
    return p.replace(/[^A-Za-z0-9 \-]/g, "").trim().slice(0, 64);
  }
  ```
- All Snowflake queries use **parameterized bindings** (`?` placeholders) — never string interpolation for user-supplied values. **Implemented** in `app/api/chat/route.ts` (40+ queries) and `lib/queries/` (plant filter via `plantWhere()` + `plantBinds()`, dates via `?::DATE`).

### Role mapping (future)

When Azure AD groups are configured, map group membership to plant access:
```ts
// Example — add to authOptions callbacks
session.allowedPlants = user.groups.includes("CT-PLANT-A") ? ["PLANT-A"] : [];
```

---

## 3. API Security

### Query parameter validation

Always validate date formats before passing to Snowflake:
```ts
function validateDate(d?: string): string | undefined {
  if (!d) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return undefined;
  const ts = Date.parse(d);
  if (isNaN(ts)) return undefined;
  const date = new Date(ts);
  if (date > new Date() || date.getFullYear() < 2020) return undefined;
  return d;
}
```

### Rate limiting — **Implemented** (`middleware.ts`)

- `/api/chat`: 30 req/menit per user (Groq + Snowflake cost protection)
- `/api/dashboard/summary`: 10 req/menit per user
- `/api/*` lainnya: 300 req/menit per user yang login (per IP kalau belum login; kecuali `/api/auth/*` — login SSO tidak pernah kena limit). Sejak 2026-12-18 dihitung per user: di belakang NAT kantor / ingress Poros banyak orang berbagi satu IP.
- `/api/debug/*` diblokir sepenuhnya di `NODE_ENV=production`

### Response headers — **Implemented** (`next.config.mjs`)

Active on all routes (`/:path*`):
- `Content-Security-Policy` — allowlist resource origins
- `X-Frame-Options: DENY` — anti-clickjacking
- `X-Content-Type-Options: nosniff`
- `Strict-Transport-Security` — max-age 1 tahun + preload
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy` — kamera/mikrofon/geolokasi diblokir
- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Resource-Policy: same-origin`

### Error disclosure — **Implemented**

API responses ke client hanya mengembalikan pesan generik. Detail error (pesan Snowflake, stack trace) hanya ditulis ke server log dengan prefix `[module]`.

### Session lifetime — **7 days** (`lib/auth/auth.ts`, since 2026-10-28)

The session cookie holds identity only (id, name, email) — no Microsoft tokens: they made the sign-in response headers too large for the Kong ingress (502 / AADSTS54005). With no refresh token there is no hourly re-check with Microsoft, so a session lasts 7 days **from sign-in, absolute** (`authAt` in the JWT, checked by `isSessionFresh()` in the jwt callback and in middleware — next-auth itself slides the cookie expiry on every visit); a disabled account keeps access for at most that long (user decision). Sessions without `authAt` (issued before 2026-10-28) are rejected → one re-login. The Teams sender's refresh token is captured server-side during a sign-in started from Settings → Teams → Connect, only when the marker cookie carries a valid HMAC for the same account (`lib/auth/senderMarker.ts`, 10 minutes), and stored encrypted in the notification store. Checks: `npx tsx scripts/checks/check-session.ts`.

### Teams message injection — **Implemented** (`lib/notifications/teamsCard.ts`, `lib/notifications/graphTeams.ts`)

Since 2026-10-06 the alert goes out as an Adaptive Card: all content (KPI name, message, facts, AI narrative) sits in JSON TextBlock fields, never in HTML. The HTML body only holds `<attachment id>` with a server-generated UUID. Facts and narrative come from the server-side KPI snapshot, not from client text. TextBlocks render a Markdown subset, so the alert `message` sent by the client can still carry a Markdown link; the risk is low because only signed-in users can send, and only to the configured recipients.

---

## 4. Snowflake Credentials

### Storage

| Environment | Where to store |
|-------------|---------------|
| Local dev   | `.env.local` (git-ignored) |
| Vercel      | Environment Variables (encrypted at rest) |
| Self-hosted | OS-level secrets manager (e.g. Azure Key Vault) |

### Principle of least privilege

The Snowflake service account should have:
- `SELECT` on `MIGRATION.CONTROL_TOWER.*`
- `SELECT` on `DATAMART.CONTROL_TOWER.PRODUCTION_OUTPUT_FG_SAP` and `PRODUCTION_OUTPUT_OLAH_SAP` (Output, Bulk Loss)
- No `INSERT`, `UPDATE`, `DELETE`, `DROP`, or `CREATE` privileges
- No access to other schemas/databases

### Rotation

Rotate `SNOWFLAKE_PASSWORD` (or private key) every 90 days. Key-pair sign-in (`SNOWFLAKE_PRIVATE_KEY`, `lib/warehouse/snowflake.ts`) is preferred; the `.p8` file never goes into the repo or a chat — only into `.env.local`, Vercel env and the Kubernetes Secret.
Document the rotation in the internal runbook — not in this file.

---

## 5. AI / LLM Security

### Prompt injection mitigation

The chat system prompt includes strict instructions, but also:
- The `get_kpi_data` tool only accepts whitelisted `kpi_type` values (enforced by enum in tool schema).
- `plant` values are sanitized before being embedded in SQL.
- All SQL in `executeGetKpiData` and `executeGetWeeklyTrend` uses **literal switch-case templates** — user input never reaches the SQL string directly.

### API key protection

- `GROQ_API_KEY` is server-only — never imported in client components.
- The chat route is server-side (`/app/api/chat/route.ts`) — the key is never exposed to the browser.
- If the key is compromised: rotate immediately via Groq console, update the env var, redeploy.

### Cost controls

- `max_tokens: 1500` cap on tool-calling rounds, `800` on final answer streaming.
- `MAX_TOOL_ROUNDS = 3` prevents infinite tool loops.
- Agent router selects cheaper models for simple questions — reduces daily token spend.

---

## 6. Data in Transit

- All traffic is HTTPS (enforced by Vercel / reverse proxy).
- Snowflake driver uses TLS 1.2+ by default.
- Teams webhook calls are HTTPS.

---

## 7. Data at Rest

- No PII is stored by this dashboard — all data is manufacturing KPIs (quantities, times, rates).
- Chat history is not stored: `FloatingChat` keeps the conversation in memory only; `localStorage` holds just the chosen model (`ct-chat-model`). The unused `lib/chat-history.ts` framework was removed 2026-12-07.
  - If switching to `ServerChatHistory`, apply the same Snowflake credential and auth rules to the history API route.
- The Next.js `unstable_cache` stores serialized JSON of KPI query results on the server for up to 1 hour.
  - The cache key includes plant + date range — no cross-user data bleeding.
  - Cache is in-memory per server instance (not shared across edge nodes without a Redis adapter).

---

- **Teams notification store** (`lib/notifications/store.ts`): recipient emails, schedules, sent log and the connected sender's Azure AD refresh token. Blob access is `private`; the refresh token is additionally encrypted with AES-256-GCM (key `NOTIF_STORE_KEY`, else derived from `NEXTAUTH_SECRET`). The token is never returned by any API — Settings only gets the sender's name, email and connected time. Disconnecting the sender deletes it.
- `/api/cron/notifications` has no session; it requires `Authorization: Bearer $CRON_SECRET` (constant-time compare) and returns 503 when the secret is unset.

---

## 8. Logging & Observability

- Do **not** log raw Snowflake rows or AI responses to stdout — log only counts and errors.
- `console.error` in API routes is acceptable for error diagnosis; strip before production if a log aggregator (Datadog, Loki) is configured.
- Never log: passwords, API keys, session tokens, or user chat content.

---

## 9. Secrets Checklist (per deployment)

- [ ] `SNOWFLAKE_ACCOUNT`, `SNOWFLAKE_USERNAME`, `SNOWFLAKE_PRIVATE_KEY` (+ `SNOWFLAKE_PRIVATE_KEY_PASSPHRASE` if encrypted) or `SNOWFLAKE_PASSWORD`, `SNOWFLAKE_DATABASE`, `SNOWFLAKE_WAREHOUSE`, `SNOWFLAKE_SCHEMA` set in env
- [ ] `NEXTAUTH_SECRET` set (32+ char random string)
- [ ] `NEXTAUTH_URL` set to the canonical deployment URL
- [ ] `GROQ_API_KEY` set, not exposed to client
- [ ] `TEAMS_WEBHOOK_URL` set if Teams alerts are enabled
- [ ] `CRON_SECRET` set (32+ char random) if scheduled Teams sends are on
- [ ] Blob store connected on Vercel (`BLOB_STORE_ID`, OIDC auth) — or `BLOB_READ_WRITE_TOKEN` outside Vercel, or `NOTIF_STORE_DIR` on a non-public volume (Kubernetes)
- [ ] `.env.local` is in `.gitignore`
- [ ] Snowflake service account has SELECT-only privileges
- [ ] HTTPS enforced at edge/proxy layer

---

## 10. Incident Response

1. **Suspected key leak** → rotate immediately, audit Groq/Snowflake usage logs
2. **Unauthorized data access** → check NextAuth session logs, review plant filter bypass
3. **Prompt injection in chat** → redeploy with tighter system prompt; add output validation
4. **Cache poisoning** → call `revalidateTag("kpi")` / `revalidateTag("trends")` via a protected admin route
