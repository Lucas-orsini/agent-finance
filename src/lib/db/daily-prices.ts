import type { DailyBar, IsoDate, Ticker } from "../market/types";
import type { Db } from "./create-service-client";
import type { TablesInsert } from "./database.types";

/** Taille des lots d'upsert (1 an ≈ 255 séances par valeur). */
const UPSERT_BATCH = 500;

/** Enregistre des bougies (upsert sur ticker + date) ; renvoie le nombre de lignes écrites. */
export async function upsertDailyBars(db: Db, bars: readonly DailyBar[]): Promise<number> {
  const fetchedAt = new Date().toISOString();
  const rows: TablesInsert<"daily_prices">[] = bars.map((bar) => ({
    ticker: bar.ticker,
    date: bar.date,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    adjusted_close: bar.adjustedClose,
    volume: bar.volume === null ? null : Math.round(bar.volume),
    source: bar.source,
    fetched_at: fetchedAt,
  }));

  for (let i = 0; i < rows.length; i += UPSERT_BATCH) {
    const { error } = await db
      .from("daily_prices")
      .upsert(rows.slice(i, i + UPSERT_BATCH), { onConflict: "ticker,date" });
    if (error) throw new Error(`Écriture dans daily_prices impossible : ${error.message}`);
  }
  return rows.length;
}

export interface HistoryBounds {
  first: IsoDate;
  last: IsoDate;
}

/** Première et dernière date connues par ticker (tickers sans historique : absents). */
export async function getHistoryBounds(
  db: Db,
  tickers: readonly Ticker[],
): Promise<Map<Ticker, HistoryBounds>> {
  const bounds = new Map<Ticker, HistoryBounds>();
  for (const ticker of tickers) {
    const first = await db
      .from("daily_prices")
      .select("date")
      .eq("ticker", ticker)
      .order("date", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (first.error) throw new Error(`Lecture de daily_prices impossible : ${first.error.message}`);
    if (!first.data) continue;

    const last = await db
      .from("daily_prices")
      .select("date")
      .eq("ticker", ticker)
      .order("date", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (last.error) throw new Error(`Lecture de daily_prices impossible : ${last.error.message}`);

    bounds.set(ticker, { first: first.data.date, last: last.data?.date ?? first.data.date });
  }
  return bounds;
}
