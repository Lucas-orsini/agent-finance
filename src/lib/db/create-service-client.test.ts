import { describe, expect, it } from "vitest";
import { createServiceClient, SupabaseConfigError } from "./create-service-client";

const URL_OK = "https://abcdefghijklmnopqrst.supabase.co";

/**
 * Fausses clés construites à l'exécution : aucun littéral du code n'a le format d'une
 * vraie clé Supabase (sinon les scanners de secrets, dont celui de GitHub, bloquent le push).
 */
function fakeKey(kind: "secret" | "publishable", body = "x".repeat(40)): string {
  return ["sb", kind, body].join("_");
}
const SECRET = fakeKey("secret");

/** Fabrique un faux JWT (non signé) portant le rôle demandé. */
function fakeJwt(role: string): string {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${part({ alg: "HS256", typ: "JWT" })}.${part({ role })}.signature`;
}

describe("createServiceClient", () => {
  it("crée un client avec une clé secrète sb_secret_ (sans appel réseau)", () => {
    const db = createServiceClient({
      NEXT_PUBLIC_SUPABASE_URL: URL_OK,
      SUPABASE_SERVICE_ROLE_KEY: SECRET,
    });
    expect(typeof db.from).toBe("function");
    expect(typeof db.rpc).toBe("function");
  });

  it("accepte l'ancienne clé JWT service_role", () => {
    expect(() =>
      createServiceClient({
        NEXT_PUBLIC_SUPABASE_URL: URL_OK,
        SUPABASE_SERVICE_ROLE_KEY: fakeJwt("service_role"),
      }),
    ).not.toThrow();
  });

  it.each([
    ["URL absente", { SUPABASE_SERVICE_ROLE_KEY: SECRET }, /NEXT_PUBLIC_SUPABASE_URL n'est pas définie/],
    ["clé absente", { NEXT_PUBLIC_SUPABASE_URL: URL_OK }, /SUPABASE_SERVICE_ROLE_KEY n'est pas définie/],
    ["clé vide", { NEXT_PUBLIC_SUPABASE_URL: URL_OK, SUPABASE_SERVICE_ROLE_KEY: "  " }, /n'est pas définie/],
    ["URL invalide", { NEXT_PUBLIC_SUPABASE_URL: "pas une url", SUPABASE_SERVICE_ROLE_KEY: SECRET }, /URL valide/],
    ["URL en http", { NEXT_PUBLIC_SUPABASE_URL: "http://exemple.supabase.co", SUPABASE_SERVICE_ROLE_KEY: SECRET }, /https/],
    ["clé publique", { NEXT_PUBLIC_SUPABASE_URL: URL_OK, SUPABASE_SERVICE_ROLE_KEY: fakeKey("publishable") }, /clé publique/],
    ["JWT anon", { NEXT_PUBLIC_SUPABASE_URL: URL_OK, SUPABASE_SERVICE_ROLE_KEY: fakeJwt("anon") }, /rôle « anon »/],
    ["format inconnu", { NEXT_PUBLIC_SUPABASE_URL: URL_OK, SUPABASE_SERVICE_ROLE_KEY: "n-importe-quoi" }, /format reconnu/],
  ])("refuse : %s", (_label, env, message) => {
    expect(() => createServiceClient(env)).toThrow(SupabaseConfigError);
    expect(() => createServiceClient(env)).toThrow(message);
  });

  it("n'inclut jamais la clé dans le message d'erreur", () => {
    const key = fakeKey("publishable", "TRES_SECRET_" + "y".repeat(20));
    try {
      createServiceClient({ NEXT_PUBLIC_SUPABASE_URL: URL_OK, SUPABASE_SERVICE_ROLE_KEY: key });
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).not.toContain("TRES_SECRET");
    }
  });

  it("lit process.env par défaut (clés vidées par le garde-fou des tests)", () => {
    expect(() => createServiceClient()).toThrow(SupabaseConfigError);
  });
});
