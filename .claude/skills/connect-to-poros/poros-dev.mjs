#!/usr/bin/env node
// Local stand-in for the Poros gateway. DEV ONLY: never deploy it, never point it at production.
// Node >= 18, no dependencies.
//
//   node poros-dev.mjs --target http://localhost:8080 --aud <slug> [--port 8090] [--email you@example.com] [--name "You"]
//       Proxy on --port: strips identity headers and adds a fresh signed X-Platform-Token to
//       every request (WebSockets included). Serves the public key at /.well-known/jwks.json.
//   ... --check /<slug>/api/me [--health /healthz]
//       Calls the app directly with good and bad tokens and exits 1 if any case fails.
//
// The app must use: PLATFORM_JWKS_URL=http://localhost:<port>/.well-known/jwks.json,
// PLATFORM_ISSUER=http://localhost:<port>, PLATFORM_AUDIENCE=<slug>.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

const { values: o } = parseArgs({
  options: {
    target: { type: "string" },
    aud: { type: "string" },
    port: { type: "string", default: "8090" },
    email: { type: "string", default: "dev.user@example.com" },
    name: { type: "string", default: "Dev User" },
    check: { type: "string" },
    health: { type: "string", default: "/healthz" },
  },
});
if (!o.target || !o.aud) {
  console.error("usage: node poros-dev.mjs --target http://localhost:8080 --aud <slug> [--port 8090] [--check /<slug>/api/me]");
  process.exit(2);
}
const target = new URL(o.target);
const ISSUER = `http://localhost:${o.port}`;

// ponytail: one dev key in the OS temp folder, so a running proxy and a --check run agree.
// It is not a secret (only local apps trust it); delete the file to get a new one.
const KEY_FILE = path.join(os.tmpdir(), "poros-dev-key.pem");
if (!fs.existsSync(KEY_FILE)) {
  const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  fs.writeFileSync(KEY_FILE, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
}
const KEY = crypto.createPrivateKey(fs.readFileSync(KEY_FILE));
const jwk = crypto.createPublicKey(KEY).export({ format: "jwk" });
const KID = crypto.createHash("sha256").update(jwk.n).digest("base64url").slice(0, 16);
const JWKS = JSON.stringify({ keys: [{ ...jwk, kid: KID, alg: "RS256", use: "sig" }] });

const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
function sign(claims = {}, { key = KEY, header = {} } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const h = { alg: "RS256", typ: "JWT", kid: KID, ...header };
  const p = { iss: ISSUER, aud: o.aud, sub: `dev:${o.email}`, email: o.email.toLowerCase(), name: o.name, role: "user", iat: now, exp: now + 300, ...claims };
  const data = `${b64(h)}.${b64(p)}`;
  return h.alg === "none" ? `${data}.` : `${data}.${crypto.sign("sha256", Buffer.from(data), key).toString("base64url")}`;
}

// Same as the real gateway: identity only ever comes from the signed token.
const STRIP = ["x-platform-token", "x-forwarded-user", "x-forwarded-email", "remote-user", "x-platform-user"];
function forwardHeaders(headers) {
  const out = { ...headers };
  for (const k of STRIP) delete out[k];
  out["x-platform-token"] = sign();
  return out;
}

const server = http.createServer((req, res) => {
  if (req.url === "/.well-known/jwks.json") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JWKS);
  }
  if (req.url === "/auth/logout") {
    res.writeHead(200, { "content-type": "text/plain" });
    return res.end("poros-dev: signed out. On the real Poros this ends the session; locally you are still signed in.\n");
  }
  const up = http.request(
    { host: target.hostname, port: target.port || 80, method: req.method, path: req.url, headers: forwardHeaders(req.headers) },
    (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); },
  );
  up.on("error", (e) => {
    if (res.headersSent) return res.destroy();
    res.writeHead(502, { "content-type": "text/plain" });
    res.end(`poros-dev: ${o.target} is not answering (${e.code})\n`);
  });
  req.pipe(up);
});

// WebSockets (Streamlit, Vite HMR): replay the handshake with a token, then pipe both ways.
server.on("upgrade", (req, sock, head) => {
  const up = net.connect(Number(target.port || 80), target.hostname, () => {
    const lines = Object.entries(forwardHeaders(req.headers)).map(([k, v]) => `${k}: ${v}`);
    up.write(`${req.method} ${req.url} HTTP/1.1\r\n${lines.join("\r\n")}\r\n\r\n`);
    up.write(head);
    sock.pipe(up).pipe(sock);
  });
  up.on("error", () => sock.destroy());
  sock.on("error", () => up.destroy());
});

async function check() {
  const status = async (p, token) => {
    const headers = token === undefined ? {} : { "x-platform-token": token };
    try {
      return (await fetch(new URL(p, target), { headers, redirect: "manual" })).status;
    } catch (e) {
      return `no answer (${e.cause?.code ?? e.message})`;
    }
  };
  const now = Math.floor(Date.now() / 1000);
  const { privateKey: stranger } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const ok = (s) => s >= 200 && s < 300;
  const is401 = (s) => s === 401;
  const cases = [
    [`health ${o.health} without a token -> 200`, o.health, undefined, (s) => s === 200],
    ["no token -> 401", o.check, undefined, is401],
    ["valid token -> 2xx", o.check, sign(), ok],
    ["token for another dashboard -> 401", o.check, sign({ aud: "another-dashboard" }), is401],
    ["expired token -> 401", o.check, sign({ iat: now - 900, exp: now - 600 }), is401],
    ["wrong issuer -> 401", o.check, sign({ iss: "https://not-poros.example" }), is401],
    ["signed with an unknown key -> 401", o.check, sign({}, { key: stranger }), is401],
    ["alg none -> 401", o.check, sign({}, { header: { alg: "none" } }), is401],
  ];
  let failed = 0;
  for (const [label, p, token, pass] of cases) {
    const s = await status(p, token);
    const good = typeof s === "number" && pass(s);
    if (!good) failed++;
    console.log(`${good ? "PASS" : "FAIL"}  ${label}  (got ${s})`);
  }
  console.log(failed ? `\n${failed} of ${cases.length} failed. See SKILL.md "The contract".` : `\nAll ${cases.length} passed.`);
  return failed;
}

// Loopback only: anyone who can reach the proxy is signed in as the dev user.
server.listen(Number(o.port), "127.0.0.1", async () => {
  if (!o.check) {
    console.log(`poros-dev: http://localhost:${o.port}/${o.aud}/ -> ${o.target}, signed in as ${o.email}`);
    return;
  }
  // exitCode, not process.exit(): exiting while fetch sockets close crashes libuv on Windows.
  process.exitCode = (await check()) ? 1 : 0;
  server.close();
});
