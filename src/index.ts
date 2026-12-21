import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createServer } from "./server.js";
import { COMPANY } from "./data.js";
import { handleAuth, type Env, type Props } from "./auth.js";
import { storeAsKv } from "./store.js";
import { isAllowed } from "./identity.js";
import { handleDashboard } from "./dashboard.js";

export { OAuthStore } from "./store.js";

// The public address. Tokens are issued for this resource only.
const ORIGIN = "https://mcp.dunaganfamily.com";

const landing = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Steel Fab ERP MCP server demo</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="description" content="A remote Model Context Protocol server that lets Claude and other authenticated users query manufacturing ERP data: jobs, shop load, inventory, purchase orders and material shortages.">
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:680px;margin:3rem auto;padding:0 1rem;color:#222}code{background:#f2f2f2;padding:2px 5px;border-radius:4px}</style></head>
<body><h1>Steel Fab ERP &mdash; MCP server demo</h1>
<p>A remote <a href="https://modelcontextprotocol.io">Model Context Protocol</a> server that lets Claude and other authenticated users query a manufacturing ERP: jobs, routings, shop load, inventory, purchase orders and material shortages.</p>
<p>Data is <strong>fictional sample data</strong> for ${COMPANY}. The server is read-only.</p>
<p>MCP endpoint: <code>${ORIGIN}/mcp</code>. Access requires signing in with an approved Google, Microsoft or GitHub account (OAuth 2.1).</p>
<p><a href="/dashboard">Open the dashboard</a> (sign-in required).</p>
<p>Tools: list_jobs, get_job, shop_load, check_inventory, list_purchase_orders, get_purchase_order, material_shortages.</p>
<p><a href="/privacy">Privacy policy</a> · <a href="/terms">Terms of service</a></p>
<p>Source: <a href="https://github.com/kldunagan86-create/steelfab-erp-mcp">github.com/kldunagan86-create/steelfab-erp-mcp</a></p>
</body></html>`;

const legalPage = (title: string, body: string) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${title} | Steel Fab ERP MCP server demo</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:680px;margin:3rem auto;padding:0 1rem;color:#222}</style></head>
<body><h1>${title}</h1><p><em>Last updated December 21, 2026.</em></p>${body}<p><a href="/">Back to the home page</a></p></body></html>`;

const CONTACT = `Questions can be raised as an issue on the project's <a href="https://github.com/kldunagan86-create/steelfab-erp-mcp/issues">GitHub repository</a>.`;

const privacy = legalPage("Privacy policy", `
<p>This site is a personal demonstration of a Model Context Protocol server. All ERP data it serves (jobs, inventory, purchase orders) is fictional sample data.</p>
<h2>What we collect</h2>
<p>When you sign in with Google, Microsoft or GitHub, the site receives your name, your email address and your account ID from that provider. It does not receive your password, and it does not ask for access to your mail, files or contacts.</p>
<h2>How it is used</h2>
<p>Your email address or GitHub username is used only to check whether you are on the site's access list. Your name or email is shown back to you while you are signed in.</p>
<h2>What is stored, and for how long</h2>
<ul><li>If you connect an app such as Claude, the site stores your name, email and account ID with that app's access grant, until the grant expires or is revoked.</li>
<li>The dashboard keeps a signed cookie in your browser with your email or username. It expires after 8 hours or when you sign out.</li>
<li>The sign-in provider's own tokens are used once during sign-in and are not stored.</li>
<li>The hosting provider, Cloudflare, keeps standard request logs.</li></ul>
<h2>Sharing</h2>
<p>Your information is not sold or shared with anyone, and is not used for advertising or to train AI models.</p>
<h2>Removing your data</h2>
<p>You can revoke access at any time from your Google, Microsoft or GitHub account settings, or by removing the connector in your app. ${CONTACT}</p>`);

const terms = legalPage("Terms of service", `
<p>This site is a personal, non-commercial demonstration of a Model Context Protocol server. Access is limited to people the owner has approved.</p>
<ul><li>All data is fictional sample data and must not be relied on for any business decision.</li>
<li>The service is provided as is, with no warranty and no guarantee that it will be available.</li>
<li>Don't try to get around the sign-in, overload the service, or use it for anything unlawful.</li>
<li>Access can be changed or removed at any time.</li></ul>
<p>${CONTACT}</p>`);

// Reached only with a valid access token; ctx.props holds the signed-in user.
const mcpHandler = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext & { props?: Props }): Promise<Response> {
    // Re-check the access list on every call, so removing someone takes effect right away.
    const p = ctx.props;
    const stillAllowed =
      p &&
      isAllowed(env, {
        provider: p.provider ?? "github",
        subject: "",
        emails: p.emails ?? [],
        login: p.githubLogin ?? (p.provider ? undefined : p.login), // tokens issued before multi-provider sign-in
        name: p.name,
        label: p.login,
      });
    if (!stillAllowed) return new Response("Access has been removed for this account.", { status: 403 });
    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
    }
    // Stateless: a fresh server and transport per request. Fine for read-only tools.
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await createServer().connect(transport);
    return transport.handleRequest(request);
  },
};

const defaultHandler = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const dash = await handleDashboard(request, env);
    if (dash) return dash;
    const auth = await handleAuth(request, env);
    if (auth) return auth;
    if (url.pathname === "/" && request.method === "GET") {
      return new Response(landing, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
    if (url.pathname === "/health") return new Response("ok");
    if (url.pathname === "/privacy") return new Response(privacy, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    if (url.pathname === "/terms") return new Response(terms, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    return new Response("Not found", { status: 404 });
  },
};

const provider = new OAuthProvider<Env>({
  apiRoute: "/mcp",
  apiHandler: mcpHandler as any,
  defaultHandler: defaultHandler as any,
  authorizeEndpoint: "/authorize",
  tokenEndpoint: "/token",
  clientRegistrationEndpoint: "/register",
  scopesSupported: ["mcp:read"],
  requiredScopes: ["mcp:read"],
  resourceMetadata: {
    resource: `${ORIGIN}/mcp`,
    authorization_servers: [ORIGIN],
  },
  clientIdMetadataDocumentEnabled: true,
});

// Hand the OAuth library a strongly consistent store in place of Workers KV (see store.ts).
export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    return provider.fetch(request, { ...env, OAUTH_KV: storeAsKv(env.OAUTH_STORE) }, ctx);
  },
};
