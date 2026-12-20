# Steel Fab ERP — remote MCP server demo

A small remote [Model Context Protocol](https://modelcontextprotocol.io) server that lets an AI assistant (Claude, or any MCP client) query a manufacturing ERP for a structural steel fabricator. It runs on Cloudflare Workers and speaks MCP over Streamable HTTP at `/mcp`.

**Live demo:** `https://mcp.dunaganfamily.com/mcp` (landing page at https://mcp.dunaganfamily.com)

All data is **fictional sample data** for "Ridgeline Demo Fabrication". The server is read-only.

## Tools

| Tool | What it answers |
| --- | --- |
| `list_jobs` | Jobs with status, tonnage, due date, % complete (filter by status, customer, PM) |
| `get_job` | One job's routing (est vs actual hours by work center), material requirements, linked PO lines |
| `shop_load` | Remaining hours by work center across released and in-progress jobs |
| `check_inventory` | On hand, allocated, available, on order, reorder flag, location |
| `list_purchase_orders` | POs with vendor, promise date, status, open value |
| `get_purchase_order` | One PO's lines, receipts and job links |
| `material_shortages` | What active jobs still need vs stock and open POs, flagging late POs |

Example questions to ask Claude once connected:

- "Which jobs are at risk of missing their due date, and why?"
- "Are we short any material for J-24117? Is anything late from vendors?"
- "Where is the bottleneck in the shop right now?"
- "What's below reorder point, and what's already on order?"

## Run locally

```bash
npm install
npm run dev          # http://localhost:8787
npm run smoke        # in a second terminal: lists tools and calls each one
```

## Deploy to Cloudflare

```bash
npx wrangler login   # opens a browser to sign in to Cloudflare
npm run deploy       # prints https://steelfab-erp-mcp.<your-subdomain>.workers.dev
```

To serve it on your own domain, uncomment the `routes` line in `wrangler.jsonc`, set the hostname (e.g. `mcp.yourdomain.com`, the domain must be on the same Cloudflare account), and deploy again.

## Connect it to Claude

In Claude (web or desktop): **Settings → Connectors → Add custom connector**, give it a name, and paste `https://<your-host>/mcp`. No sign-in is needed since the data is public and fictional.

## How it works

- `src/data.ts`: the sample jobs, inventory and purchase orders.
- `src/server.ts`: the MCP tools (official `@modelcontextprotocol/sdk`, Zod input schemas, all marked read-only).
- `src/index.ts`: the Worker. Each POST to `/mcp` gets a fresh stateless server and transport, which suits read-only tools and needs no Durable Objects. `/` serves a short landing page.

Swapping the sample arrays for real ERP calls (e.g. a REST API or a SQL view) is the natural next step; the tool layer stays the same.
