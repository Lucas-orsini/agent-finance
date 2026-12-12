import type { IsoDate, UsageReporter } from "./types";

/** Jour UTC « YYYY-MM-DD » (EODHD remet son compteur à zéro à minuit GMT). */
export function utcDay(date: Date): IsoDate {
  return date.toISOString().slice(0, 10);
}

/** Journal local des appels consommés (table api_usage en production). */
export interface UsageStore {
  getCalls(provider: string, day: IsoDate): Promise<number>;
  /** Ajoute des appels ; renvoie le nouveau total du jour. */
  increment(provider: string, calls: number, day: IsoDate): Promise<number>;
  /** Aligne sur la valeur observée chez le fournisseur, jamais à la baisse ; renvoie le total. */
  sync(provider: string, observedCalls: number, day: IsoDate): Promise<number>;
}

export class InMemoryUsageStore implements UsageStore {
  private readonly counts = new Map<string, number>();

  async getCalls(provider: string, day: IsoDate): Promise<number> {
    return this.counts.get(`${day}|${provider}`) ?? 0;
  }

  async increment(provider: string, calls: number, day: IsoDate): Promise<number> {
    if (!Number.isInteger(calls) || calls < 1) throw new RangeError("calls doit être un entier >= 1");
    const total = (await this.getCalls(provider, day)) + calls;
    this.counts.set(`${day}|${provider}`, total);
    return total;
  }

  async sync(provider: string, observedCalls: number, day: IsoDate): Promise<number> {
    const total = Math.max(await this.getCalls(provider, day), observedCalls);
    this.counts.set(`${day}|${provider}`, total);
    return total;
  }
}

export interface BudgetStatus {
  day: IsoDate;
  /** Appels consommés aujourd'hui (le plus élevé entre le fournisseur et le journal local). */
  used: number;
  /** Quota quotidien appliqué. */
  limit: number;
  /** Appels encore autorisés pour cet appelant. */
  remaining: number;
  /** Appels bonus restants chez le fournisseur (null si inconnu). */
  extraRemaining: number | null;
  /** « provider » : compteur lu chez le fournisseur ; « local » : journal api_usage seul. */
  source: "provider" | "local";
}

export type ConsumeResult =
  | { allowed: true; status: BudgetStatus }
  | { allowed: false; status: BudgetStatus; reason: string };

export interface ApiBudgetOptions {
  /** Clé du fournisseur dans api_usage (ex. « eodhd »). */
  provider: string;
  store: UsageStore;
  /** Quota quotidien configuré (EODHD_DAILY_LIMIT). */
  dailyLimit: number;
  /** Lecture gratuite du compteur réel (EODHD /api/user), consultée avant chaque appel payant. */
  reporter?: UsageReporter;
  /**
   * Autorise à puiser dans les appels bonus une fois le quota du jour atteint.
   * Désactivé par défaut : seul un script lancé à la main (backfill) l'active.
   */
  allowExtra?: boolean;
  now?: () => Date;
  /** Appelé quand le fournisseur ne répond pas et qu'on se rabat sur le journal local. */
  onReporterError?: (error: unknown) => void;
}

/**
 * Contrôle du budget d'appels payants.
 *
 * Avant chaque appel : lecture du compteur réel chez le fournisseur (gratuit), alignement du
 * journal local, puis réservation du coût dans le journal. Si le fournisseur ne répond pas,
 * on se fie au journal local. La réservation se fait AVANT l'appel : un appel qui échoue
 * reste compté (prudent, et une erreur 404 est de toute façon facturée par EODHD).
 *
 * Limite connue : deux requêtes simultanées peuvent lire le même solde et dépasser le quota
 * d'un ou deux appels ; EODHD prend alors le bonus, ou répond 402 s'il n'y en a plus.
 */
export class ApiBudget {
  private readonly options: ApiBudgetOptions;
  private readonly now: () => Date;

  constructor(options: ApiBudgetOptions) {
    if (!Number.isInteger(options.dailyLimit) || options.dailyLimit < 0) {
      throw new RangeError("dailyLimit doit être un entier >= 0");
    }
    this.options = options;
    this.now = options.now ?? (() => new Date());
  }

  get provider(): string {
    return this.options.provider;
  }

  async status(): Promise<BudgetStatus> {
    const { provider, store, reporter, dailyLimit, allowExtra = false } = this.options;
    const day = utcDay(this.now());

    if (reporter) {
      try {
        const usage = await reporter.getUsage();
        const observed = usage.day === day ? usage.used : 0;
        const used = await store.sync(provider, observed, day);
        const limit = Math.min(dailyLimit, usage.dailyLimit);
        const extra = Math.max(0, usage.extraRemaining);
        return {
          day,
          used,
          limit,
          remaining: Math.max(0, limit - used) + (allowExtra ? extra : 0),
          extraRemaining: extra,
          source: "provider",
        };
      } catch (error) {
        this.options.onReporterError?.(error);
      }
    }

    const used = await store.getCalls(provider, day);
    return {
      day,
      used,
      limit: dailyLimit,
      remaining: Math.max(0, dailyLimit - used),
      extraRemaining: null,
      source: "local",
    };
  }

  /** Réserve `cost` appels s'il reste assez de budget ; sinon ne réserve rien. */
  async consume(cost: number): Promise<ConsumeResult> {
    if (!Number.isInteger(cost) || cost < 1) throw new RangeError("cost doit être un entier >= 1");

    const status = await this.status();
    if (status.remaining < cost) {
      return {
        allowed: false,
        status,
        reason: `Budget ${this.options.provider} insuffisant : ${cost} appel(s) demandé(s), ${status.remaining} restant(s) (${status.used}/${status.limit} utilisés aujourd'hui, jour UTC ${status.day}).`,
      };
    }

    const used = await this.options.store.increment(this.options.provider, cost, status.day);
    return {
      allowed: true,
      status: { ...status, used, remaining: Math.max(0, status.remaining - cost) },
    };
  }
}
