import { MarketDataError } from "./errors";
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

export type FakeCall =
  | { method: "getQuotes"; tickers: Ticker[] }
  | { method: "getDailyPrices"; ticker: Ticker; from: IsoDate; to: IsoDate }
  | { method: "getUsage" };

/**
 * Faux fournisseur pour les tests : aucune requête réseau. Il renvoie les données
 * qu'on lui a données et enregistre chaque appel pour vérifier ce qui aurait été facturé.
 */
export class FakeMarketDataProvider implements MarketDataProvider, UsageReporter {
  readonly name: string;
  readonly costs = {
    quotes: (tickerCount: number) => tickerCount,
    dailyPrices: () => 1,
  };

  readonly calls: FakeCall[] = [];
  readonly quotes = new Map<Ticker, Quote>();
  readonly bars = new Map<Ticker, DailyBar[]>();
  /** Erreur à lever au prochain appel facturable (puis remise à undefined). */
  nextError: MarketDataError | undefined;
  /** Solde renvoyé par getUsage ; une erreur pour simuler /api/user indisponible. */
  usage: ProviderUsage | MarketDataError = {
    day: "1970-01-01",
    used: 0,
    dailyLimit: 20,
    extraRemaining: 0,
  };

  constructor(name = "fake") {
    this.name = name;
  }

  setQuote(quote: Quote): this {
    this.quotes.set(quote.ticker, quote);
    return this;
  }

  setBars(ticker: Ticker, bars: DailyBar[]): this {
    this.bars.set(ticker, [...bars].sort((a, b) => a.date.localeCompare(b.date)));
    return this;
  }

  /** Nombre total d'appels facturés (1 par ticker pour les cours, 1 par historique). */
  get billedCalls(): number {
    return this.calls.reduce((sum, call) => {
      if (call.method === "getQuotes") return sum + this.costs.quotes(call.tickers.length);
      if (call.method === "getDailyPrices") return sum + this.costs.dailyPrices();
      return sum;
    }, 0);
  }

  async getQuotes(tickers: readonly Ticker[]): Promise<QuotesResult> {
    const wanted = [...new Set(tickers.map(normalizeTicker))];
    this.calls.push({ method: "getQuotes", tickers: wanted });
    const error = this.takeError();
    if (error) {
      return {
        quotes: [],
        unavailable: wanted.map((ticker) => ({ ticker, reason: error.message, code: error.code })),
      };
    }
    const result: QuotesResult = { quotes: [], unavailable: [] };
    for (const ticker of wanted) {
      const quote = this.quotes.get(ticker);
      if (quote) result.quotes.push({ ...quote });
      else result.unavailable.push({ ticker, reason: "Cours non disponible (valeurs « NA »).", code: "na" });
    }
    return result;
  }

  async getDailyPrices(ticker: Ticker, from: IsoDate, to: IsoDate): Promise<DailyBar[]> {
    const symbol = normalizeTicker(ticker);
    this.calls.push({ method: "getDailyPrices", ticker: symbol, from, to });
    const error = this.takeError();
    if (error) throw error;
    return (this.bars.get(symbol) ?? [])
      .filter((bar) => bar.date >= from && bar.date <= to)
      .map((bar) => ({ ...bar }));
  }

  async getUsage(): Promise<ProviderUsage> {
    this.calls.push({ method: "getUsage" });
    if (this.usage instanceof MarketDataError) throw this.usage;
    return { ...this.usage };
  }

  private takeError(): MarketDataError | undefined {
    const error = this.nextError;
    this.nextError = undefined;
    return error;
  }
}
