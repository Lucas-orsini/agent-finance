/**
 * Contrat commun des fournisseurs de données de marché.
 * L'agent et la couche de cache ne dépendent que de ces types, jamais d'EODHD directement.
 */

import type { MarketDataErrorCode } from "./errors";

/** Ticker au format EODHD avec suffixe de place : « MC.PA », « MT.AS ». */
export type Ticker = string;

/** Date calendaire « YYYY-MM-DD ». */
export type IsoDate = string;

/** Cours différé d'une valeur. Les champs absents (ex. « NA » chez EODHD) valent null. */
export interface Quote {
  ticker: Ticker;
  price: number;
  open: number | null;
  high: number | null;
  low: number | null;
  previousClose: number | null;
  changePct: number | null;
  volume: number | null;
  /** Heure de la cotation fournie par la source (pas l'heure de récupération). */
  quoteTime: Date;
  source: string;
}

/** Bougie quotidienne. */
export interface DailyBar {
  ticker: Ticker;
  date: IsoDate;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number;
  adjustedClose: number | null;
  volume: number | null;
  source: string;
}

export interface UnavailableQuote {
  ticker: Ticker;
  reason: string;
  /** « na » : la source a répondu sans cours exploitable ; sinon le code de l'erreur. */
  code: MarketDataErrorCode | "na";
}

export interface QuotesResult {
  quotes: Quote[];
  /** Tickers demandés pour lesquels la source n'a pas renvoyé de cours exploitable. */
  unavailable: UnavailableQuote[];
}

/** Coût, en appels facturés, de chaque opération du fournisseur. */
export interface ProviderCosts {
  quotes(tickerCount: number): number;
  dailyPrices(): number;
}

export interface MarketDataProvider {
  /** Identifiant stable, utilisé comme clé dans api_usage (ex. « eodhd »). */
  readonly name: string;
  readonly costs: ProviderCosts;
  getQuotes(tickers: readonly Ticker[]): Promise<QuotesResult>;
  /** Bougies entre from et to inclus, triées par date croissante. */
  getDailyPrices(ticker: Ticker, from: IsoDate, to: IsoDate): Promise<DailyBar[]>;
}

/** Consommation du jour telle que la voit le fournisseur (requête gratuite). */
export interface ProviderUsage {
  /** Jour UTC auquel se rapporte le compteur. */
  day: IsoDate;
  /** Appels consommés ce jour-là. */
  used: number;
  /** Quota quotidien du compte. */
  dailyLimit: number;
  /** Appels bonus restants, utilisés automatiquement une fois le quota épuisé. */
  extraRemaining: number;
  /** Date brute du compteur chez le fournisseur, si fournie (affichage et diagnostic). */
  counterDate?: IsoDate | null;
}

export interface UsageReporter {
  getUsage(): Promise<ProviderUsage>;
}
