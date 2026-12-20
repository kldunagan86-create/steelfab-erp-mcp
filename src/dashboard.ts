// A login-protected web dashboard over the same data the MCP tools expose.
// Sign-in reuses the GitHub OAuth app and allowlist; the session is an HMAC-signed cookie.
import { AS_OF, COMPANY, jobs, purchaseOrders } from "./data.js";
import { inventoryRows, jobSummary, materialShortages, poSummary, shopLoad } from "./queries.js";
import type { Env } from "./auth.js";

const SESSION = "__Host-dash_session";
const STATE = "__Host-dash_state";
const SESSION_HOURS = 8;
export const DASH_STATE_PREFIX = "dash.";

const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
const b64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const cookie = (req: Request, name: string) =>
  (req.headers.get("Cookie") ?? "")
    .split(/;\s*/)
    .map((c) => [c.slice(0, c.indexOf("=")), c.slice(c.indexOf("=") + 1)])
    .find(([k]) => k === name)?.[1];

const setCookie = (name: string, value: string, maxAge: number) =>
  `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;

async function hmac(env: Env, data: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode("dashboard-session:" + env.GITHUB_CLIENT_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return b64url(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)));
}

async function sessionUser(req: Request, env: Env): Promise<string | null> {
  const raw = cookie(req, SESSION);
  if (!raw) return null;
  const [payload, sig] = raw.split(".");
  if (!payload || !sig || (await hmac(env, payload)) !== sig) return null;
  const [login, exp] = atob(payload.replace(/-/g, "+").replace(/_/g, "/")).split("|");
  return Number(exp) > Date.now() ? login : null;
}

const allowed = (env: Env, login: string) =>
  (env.ALLOWED_GITHUB_USERS ?? "").split(",").map((s) => s.trim().toLowerCase()).includes(login.toLowerCase());

/** Handles /dashboard routes, and the GitHub callback when its state belongs to the dashboard. */
export async function handleDashboard(request: Request, env: Env): Promise<Response | null> {
  const url = new URL(request.url);

  if (url.pathname === "/dashboard/logout") {
    return new Response(null, { status: 302, headers: { Location: "/", "Set-Cookie": setCookie(SESSION, "", 0) } });
  }

  if (url.pathname === "/dashboard/login") {
    const state = DASH_STATE_PREFIX + crypto.randomUUID();
    const verifier = crypto.randomUUID() + crypto.randomUUID();
    const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    const gh = new URL("https://github.com/login/oauth/authorize");
    gh.searchParams.set("client_id", env.GITHUB_CLIENT_ID);
    gh.searchParams.set("redirect_uri", `${url.origin}/callback`);
    gh.searchParams.set("scope", "read:user");
    gh.searchParams.set("state", state);
    gh.searchParams.set("code_challenge", challenge);
    gh.searchParams.set("code_challenge_method", "S256");
    gh.searchParams.set("allow_signup", "false");
    return new Response(null, {
      status: 302,
      headers: { Location: gh.toString(), "Set-Cookie": setCookie(STATE, `${state}~${verifier}`, 600) },
    });
  }

  if (url.pathname === "/callback" && url.searchParams.get("state")?.startsWith(DASH_STATE_PREFIX)) {
    const [state, verifier] = (cookie(request, STATE) ?? "").split("~");
    const code = url.searchParams.get("code");
    if (!state || state !== url.searchParams.get("state") || !code) return simplePage("Sign-in expired", "Please sign in again.", 400);
    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: `${url.origin}/callback`,
        code_verifier: verifier,
      }),
    });
    const token = (await tokenRes.json()) as { access_token?: string };
    if (!token.access_token) return simplePage("Sign-in failed", "GitHub didn't complete the sign-in.", 400);
    const userRes = await fetch("https://api.github.com/user", {
      headers: { Authorization: `Bearer ${token.access_token}`, "User-Agent": "steelfab-erp-mcp", Accept: "application/vnd.github+json" },
    });
    const user = (await userRes.json()) as { login?: string };
    if (!user.login || !allowed(env, user.login)) {
      return simplePage("Not authorized", `The GitHub account ${esc(user.login ?? "")} isn't on this server's access list.`, 403);
    }
    const payload = b64url(new TextEncoder().encode(`${user.login}|${Date.now() + SESSION_HOURS * 3600_000}`));
    const headers = new Headers({ Location: "/dashboard" });
    headers.append("Set-Cookie", setCookie(SESSION, `${payload}.${await hmac(env, payload)}`, SESSION_HOURS * 3600));
    headers.append("Set-Cookie", setCookie(STATE, "", 0));
    return new Response(null, { status: 302, headers });
  }

  if (url.pathname === "/dashboard" || url.pathname === "/dashboard/") {
    const login = await sessionUser(request, env);
    if (!login) return new Response(null, { status: 302, headers: { Location: "/dashboard/login" } });
    return new Response(renderDashboard(login), {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Frame-Options": "DENY",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      },
    });
  }
  return null;
}

function simplePage(title: string, message: string, status: number) {
  return new Response(
    `<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<body style="font:16px/1.5 system-ui,sans-serif;max-width:560px;margin:3rem auto;padding:0 1rem"><h1>${esc(title)}</h1><p>${message}</p><p><a href="/dashboard/login">Try again</a></p></body>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

const statusBadge = (kind: "good" | "warning" | "serious" | "critical" | "neutral", label: string) => {
  const icon = { good: "✓", warning: "!", serious: "!", critical: "✕", neutral: "•" }[kind];
  return `<span class="badge ${kind}"><span aria-hidden="true">${icon}</span> ${esc(label)}</span>`;
};

const jobStatusKind = (s: string) =>
  s === "Shipped" || s === "Closed" ? "good" : s === "On Hold" ? "warning" : s === "Quoted" ? "neutral" : "neutral";

const poStatusKind = (s: string) =>
  s === "Late" ? "critical" : s === "Partially Received" ? "warning" : s === "Received" || s === "Closed" ? "good" : "neutral";

function renderDashboard(login: string) {
  const jobRows = jobs.map(jobSummary);
  const active = jobRows.filter((j) => ["Released", "In Progress", "On Hold"].includes(j.status));
  const load = shopLoad();
  const maxLoad = Math.max(...load.map((l) => l.remainingHours), 1);
  const inv = inventoryRows();
  const pos = purchaseOrders.map(poSummary);
  const openPos = pos.filter((p) => p.status !== "Received" && p.status !== "Closed");
  const { shortages } = materialShortages();
  const latePos = pos.filter((p) => p.status === "Late");

  const kpis = [
    ["Active jobs", String(active.length), `${active.reduce((s, j) => s + j.tonnage, 0).toFixed(1)} tons`],
    ["Backlog value", money(active.reduce((s, j) => s + j.contractValue, 0)), "released, in progress, on hold"],
    ["Open PO value", money(openPos.reduce((s, p) => s + p.openValue, 0)), `${openPos.length} open POs, ${latePos.length} late`],
    ["Parts short", String(shortages.length), `${shortages.filter((s) => s.latePOs.length).length} waiting on a late PO`],
  ];

  const loadRows = load
    .map((l) => {
      const pct = (l.remainingHours / maxLoad) * 100;
      const tip = `${l.workCenter}: ${l.remainingHours} h remaining (` +
        Object.entries(l.jobs).map(([j, h]) => `${j} ${h} h`).join(", ") + ")";
      return `<div class="hbar" title="${esc(tip)}"><span class="hlabel">${esc(l.workCenter)}</span>
<span class="track"><span class="fill" style="width:${pct.toFixed(1)}%"></span></span><span class="hval">${l.remainingHours} h</span></div>`;
    })
    .join("");

  const jobTable = jobRows
    .map(
      (j) => `<tr><td><strong>${esc(j.jobId)}</strong></td><td>${esc(j.project)}<div class="sub">${esc(j.customer)}</div></td>
<td>${statusBadge(jobStatusKind(j.status) as any, j.status)}</td><td class="num">${j.tonnage}</td><td class="num">${money(j.contractValue)}</td>
<td>${esc(j.dueDate)}</td><td><div class="progress" title="${j.percentComplete}% complete, ${j.actualHours} of ${j.estimatedHours} est. hours"><span style="width:${j.percentComplete}%"></span></div><span class="pct">${j.percentComplete}%</span></td></tr>`,
    )
    .join("");

  const shortTable = shortages
    .map(
      (s) => `<tr><td><strong>${esc(s.partNumber)}</strong><div class="sub">${esc(s.description)}</div></td>
<td class="num">${s.remainingToIssue}</td><td class="num">${s.onHand}</td><td class="num">${s.shortBeforePOs}</td><td class="num">${s.onOrder}</td>
<td>${s.latePOs.length ? statusBadge("critical", "Late: " + s.latePOs.join(", ")) : s.shortAfterPOs ? statusBadge("serious", "Not covered") : statusBadge("good", "Covered by PO")}</td>
<td>${esc(s.neededBy.join(", "))}</td></tr>`,
    )
    .join("");

  const invTable = inv
    .map(
      (i) => `<tr${i.belowReorder ? ' class="flag"' : ""}><td><strong>${esc(i.partNumber)}</strong><div class="sub">${esc(i.description)}</div></td>
<td>${esc(i.grade)}</td><td class="num">${i.onHand}</td><td class="num">${i.allocated}</td><td class="num">${i.available}</td><td class="num">${i.onOrder}</td>
<td class="num">${i.reorderPoint}</td><td>${i.belowReorder ? statusBadge("warning", "Reorder") : statusBadge("good", "OK")}</td><td>${esc(i.location)}</td></tr>`,
    )
    .join("");

  const poTable = pos
    .map(
      (p) => `<tr><td><strong>${esc(p.poNumber)}</strong></td><td>${esc(p.vendor)}</td><td>${esc(p.promiseDate)}</td>
<td>${statusBadge(poStatusKind(p.status) as any, p.status)}</td><td class="num">${money(p.totalValue)}</td><td class="num">${money(p.openValue)}</td><td>${esc(p.buyer)}</td></tr>`,
    )
    .join("");

  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Dashboard · Steel Fab ERP demo</title><meta name="robots" content="noindex">
<style>
.viz-root{color-scheme:light;--surface-0:#f6f6f4;--surface-1:#ffffff;--border:#e3e3e0;--text-primary:#191919;--text-secondary:#666666;--series-1:#257de0;--track:#efefef;
--good:#0aac23;--warning:#fbb315;--serious:#f18a59;--critical:#dc3c3d}
@media (prefers-color-scheme:dark){.viz-root{color-scheme:dark;--surface-0:#111111;--surface-1:#191919;--border:#2e2e2e;--text-primary:#efefef;--text-secondary:#9c9c9c;--series-1:#338ced;--track:#383838}}
*{box-sizing:border-box}body{margin:0}
.viz-root{font:15px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;background:var(--surface-0);color:var(--text-primary);min-height:100vh;padding:20px}
.wrap{max-width:1180px;margin:0 auto}
header{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:16px}
h1{font-size:22px;margin:0}h2{font-size:16px;margin:0 0 12px}.muted,.sub{color:var(--text-secondary)}.sub{font-size:12.5px}
a{color:var(--series-1)}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-bottom:16px}.kpis .card{margin-bottom:0}
@media (max-width:520px){.viz-root{padding:12px}.kpis{grid-template-columns:1fr 1fr}.kpi .value{font-size:22px}}
td:first-child strong{white-space:nowrap}
.card{background:var(--surface-1);border:1px solid var(--border);border-radius:10px;padding:16px;margin-bottom:16px;overflow-x:auto}
.kpi{margin:0}.kpi .label{color:var(--text-secondary);font-size:13px}.kpi .value{font-size:28px;font-weight:650;margin:2px 0}.kpi .note{color:var(--text-secondary);font-size:12.5px}
.grid2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:16px}@media (max-width:860px){.grid2{grid-template-columns:1fr}}
.hbar{display:grid;grid-template-columns:120px 1fr 56px;align-items:center;gap:10px;padding:5px 0}
.hbar:hover .fill{filter:brightness(1.12)}.hlabel{font-size:13px;color:var(--text-secondary)}.hval{font-size:13px;text-align:right;font-variant-numeric:tabular-nums}
.track{height:14px;background:transparent;display:block}.fill{display:block;height:14px;background:var(--series-1);border-radius:0 4px 4px 0}
table{border-collapse:collapse;width:100%;min-width:640px}th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--border);vertical-align:top}
th{font-size:12px;font-weight:600;color:var(--text-secondary);text-transform:uppercase;letter-spacing:.03em}td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}
tr.flag td{background:color-mix(in srgb,var(--warning) 9%,transparent)}
.progress{display:inline-block;width:90px;height:8px;background:var(--track);border-radius:4px;vertical-align:middle;overflow:hidden}.progress span{display:block;height:100%;background:var(--series-1);border-radius:0 4px 4px 0}
.pct{font-size:12.5px;margin-left:6px;font-variant-numeric:tabular-nums}
.badge{display:inline-block;white-space:nowrap;font-size:12px;padding:2px 8px;border-radius:999px;border:1px solid var(--border);color:var(--text-primary)}
.badge span{font-weight:700}.badge.good span{color:var(--good)}.badge.warning span{color:#b07a00}.badge.serious span{color:var(--serious)}.badge.critical span{color:var(--critical)}.badge.neutral span{color:var(--text-secondary)}
@media (prefers-color-scheme:dark){.badge.warning span{color:var(--warning)}}
footer{color:var(--text-secondary);font-size:12.5px;margin-top:8px}
</style></head><body><div class="viz-root"><div class="wrap">
<header><div><h1>Steel Fab ERP dashboard</h1><div class="muted">${esc(COMPANY)} · fictional sample data as of ${esc(AS_OF)}</div></div>
<div class="muted">Signed in as <strong>${esc(login)}</strong> · <a href="/dashboard/logout">Sign out</a></div></header>
<section class="kpis">${kpis.map(([l, v, n]) => `<div class="card kpi"><div class="label">${esc(l)}</div><div class="value">${esc(v)}</div><div class="note">${esc(n)}</div></div>`).join("")}</section>
<div class="grid2">
<section class="card"><h2>Shop load · remaining hours by work center</h2>${loadRows}<div class="sub" style="margin-top:8px">Released and in-progress jobs. Hover a bar for the jobs behind it.</div></section>
<section class="card"><h2>Material shortages</h2><table><thead><tr><th>Part</th><th class="num">Need</th><th class="num">On hand</th><th class="num">Short</th><th class="num">On order</th><th>Supply</th><th>Jobs</th></tr></thead><tbody>${shortTable}</tbody></table></section>
</div>
<section class="card"><h2>Jobs</h2><table><thead><tr><th>Job</th><th>Project</th><th>Status</th><th class="num">Tons</th><th class="num">Contract</th><th>Due</th><th>Progress</th></tr></thead><tbody>${jobTable}</tbody></table></section>
<section class="card"><h2>Purchase orders</h2><table><thead><tr><th>PO</th><th>Vendor</th><th>Promise date</th><th>Status</th><th class="num">Total</th><th class="num">Open</th><th>Buyer</th></tr></thead><tbody>${poTable}</tbody></table></section>
<section class="card"><h2>Inventory</h2><table><thead><tr><th>Part</th><th>Grade</th><th class="num">On hand</th><th class="num">Allocated</th><th class="num">Available</th><th class="num">On order</th><th class="num">Reorder pt</th><th>Stock</th><th>Location</th></tr></thead><tbody>${invTable}</tbody></table></section>
<footer>The same data is available to Claude through the MCP endpoint at /mcp. All companies, people and figures are fictional.</footer>
</div></div></body></html>`;
}
