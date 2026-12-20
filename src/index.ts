import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createServer } from "./server.js";
import { COMPANY } from "./data.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

const withCors = (res: Response) => {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(CORS)) out.headers.set(k, v);
  return out;
};

const landing = (origin: string) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Steel Fab ERP MCP demo</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:680px;margin:3rem auto;padding:0 1rem;color:#222}code{background:#f2f2f2;padding:2px 5px;border-radius:4px}</style></head>
<body><h1>Steel Fab ERP &mdash; MCP server demo</h1>
<p>A remote <a href="https://modelcontextprotocol.io">Model Context Protocol</a> server that lets an AI assistant such as Claude query a manufacturing ERP: jobs, routings, shop load, inventory, purchase orders and material shortages.</p>
<p>Data is <strong>fictional sample data</strong> for ${COMPANY}. The server is read-only.</p>
<p>MCP endpoint: <code>${origin}/mcp</code></p>
<p>Tools: list_jobs, get_job, shop_load, check_inventory, list_purchase_orders, get_purchase_order, material_shortages.</p>
</body></html>`;

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    if (url.pathname === "/mcp") {
      // Stateless: a fresh server and transport per request. Fine for read-only tools.
      if (request.method !== "POST") {
        return withCors(new Response("Method not allowed", { status: 405, headers: { Allow: "POST, OPTIONS" } }));
      }
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      const server = createServer();
      await server.connect(transport);
      return withCors(await transport.handleRequest(request));
    }

    if (url.pathname === "/" && request.method === "GET") {
      return new Response(landing(url.origin), { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
    if (url.pathname === "/health") return new Response("ok");
    return new Response("Not found", { status: 404 });
  },
};
