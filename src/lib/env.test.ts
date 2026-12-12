import { describe, expect, it } from "vitest";
import { getCacheConfig, getEodhdConfig } from "./env";

const KEY = ["cle", "eodhd", "x".repeat(10)].join("-");

describe("getEodhdConfig", () => {
  it("lit la clé et le quota", () => {
    expect(getEodhdConfig({ EODHD_API_KEY: KEY, EODHD_DAILY_LIMIT: "100" })).toEqual({ apiKey: KEY, dailyLimit: 100 });
  });

  it("quota par défaut : 20 (offre gratuite)", () => {
    expect(getEodhdConfig({ EODHD_API_KEY: KEY }).dailyLimit).toBe(20);
    expect(getEodhdConfig({ EODHD_API_KEY: KEY, EODHD_DAILY_LIMIT: "" }).dailyLimit).toBe(20);
  });

  it("clé absente → erreur explicite, sans valeur dans le message", () => {
    expect(() => getEodhdConfig({})).toThrow(/EODHD_API_KEY/);
    expect(() => getEodhdConfig({ EODHD_API_KEY: "  " })).toThrow(/EODHD_API_KEY/);
  });

  it("quota invalide refusé", () => {
    expect(() => getEodhdConfig({ EODHD_API_KEY: KEY, EODHD_DAILY_LIMIT: "beaucoup" })).toThrow(/EODHD_DAILY_LIMIT/);
    expect(() => getEodhdConfig({ EODHD_API_KEY: KEY, EODHD_DAILY_LIMIT: "-1" })).toThrow(/EODHD_DAILY_LIMIT/);
  });
});

describe("getCacheConfig", () => {
  it("valeurs par défaut : 30 min et 365 jours", () => {
    expect(getCacheConfig({})).toEqual({ quoteTtlMinutes: 30, historyMaxDays: 365 });
  });

  it("lit les valeurs configurées", () => {
    expect(getCacheConfig({ QUOTE_TTL_MINUTES: "5", HISTORY_MAX_DAYS: "1825" })).toEqual({
      quoteTtlMinutes: 5,
      historyMaxDays: 1825,
    });
  });

  it("refuse 0 minute", () => {
    expect(() => getCacheConfig({ QUOTE_TTL_MINUTES: "0" })).toThrow(/QUOTE_TTL_MINUTES/);
  });
});
