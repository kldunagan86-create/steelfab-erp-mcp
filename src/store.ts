// A strongly consistent stand-in for Workers KV, backed by one SQLite Durable Object.
//
// Why: an MCP client such as Claude registers itself (POST /register) from its own servers,
// then sends the user's browser to /authorize, which usually lands in a different Cloudflare
// data center. Workers KV can take up to a minute to make a new key visible elsewhere, so the
// browser saw "Invalid client_id". A Durable Object has one copy, so a write is visible at once.
import { DurableObject } from "cloudflare:workers";

type Row = { value: string; expires: number | null };

export class OAuthStore extends DurableObject {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: any) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires INTEGER)");
  }

  async getValue(key: string): Promise<string | null> {
    const rows = this.sql.exec<Row>("SELECT value, expires FROM kv WHERE key = ?", key).toArray();
    const row = rows[0];
    if (!row) return null;
    if (row.expires !== null && row.expires <= Date.now()) {
      this.sql.exec("DELETE FROM kv WHERE key = ?", key);
      return null;
    }
    return row.value;
  }

  async putValue(key: string, value: string, expires: number | null): Promise<void> {
    this.sql.exec("INSERT OR REPLACE INTO kv (key, value, expires) VALUES (?, ?, ?)", key, value, expires);
  }

  async deleteValue(key: string): Promise<void> {
    this.sql.exec("DELETE FROM kv WHERE key = ?", key);
  }

  async listKeys(prefix: string, limit: number, after: string | null) {
    const now = Date.now();
    this.sql.exec("DELETE FROM kv WHERE expires IS NOT NULL AND expires <= ?", now);
    const rows = this.sql
      .exec<{ key: string; expires: number | null }>(
        "SELECT key, expires FROM kv WHERE key >= ? AND key < ? AND key > ? ORDER BY key LIMIT ?",
        prefix,
        prefix + "\uffff",
        after ?? "",
        limit + 1,
      )
      .toArray();
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    return {
      keys: page.map((r) => (r.expires ? { name: r.key, expiration: Math.floor(r.expires / 1000) } : { name: r.key })),
      list_complete: !more,
      cursor: more ? page[page.length - 1].key : undefined,
    };
  }
}

/** Wraps the Durable Object in the subset of the KVNamespace API the OAuth library uses. */
export function storeAsKv(ns: DurableObjectNamespace<OAuthStore>): KVNamespace {
  const stub = () => ns.get(ns.idFromName("oauth"));
  const kv = {
    async get(key: string, options?: "text" | "json" | { type?: string }) {
      const type = typeof options === "string" ? options : options?.type ?? "text";
      const value = await stub().getValue(key);
      if (value === null) return null;
      return type === "json" ? JSON.parse(value) : value;
    },
    async put(key: string, value: string, options?: { expirationTtl?: number; expiration?: number }) {
      const expires = options?.expiration
        ? options.expiration * 1000
        : options?.expirationTtl
          ? Date.now() + options.expirationTtl * 1000
          : null;
      await stub().putValue(key, String(value), expires);
    },
    async delete(key: string) {
      await stub().deleteValue(key);
    },
    async list(options?: { prefix?: string; limit?: number; cursor?: string }) {
      return stub().listKeys(options?.prefix ?? "", Math.min(options?.limit ?? 1000, 1000), options?.cursor ?? null);
    },
  };
  return kv as unknown as KVNamespace;
}
