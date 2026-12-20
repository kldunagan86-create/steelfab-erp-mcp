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
<p>Source: <a href="https://github.com/kldunagan86-create/steelfab-erp-mcp">github.com/kldunagan86-create/steelfab-erp-mcp</a></p>
</body></html>`;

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
