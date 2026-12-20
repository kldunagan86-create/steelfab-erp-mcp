# Steel Fab ERP — remote MCP server demo

A small remote [Model Context Protocol](https://modelcontextprotocol.io) server that lets an AI assistant (Claude, or any MCP client) query a manufacturing ERP for a structural steel fabricator. It runs on Cloudflare Workers and speaks MCP over Streamable HTTP at `/mcp`.

**Live demo:** `https://mcp.dunaganfamily.com/mcp` (landing page at https://mcp.dunaganfamily.com)

All data is **fictional sample data** for "Ridgeline Demo Fabrication". The server is read-only.

**Access is authenticated.** The landing page is public, but `/mcp` requires an OAuth 2.1 access token. MCP clients such as Claude discover the sign-in automatically: the user approves the client and signs in with Google, Microsoft or GitHub. Only people on the access list get through: specific emails or whole email domains in `ALLOWED_EMAILS`, or GitHub logins in `ALLOWED_GITHUB_USERS`. The same sign-in protects the web dashboard at `/dashboard`.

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

Every sign-in option uses the same callback URL: `https://mcp.dunaganfamily.com/callback`. An option appears only once both its client ID and secret are set.

1. **GitHub:** GitHub → Settings → Developer settings → OAuth Apps → New. Secrets `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`.
2. **Google:** Google Cloud Console → APIs & Services → Credentials → Create OAuth client ID (Web application), with the callback above as an authorized redirect URI. Secrets `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
3. **Microsoft:** Microsoft Entra admin center → App registrations → New registration, "Accounts in any organizational directory and personal Microsoft accounts", Web redirect URI = the callback above. Under Token configuration add optional ID-token claims `email` and `xms_edov`. Create a client secret. Secrets `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`.
4. **Access list:** secret `ALLOWED_EMAILS`, comma-separated, e.g. `pat@example.com, @example.org` (a leading `@` allows a whole domain). GitHub logins can also go in `ALLOWED_GITHUB_USERS` in `wrangler.jsonc`.

Add all of these in the Worker's **Settings → Variables and Secrets** as type *Secret*, so they survive deploys and stay out of this public repo.

Only verified emails count: Google's `email_verified`, GitHub's verified emails, and for Microsoft work accounts only emails whose domain the tenant has verified (`xms_edov`), since a tenant admin can type any email into a user's profile. Personal Microsoft accounts are trusted as-is. Providers are used once to prove identity; their tokens are not stored.

OAuth clients, grants and tokens are kept in a SQLite Durable Object (`src/store.ts`) rather than Workers KV, so a client registered from one data center is visible immediately in another.

## Deploy to Cloudflare

```bash
npx wrangler login   # opens a browser to sign in to Cloudflare
npm run deploy       # prints https://steelfab-erp-mcp.<your-subdomain>.workers.dev
```

It is served only on the custom domain in `wrangler.jsonc` (`workers_dev` and preview URLs are off). Pushes to `main` deploy automatically through Cloudflare Workers Builds.

## Connect it to Claude

In Claude (web or desktop): **Settings → Connectors → Add custom connector**, give it a name, and paste `https://mcp.dunaganfamily.com/mcp`. Claude opens the sign-in page; approve, sign in with an allowed account, and the tools appear.

## How it works

- `src/data.ts`: the sample jobs, inventory and purchase orders.
- `src/server.ts`: the MCP tools (official `@modelcontextprotocol/sdk`, Zod input schemas, all marked read-only).
- `src/auth.ts`: the consent page and sign-in flow, built on `@cloudflare/workers-oauth-provider`.
- `src/identity.ts`: GitHub, Google and Microsoft sign-in, and the access-list check.
- `src/dashboard.ts`: the login-protected web dashboard.
- `src/index.ts`: the Worker. `OAuthProvider` guards `/mcp`; each authenticated POST to `/mcp` gets a fresh stateless server and transport, which suits read-only tools and needs no Durable Objects. `/` serves a short landing page.

Swapping the sample arrays for real ERP calls (e.g. a REST API or a SQL view) is the natural next step; the tool layer stays the same.
