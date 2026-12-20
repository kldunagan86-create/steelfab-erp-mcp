# Steel Fab ERP — remote MCP server demo

A small remote [Model Context Protocol](https://modelcontextprotocol.io) server that lets an AI assistant (Claude, or any MCP client) query a manufacturing ERP for a structural steel fabricator. It runs on Cloudflare Workers and speaks MCP over Streamable HTTP at `/mcp`.

**Live demo:** `https://mcp.dunaganfamily.com/mcp` (landing page at https://mcp.dunaganfamily.com)

All data is **fictional sample data** for "Ridgeline Demo Fabrication". The server is read-only.

**Access is authenticated.** The landing page is public, but `/mcp` requires an OAuth 2.1 access token. MCP clients such as Claude discover the sign-in automatically: the user approves the client, signs in with GitHub, and only GitHub accounts listed in `ALLOWED_GITHUB_USERS` are let through.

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
```

`scripts/smoke-test.mjs <url>` lists the tools and calls each one; set `MCP_TOKEN` to an access token.

## Authentication setup

1. Create a GitHub OAuth App (GitHub → Settings → Developer settings → OAuth Apps → New): homepage `https://mcp.dunaganfamily.com`, callback URL `https://mcp.dunaganfamily.com/callback`.
2. In the Worker's **Settings → Variables and Secrets**, add secrets `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.
3. To let more people in, add their GitHub logins to `ALLOWED_GITHUB_USERS` in `wrangler.jsonc`.

OAuth clients, grants and tokens are kept in a SQLite Durable Object (`src/store.ts`) rather than Workers KV, so a client registered from one data center is visible immediately in another. GitHub is only used to prove identity; its token is not stored.

## Deploy to Cloudflare

```bash
npx wrangler login   # opens a browser to sign in to Cloudflare
npm run deploy       # prints https://steelfab-erp-mcp.<your-subdomain>.workers.dev
```

It is served only on the custom domain in `wrangler.jsonc` (`workers_dev` and preview URLs are off). Pushes to `main` deploy automatically through Cloudflare Workers Builds.

## Connect it to Claude

In Claude (web or desktop): **Settings → Connectors → Add custom connector**, give it a name, and paste `https://mcp.dunaganfamily.com/mcp`. Claude opens the sign-in page; approve, sign in with an allowed GitHub account, and the tools appear.

## How it works

- `src/data.ts`: the sample jobs, inventory and purchase orders.
- `src/server.ts`: the MCP tools (official `@modelcontextprotocol/sdk`, Zod input schemas, all marked read-only).
- `src/auth.ts`: the consent page and GitHub sign-in, built on `@cloudflare/workers-oauth-provider`.
- `src/index.ts`: the Worker. `OAuthProvider` guards `/mcp`; each authenticated POST to `/mcp` gets a fresh stateless server and transport, which suits read-only tools and needs no Durable Objects. `/` serves a short landing page.

Swapping the sample arrays for real ERP calls (e.g. a REST API or a SQL view) is the natural next step; the tool layer stays the same.
