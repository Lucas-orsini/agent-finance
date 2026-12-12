import { createInterface } from "node:readline/promises";

export interface ConfirmOptions {
  /** Option --yes : pas de question. */
  yes: boolean;
  question?: string;
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
  /** Terminal interactif ? Par défaut : process.stdin.isTTY. */
  interactive?: boolean;
}

const YES = new Set(["o", "oui", "y", "yes"]);

/**
 * Demande confirmation avant une opération qui consomme de vrais appels.
 * Sans terminal interactif et sans --yes, la réponse est « non » : rien n'est consommé
 * par accident (CI, redirection…).
 */
export async function confirm(options: ConfirmOptions): Promise<boolean> {
  const output = options.output ?? process.stdout;
  if (options.yes) {
    output.write("Option --yes : confirmation automatique.\n");
    return true;
  }

  const interactive = options.interactive ?? Boolean(process.stdin.isTTY);
  if (!interactive) {
    output.write("Pas de terminal interactif : relancer avec --yes pour confirmer.\n");
    return false;
  }

  const rl = createInterface({ input: options.input ?? process.stdin, output });
  try {
    const answer = await rl.question(`${options.question ?? "Confirmer ?"} (oui/non) `);
    return YES.has(answer.trim().toLowerCase());
  } finally {
    rl.close();
  }
}
