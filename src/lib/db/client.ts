import "server-only";

import { createServiceClient, type Db } from "./create-service-client";

export type { Db } from "./create-service-client";

let db: Db | undefined;

/**
 * Client Supabase serveur de l'application (clé secrète, rôle service_role).
 *
 * `import "server-only"` fait échouer le build si ce module est importé depuis un
 * composant client : la clé secrète ne peut pas finir dans le bundle du navigateur.
 * Les scripts (tsx) et les tests utilisent directement `createServiceClient()`.
 */
export function getDb(): Db {
  db ??= createServiceClient();
  return db;
}
