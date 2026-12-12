import { MarketDataError } from "./errors";
import type { Ticker } from "./types";

/** Ticker avec suffixe de place obligatoire (« MC.PA », « MT.AS ») : jamais de ticker nu. */
const TICKER_PATTERN = /^[A-Z0-9]+\.[A-Z]{2}$/;

export function isValidTicker(value: string): boolean {
  return TICKER_PATTERN.test(value);
}

/** Normalise (majuscules, espaces) et vérifie le format ; lève une erreur sinon. */
export function normalizeTicker(value: string): Ticker {
  const ticker = value.trim().toUpperCase();
  if (!isValidTicker(ticker)) {
    throw new MarketDataError(
      "invalid_ticker",
      `Ticker invalide « ${value} » : format attendu MNEMO.PA (ex. MC.PA) ou MT.AS.`,
    );
  }
  return ticker;
}
