/** Erreur levée quand un test tente un vrai appel réseau. */
export class NetworkAccessInTestError extends Error {
  constructor(input: unknown) {
    super(`Appel réseau interdit pendant les tests : ${String(input)}`);
    this.name = "NetworkAccessInTestError";
  }
}

/** Faux fetch installé par défaut dans chaque test : il refuse tout appel. */
export function blockedFetch(input: unknown): never {
  throw new NetworkAccessInTestError(input);
}
