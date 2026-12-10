# Harnois

Webapp interne de gestion de parc informatique. Interface en français, utilisable
sur ordinateur et téléphone. La phase 01 ajoute la connexion sur invitation,
les méthodes Google/Microsoft et les parcours de récupération. La phase 02 ajoute
la double authentification TOTP, clés de sécurité et codes de secours, y compris après OAuth.
Voir [le fonctionnement et le déploiement de l'authentification](docs/AUTHENTICATION.md).

La phase 05 ajoute les équipements, catégories, fournisseurs, assignations et prêts,
l'import/export CSV, les attestations PDF, les étiquettes QR et « Mon matériel ».
Voir [les règles et l'utilisation du parc](docs/EQUIPMENT.md).
La phase 07 ajoute les factures, photos et logos : voir [INVOICES.md](docs/INVOICES.md)
et [FILES.md](docs/FILES.md) pour le stockage privé et le déploiement.
Un build local ne vérifie plus les types : exécuter `npm run typecheck` avant tout push,
en plus de lint, test et build. La configuration Vitest reste séquentielle.

## Prérequis

- Node.js **24.x** et npm (images Docker : Node 24.22.3, npm d'outillage 11.21.3).
- Docker Engine / Docker Desktop avec Docker Compose v2 ou ultérieur.
- Git. Le client PostgreSQL local n'est pas nécessaire : `psql` est inclus dans le conteneur.
- Ports locaux disponibles : 5433 (PostgreSQL), 1025/8025 (Mailpit), 3000 (Next.js).
  Aucun port S3 publié. Le port 3041 est réservé aux tests navigateur.

## Installation locale

Cloner le dépôt, puis installer les dépendances :

```sh
npm ci
```

Copier `.env.example` vers `.env` et `.env.test.example` vers `.env.test` (PowerShell :
`Copy-Item .env.example .env`, puis `Copy-Item .env.test.example .env.test`).
Renseigner les valeurs décrites dans ces exemples. Ces fichiers locaux sont ignorés
par Git et exclus des images Docker. Ne jamais les afficher dans les logs.

- Choisir un mot de passe PostgreSQL et le reporter, encodé si nécessaire, dans les deux URL.
- La base de développement s'appelle `harnois`, celle des tests **obligatoirement `harnois_test`**.
- Générer BETTER_AUTH_SECRET et ENCRYPTION_KEY : `openssl rand -hex 32` pour chacune.
  ENCRYPTION_KEY doit comporter exactement 64 caractères hexadécimaux.
- Définir les quatre clés S3 (application et initialisation distinctes), bucket `harnois-dev`.
- Les identifiants Google/Microsoft restent facultatifs ; les boutons sont alors désactivés.
- SMTP dans Compose : mailpit:1025, SMTP_FROM renseigné, SMTP_SECURE=false et SMTP_REQUIRE_TLS=false.

Depuis une installation propre, exécuter :

```sh
docker compose build app
docker compose up -d db seaweedfs mailpit
docker compose run --rm app npm run db:migrate
docker compose run --rm app npm run db:seed
docker compose up -d app
```

Ouvrir [Harnois](http://localhost:3000) et [Mailpit](http://localhost:8025).
L’application de développement tourne dans Compose avec rechargement du code monté.
S3 est accessible uniquement sur le réseau interne à `http://seaweedfs:8333`.
Les commandes de développement utilisant DATABASE_URL se lancent avec
`docker compose exec app <commande>`. Les tests hôte gardent `.env.test` sur localhost:5433.
Après un changement du verrou npm, reconstruire l'image puis exécuter
`docker compose run --rm app npm ci` pour mettre à jour le volume node_modules.

Compose lance PostgreSQL 17, SeaweedFS 4.48 en mode `weed server -s3` et Mailpit.
Deux services ponctuels écrivent la configuration S3 dans un volume privé puis
créent le bucket avec une requête signée. Les identifiants ne sont pas incorporés
dans une image. Le démarrage est idempotent ; vérifier `docker compose ps -a` :
`s3-config` et `s3-bucket` doivent se terminer avec le code 0.

Le script d'initialisation PostgreSQL crée `harnois_test` lors du premier démarrage
du volume. Pour un ancien volume ne possédant pas cette base, exécuter une seule fois :

```sh
docker compose exec db psql -U harnois -d postgres -c "CREATE DATABASE harnois_test;"
```

Adapter `-U` si POSTGRES_USER est différent. Ne jamais utiliser `down -v` sur des
volumes contenant des données à conserver. `docker compose stop` conserve les données.

## Commandes

- `npm run dev` : génère Prisma et lance Next.js en développement.
- `npm run build` : génère Prisma, compile Next.js et prépare le standalone.
- `npm start` : lance `.next/standalone/server.js` après un build.
- `npm run lint` : ESLint et vérification Prettier.
- `npm run format` : formatage (schéma, configuration Prisma, migrations et workflows exclus).
- `npm run typecheck` : types des routes Next.js et TypeScript strict.
- `npm test` : tests unitaires et intégration sur une vraie base PostgreSQL.
- `npm run test:e2e` : tests Chromium à 375 px et 1280 px, séparés de Vitest.
- `npm run db:migrate` : synchronise la base de développement et génère le client.
  Pour créer une migration nommée, utiliser la commande explicite ci-dessous.
- `npm run db:seed` : données de démonstration idempotentes ; ne crée aucun utilisateur.
- `npm run db:seed:demo -- --confirm-demo` : 50 employés fictifs, uniquement avec
  `HARNOIS_ALLOW_DEMO_SEED=true` et une base conforme au manifeste ; jamais en production.
- `npm run db:test:migrate` : applique les migrations uniquement à la base de test configurée.
- `npm run auth:invite-admin -- --email admin@example.org` : invite le premier ADMIN,
  affiche le lien confidentiel et refuse si un administrateur existe déjà.
- `npm run security:guards` : contrôle AST des gardes (aussi exécuté par Vitest).
- `npm run crypto:rotate` : rotation reprenable des trois catégories de secrets ; voir [la procédure](docs/ENCRYPTION-ROTATION.md).
- `npm run auth:reset-mfa -- --email admin@example.org` : après confirmation explicite,
  réinitialise les facteurs et codes de secours et révoque toutes les sessions.
  Réservé à l'opérateur ; procédure de secours dans [AUTHENTICATION.md](docs/AUTHENTICATION.md).

Pour créer une migration nommée :

```sh
docker compose exec app npx prisma migrate dev --name <nom>
docker compose exec app npx prisma generate
```

Ne jamais modifier une migration déjà mergée. Les quatre index partiels sont
déclarés dans `schema.prisma` avec la fonctionnalité `partialIndexes`, sans SQL manuel.
Le seed crée 1 organisation, 2 pôles, 1 site et 5 catégories ; les clés uniques
existantes empêchent les doublons lors des exécutions suivantes.

## Tests

```sh
npm run db:test:migrate
npm run lint
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
npm run build
```

En local, Vitest et Playwright chargent `.env.test`, qui remplace une éventuelle
DATABASE_URL héritée du terminal. Ils refusent toute base ne s'appelant pas
`harnois_test`. Aucun test d'intégration ne modifie la base de développement.
Les tests du socle annulent leurs transactions. Les parcours Better Auth utilisent
de vraies transactions et nettoient uniquement les enregistrements qu'ils créent,
même en cas d'échec. Playwright réserve le port 3041 et utilise la même base de test.
Depuis la phase 07, il construit et lance une image de production avec un SeaweedFS
privé dédié (`compose.e2e.yml`). Le réseau `harnois_default` doit exister (service
db de développement démarré). Les identifiants S3 de test sont générés dans un
fichier ignoré, jamais affichés ; les objets créés sont supprimés après chaque test.
Le stockage des tests Vitest est simulé : aucun S3 ni Docker requis par la CI.
Exécuter Vitest et Playwright successivement, jamais en parallèle sur cette base :
le test du seed vérifie volontairement l'absence d'autres employés.

Les tests couvrent la normalisation des emails, EUR, la configuration du serveur,
le seed idempotent et l'effet réel des quatre contraintes partielles. Playwright
vérifie le titre, la langue, l'absence d'erreurs JavaScript et de débordement
horizontal ; les captures sont dans `test-results/`. Les tests d'authentification
couvrent les inscriptions, les refus d'accès, les réservations concurrentes,
OAuth simulé avec JWT signés, les sessions, les limites et la récupération.
Les tests MFA utilisent des réponses WebAuthn réellement signées et un authentificateur
virtuel Chromium. Le test matériel utilise `http://localhost:3041`, jamais l'adresse
IP littérale : voir le parcours YubiKey et téléphone dans AUTHENTICATION.md.

En CI (`CI=true`), aucun fichier local n'est chargé : la base PostgreSQL vide et
jetable est fournie directement par DATABASE_URL et migrée par le runner.
Seules DATABASE_URL, BETTER_AUTH_SECRET (32 caractères minimum), BETTER_AUTH_URL
et ENCRYPTION_KEY (64 caractères hexadécimaux) sont requises.
La séquence du runner reste inchangée :

```sh
npm ci
npx prisma generate
npx prisma migrate deploy
npm run lint
npm run typecheck
npm run test
npm run build
```

Ne pas définir CI=true pour contourner la protection de la base locale.
Les services d'authentification et les refus d'accès par rôle sont testés dès la phase 01.

## Production

Le propriétaire conserve l'environnement sur le serveur, hors du dépôt. Utiliser
`db:5432` comme hôte/port dans DATABASE_URL et une URL publique HTTPS pour BETTER_AUTH_URL.
Les variables et secrets sont injectés à l'exécution, jamais au build :

```sh
docker compose -p harnois-staging -f compose.prod.yml --env-file /chemin/installation.env --profile tools build
docker compose -p harnois-staging -f compose.prod.yml --env-file /chemin/installation.env up -d db
docker compose -p harnois-staging -f compose.prod.yml --env-file /chemin/installation.env run --rm migrate
docker compose -p harnois-staging -f compose.prod.yml --env-file /chemin/installation.env up -d app
```

Premier administrateur : exécuter sous **harnois-deploy**, depuis le dossier de
travail du dernier déploiement, avec le même nom de projet Compose :

```sh
docker compose -p harnois-staging -f compose.prod.yml \
  --env-file /chemin/installation.env \
  run --rm --entrypoint npm migrate run auth:invite-admin -- --email admin@example.org
```

En production, adapter le projet en `harnois-production` et l'env-file en
`/chemin/production.env`. Le lien affiché est confidentiel, ne pas
archiver cette sortie dans des logs. Voir [AUTHENTICATION.md](docs/AUTHENTICATION.md)
pour les callbacks OAuth, SMTP, Nginx, HTTPS et le changement d'IP/URL sans code.

Trois services : app (utilisateur non root, APP_BIND_ADDRESS:APP_PORT), db (volume persistant,
aucun port publié), migrate (profil tools). La cible de migration contient la CLI
Prisma, OpenSSL et les commandes d'invitation et de secours MFA ; la cible applicative
contient seulement le standalone Next.js.
Par défaut le port app est lié à 127.0.0.1 pour un Nginx sur le même hôte.
S'il est exposé sur une IP privée, le pare-feu doit le réserver au seul proxy.
Le script `prepare-standalone.mjs` copie `public/` et `.next/static/`, que Next.js
n'inclut pas automatiquement : le même résultat fonctionne avec `npm start` et Docker.

La configuration Zod est évaluée au démarrage du serveur par `instrumentation.ts`.
Le build ne requiert aucune variable applicative ni base accessible. La génération
Prisma utilise le `prisma.config.ts` validé, sans URL factice.

Depuis la phase 07, le stockage S3 de production utilise SeaweedFS privé. Les identifiants externes
restent facultatifs tant que les fonctionnalités concernées ne sont pas présentes.
Une configuration partielle Google, Microsoft ou S3 est refusée au démarrage.

## Dépendances et contribution

La phase 08 ajoute le [tableau de bord et les assignations](docs/DASHBOARD.md),
la [recherche globale](docs/SEARCH.md) et l’accueil personnel. Appliquer la migration
`dashboard_global_search` avant de lancer cette version ; aucune dépendance,
variable d’environnement ou extension PostgreSQL supplémentaire.
Le [rapport de validation](docs/PHASE08-VALIDATION.md) rassemble mesures, tests
et captures. Le script de charge est séparé du seed et limité à `harnois_test`.

La phase 06 ajoute les [logiciels, abonnements, licences et comptes](docs/SOFTWARE.md),
la revue des accès et la liste de contrôle au départ. Aucune nouvelle dépendance
ni variable n’est nécessaire. Appliquer les migrations avant de démarrer la
nouvelle version. Les [preuves de validation](docs/PHASE06-VALIDATION.md)
rassemblent les tests, captures, coûts et le correctif typographique PDF.

La phase 04 ajoute les [employés et référentiels](docs/EMPLOYEES.md), leur
[import/export CSV](docs/EMPLOYEE-IMPORT.md), la recherche sans accents et le
seed fictif protégé. La migration requiert le module PostgreSQL `pg_trgm`
(présent dans l'image PostgreSQL du dépôt), et les endpoints d'import ont une
configuration Nginx dédiée à installer par le propriétaire.
Le [rapport de validation de phase 04](docs/PHASE04-VALIDATION.md) rassemble
les tests, la migration, le modèle CSV et les captures.

Le socle applicatif de phase 03 fournit l'administration des utilisateurs,
les sessions et le journal d'audit. La [matrice de permissions](docs/PERMISSIONS.md)
documente les droits serveur et l'activation des futures entrées de navigation.
La [validation de phase 03](docs/PHASE03-VALIDATION.md) rassemble tests,
migration et captures. La démonstration `/admin/ui` est réservée à ADMIN et
reste masquée de la navigation.

Les versions directes sont exactes, le verrou est commité. `.npmrc` fixe la date
limite de résolution à `2026-11-10T00:00:00Z` pour respecter les 14 jours d'ancienneté.
Réévaluer cette date lors d'une future mise à jour de dépendances.
Les seules exceptions transitives autorisées figurent dans AGENTS.md.

La phase 09 apporte les [tickets et leur cycle de traitement](docs/TICKETS.md),
les notes internes et leurs fichiers privés. Le [guide d’auto-hébergement](docs/SELF-HOSTING.md)
décrit le proxy de confiance, les limites sans IP fiable et le préfixe du matériel.
Le [rapport de phase 09](docs/PHASE09-VALIDATION.md) regroupe les tests et captures.

La phase 10 ajoute les [checklists d’arrivée et de départ](docs/CHECKLISTS.md).
Appliquer `checklist_workflows`, puis `npm run db:seed:checklists` pour créer les
modèles par défaut sans modifier les modèles personnalisés. Le scanner manuel
`npm run checklists:scan-overdue` enregistre les retards et leur notification durable, envoyée par le worker.
Aucune nouvelle dépendance, variable d’environnement ou configuration Nginx.
Le [rapport de phase 10](docs/PHASE10-VALIDATION.md) rassemble les preuves et captures.

Lire [AGENTS.md](AGENTS.md) et [docs/PROGRESS.md](docs/PROGRESS.md) avant chaque phase.
Branche et PR par phase ; ne jamais pousser sur main, merger, modifier les paramètres
du dépôt ou les workflows. Le déploiement est géré exclusivement par le propriétaire.

## Notifications et traitements automatiques

`docker compose … up -d` lance aussi le worker, sans profil ni port. En terminal :
`npm run worker`. Diagnostic d'une tâche : `npm run tasks:run -- daily-digest`
(les huit noms sont documentés dans [NOTIFICATIONS.md](docs/NOTIFICATIONS.md)).

La notice de données personnelles, les exports ADMIN JSON/PDF et les règles de
conservation sont décrits dans [PRIVACY.md](docs/PRIVACY.md). Personnaliser la notice
avant ouverture aux utilisateurs ; le worker applique désormais la purge du
journal après 12 mois et des notifications non lues après 12 mois, par défaut.
La commande respecte les créneaux et l'anti-doublon. SMTP est facultatif : sans
configuration, les emails restent en échec visible, sans bloquer les mutations.
Préférences dans `/profile/notifications`, exploitation ADMIN dans
`/admin/notifications`. Voir [SELF-HOSTING.md](docs/SELF-HOSTING.md) pour le relais SMTP.

### Image applicative et commandes de production

App et worker exécutent uniquement Node ; npm, npx et corepack sont retirés de
l’image finale, désormais construite sur distroless sans aucune couche npm.
Le healthcheck utilise également Node. Maintenance et audit des bases :
[EXPLOITATION.md](docs/EXPLOITATION.md). Les commandes npm indiquées
pour `docker compose` sans `-f compose.prod.yml` concernent le développement.
En production, toute commande d’administration passe par migrate, qui conserve npm :

```bash
docker compose -f compose.prod.yml --env-file <ENV_FILE> --profile tools \
  run --rm --entrypoint npm migrate run tasks:run -- daily-digest
```

Même forme pour `auth:invite-admin`, `auth:reset-mfa`, `db:seed`,
`db:seed:demo` (autorisation de démonstration obligatoire), `db:seed:checklists`
et `crypto:rotate`. Les commandes de migration gardent leur point d’entrée Prisma.

La sauvegarde quotidienne à 04:15 Europe/Paris utilise restic et une courte
maintenance de l'application et du worker. Installation, destinations SFTP/S3,
timer, secrets, restauration vérifiée et surveillance sont décrits dans
[EXPLOITATION.md](docs/EXPLOITATION.md). Les mesures réelles de la PR d'exploitation
sont regroupées dans [PHASE12-04-VALIDATION.md](docs/PHASE12-04-VALIDATION.md).

L'effacement des données identifiantes exige un registre signé et un miroir
synchrone hors serveur. Activer `compose.privacy.yml` selon
[EXPLOITATION.md](docs/EXPLOITATION.md#registre-deffacement-et-restauration), puis
suivre le [parcours ADMIN](docs/PRIVACY-ERASURE.md). La restauration rejoue le registre
courant avant de rouvrir l'application. Les historiques conservés ne sont pas
anonymes et restent sous accès restreint.
