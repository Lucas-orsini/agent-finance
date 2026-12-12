import { z } from "zod";

/**
 * Lecture validée des variables d'environnement, par domaine : un script qui n'utilise
 * qu'EODHD n'exige pas les variables Anthropic, etc. Les messages d'erreur ne contiennent
 * jamais les valeurs.
 */

type Env = Readonly<Record<string, string | undefined>>;

const intWithDefault = (fallback: number, min: number) =>
  z.preprocess(
    (v) => (v === undefined || (typeof v === "string" && v.trim() === "") ? fallback : v),
    z.coerce.number().int().min(min),
  );

const requiredString = z.string().trim().min(1);

function parse<T extends z.ZodType>(schema: T, env: Env, domain: string): z.infer<T> {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join(".")} (${issue.code === "invalid_type" ? "absente" : "invalide"})`)
      .join(", ");
    throw new Error(`Configuration ${domain} incomplète : ${problems}. Voir .env.example.`);
  }
  return result.data;
}

const eodhdSchema = z.object({
  EODHD_API_KEY: requiredString,
  EODHD_DAILY_LIMIT: intWithDefault(20, 0),
});

export interface EodhdConfig {
  apiKey: string;
  dailyLimit: number;
}

export function getEodhdConfig(env: Env = process.env): EodhdConfig {
  const parsed = parse(eodhdSchema, env, "EODHD");
  return { apiKey: parsed.EODHD_API_KEY, dailyLimit: parsed.EODHD_DAILY_LIMIT };
}

const cacheSchema = z.object({
  QUOTE_TTL_MINUTES: intWithDefault(30, 1),
  HISTORY_MAX_DAYS: intWithDefault(365, 1),
});

export interface CacheConfig {
  quoteTtlMinutes: number;
  historyMaxDays: number;
}

export function getCacheConfig(env: Env = process.env): CacheConfig {
  const parsed = parse(cacheSchema, env, "cache");
  return { quoteTtlMinutes: parsed.QUOTE_TTL_MINUTES, historyMaxDays: parsed.HISTORY_MAX_DAYS };
}
