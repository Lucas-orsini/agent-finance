import { describe, expect, it, vi } from "vitest";
import { MarketDataError } from "./errors";
import { EODHD_MAX_TICKERS_PER_REQUEST, EodhdProvider } from "./eodhd-provider";

// Fausse clé construite à l'exécution (aucun littéral au format d'un vrai secret).
const API_KEY = ["test", "key", "z".repeat(12)].join("-");

/** Faux fetch qui renvoie les réponses données, dans l'ordre, et garde les URL demandées. */
function fakeFetch(...responses: (Response | Error | (() => Promise<Response>))[]) {
  const urls: URL[] = [];
  const fn = vi.fn(async (input: string | URL | Request) => {
    urls.push(new URL(String(input)));
    const next = responses.shift();
    if (next === undefined) throw new Error("Réponse non prévue par le test");
    if (next instanceof Error) throw next;
    if (typeof next === "function") return next();
    return next;
  });
  return { fn: fn as unknown as typeof fetch, urls, calls: () => fn.mock.calls.length };
}

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" }, ...init });

const rt = (code: string, overrides: Record<string, unknown> = {}) => ({
  code,
  timestamp: 1_765_380_600, // 2025-12-10T15:30:00Z
  gmtoffset: 0,
  open: 600.1,
  high: 610.5,
  low: 598.2,
  close: 605.3,
  volume: 123_456,
  previousClose: 601,
  change: 4.3,
  change_p: 0.7155,
  ...overrides,
});

const NOW = new Date("2026-12-12T10:00:00Z");
const provider = (f: typeof fetch, timeoutMs?: number) =>
  new EodhdProvider({ apiKey: API_KEY, fetch: f, now: () => NOW, ...(timeoutMs ? { timeoutMs } : {}) });

describe("EodhdProvider.getQuotes", () => {
  it("lit une réponse objet (un seul ticker)", async () => {
    const f = fakeFetch(json(rt("MC.PA")));
    const result = await provider(f.fn).getQuotes(["mc.pa"]);

    expect(result.unavailable).toEqual([]);
    expect(result.quotes).toEqual([
      {
        ticker: "MC.PA",
        price: 605.3,
        open: 600.1,
        high: 610.5,
        low: 598.2,
        previousClose: 601,
        changePct: 0.7155,
        volume: 123_456,
        quoteTime: new Date(1_765_380_600 * 1000),
        source: "eodhd:real-time",
      },
    ]);
    const url = f.urls[0]!;
    expect(url.pathname).toBe("/api/real-time/MC.PA");
    expect(url.searchParams.get("fmt")).toBe("json");
    expect(url.searchParams.get("api_token")).toBe(API_KEY);
    expect(url.searchParams.has("s")).toBe(false);
  });

  it("lit une réponse tableau et groupe les tickers avec s=", async () => {
    const f = fakeFetch(json([rt("MC.PA"), rt("OR.PA", { close: 380.25 })]));
    const result = await provider(f.fn).getQuotes(["MC.PA", "OR.PA"]);

    expect(f.calls()).toBe(1);
    expect(f.urls[0]!.pathname).toBe("/api/real-time/MC.PA");
    expect(f.urls[0]!.searchParams.get("s")).toBe("OR.PA");
    expect(result.quotes.map((q) => [q.ticker, q.price])).toEqual([
      ["MC.PA", 605.3],
      ["OR.PA", 380.25],
    ]);
  });

  it("traite les « NA » comme absents ; sans cours ni horodatage la valeur est indisponible", async () => {
    const f = fakeFetch(
      json([
        rt("MC.PA", { open: "NA", high: "NA", volume: "NA", change_p: "NA" }),
        rt("OR.PA", { close: "NA" }),
        rt("AI.PA", { timestamp: "NA" }),
      ]),
    );
    const result = await provider(f.fn).getQuotes(["MC.PA", "OR.PA", "AI.PA"]);

    expect(result.quotes).toHaveLength(1);
    expect(result.quotes[0]).toMatchObject({ ticker: "MC.PA", price: 605.3, open: null, high: null, volume: null, changePct: null });
    expect(result.unavailable).toEqual([
      { ticker: "OR.PA", reason: expect.stringContaining("NA"), code: "na" },
      { ticker: "AI.PA", reason: expect.stringContaining("NA"), code: "na" },
    ]);
  });

  it("accepte les nombres envoyés sous forme de chaîne", async () => {
    const f = fakeFetch(json(rt("MC.PA", { close: "605.30", timestamp: "1765380600" })));
    const result = await provider(f.fn).getQuotes(["MC.PA"]);
    expect(result.quotes[0]?.price).toBe(605.3);
  });

  it("signale un ticker absent de la réponse groupée", async () => {
    const f = fakeFetch(json([rt("MC.PA")]));
    const result = await provider(f.fn).getQuotes(["MC.PA", "OR.PA"]);
    expect(result.unavailable).toEqual([{ ticker: "OR.PA", reason: expect.stringContaining("absent"), code: "na" }]);
  });

  it(`découpe en requêtes de ${EODHD_MAX_TICKERS_PER_REQUEST} tickers maximum et dédoublonne`, async () => {
    const tickers = Array.from({ length: 20 }, (_, i) => `T${i}.PA`);
    const f = fakeFetch(json(tickers.slice(0, 15).map((t) => rt(t))), json(tickers.slice(15).map((t) => rt(t))));
    const result = await provider(f.fn).getQuotes([...tickers, "T0.PA"]);

    expect(f.calls()).toBe(2);
    expect(f.urls[0]!.searchParams.get("s")!.split(",")).toHaveLength(14);
    expect(f.urls[1]!.pathname).toBe("/api/real-time/T15.PA");
    expect(result.quotes).toHaveLength(20);
  });

  it("refuse un ticker sans suffixe AVANT tout appel (risque d'homonyme américain)", async () => {
    const f = fakeFetch();
    await expect(provider(f.fn).getQuotes(["MC"])).rejects.toMatchObject({ code: "invalid_ticker" });
    expect(f.calls()).toBe(0);
  });

  it.each([
    [401, "unauthorized"],
    [402, "quota_exceeded"],
    [404, "not_found"],
    [429, "rate_limited"],
    [500, "http"],
  ] as const)("HTTP %i → indisponible avec le code %s (pas d'exception)", async (status, code) => {
    const f = fakeFetch(new Response("erreur", { status }));
    const result = await provider(f.fn).getQuotes(["MC.PA", "OR.PA"]);
    expect(result.quotes).toEqual([]);
    expect(result.unavailable.map((u) => u.code)).toEqual([code, code]);
    expect(result.unavailable[0]!.reason).not.toContain(API_KEY);
  });

  it("une réponse illisible rend les valeurs indisponibles", async () => {
    const f = fakeFetch(new Response("<html>maintenance</html>", { status: 200 }));
    const result = await provider(f.fn).getQuotes(["MC.PA"]);
    expect(result.unavailable[0]?.code).toBe("bad_response");
  });
});

describe("EodhdProvider.getDailyPrices", () => {
  const rows = [
    { date: "2026-12-09", open: 600, high: 606, low: 597, close: 603, adjusted_close: 603, volume: 1000 },
    { date: "2026-12-08", open: 598, high: 602, low: 590, close: 600, adjusted_close: 599.5, volume: "NA" },
    { date: "2026-12-10", open: "NA", high: "NA", low: "NA", close: "NA", adjusted_close: "NA", volume: "NA" },
  ];

  it("lit l'historique, ignore les clôtures absentes et trie par date", async () => {
    const f = fakeFetch(json(rows));
    const bars = await provider(f.fn).getDailyPrices("MC.PA", "2026-12-01", "2026-12-10");

    const url = f.urls[0]!;
    expect(url.pathname).toBe("/api/eod/MC.PA");
    expect(url.searchParams.get("from")).toBe("2026-12-01");
    expect(url.searchParams.get("to")).toBe("2026-12-10");
    expect(bars.map((b) => b.date)).toEqual(["2026-12-08", "2026-12-09"]);
    expect(bars[0]).toEqual({
      ticker: "MC.PA",
      date: "2026-12-08",
      open: 598,
      high: 602,
      low: 590,
      close: 600,
      adjustedClose: 599.5,
      volume: null,
      source: "eodhd:eod",
    });
  });

  it("renvoie un tableau vide sans erreur", async () => {
    const f = fakeFetch(json([]));
    await expect(provider(f.fn).getDailyPrices("MC.PA", "2026-12-01", "2026-12-10")).resolves.toEqual([]);
  });

  it.each([
    [401, "unauthorized"],
    [402, "quota_exceeded"],
    [404, "not_found"],
    [429, "rate_limited"],
  ] as const)("HTTP %i → MarketDataError %s", async (status, code) => {
    const f = fakeFetch(new Response("", { status, headers: status === 429 ? { "Retry-After": "30" } : {} }));
    const error = await provider(f.fn)
      .getDailyPrices("MC.PA", "2026-12-01", "2026-12-10")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MarketDataError);
    expect(error).toMatchObject({ code, status });
    expect((error as Error).message).not.toContain(API_KEY);
    if (status === 429) expect(error).toMatchObject({ retryAfterSeconds: 30 });
  });

  it("refuse une période invalide sans appel", async () => {
    const f = fakeFetch();
    await expect(provider(f.fn).getDailyPrices("MC.PA", "2026-12-10", "2026-12-01")).rejects.toThrow(RangeError);
    await expect(provider(f.fn).getDailyPrices("MC.PA", "10/12/2026", "2026-12-11")).rejects.toThrow(RangeError);
    expect(f.calls()).toBe(0);
  });
});

describe("EodhdProvider : délais et réseau", () => {
  it("abandonne après le délai maximal (timeout)", async () => {
    const hang = () =>
      new Promise<Response>((_, reject) => {
        // Simule le comportement de fetch quand le signal AbortSignal.timeout se déclenche.
        setTimeout(() => reject(new DOMException("timeout", "TimeoutError")), 5);
      });
    const f = fakeFetch(hang);
    await expect(provider(f.fn, 50).getDailyPrices("MC.PA", "2026-12-01", "2026-12-10")).rejects.toMatchObject({
      code: "timeout",
    });
  });

  it("transmet un signal d'annulation à fetch", async () => {
    let signal: AbortSignal | undefined;
    const f = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return json([]);
    });
    await provider(f as unknown as typeof fetch).getDailyPrices("MC.PA", "2026-12-01", "2026-12-10");
    expect(signal).toBeInstanceOf(AbortSignal);
  });

  it("erreur réseau : la clé n'apparaît jamais dans le message", async () => {
    const f = fakeFetch(new TypeError(`fetch failed for https://eodhd.com/api/eod/MC.PA?api_token=${API_KEY}`));
    const error = (await provider(f.fn)
      .getDailyPrices("MC.PA", "2026-12-01", "2026-12-10")
      .catch((e: unknown) => e)) as MarketDataError;
    expect(error).toBeInstanceOf(MarketDataError);
    expect(error.code).toBe("network");
    expect(error.message).not.toContain(API_KEY);
    expect(error.message).toContain("***");
  });

  it("utilise le fetch global (bloqué dans les tests) quand aucun n'est injecté", async () => {
    const p = new EodhdProvider({ apiKey: API_KEY });
    await expect(p.getDailyPrices("MC.PA", "2026-12-01", "2026-12-10")).rejects.toMatchObject({ code: "network" });
  });

  it("refuse une clé vide", () => {
    expect(() => new EodhdProvider({ apiKey: " " })).toThrow(MarketDataError);
  });
});

describe("EodhdProvider.getUsage (/api/user, gratuit)", () => {
  const user = (overrides: Record<string, unknown> = {}) =>
    json({ name: "x", dailyRateLimit: 20, apiRequests: 7, apiRequestsDate: "2026-12-12", extraLimit: 480, ...overrides });

  it("lit le solde du jour", async () => {
    const f = fakeFetch(user());
    await expect(provider(f.fn).getUsage()).resolves.toEqual({
      day: "2026-12-12",
      used: 7,
      dailyLimit: 20,
      extraRemaining: 480,
      counterDate: "2026-12-12",
    });
    expect(f.urls[0]!.pathname).toBe("/api/user");
  });

  it("compteur daté de la veille (pas encore remis à zéro) → 0 appel aujourd'hui", async () => {
    const f = fakeFetch(user({ apiRequests: 19, apiRequestsDate: "2026-12-11" }));
    await expect(provider(f.fn).getUsage()).resolves.toMatchObject({ used: 0, counterDate: "2026-12-11" });
  });

  it("réponse incomplète → bad_response", async () => {
    const f = fakeFetch(json({ name: "x" }));
    await expect(provider(f.fn).getUsage()).rejects.toMatchObject({ code: "bad_response" });
  });
});
