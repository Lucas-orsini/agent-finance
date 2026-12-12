/**
 * Affiche le solde EODHD du jour. Coût : 0 appel (/api/user est gratuit).
 * Compare aussi avec le journal local api_usage si Supabase est configuré (lecture seule).
 *
 * Usage : npm run eodhd:balance
 */
import { createServiceClient } from "../src/lib/db/create-service-client";
import { SupabaseUsageStore } from "../src/lib/db/usage-store";
import { getEodhdConfig } from "../src/lib/env";
import { utcDay } from "../src/lib/market/budget";
import { EodhdProvider } from "../src/lib/market/eodhd-provider";

async function main(): Promise<void> {
  const config = getEodhdConfig();
  const provider = new EodhdProvider({ apiKey: config.apiKey });

  console.log("Solde EODHD (requête /api/user : 0 appel consommé)\n");
  const usage = await provider.getUsage();
  const today = utcDay(new Date());
  const dailyRemaining = Math.max(0, usage.dailyLimit - usage.used);
  const agentLimit = Math.min(config.dailyLimit, usage.dailyLimit);

  const rows: [string, string][] = [
    ["Jour UTC", today],
    ["Quota quotidien du compte (dailyRateLimit)", String(usage.dailyLimit)],
    [
      "Appels consommés aujourd'hui (apiRequests)",
      `${usage.used}${usage.counterDate && usage.counterDate !== today ? `  (compteur daté du ${usage.counterDate} : pas encore remis à zéro, compté 0)` : ""}`,
    ],
    ["Reste dans le quota du jour", String(dailyRemaining)],
    ["Appels bonus restants (extraLimit)", String(usage.extraRemaining)],
    ["Quota appliqué à l'agent (EODHD_DAILY_LIMIT)", String(agentLimit)],
    ["Reste pour l'agent aujourd'hui", String(Math.max(0, agentLimit - usage.used))],
  ];

  try {
    const store = new SupabaseUsageStore(createServiceClient());
    rows.push(["Journal local api_usage (aujourd'hui)", String(await store.getCalls(provider.name, today))]);
  } catch (error) {
    rows.push(["Journal local api_usage", `indisponible (${error instanceof Error ? error.message : String(error)})`]);
  }

  const width = Math.max(...rows.map(([label]) => label.length));
  for (const [label, value] of rows) console.log(`  ${label.padEnd(width)} : ${value}`);
  console.log("\nLe quota est remis à zéro à minuit GMT (au premier appel qui suit).");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
