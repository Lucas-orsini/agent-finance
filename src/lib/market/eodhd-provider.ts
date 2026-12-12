import { z } from "zod";
import { MarketDataError, type MarketDataErrorCode } from "./errors";
import { normalizeTicker } from "./tickers";
import type {
  DailyBar,
  IsoDate,
  MarketDataProvider,
  ProviderUsage,
  Quote,
  QuotesResult,
  Ticker,
  UsageReporter,
} from "./types";

const DEFAULT_BASE_URL = "https://eodhd.com/api";
const DEFAULT_TIMEOUT_MS = 10_000;
/** Tickers par requête real-time (« 15–20 max conseillé ») ; le coût reste 1 appel PAR ticker. */
export const EODHD_MAX_TICKERS_PER_REQUEST = 15;

export const EODHD_SOURCE_REALTIME = "eodhd:real-time";
export const EODHD_SOURCE_EOD = "eodhd:eod";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// ---------------------------------------------------------------------------
// Schémas des réponses EODHD
// ---------------------------------------------------------------------------

/** Nombre facultatif : « NA », chaîne vide, null ou absent → null ; « 12.5 » → 12.5. */
const nullableNumber = z.preprocess((value) => {
  if (value === null || value === undefined || value === "" || value === "NA") return null;
  if (typeof value === "string") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return value;
}, z.number().nullable());

const realTimeItemSchema = z.looseObject({
  code: z.string(),
  timestamp: nullableNumber,
  gmtoffset: nullableNumber,
  open: nullableNumber,
  high: nullableNumber,
  low: nullableNumber,
  close: nullableNumber,
  volume: nullableNumber,
  previousClose: nullableNumber,
  change: nullableNumber,
  change_p: nullableNumber,
});
type RealTimeItem = z.infer<typeof realTimeItemSchema>;

/** Un objet pour un ticker, un tableau pour plusieurs. */
const realTimeResponseSchema = z.union([realTimeItemSchema, z.array(realTimeItemSchema)]);

const eodResponseSchema = z.array(
  z.looseObject({
    date: z.string().regex(ISO_DATE),
    open: nullableNumber,
    high: nullableNumber,
    low: nullableNumber,
    close: nullableNumber,
    adjusted_close: nullableNumber,
    volume: nullableNumber,
  }),
);

const userResponseSchema = z.looseObject({
  dailyRateLimit: nullableNumber,
  apiRequests: nullableNumber,
  apiRequestsDate: z.string().nullish(),
  extraLimit: nullableNumber,
});

// ---------------------------------------------------------------------------
// Fournisseur
// ---------------------------------------------------------------------------

export interface EodhdProviderOptions {
  apiKey: string;
  baseUrl?: string;
  timeoutMs?: number;
  /** Injection pour les tests ; par défaut le fetch global, résolu à chaque appel. */
  fetch?: typeof fetch;
  /** Horloge injectable (jour UTC du compteur). */
  now?: () => Date;
}

export class EodhdProvider implements MarketDataProvider, UsageReporter {
  readonly name = "eodhd";
  readonly costs = {
    quotes: (tickerCount: number) => tickerCount,
    dailyPrices: () => 1,
  };

  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch | undefined;
  private readonly now: () => Date;

  constructor(options: EodhdProviderOptions) {
    if (!options.apiKey.trim()) {
      throw new MarketDataError("unauthorized", "Clé EODHD absente (EODHD_API_KEY).");
    }
    this.apiKey = options.apiKey.trim();
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchFn = options.fetch;
    this.now = options.now ?? (() => new Date());
  }

  /**
   * Cours différés. Coût : 1 appel par ticker (même groupés dans une requête).
   * Ne lève une erreur que pour un ticker mal formé (avant tout appel) : les échecs
   * réseau/HTTP sont renvoyés dans `unavailable`, avec leur code, pour que l'appelant
   * puisse servir la dernière valeur connue.
   */
  async getQuotes(tickers: readonly Ticker[]): Promise<QuotesResult> {
    const wanted = [...new Set(tickers.map(normalizeTicker))];
    const result: QuotesResult = { quotes: [], unavailable: [] };

    for (let i = 0; i < wanted.length; i += EODHD_MAX_TICKERS_PER_REQUEST) {
      const chunk = wanted.slice(i, i + EODHD_MAX_TICKERS_PER_REQUEST);
      const [first, ...others] = chunk as [Ticker, ...Ticker[]];
      const params: Record<string, string> = {};
      if (others.length > 0) params.s = others.join(",");

      let body: unknown;
      try {
        body = await this.request(`real-time/${encodeURIComponent(first)}`, params);
      } catch (error) {
        const e = toMarketDataError(error);
        result.unavailable.push(...chunk.map((ticker) => ({ ticker, reason: e.message, code: e.code })));
        continue;
      }

      const parsed = realTimeResponseSchema.safeParse(body);
      if (!parsed.success) {
        result.unavailable.push(
          ...chunk.map((ticker) => ({
            ticker,
            reason: "Réponse EODHD real-time inattendue.",
            code: "bad_response" as const,
          })),
        );
        continue;
      }

      const items = Array.isArray(parsed.data) ? parsed.data : [parsed.data];
      const byCode = new Map(items.map((item) => [item.code.trim().toUpperCase(), item]));
      for (const ticker of chunk) {
        // Avec un seul ticker demandé, on accepte la réponse même si le code diffère légèrement.
        const item = byCode.get(ticker) ?? (chunk.length === 1 ? items[0] : undefined);
        const quote = item ? toQuote(ticker, item) : null;
        if (quote) {
          result.quotes.push(quote);
        } else {
          result.unavailable.push({
            ticker,
            reason: item ? "Cours non disponible (valeurs « NA »)." : "Ticker absent de la réponse EODHD.",
            code: "na",
          });
        }
      }
    }

    return result;
  }

  /** Historique quotidien entre from et to inclus. Coût : 1 appel, quelle que soit la période. */
  async getDailyPrices(ticker: Ticker, from: IsoDate, to: IsoDate): Promise<DailyBar[]> {
    const symbol = normalizeTicker(ticker);
    assertIsoDate(from, "from");
    assertIsoDate(to, "to");
    if (from > to) {
      throw new RangeError(`Période invalide : from (${from}) est après to (${to}).`);
    }

    const body = await this.request(`eod/${encodeURIComponent(symbol)}`, { from, to, period: "d" });
    const parsed = eodResponseSchema.safeParse(body);
    if (!parsed.success) {
      throw new MarketDataError("bad_response", `Réponse EODHD eod inattendue pour ${symbol}.`);
    }

    return parsed.data
      .filter((row) => row.close !== null && row.close > 0 && row.date >= from && row.date <= to)
      .map((row) => ({
        ticker: symbol,
        date: row.date,
        open: row.open,
        high: row.high,
        low: row.low,
        close: row.close as number,
        adjustedClose: row.adjusted_close,
        volume: row.volume,
        source: EODHD_SOURCE_EOD,
      }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  /**
   * Solde du compte via /api/user (gratuit : ne consomme aucun appel).
   * EODHD remet son compteur à zéro au premier appel après minuit GMT : si
   * apiRequestsDate n'est pas le jour UTC courant, aucun appel n'a encore été fait aujourd'hui.
   */
  async getUsage(): Promise<ProviderUsage> {
    const body = await this.request("user", {});
    const parsed = userResponseSchema.safeParse(body);
    if (!parsed.success || parsed.data.dailyRateLimit === null || parsed.data.apiRequests === null) {
      throw new MarketDataError("bad_response", "Réponse EODHD /api/user inattendue.");
    }
    const today = this.now().toISOString().slice(0, 10);
    const counterDay = parsed.data.apiRequestsDate?.slice(0, 10);
    return {
      day: today,
      used: counterDay === today ? parsed.data.apiRequests : 0,
      dailyLimit: parsed.data.dailyRateLimit,
      extraRemaining: parsed.data.extraLimit ?? 0,
      counterDate: counterDay ?? null,
    };
  }

  // -------------------------------------------------------------------------

  private async request(path: string, params: Record<string, string>): Promise<unknown> {
    const url = new URL(`${this.baseUrl}/${path}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    url.searchParams.set("fmt", "json");
    url.searchParams.set("api_token", this.apiKey);

    // Libellé sans la clé, seul utilisé dans les messages d'erreur.
    const label = `EODHD /${path}`;
    const fetchFn = this.fetchFn ?? globalThis.fetch;

    let response: Response;
    try {
      response = await fetchFn(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      if (isTimeout(error)) {
        throw new MarketDataError("timeout", `${label} : pas de réponse après ${this.timeoutMs} ms.`);
      }
      throw new MarketDataError("network", `${label} : erreur réseau (${this.redact(errorText(error))}).`);
    }

    if (!response.ok) {
      throw httpError(response, label);
    }

    let text: string;
    try {
      text = await response.text();
    } catch (error) {
      if (isTimeout(error)) {
        throw new MarketDataError("timeout", `${label} : réponse interrompue après ${this.timeoutMs} ms.`);
      }
      throw new MarketDataError("network", `${label} : lecture de la réponse impossible.`);
    }

    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new MarketDataError("bad_response", `${label} : la réponse n'est pas du JSON.`);
    }
  }

  private redact(text: string): string {
    return text.split(this.apiKey).join("***");
  }
}

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------

function toQuote(ticker: Ticker, item: RealTimeItem): Quote | null {
  if (item.close === null || item.close <= 0 || item.timestamp === null || item.timestamp <= 0) {
    return null;
  }
  return {
    ticker,
    price: item.close,
    open: item.open,
    high: item.high,
    low: item.low,
    previousClose: item.previousClose,
    changePct: item.change_p,
    volume: item.volume,
    quoteTime: new Date(item.timestamp * 1000),
    source: EODHD_SOURCE_REALTIME,
  };
}

function httpError(response: Response, label: string): MarketDataError {
  const status = response.status;
  const map: Partial<Record<number, [MarketDataErrorCode, string]>> = {
    401: ["unauthorized", "clé d'API absente ou invalide"],
    402: ["quota_exceeded", "quota du jour et appels bonus épuisés"],
    404: ["not_found", "ressource introuvable (ticker inconnu ?)"],
    429: ["rate_limited", "trop de requêtes, réessayer plus tard"],
  };
  const [code, text] = map[status] ?? (["http", `statut HTTP inattendu`] as const);
  const retryAfter = Number(response.headers.get("retry-after"));
  return new MarketDataError(code, `${label} : ${text} (HTTP ${status}).`, {
    status,
    ...(Number.isFinite(retryAfter) && retryAfter > 0 ? { retryAfterSeconds: retryAfter } : {}),
  });
}

function toMarketDataError(error: unknown): MarketDataError {
  return error instanceof MarketDataError
    ? error
    : new MarketDataError("network", `Erreur inattendue : ${errorText(error)}`);
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function assertIsoDate(value: string, name: string): void {
  if (!ISO_DATE.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
    throw new RangeError(`Date ${name} invalide « ${value} » : format attendu YYYY-MM-DD.`);
  }
}
