import { beforeEach, vi } from "vitest";
import { blockedFetch } from "./network-guard";

/**
 * Garde-fou : les tests ne doivent JAMAIS appeler une vraie API (quota EODHD
 * de ~20 appels/jour). Tout appel réseau via fetch échoue, sauf si le test
 * installe explicitement son propre faux fetch avec vi.stubGlobal("fetch", …).
 */
beforeEach(() => {
  vi.stubGlobal("fetch", blockedFetch);

  // Aucune vraie clé ne doit être visible depuis les tests.
  vi.stubEnv("EODHD_API_KEY", "");
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
});
