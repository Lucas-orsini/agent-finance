import type { IsoDate } from "../market/types";
import type { UsageStore } from "../market/budget";
import type { Db } from "./create-service-client";

/** Journal des appels dans la table api_usage (fonctions SQL atomiques). */
export class SupabaseUsageStore implements UsageStore {
  constructor(private readonly db: Db) {}

  async getCalls(provider: string, day: IsoDate): Promise<number> {
    const { data, error } = await this.db
      .from("api_usage")
      .select("calls")
      .eq("provider", provider)
      .eq("day", day)
      .maybeSingle();
    if (error) throw new Error(`Lecture de api_usage impossible : ${error.message}`);
    return data?.calls ?? 0;
  }

  async increment(provider: string, calls: number, day: IsoDate): Promise<number> {
    const { data, error } = await this.db.rpc("increment_api_usage", {
      p_provider: provider,
      p_calls: calls,
      p_day: day,
    });
    if (error) throw new Error(`increment_api_usage a échoué : ${error.message}`);
    return data;
  }

  async sync(provider: string, observedCalls: number, day: IsoDate): Promise<number> {
    const { data, error } = await this.db.rpc("sync_api_usage", {
      p_provider: provider,
      p_observed_calls: observedCalls,
      p_day: day,
    });
    if (error) throw new Error(`sync_api_usage a échoué : ${error.message}`);
    return data;
  }
}
