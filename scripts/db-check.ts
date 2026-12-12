/**
 * Contrôle de la base Supabase distante, en lecture seule (0 appel EODHD, aucune écriture).
 * Usage : npm run db:check
 */
import { createServiceClient } from "../src/lib/db/create-service-client";

const TABLES = ["securities", "daily_prices", "quotes_cache", "api_usage"] as const;

async function main(): Promise<void> {
  const db = createServiceClient();
  let failures = 0;
  const check = (ok: boolean, message: string) => {
    console.log(`${ok ? "OK  " : "FAIL"} ${message}`);
    if (!ok) failures++;
  };

  for (const table of TABLES) {
    const { count, error } = await db.from(table).select("*", { count: "exact", head: true });
    check(!error, `table ${table} accessible${error ? ` : ${error.message}` : ` (${count ?? 0} lignes)`}`);
  }

  const { data, error } = await db
    .from("securities")
    .select("ticker, name, exchange, aliases")
    .eq("in_cac40", true)
    .order("ticker");
  if (error) throw new Error(`Lecture de securities impossible : ${error.message}`);

  check(data.length === 40, `${data.length} valeurs marquées in_cac40 (attendu : 40)`);
  check(
    data.every((s) => /^[A-Z0-9]+\.(PA|AS)$/.test(s.ticker)),
    "tous les tickers ont un suffixe de place",
  );
  const mt = data.find((s) => s.ticker === "MT.AS");
  check(mt?.exchange === "XAMS", "ArcelorMittal coté MT.AS sur XAMS");
  const oreal = data.find((s) => s.ticker === "OR.PA");
  check(oreal?.aliases.includes("L'Oreal") ?? false, "alias « L'Oreal » présent sur OR.PA");

  console.log(`\nTickers : ${data.map((s) => s.ticker).join(", ")}`);

  if (failures > 0) {
    console.error(`\n${failures} contrôle(s) en échec.`);
    process.exitCode = 1;
  } else {
    console.log("\nBase conforme.");
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
