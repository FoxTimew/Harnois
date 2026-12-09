# Phase 12 — PR 2 : dépendances

Branche `chore/12-dependencies`, depuis `196f4c6` (merge autorisé de la PR #14).
Vérifications locales du 9 décembre 2026 ; aucun changement métier, de schéma,
de workflow ni de serveur. CI et durée définitives indiquées dans la PR.

## Versions retenues

| Paquet                        | Avant    | Après    | Publication UTC |
| ----------------------------- | -------- | -------- | --------------- |
| `@aws-sdk/client-s3`          | 3.1165.0 | 3.1177.0 | 2026-11-24      |
| `@better-auth/prisma-adapter` | 1.7.15   | 1.7.28   | 2026-11-24      |
| `@hookform/resolvers`         | 5.9.2    | 7.0.9    | 2026-11-24      |
| `better-auth`                 | 1.7.15   | 1.7.28   | 2026-11-24      |
| `dotenv`                      | 18.0.8   | 18.0.10  | 2026-11-09      |
| `libphonenumber-js`           | 1.13.15  | 1.13.17  | 2026-11-19      |
| `lucide-react`                | 1.61.0   | 1.79.0   | 2026-11-24      |
| `nodemailer`                  | 10.3.1   | 10.6.1   | 2026-11-20      |
| `pdfkit`                      | 0.20.2   | 0.21.0   | 2026-11-20      |
| `react-hook-form`             | 7.90.0   | 7.92.0   | 2026-11-11      |
| `tailwind-merge`              | 3.7.0    | 3.7.1    | 2026-11-19      |
| `@playwright/test`            | 1.64.1   | 1.65.1   | 2026-11-13      |
| `@tailwindcss/postcss`        | 4.3.3    | 4.3.5    | 2026-11-06      |
| `@types/react`                | 19.3.0   | 19.3.1   | 2026-11-24      |
| `@vercel/nft`                 | 1.11.1   | 1.11.12  | 2026-11-23      |
| `eslint`                      | 10.13.0  | 10.15.0  | 2026-11-13      |
| `globals`                     | 17.13.0  | 17.14.0  | 2026-11-01      |
| `postcss`                     | 8.5.31   | 8.5.33   | 2026-11-13      |
| `prettier`                    | 3.9.10   | 3.10.1   | 2026-11-12      |
| `tailwindcss`                 | 4.3.3    | 4.3.5    | 2026-11-06      |
| `typescript-eslint`           | 8.72.0   | 8.74.0   | 2026-11-23      |
| `vitest`                      | 5.0.5    | 5.1.1    | 2026-11-18      |

Les 22 versions directes sont exactes. La date de résolution devient
`before=2026-11-25T00:00:00.000Z`. Les **109 entrées nouvelles ou modifiées** du
verrou ont une version stable publiée avant cette limite :
[preuves du registre npm](evidence/phase12-02/dependencies.json).
Les préversions imposées par Prisma/Babel déjà autorisées restent inchangées.
L'exception cross-spawn 7.1.1 est conservée ; aucune nouvelle exception d'âge.

Résolution par groupes : Better Auth ; formulaires/interface ; serveur/PDF ;
outillage. Le groupe Better Auth 1.7.15 dans l'ancien verrou provoquait ERESOLVE :
seules ses entrées ont été libérées, puis npm a résolu le groupe 1.7.28.
Aucun `--force` ni `--legacy-peer-deps`. Le pair Effect 4 du résolveur est
facultatif et non installé ; Effect 3.20.0 reste imposé sous @prisma/config.

Reports maintenus : TypeScript 6.0.3 (typescript-eslint exige <6.1), types Node
24.19.2 (runtime Node 24), Vite 8.3.5 / Rolldown 1.2.15 (la chaîne candidate
introduisait des préversions non autorisées). Next 16.4.6 et Prisma 7.10.1 restent
inchangés. Aucun changement de scripts npm ni de configuration Vitest.

## Tests et contrôles

- **Lint : OK** (ESLint et Prettier).
- **Typecheck : OK**, commande bloquante inchangée.
- **Vitest : 995 tests / 44 fichiers, tous verts**, 205,65 s. PostgreSQL réel
  dédié `harnois_test`, avec les quatre variables applicatives de CI seulement.
- **Playwright : 26 tests, tous verts**, 1,9 min, sur l'image de production,
  Chromium 159 fourni par Playwright 1.65.1, 375 et 1280 px.
- **Total automatisé : 1 021 tests** ; les contrôles d'artefacts ci-dessous sont
  comptabilisés séparément.
- **Build : OK**, `npm run build` exécuté dans le Dockerfile, sans secrets de
  services externes ; cibles runtime (app/worker) et migrate construites.

Les huit nouveaux tests du résolveur 7 vérifient : normalisation de l'email sans
mutation des données saisies ; erreurs d'inscription ; normalisation d'un code
de secours ; montants conservés en chaînes décimales et valeurs par défaut ;
erreur croisée d'échéance ; valeurs par défaut des tâches imbriquées ; index des
erreurs d'un tableau de tâches ; conservation des messages avec criteriaMode=all.
Ils utilisent les vrais schémas Harnois et le véritable adaptateur Zod.

Les 26 parcours navigateur couvrent : invitation/connexion/récupération (6),
MFA TOTP/WebAuthn virtuel/codes de secours et changement de rôle (6), matériel,
caractéristiques de catégorie, CSV et refus par rôle (8), checklists et PDF (4),
accueil sans débordement (2). Les tests OAuth Google/Microsoft avec fournisseurs
simulés, sessions, permissions et la file durable sont aussi couverts par Vitest.

Contrôle supplémentaire Nodemailer : **14 modèles d'email envoyés par le worker
standalone vers Mailpit local, 14 reçus**, et zéro NotificationSecret restant
pour ces envois. Aucun email extérieur. Le worker démarre aussi avec les seules
quatre variables, puis termine proprement sur SIGTERM (code 0).

## PDF de production

PDFKit **0.21.0** est chargé avec ses données réelles dans le standalone. Les
polices Noto Sans locales restent intégrées ; aucun ajustement du Dockerfile ou
du traçage Next n'a été nécessaire. Parmi les transitives PDF mises à jour :
fontkit 3.0.0, linebreak 2.0.0, png-js 3.0.0 ; toutes leurs dates sont dans le relevé.

Trois documents issus des Route Handlers de l'image app, données fictives :

- [Attestation de remise](examples/phase12-02/equipment-handover.pdf) : 2 pages,
  13 547 octets ; cinq matériels, accents, observations multilignes et signatures.
- [Étiquettes L7160](examples/phase12-02/equipment-labels.pdf) : 2 pages,
  35 407 octets ; première position 20, cinq étiquettes réparties sur deux feuilles.
- [Checklist de départ](examples/phase12-02/checklist-departure.pdf) : 2 pages,
  13 347 octets ; huit tâches, descriptions longues, échéances et pagination.

Les six pages ont été rendues avec Poppler et inspectées : caractères accentués,
tirets, retours à la ligne et marges lisibles, sans chevauchement ni glyphe manquant.
Les cinq QR extraits du rendu sont décodés avec ZXing et comparés aux URL attendues :
[preuve](evidence/phase12-02/pdf-qr.json). Impression physique non vérifiée.

## Base de données

Aucune migration nouvelle : second `migrate dev` non applicable. Les migrations
existantes ont été déployées dans une base vide jetable. Les **six index partiels
uniques et les deux CHECK** sont présents avec leurs prédicats attendus :
[relevé PostgreSQL](evidence/phase12-02/database-constraints.txt).
Les tests de migration et de refus d'insertion restent verts.

## Audit et images

[Audit npm complet](evidence/phase12-02/npm-audit.json) : **14 → 5 entrées**,
soit 4 élevées et 1 faible ; aucune critique ni modérée. Les entrées élevées sont
Effect, @prisma/config, Prisma et tar. minimatch 11.0.9 conserve l'avis faible
GHSA-3924-r96c-gp9w ; 11.0.10 n'est pas admissible à la date limite. Un contre-audit
écarte 11.0.5, qui réintroduirait des avis élevés. Aucun override minimatch, Effect
ou tar n'est conservé. Explications : [SECURITY.md](SECURITY.md).

L'inspection vérifie la copie npm cross-spawn 7.1.1 de migrate et l'empreinte
inchangée de la copie Next intégrée. Effect et minimatch 11.0.9 du verrou
restent absents de `/app/node_modules` dans app/worker. npm global contient
toutefois **minimatch 10.1.1 et tar 7.5.4**, hors du verrou Harnois. tar compilé
de Next est aussi présent : ne pas annoncer un runtime sans ces composants.
Inventaires : [app/worker](evidence/phase12-02/image-app.json) et
[migrate](evidence/phase12-02/image-migrate.json).
L'inventaire npm n'est pas un audit exhaustif des paquets système de Debian.

## Captures

[Formulaire matériel mobile](screenshots/phase12-02/equipment-form-mobile.png),
[bureau](screenshots/phase12-02/equipment-form-desktop.png) ;
[modèle de checklist mobile](screenshots/phase12-02/template-editor-mobile.png),
[bureau](screenshots/phase12-02/template-editor-desktop.png) ;
[sécurité mobile](screenshots/phase12-02/security-mobile.png),
[bureau](screenshots/phase12-02/security-desktop.png).

## Configuration, écarts et limites

Aucune variable ajoutée, aucune installation ou modification de configuration
serveur requise par cette PR. Les images sont à reconstruire au déploiement.
Aucun écart fonctionnel au plan. La résolution du verrou Better Auth et
l'installation du nouveau Chromium sont des opérations locales de validation.

Pour la **PR 3 seulement** : retrait de npm/npx/corepack du runtime app/worker,
maintien de npm dans migrate, vérification des commandes et de la documentation,
mesure de taille et nouvel audit. Ces travaux sont consignés dans PROGRESS.md.

Non vérifiés réellement : fournisseurs OAuth Google/Microsoft, Brevo et SMS,
HTTPS/Nginx du staging, iPhone/Android, clé physique, caméra et impression L7160.
Le S3 est simulé dans les tests de cette PR ; pas de nouveau test SeaweedFS réel.
Les flux SMTP sont vérifiés sur Mailpit ; aucune livraison Brevo n'est revendiquée.
