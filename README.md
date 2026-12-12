# Agent Finance — CAC 40

Agent IA conversationnel qui répond à des questions sur les actions du CAC 40 : cours actuel
(différé d'environ 15 minutes), ouverture/clôture d'un jour, évolution sur une période, comparaisons.

| Rôle | Outil |
|---|---|
| App (UI + API) | Next.js 16 (App Router), TypeScript strict, Tailwind CSS 4 |
| Hébergement | Vercel (Hobby), déploiement automatique à chaque push sur `main` |
| Base de données | Supabase (Postgres), migrations SQL dans `supabase/migrations` |
| Agent IA | Vercel AI SDK + Claude (`ANTHROPIC_MODEL`) |
| Données boursières | EODHD (offre gratuite : ~20 appels/jour, 1 an d'historique) |
| Tests | Vitest |

## Prérequis

- Node.js 24 (`node -v`)
- npm 11
- Un projet Supabase (région eu-central-1), une clé EODHD et une clé Anthropic

Le CLI Supabase est installé comme dépendance du projet : on l'appelle avec `npx supabase …`.
Le Vercel CLI n'est **pas** utilisé.

## Démarrage

```bash
npm install
cp .env.example .env.local   # puis remplir les valeurs (voir commentaires du fichier)
npm run dev                  # http://localhost:3000
```

`.env.local` est ignoré par Git : aucun secret ne doit être commité.

## Commandes

| Commande | Rôle |
|---|---|
| `npm run dev` | Serveur de développement |
| `npm run build` | Build de production (à vérifier avant chaque push) |
| `npm run lint` | ESLint |
| `npm run typecheck` | Vérification TypeScript (`tsc --noEmit`) |
| `npm test` | Tests Vitest (une passe) |
| `npm run test:watch` | Tests Vitest en continu |
| `npm run check` | lint + typecheck + tests |

### Tests et quota EODHD

Les tests n'appellent **jamais** une vraie API : `src/test/setup.ts` remplace `fetch` par une
fonction qui lève une erreur et vide les clés d'API. Un test qui a besoin de réponses réseau
installe son propre faux `fetch` (`vi.stubGlobal("fetch", …)`) ou utilise le faux fournisseur
de données. Les scripts qui consomment de vrais appels EODHD affichent le coût prévu et demandent
une confirmation (`--yes` pour passer outre).

## EODHD

| Commande | Coût | Rôle |
|---|---|---|
| `npm run eodhd:balance` | 0 appel | Solde du jour (`/api/user`) et journal local `api_usage` |
| `npm run backfill -- --dry-run` | 0 appel | Plan et coût prévu du chargement de l'historique |
| `npm run backfill` | 1 appel par valeur | Charge `HISTORY_MAX_DAYS` jours d'historique dans `daily_prices` (confirmation demandée) |

Options du backfill : `--tickers MC.PA,OR.PA` (sous-ensemble), `--force` (recharger les valeurs
déjà chargées), `--yes` (sans question). Une relance reprend là où le chargement s'est arrêté :
les valeurs déjà chargées sont ignorées (0 appel).

Règles de facturation EODHD : 1 appel par ticker pour les cours (même groupés), 1 appel par
requête d'historique (404 compris), `/api/user` gratuit. Le quota du jour est consommé en
premier, puis le bonus (`extraLimit`). Le compteur est remis à zéro au premier appel après
minuit GMT.

Budget (`src/lib/market/budget.ts`) : avant chaque appel payant, le compteur réel est lu sur
`/api/user` et le journal `api_usage` est aligné (jamais à la baisse). L'agent se limite à
`EODHD_DAILY_LIMIT` et ne touche pas au bonus ; seul le backfill peut l'utiliser.

## Supabase

On travaille directement sur le projet Supabase distant (pas de base locale, Docker non requis).

```bash
npx supabase login                         # ouvre le navigateur une fois
npx supabase link --project-ref <REF>      # REF : Project Settings → General → Project ID
npm run db:push                            # applique les migrations (demande confirmation)
npm run db:types                           # régénère src/lib/db/database.types.ts
npm run db:check                           # contrôle la base en lecture seule (0 appel EODHD)
```

Chaque migration est relue avant d'être poussée. Avec le CLI Supabase 3, `db push` et
`gen types` visent la base locale par défaut : les scripts npm ajoutent `--remote`.

Tables : `securities` (40 valeurs du CAC 40 + alias), `daily_prices`, `quotes_cache`, `api_usage`.
La RLS est activée sans politique et seuls les droits de `service_role` sont conservés :
la base n'est accessible qu'au serveur, avec la clé secrète.

- `src/lib/db/client.ts` → `getDb()` pour l'application (protégé par `server-only`) ;
- `src/lib/db/create-service-client.ts` → `createServiceClient()` pour les scripts et les tests.

Dans `.env.local`, `NEXT_PUBLIC_SUPABASE_URL` est l'URL du projet
(`https://<REF>.supabase.co`) et `SUPABASE_SERVICE_ROLE_KEY` la clé secrète `sb_secret_…`
(Project Settings → API Keys).

## Déploiement

Le projet Vercel est relié au dépôt GitHub depuis le tableau de bord Vercel : chaque push sur `main`
déclenche un déploiement. Les variables d'environnement de production se saisissent dans
Vercel → Settings → Environment Variables (mêmes noms que `.env.example`).

## Arborescence

```
src/
  app/            pages et routes API (Next.js App Router)
  lib/market/     fournisseur de données (EODHD), calendrier Euronext, cache, budget
  lib/db/         client Supabase serveur et accès aux tables
  lib/agent/      outils, prompt système et modèle de l'agent
  test/           configuration commune des tests
scripts/          scripts en ligne de commande (solde EODHD, backfill, chat en terminal)
supabase/         configuration et migrations SQL
```

## Notes techniques

- **Cache Components** : Next.js 16.5 active `cacheComponents` par défaut (`next.config.ts`).
  Avec ce mode, les routes API n'acceptent plus les exports `runtime`, `dynamic` ni `revalidate`.
  Les routes du projet (`/api/chat`, cron) lisent la requête et restent donc dynamiques.
- La documentation de Next.js correspondant à la version installée est disponible dans
  `node_modules/next/dist/docs`.
