// The sign-in flow: consent page -> pick GitHub, Google or Microsoft -> access-list check -> token for the MCP client.
import {
  authorizeUrl, denialMessage, enabledProviders, exchangeCode, isAllowed, isProvider, pkce, PROVIDER_NAMES,
  type IdentityEnv, type ProviderId,
} from "./identity.js";
import { AuthorizationError, CimdFetchError, type ConsentDescription, type OAuthHelpers } from "@cloudflare/workers-oauth-provider";

export interface Env extends IdentityEnv {
  OAUTH_KV: KVNamespace;
  OAUTH_STORE: DurableObjectNamespace<import("./store.js").OAuthStore>;
  OAUTH_PROVIDER: OAuthHelpers;
}

export interface Props {
  provider: ProviderId;
  /** Display label: GitHub login or email. */
  login: string;
  email: string | null;
  /** Verified emails and GitHub login, re-checked against the access list on every request. */
  emails?: string[];
  githubLogin?: string;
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

const consentPage = (d: ConsentDescription, handle: string, providers: ProviderId[]) => `
<h1>Allow ${esc(d.clientName)} to use the Steel Fab ERP demo?</h1>
<p>${d.clientDomain ? `Published by <strong>${esc(d.clientDomain)}</strong>.` : "This app registered itself; its name is not verified."}
Access will be sent to <strong>${esc(d.redirectHost)}</strong>.</p>
${d.redirectIsLoopback ? '<p class="warn"><strong>This sends access to an app on your computer.</strong> Continue only if you just started signing in from it.</p>' : ""}
<p>Sign in to continue. Only approved accounts can connect.</p>
<form method="post"><input type="hidden" name="handle" value="${esc(handle)}">
${providers.map((p) => `<button class="primary" name="decision" value="${p}">Continue with ${PROVIDER_NAMES[p]}</button>`).join("\n")}
<button name="decision" value="deny">Cancel</button></form>`;

export async function handleAuth(request: Request, env: Env): Promise<Response | null> {
  const url = new URL(request.url);
  const oauth = env.OAUTH_PROVIDER;
  try {
    if (url.pathname === "/authorize" && request.method === "GET") {
      const authRequest = await oauth.parseAuthRequest(request);
      const details = await oauth.describeConsent(authRequest);
      const consent = await oauth.beginConsent(authRequest);
      return page("Authorize", consentPage(details, consent.handle, enabledProviders(env)), 200, consent.headers);
    }

    if (url.pathname === "/authorize" && request.method === "POST") {
      const form = await request.formData();
      const handle = String(form.get("handle") ?? "");
      const provider = form.get("decision");
      if (!isProvider(provider) || !enabledProviders(env).includes(provider)) {
        const denied = await oauth.denyConsent(request, handle);
        return new Response(null, { status: 302, headers: denied.headers });
      }
      const approved = await oauth.approveConsent(request, handle);
      const { verifier, challenge } = await pkce();
      const { state, headers } = await oauth.beginUpstream(approved.request, { data: { verifier, provider }, headers: approved.headers });
      headers.set("Location", authorizeUrl(env, provider, `${url.origin}/callback`, state, challenge));
      return new Response(null, { status: 302, headers });
    }

    if (url.pathname === "/callback" && request.method === "GET" && !url.searchParams.get("state")?.startsWith("dash.")) {
      const { request: original, data, headers } = await oauth.finishUpstream<{ verifier: string; provider: ProviderId }>(request);
      const deny = (description: string) => {
        const back = new URL(original.redirectUri);
        back.searchParams.set("error", "access_denied");
        back.searchParams.set("error_description", description);
        if (original.state) back.searchParams.set("state", original.state);
        if (original.issuer) back.searchParams.set("iss", original.issuer);
        headers.set("Location", back.toString());
        return new Response(null, { status: 302, headers });
      };
      const provider = isProvider(data.provider) ? data.provider : "github";
      const code = url.searchParams.get("code");
      if (!code || url.searchParams.get("error")) return deny(`${PROVIDER_NAMES[provider]} sign-in was cancelled`);

      let who;
      try {
        who = await exchangeCode(env, provider, code, data.verifier, `${url.origin}/callback`);
      } catch (e) {
        return deny(e instanceof Error ? e.message : "Sign-in failed");
      }

      if (!isAllowed(env, who)) {
        return page("Not authorized", `<h1>Not authorized</h1><p>${esc(denialMessage(who))}</p>`, 403, headers);
      }

      const props: Props = { provider, login: who.label, email: who.emails[0] ?? null, emails: who.emails, githubLogin: who.login, name: who.name };
      const { redirectTo } = await oauth.completeAuthorization({
        request: original,
        userId: `${provider}:${who.subject}`,
        metadata: { label: `${who.label} (${PROVIDER_NAMES[provider]})` },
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
