// The sign-in flow: consent page -> GitHub sign-in -> allowlist check -> token for the MCP client.
import { AuthorizationError, CimdFetchError, type ConsentDescription, type OAuthHelpers } from "@cloudflare/workers-oauth-provider";

export interface Env {
  OAUTH_KV: KVNamespace;
  OAUTH_STORE: DurableObjectNamespace<import("./store.js").OAuthStore>;
  OAUTH_PROVIDER: OAuthHelpers;
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
  /** Comma-separated GitHub logins allowed to use the MCP endpoint. */
  ALLOWED_GITHUB_USERS: string;
}

export interface Props {
  login: string;
  name: string | null;
}

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const page = (title: string, body: string, status = 200, headers = new Headers()) => {
  headers.set("Content-Type", "text/html; charset=utf-8");
  return new Response(
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:560px;margin:3rem auto;padding:0 1rem;color:#222}
button{font:inherit;padding:.5rem 1.1rem;border-radius:6px;border:1px solid #888;background:#fff;margin-right:.5rem}button.primary{background:#1f6feb;color:#fff;border-color:#1f6feb}
.warn{background:#fff4e5;padding:.6rem .8rem;border-radius:6px}</style></head><body>${body}</body></html>`,
    { status, headers },
  );
};

const consentPage = (d: ConsentDescription, handle: string) => `
<h1>Allow ${esc(d.clientName)} to use the Steel Fab ERP demo?</h1>
<p>${d.clientDomain ? `Published by <strong>${esc(d.clientDomain)}</strong>.` : "This app registered itself; its name is not verified."}
Access will be sent to <strong>${esc(d.redirectHost)}</strong>.</p>
${d.redirectIsLoopback ? '<p class="warn"><strong>This sends access to an app on your computer.</strong> Continue only if you just started signing in from it.</p>' : ""}
<p>Next you'll sign in with GitHub. Only approved GitHub accounts can connect.</p>
<form method="post"><input type="hidden" name="handle" value="${esc(handle)}">
<button class="primary" name="decision" value="approve">Continue with GitHub</button>
<button name="decision" value="deny">Cancel</button></form>`;

const allowed = (env: Env, login: string) =>
  (env.ALLOWED_GITHUB_USERS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .includes(login.toLowerCase());

const b64url = (bytes: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function handleAuth(request: Request, env: Env): Promise<Response | null> {
  const url = new URL(request.url);
  const oauth = env.OAUTH_PROVIDER;
  try {
    if (url.pathname === "/authorize" && request.method === "GET") {
      const authRequest = await oauth.parseAuthRequest(request);
      const details = await oauth.describeConsent(authRequest);
      const consent = await oauth.beginConsent(authRequest);
      return page("Authorize", consentPage(details, consent.handle), 200, consent.headers);
    }

    if (url.pathname === "/authorize" && request.method === "POST") {
      const form = await request.formData();
      const handle = String(form.get("handle") ?? "");
      if (form.get("decision") !== "approve") {
        const denied = await oauth.denyConsent(request, handle);
        return new Response(null, { status: 302, headers: denied.headers });
      }
      const approved = await oauth.approveConsent(request, handle);
      const verifier = crypto.randomUUID() + crypto.randomUUID();
      const { state, headers } = await oauth.beginUpstream(approved.request, { data: { verifier }, headers: approved.headers });
      const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
      const gh = new URL("https://github.com/login/oauth/authorize");
      gh.searchParams.set("client_id", env.GITHUB_CLIENT_ID);
      gh.searchParams.set("redirect_uri", `${url.origin}/callback`);
      gh.searchParams.set("scope", "read:user");
      gh.searchParams.set("state", state);
      gh.searchParams.set("code_challenge", challenge);
      gh.searchParams.set("code_challenge_method", "S256");
      gh.searchParams.set("allow_signup", "false");
      headers.set("Location", gh.toString());
      return new Response(null, { status: 302, headers });
    }

    if (url.pathname === "/callback" && request.method === "GET" && !url.searchParams.get("state")?.startsWith("dash.")) {
      const { request: original, data, headers } = await oauth.finishUpstream<{ verifier: string }>(request);
      const deny = (description: string) => {
        const back = new URL(original.redirectUri);
        back.searchParams.set("error", "access_denied");
        back.searchParams.set("error_description", description);
        if (original.state) back.searchParams.set("state", original.state);
        if (original.issuer) back.searchParams.set("iss", original.issuer);
        headers.set("Location", back.toString());
        return new Response(null, { status: 302, headers });
      };
      const code = url.searchParams.get("code");
      if (!code || url.searchParams.get("error")) return deny("GitHub sign-in was cancelled");

      const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({
          client_id: env.GITHUB_CLIENT_ID,
          client_secret: env.GITHUB_CLIENT_SECRET,
          code,
          redirect_uri: `${url.origin}/callback`,
          code_verifier: data.verifier,
        }),
      });
      const token = (await tokenRes.json()) as { access_token?: string; error?: string };
      if (!token.access_token) return deny("GitHub sign-in failed");

      const userRes = await fetch("https://api.github.com/user", {
        headers: { Authorization: `Bearer ${token.access_token}`, "User-Agent": "steelfab-erp-mcp", Accept: "application/vnd.github+json" },
      });
      if (!userRes.ok) return deny("Could not read the GitHub account");
      const user = (await userRes.json()) as { login: string; name: string | null };

      if (!allowed(env, user.login)) {
        return page(
          "Not authorized",
          `<h1>Not authorized</h1><p>The GitHub account <strong>${esc(user.login)}</strong> isn't on this server's access list. Ask the owner for access.</p>`,
          403,
          headers,
        );
      }

      // We only needed GitHub to prove who the user is; its token is not kept.
      const props: Props = { login: user.login, name: user.name };
      const { redirectTo } = await oauth.completeAuthorization({
        request: original,
        userId: user.login.toLowerCase(),
        metadata: { label: user.login },
        scope: original.scope,
        props,
      });
      headers.set("Location", redirectTo);
      return new Response(null, { status: 302, headers });
    }
  } catch (error) {
    if (error instanceof AuthorizationError && error.redirectTo) return Response.redirect(error.redirectTo, 302);
    if (error instanceof AuthorizationError || error instanceof CimdFetchError) {
      const message = error instanceof AuthorizationError ? error.description : "This app could not be verified.";
      return page("Sign-in problem", `<h1>Sign-in problem</h1><p>${esc(message)}</p><p>Start the connection again from your app.</p>`, 400);
    }
    throw error;
  }
  return null;
}
