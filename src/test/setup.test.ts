import { describe, expect, it, vi } from "vitest";
import { NetworkAccessInTestError } from "./network-guard";

describe("garde-fou réseau des tests", () => {
  it("bloque tout appel fetch non simulé", () => {
    expect(() => fetch("https://eodhd.com/api/user")).toThrow(
      NetworkAccessInTestError,
    );
  });

  it("laisse un test installer son propre faux fetch", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}"));
    const res = await fetch("https://example.test");
    expect(await res.json()).toEqual({});
  });

  it("masque les vraies clés d'API", () => {
    expect(process.env.EODHD_API_KEY).toBe("");
    expect(process.env.ANTHROPIC_API_KEY).toBe("");
    expect(process.env.SUPABASE_SERVICE_ROLE_KEY).toBe("");
  });
});
