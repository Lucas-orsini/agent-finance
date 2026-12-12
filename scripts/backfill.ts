/**
 * Charge l'historique quotidien des valeurs du CAC 40 dans daily_prices.
 * Coût : 1 appel EODHD par valeur chargée (≈ 40 au premier lancement, pris sur le bonus
 * une fois le quota du jour atteint). Le coût prévu et le solde sont affichés, puis une
 * confirmation est demandée.
 *
 * Usage :
 *   npm run backfill                       # plan, coût, confirmation
 *   npm run backfill -- --dry-run          # plan et coût seulement (0 appel)
 *   npm run backfill -- --tickers MC.PA,OR.PA
 *   npm run backfill -- --force            # recharge aussi les valeurs déjà chargées
 *   npm run backfill -- --yes              # sans question
 *
 * Reprise : relancer la commande. Les valeurs dont l'historique est déjà chargé sont
 * ignorées (0 appel), sauf avec --force. L'écriture est un upsert : aucun doublon.
 */
import { parseArgs } from "node:util";
import { createServiceClient } from "../src/lib/db/create-service-client";
import { getHistoryBounds, upsertDailyBars } from "../src/lib/db/daily-prices";
import { SupabaseUsageStore } from "../src/lib/db/usage-store";
import { getCacheConfig, getEodhdConfig } from "../src/lib/env";
import { ApiBudget, utcDay } from "../src/lib/market/budget";
import { EodhdProvider } from "../src/lib/market/eodhd-provider";
import { MarketDataError } from "../src/lib/market/errors";
import { normalizeTicker } from "../src/lib/market/tickers";
import { confirm } from "./lib/confirm";

/** Un historique qui commence moins de 7 jours après la date de début est considéré complet. */
const COMPLETE_TOLERANCE_DAYS = 7;

function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return utcDay(d);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      yes: { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      force: { type: "boolean", default: false },
      tickers: { type: "string" },
    },
    strict: true,
  });

  const eodhd = getEodhdConfig();
  const { historyMaxDays } = getCacheConfig();
  const db = createServiceClient();
  const provider = new EodhdProvider({ apiKey: eodhd.apiKey });
  const store = new SupabaseUsageStore(db);

  // 1. Valeurs visées (en base : garantit que la clé étrangère de daily_prices existe).
  const { data: securities, error } = await db
    .from("securities")
    .select("ticker, name")
    .eq("in_cac40", true)
    .order("ticker");
  if (error) throw new Error(`Lecture de securities impossible : ${error.message}`);

  let targets = securities;
  if (values.tickers) {
    const wanted = new Set(values.tickers.split(",").map(normalizeTicker));
    const unknown = [...wanted].filter((t) => !securities.some((s) => s.ticker === t));
    if (unknown.length > 0) throw new Error(`Tickers absents du CAC 40 en base : ${unknown.join(", ")}`);
    targets = securities.filter((s) => wanted.has(s.ticker));
  }

  // 2. Période et valeurs déjà chargées.
  const to = utcDay(new Date());
  const from = addDays(to, -historyMaxDays);
  const bounds = await getHistoryBounds(db, targets.map((s) => s.ticker));
  const completeBefore = addDays(from, COMPLETE_TOLERANCE_DAYS);
  const toLoad = targets.filter((s) => {
    if (values.force) return true;
    const b = bounds.get(s.ticker);
    return !b || b.first > completeBefore;
  });
  const skipped = targets.length - toLoad.length;

  // 3. Coût prévu et solde (requête gratuite).
  const cost = toLoad.length * provider.costs.dailyPrices();
  const usage = await provider.getUsage();
  const dailyRemaining = Math.max(0, usage.dailyLimit - usage.used);
  const available = dailyRemaining + usage.extraRemaining;
  const fromDaily = Math.min(cost, dailyRemaining);
  const fromExtra = cost - fromDaily;

  console.log(`Backfill de l'historique quotidien (${from} → ${to}, ${historyMaxDays} jours)\n`);
  console.log(`  Valeurs visées          : ${targets.length}`);
  console.log(`  Déjà chargées (ignorées): ${skipped}${values.force ? " (--force : aucune ignorée)" : ""}`);
  console.log(`  À charger               : ${toLoad.length}`);
  if (toLoad.length > 0 && toLoad.length <= 40) {
    console.log(`    ${toLoad.map((s) => s.ticker).join(", ")}`);
  }
  console.log("");
  console.log(`  COÛT PRÉVU              : ${cost} appel(s) EODHD`);
  console.log(`  Solde actuel            : ${usage.used}/${usage.dailyLimit} utilisés aujourd'hui, ${dailyRemaining} restant(s) + ${usage.extraRemaining} bonus`);
  console.log(`  Répartition             : ${fromDaily} sur le quota du jour, ${fromExtra} sur le bonus`);
  console.log(`  Solde après             : ${dailyRemaining - fromDaily} restant(s) aujourd'hui + ${usage.extraRemaining - fromExtra} bonus\n`);

  if (cost === 0) {
    console.log("Rien à charger.");
    return;
  }
  if (cost > available) {
    console.error(`Solde insuffisant : ${cost} appels nécessaires, ${available} disponibles. Utiliser --tickers pour charger une partie.`);
    process.exitCode = 1;
    return;
  }
  if (fromDaily > 0 && dailyRemaining - fromDaily === 0) {
    console.log("Attention : le quota du jour sera épuisé ; l'agent servira des données en cache jusqu'à minuit GMT.\n");
  }
  if (values["dry-run"]) {
    console.log("--dry-run : aucun appel effectué.");
    return;
  }
  if (!(await confirm({ yes: values.yes, question: `Consommer ${cost} appel(s) EODHD ?` }))) {
    console.log("Annulé : aucun appel effectué.");
    return;
  }

  // 4. Chargement, une valeur à la fois. Budget vérifié avant chaque appel (bonus autorisé ici).
  const budget = new ApiBudget({
    provider: provider.name,
    store,
    dailyLimit: eodhd.dailyLimit,
    reporter: provider,
    allowExtra: true,
  });

  let loaded = 0;
  let rowsWritten = 0;
  const failures: string[] = [];
  for (const [index, security] of toLoad.entries()) {
    const prefix = `[${index + 1}/${toLoad.length}] ${security.ticker.padEnd(9)}`;
    const reservation = await budget.consume(provider.costs.dailyPrices());
    if (!reservation.allowed) {
      console.error(`${prefix} arrêt : ${reservation.reason}`);
      break;
    }
    try {
      const bars = await provider.getDailyPrices(security.ticker, from, to);
      rowsWritten += await upsertDailyBars(db, bars);
      loaded++;
      const range = bars.length > 0 ? `${bars[0]?.date} → ${bars.at(-1)?.date}` : "aucune donnée";
      console.log(`${prefix} ${String(bars.length).padStart(3)} séances (${range})`);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      failures.push(`${security.ticker} : ${message}`);
      console.error(`${prefix} échec : ${message}`);
      if (e instanceof MarketDataError && e.isFatalForBatch) {
        console.error("Erreur bloquante pour tout le compte : arrêt du backfill.");
        break;
      }
    }
  }

  // 5. Bilan.
  const after = await provider.getUsage().catch(() => null);
  console.log(`\nTerminé : ${loaded}/${toLoad.length} valeur(s) chargée(s), ${rowsWritten} ligne(s) écrite(s).`);
  if (after) {
    console.log(`Solde EODHD : ${after.used}/${after.dailyLimit} utilisés aujourd'hui, ${after.extraRemaining} bonus.`);
  }
  if (failures.length > 0) {
    console.error(`\n${failures.length} échec(s) :\n  ${failures.join("\n  ")}`);
    console.error("Relancer la commande pour reprendre : les valeurs déjà chargées seront ignorées.");
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
