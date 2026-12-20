// Sign-in providers (GitHub, Google, Microsoft) and the access-list check.
// Each provider proves who the user is and which email addresses they verifiably own.
// Its tokens are used once during sign-in and never stored.

export type ProviderId = "github" | "google" | "microsoft";

export interface IdentityEnv {
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  MICROSOFT_CLIENT_ID?: string;
  MICROSOFT_CLIENT_SECRET?: string;
  /** Comma-separated GitHub logins allowed in. */
  ALLOWED_GITHUB_USERS?: string;
  /** Comma-separated emails (kyle@example.com) or whole domains (@example.com) allowed in. */
  ALLOWED_EMAILS?: string;
}

export interface Identity {
  provider: ProviderId;
  /** Stable id from the provider (never an email, which can change hands). */
  subject: string;
  /** Email addresses the provider says this user verifiably owns. */
  emails: string[];
  /** GitHub login, when signing in with GitHub. */
  login?: string;
  name: string | null;
  /** What to show on screen. */
  label: string;
}

export const PROVIDER_NAMES: Record<ProviderId, string> = {
  github: "GitHub",
  google: "Google",
  microsoft: "Microsoft",
};

// Personal Microsoft accounts (Outlook.com, Hotmail, Live) all sign in through this tenant.
const MSA_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";

const cfg = (env: IdentityEnv, p: ProviderId) => {
  const id = { github: env.GITHUB_CLIENT_ID, google: env.GOOGLE_CLIENT_ID, microsoft: env.MICROSOFT_CLIENT_ID }[p];
  const secret = { github: env.GITHUB_CLIENT_SECRET, google: env.GOOGLE_CLIENT_SECRET, microsoft: env.MICROSOFT_CLIENT_SECRET }[p];
  return id && secret ? { id, secret } : null;
};

/** Providers whose client ID and secret are both set, in display order. */
export const enabledProviders = (env: IdentityEnv): ProviderId[] =>
  (["google", "microsoft", "github"] as ProviderId[]).filter((p) => cfg(env, p));

export const isProvider = (v: unknown): v is ProviderId => v === "github" || v === "google" || v === "microsoft";

export const b64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** A PKCE verifier and its S256 challenge. */
export async function pkce() {
  const verifier = crypto.randomUUID() + crypto.randomUUID();
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  return { verifier, challenge };
}

/** Where to send the browser to sign in with `p`. */
export function authorizeUrl(env: IdentityEnv, p: ProviderId, redirectUri: string, state: string, challenge: string): string {
  const c = cfg(env, p);
  if (!c) throw new Error(`${PROVIDER_NAMES[p]} sign-in is not set up`);
  const u = new URL(
    {
      github: "https://github.com/login/oauth/authorize",
      google: "https://accounts.google.com/o/oauth2/v2/auth",
      microsoft: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    }[p],
  );
  u.searchParams.set("client_id", c.id);
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("state", state);
  u.searchParams.set("code_challenge", challenge);
  u.searchParams.set("code_challenge_method", "S256");
  if (p === "github") {
    u.searchParams.set("scope", "read:user user:email");
    u.searchParams.set("allow_signup", "false");
  } else {
    u.searchParams.set("response_type", "code");
    u.searchParams.set("scope", "openid email profile");
    u.searchParams.set("prompt", "select_account");
  }
  return u.toString();
}

const decodeJwtPayload = (jwt: string): Record<string, unknown> => {
  const part = jwt.split(".")[1] ?? "";
  const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(json, (ch) => ch.charCodeAt(0))));
};

/** Trades the sign-in code for the user's identity. Throws on any failure. */
export async function exchangeCode(env: IdentityEnv, p: ProviderId, code: string, verifier: string, redirectUri: string): Promise<Identity> {
  const c = cfg(env, p);
  if (!c) throw new Error(`${PROVIDER_NAMES[p]} sign-in is not set up`);

  if (p === "github") {
    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: c.id, client_secret: c.secret, code, redirect_uri: redirectUri, code_verifier: verifier }),
    });
    const token = (await tokenRes.json()) as { access_token?: string };
    if (!token.access_token) throw new Error("GitHub sign-in failed");
    const h = { Authorization: `Bearer ${token.access_token}`, "User-Agent": "steelfab-erp-mcp", Accept: "application/vnd.github+json" };
    const user = (await (await fetch("https://api.github.com/user", { headers: h })).json()) as { id?: number; login?: string; name?: string | null };
    if (!user.login || !user.id) throw new Error("Could not read the GitHub account");
    const emailsRes = await fetch("https://api.github.com/user/emails", { headers: h });
    const emails = emailsRes.ok ? ((await emailsRes.json()) as { email: string; verified: boolean }[]) : [];
    return {
      provider: "github",
      subject: String(user.id),
      login: user.login,
      emails: emails.filter((e) => e.verified).map((e) => e.email.toLowerCase()),
      name: user.name ?? null,
      label: user.login,
    };
  }

  const tokenUrl = p === "google" ? "https://oauth2.googleapis.com/token" : "https://login.microsoftonline.com/common/oauth2/v2.0/token";
  const body = new URLSearchParams({
    client_id: c.id,
    client_secret: c.secret,
    code,
    code_verifier: verifier,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
  if (p === "microsoft") body.set("scope", "openid email profile");
  const tokenRes = await fetch(tokenUrl, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
  const token = (await tokenRes.json()) as { id_token?: string; error_description?: string };
  if (!token.id_token) throw new Error(`${PROVIDER_NAMES[p]} sign-in failed`);

  // The ID token came straight from the provider's token endpoint over TLS, in exchange for our
  // client secret, so its contents can be trusted without re-checking the signature (OIDC Core 3.1.3.7).
  const claims = decodeJwtPayload(token.id_token);
  if (claims.aud !== c.id) throw new Error("ID token was issued for a different app");
  if (typeof claims.exp === "number" && claims.exp * 1000 < Date.now()) throw new Error("ID token expired");
  const email = typeof claims.email === "string" ? claims.email.toLowerCase() : "";
  const name = typeof claims.name === "string" ? claims.name : null;

  if (p === "google") {
    if (claims.iss !== "https://accounts.google.com" && claims.iss !== "accounts.google.com") throw new Error("Unexpected token issuer");
    const verified = claims.email_verified === true || claims.email_verified === "true";
    return { provider: "google", subject: String(claims.sub), emails: verified && email ? [email] : [], name, label: email || name || "Google user" };
  }

  // Microsoft: in a work or school tenant the email field is whatever that tenant's admin typed,
  // so only trust it when Microsoft says the tenant owns the email's domain (xms_edov), or when it's
  // a personal Microsoft account, whose email Microsoft verified itself.
  const tid = String(claims.tid ?? "");
  const edov = claims.xms_edov === true || claims.xms_edov === "true" || claims.xms_edov === 1 || claims.xms_edov === "1";
  const trusted = email && (edov || tid === MSA_TENANT);
  return {
    provider: "microsoft",
    subject: `${tid}:${String(claims.oid ?? claims.sub)}`,
    emails: trusted ? [email] : [],
    name,
    label: email || name || "Microsoft user",
  };
}

const list = (v?: string) => (v ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

/** True if this person is on the access list. */
export function isAllowed(env: IdentityEnv, who: Identity): boolean {
  if (who.login && list(env.ALLOWED_GITHUB_USERS).includes(who.login.toLowerCase())) return true;
  const rules = list(env.ALLOWED_EMAILS);
  return who.emails.some((email) =>
    rules.some((rule) => (rule.startsWith("@") ? email.endsWith(rule) : email === rule)),
  );
}

/** Why someone was turned away, in plain words. */
export function denialMessage(who: Identity): string {
  if (who.emails.length === 0) {
    return `${PROVIDER_NAMES[who.provider]} didn't share a verified email address for ${who.label}, so access can't be checked.`;
  }
  return `${who.label} isn't on this server's access list. Ask the owner for access.`;
}
