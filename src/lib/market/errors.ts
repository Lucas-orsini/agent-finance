export type MarketDataErrorCode =
  | "invalid_ticker" // ticker mal formé : refusé AVANT tout appel
  | "unauthorized" // 401 : clé absente ou invalide
  | "quota_exceeded" // 402 : quota du jour et bonus épuisés
  | "not_found" // 404 : ticker inconnu (l'appel est quand même facturé)
  | "rate_limited" // 429 : trop de requêtes par minute
  | "timeout"
  | "network"
  | "bad_response" // réponse illisible ou inattendue
  | "http"; // autre statut HTTP

export class MarketDataError extends Error {
  readonly code: MarketDataErrorCode;
  readonly status: number | undefined;
  /** Délai conseillé avant de réessayer (en-tête Retry-After), en secondes. */
  readonly retryAfterSeconds: number | undefined;

  constructor(
    code: MarketDataErrorCode,
    message: string,
    options: { status?: number; retryAfterSeconds?: number; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = "MarketDataError";
    this.code = code;
    this.status = options.status;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }

  /** Erreurs qui touchent tout le compte : inutile de poursuivre une série d'appels. */
  get isFatalForBatch(): boolean {
    return (
      this.code === "unauthorized" ||
      this.code === "quota_exceeded" ||
      this.code === "rate_limited"
    );
  }
}
