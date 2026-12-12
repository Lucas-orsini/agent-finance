import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

/** Client Supabase typé sur le schéma généré (`npm run db:types`). */
export type Db = SupabaseClient<Database>;

export class SupabaseConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SupabaseConfigError";
  }
}

/** Variables lues : NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY (process.env par défaut). */
type SupabaseEnv = Readonly<Record<string, string | undefined>>;

/**
 * Vérifie que la clé est bien une clé serveur. Les messages d'erreur ne contiennent
 * jamais la clé elle-même.
 */
function assertServerKey(key: string): void {
  if (key.startsWith("sb_secret_")) return;

  if (key.startsWith("sb_publishable_")) {
    throw new SupabaseConfigError(
      "SUPABASE_SERVICE_ROLE_KEY contient une clé publique (sb_publishable_…) : " +
        "il faut la clé secrète (sb_secret_…).",
    );
  }

  // Ancien format : JWT dont la revendication « role » doit valoir service_role.
  const payload = key.split(".")[1];
  if (payload) {
    let role: unknown;
    try {
      role = (JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
        role?: unknown;
      }).role;
    } catch {
      role = undefined;
    }
    if (role === "service_role") return;
    if (role !== undefined) {
      throw new SupabaseConfigError(
        `SUPABASE_SERVICE_ROLE_KEY est une clé JWT de rôle « ${String(role)} » : ` +
          "il faut la clé secrète (sb_secret_…) ou l'ancienne clé service_role.",
      );
    }
  }

  throw new SupabaseConfigError(
    "SUPABASE_SERVICE_ROLE_KEY n'a pas un format reconnu (attendu : sb_secret_…).",
  );
}

/**
 * Crée un client Supabase avec la clé secrète (rôle service_role, qui contourne la RLS).
 *
 * Réservé au code serveur et aux scripts : dans l'application, passer par `getDb()`
 * (src/lib/db/client.ts), qui interdit l'import côté navigateur.
 */
export function createServiceClient(env: SupabaseEnv = process.env): Db {
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url) {
    throw new SupabaseConfigError("NEXT_PUBLIC_SUPABASE_URL n'est pas définie.");
  }
  if (!key) {
    throw new SupabaseConfigError("SUPABASE_SERVICE_ROLE_KEY n'est pas définie.");
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new SupabaseConfigError("NEXT_PUBLIC_SUPABASE_URL n'est pas une URL valide.");
  }
  if (parsed.protocol !== "https:" && parsed.hostname !== "localhost") {
    throw new SupabaseConfigError("NEXT_PUBLIC_SUPABASE_URL doit utiliser https.");
  }

  assertServerKey(key);

  return createClient<Database>(url, key, {
    // Client serveur sans utilisateur : pas de session à conserver ni à rafraîchir.
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
