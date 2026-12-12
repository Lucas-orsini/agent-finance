import { describe, expect, it, vi } from "vitest";
import { ApiBudget, InMemoryUsageStore, utcDay } from "./budget";
import { MarketDataError } from "./errors";
import { FakeMarketDataProvider } from "./fake-provider";

const NOW = new Date("2026-12-12T10:00:00Z");
const DAY = "2026-12-12";

function setup(options: { used?: number; extra?: number; accountLimit?: number; allowExtra?: boolean; dailyLimit?: number } = {}) {
  const store = new InMemoryUsageStore();
  const reporter = new FakeMarketDataProvider("eodhd");
  reporter.usage = { day: DAY, used: options.used ?? 0, dailyLimit: options.accountLimit ?? 20, extraRemaining: options.extra ?? 0 };
  const budget = new ApiBudget({
    provider: "eodhd",
    store,
    reporter,
    dailyLimit: options.dailyLimit ?? 20,
    allowExtra: options.allowExtra ?? false,
    now: () => NOW,
  });
  return { store, reporter, budget };
}

describe("utcDay", () => {
  it("raisonne en jour UTC (remise à zéro EODHD à minuit GMT)", () => {
    // 00:30 à Paris le 13 = encore le 12 en UTC.
    expect(utcDay(new Date("2026-12-12T23:30:00Z"))).toBe("2026-12-12");
    expect(utcDay(new Date("2026-12-13T00:00:00Z"))).toBe("2026-12-13");
  });
});

describe("ApiBudget", () => {
  it("autorise un appel dans le budget et le réserve dans le journal", async () => {
    const { budget, store } = setup({ used: 5 });
    const result = await budget.consume(3);
    expect(result.allowed).toBe(true);
    expect(result.status).toMatchObject({ used: 8, remaining: 12, limit: 20, source: "provider" });
    expect(await store.getCalls("eodhd", DAY)).toBe(8);
  });

  it("refuse sans rien réserver quand le budget est insuffisant", async () => {
    const { budget, store } = setup({ used: 19 });
    const result = await budget.consume(2);
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toContain("insuffisant");
    expect(await store.getCalls("eodhd", DAY)).toBe(19);
  });

  it("budget épuisé : 0 restant", async () => {
    const { budget } = setup({ used: 20 });
    expect((await budget.status()).remaining).toBe(0);
    expect((await budget.consume(1)).allowed).toBe(false);
  });

  it("consulte le fournisseur avant chaque réservation", async () => {
    const { budget, reporter } = setup();
    await budget.consume(1);
    await budget.consume(1);
    expect(reporter.calls.filter((c) => c.method === "getUsage")).toHaveLength(2);
  });

  it("ne descend jamais sous le journal local (appels réservés mais pas encore vus par EODHD)", async () => {
    const { budget, store } = setup({ used: 3 });
    await store.increment("eodhd", 10, DAY);
    expect((await budget.status()).used).toBe(10);
  });

  it("s'aligne sur le fournisseur quand il a vu plus d'appels (scripts, autre environnement)", async () => {
    const { budget, store } = setup({ used: 15 });
    await store.increment("eodhd", 2, DAY);
    expect((await budget.status()).used).toBe(15);
    expect(await store.getCalls("eodhd", DAY)).toBe(15);
  });

  it("applique le plus petit quota entre la configuration et le compte", async () => {
    expect((await setup({ dailyLimit: 10 }).budget.status()).limit).toBe(10);
    expect((await setup({ dailyLimit: 100, accountLimit: 20 }).budget.status()).limit).toBe(20);
  });

  it("n'utilise pas le bonus par défaut", async () => {
    const { budget } = setup({ used: 20, extra: 500 });
    const status = await budget.status();
    expect(status).toMatchObject({ remaining: 0, extraRemaining: 500 });
  });

  it("utilise le bonus si allowExtra (backfill)", async () => {
    const { budget } = setup({ used: 25, extra: 35, allowExtra: true });
    expect((await budget.status()).remaining).toBe(35);
    expect((await budget.consume(35)).allowed).toBe(true);
  });

  it("se rabat sur le journal local si le fournisseur ne répond pas", async () => {
    const { store, reporter } = setup();
    const onReporterError = vi.fn();
    reporter.usage = new MarketDataError("timeout", "pas de réponse");
    const fallback = new ApiBudget({ provider: "eodhd", store, reporter, dailyLimit: 20, now: () => NOW, onReporterError });
    await store.increment("eodhd", 18, DAY);

    const status = await fallback.status();
    expect(status).toMatchObject({ used: 18, remaining: 2, source: "local", extraRemaining: null });
    expect(onReporterError).toHaveBeenCalledOnce();
    expect((await fallback.consume(3)).allowed).toBe(false);
  });

  it("ignore un compteur fournisseur daté d'un autre jour", async () => {
    const { budget, reporter } = setup();
    reporter.usage = { day: "2026-12-11", used: 19, dailyLimit: 20, extraRemaining: 0 };
    expect((await budget.status()).used).toBe(0);
  });

  it("sans fournisseur : journal local seul", async () => {
    const store = new InMemoryUsageStore();
    const budget = new ApiBudget({ provider: "eodhd", store, dailyLimit: 20, now: () => NOW });
    await store.increment("eodhd", 20, DAY);
    expect((await budget.consume(1)).allowed).toBe(false);
  });

  it("refuse un coût invalide", async () => {
    const { budget } = setup();
    await expect(budget.consume(0)).rejects.toThrow(RangeError);
    await expect(budget.consume(1.5)).rejects.toThrow(RangeError);
  });
});
