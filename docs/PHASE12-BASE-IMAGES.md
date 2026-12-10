# Phase 12 — actualisation des images de base

PR courte `chore/12-base-images`, depuis le merge autorisé de PR #16 sur
`main` (`6ca0531`). Aucun changement métier, de schéma, de verrou npm ou de workflow.
La PR 4 n'est pas commencée.

Complément avant merge : la provenance du binaire est désormais contrôlée
explicitement au build, au-delà du digest de l'image source. Liste signée,
identité du signataire, empreintes et tests de refus :
[NODE-PROVENANCE.md](NODE-PROVENANCE.md). Ce complément ne change ni la version
ni les octets du binaire Node mesuré ci-dessous.

## Choix des versions

- **Node 24.22.3 LTS** : publié le 10 novembre 2026 selon l'index officiel
  (article de publication daté du 11). Les versions 24.23.0 du 30 novembre et
  24.24.0 du 7 décembre sont trop récentes au 10 décembre.
- **npm 11.21.3** : publication npm du 18 novembre 2026 à 00:18:24 UTC,
  dernière stable admissible de la branche 11. Sa copie globale de tar passe
  de **7.5.4 à 7.5.22**. Cela corrige l'avis critique, pas tous les avis élevés.
- **Debian 13 Trixie**, version stable actuelle. La base officielle Node slim
  du 24 novembre est épinglée ; les mises à jour APT disponibles sont appliquées
  lors de la construction, sans recommandations, avec nettoyage dans la même couche.
- `engines.node` reste **`>=24 <25`**, compatible avec Node 24.22.3 et le runner
  existant. Aucun changement de version imposé au serveur. Les vérifications
  locales utilisent un Node 24.22.3 portable dont le SHA-256 officiel a été vérifié.

Sources : [index Node](https://nodejs.org/dist/index.json),
[publication Node](https://nodejs.org/en/blog/release/v24.22.3),
[registre npm](https://registry.npmjs.org/npm),
[Debian 13.8](https://www.debian.org/News/2026/20261121).

| Usage                                                                     | Image et digest multiarchitecture                                                                               |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Build, development, migrate ; binaire Node du runtime ; initialisation S3 | `node:24.22.3-trixie-slim@sha256:4d00acb4bcc42c454c4eb801526f7ad7f772ea3bd4fd168c5cc2e384abcbb9d4`              |
| Base app/worker                                                           | `gcr.io/distroless/cc-debian13:nonroot@sha256:147226966a55b5d45e282d5c504872f2b0abcc2ef2a3a7eba44f8e175f872bdd` |

L'image officielle `nodejs24-debian13:nonroot`, digest
`5fdb66b60fd1637afb585b529db7d4a3c58df77d6deecae93e6fb918844497fe`, a été tirée
et exécutée : elle contient Node **24.24.0**. Pour respecter le délai de 14 jours,
le runtime est assemblé depuis sa base C++ officielle distroless et **le même
binaire officiel 24.22.3** que les autres étapes. Il ne contient pas de shell.
Aucune incompatibilité fonctionnelle n'a imposé de retour à slim.

## Audit avant/après

Trivy **0.76.2**, base d'avis mise à jour le **10 décembre 2026 à 01:14:34 UTC**,
téléchargée à 06:57:59 UTC. Tous les scans suivants utilisent `--skip-db-update`.
Ni exclusion ni `--ignore-unfixed`. Le premier scan migrate depuis un montage
Windows a dépassé son délai ; la même archive a été rescannée depuis un volume
Linux avec `--timeout 20m`, puis les images finales ont été scannées de même.

| Image   | Critiques avant → après | Élevées   | Modérées  | Faibles   | Inconnues | Taille avant → après         |
| ------- | ----------------------- | --------- | --------- | --------- | --------- | ---------------------------- |
| app     | 6 → 0                   | 38 → 0    | 149 → 25  | 108 → 12  | 21 → 3    | 471.0 → 352.7 Mo (−25.1 %)   |
| worker  | 6 → 0                   | 38 → 0    | 149 → 25  | 108 → 12  | 21 → 3    | 471.0 → 352.7 Mo (−25.1 %)   |
| migrate | 172 → 0                 | 2472 → 91 | 7892 → 62 | 3007 → 68 | 233 → 17  | 3179.4 → 1950.4 Mo (−38.7 %) |

Les chiffres sont des **occurrences paquet/avis**, pas des vulnérabilités
distinctes ni des preuves d'exploitation. Les tailles sont celles de
`docker image inspect` en Mo décimaux, non les octets compressés transférés.
App et worker utilisent exactement la même image : un scan physique, deux
usages déclarés. Leurs tailles ne s'additionnent pas sur un même hôte.

Les rapports JSON donnent les IDs immuables des images, les chemins des paquets,
versions installées et correctives. Les listes complètes sont conservées en
JSON gzip, avec empreinte SHA-256 dans chaque résumé :
[preuves d'audit](examples/phase12-base-images/comparison.json).

**Limite importante** : zéro critique/élevée détectée dans app/worker ne signifie
pas zéro vulnérabilité. Next contient des bundles compilés sans version exploitable
par Trivy, dont tar et cross-spawn. Ils ne sont pas modifiés dans cette PR ;
le suivi et les conditions Linux restent dans [SECURITY.md](SECURITY.md).
Le noyau hôte, PostgreSQL, SeaweedFS et les conteneurs auxiliaires ne font pas
partie des trois usages d'images demandés pour cet audit.

## Alertes critiques et élevées restantes

Aucune critique restante. Toutes les alertes élevées détectées concernent
l'image **migrate**, absente du chemin HTTP et démarrée seulement à la demande.
Les mises à jour disponibles de glibc et zstd ont été ajoutées après le premier
scan ; on ne conserve pas volontairement ces versions corrigibles.

Les paquets système ci-dessous sont hérités de Debian slim et de ses dépendances
essentielles. On ne supprime pas manuellement leurs fichiers pour masquer le
scanner. Les versions et toutes les occurrences sont dans
[after-migrate-audit.json](examples/phase12-base-images/after-migrate-audit.json).

| Famille et paquets présents                                                                                   | Avis élevés                                                                     | Correctif dans Debian Trixie au 10 décembre                            | Présence et usage réel identifié                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| util-linux : bsdutils, libblkid1, liblastlog2-2, libmount1, libsmartcols1, libuuid1, login, mount, util-linux | CVE-2026-76642, CVE-2026-78408, CVE-2026-78409, CVE-2026-78410 (36 occurrences) | Non ; corrections amont/sid, pas de version stable corrective signalée | Utilitaires de la base slim et bibliothèques de connexion/montage. Harnois n'exécute ni mount, ni nsenter, ni les post-hooks X-mount ; migrate tourne sous UID 1000, sans montage d'archives utilisateur.                                                                                         |
| libacl1                                                                                                       | CVE-2026-54369                                                                  | Non ; ABI corrigée en acl 2.4.0, pas encore dans Trixie                | Bibliothèque ACL des outils système. Aucun appel de service Harnois à acl_get_file/acl_set_file ni opération privilégiée sur un chemin utilisateur identifié.                                                                                                                                     |
| libsqlite3-0                                                                                                  | CVE-2026-119373, CVE-2026-119374, CVE-2026-119379                               | Non ; corrections SQLite amont 3.54, pas encore dans Trixie            | Dépendance des composants système, notamment lastlog2. Harnois et migrate utilisent PostgreSQL ; aucune base SQLite/FTS5 ni changeset fourni par un utilisateur.                                                                                                                                  |
| libsystemd0, libudev1                                                                                         | CVE-2026-16742 (2 occurrences)                                                  | Non                                                                    | Bibliothèques de la base, pas un service systemd lancé. Le binaire systemd-homed concerné est **absent**, absence vérifiée dans l'image.                                                                                                                                                          |
| libtinfo6, ncurses-base, ncurses-bin                                                                          | CVE-2025-69720 (3 occurrences)                                                  | Non                                                                    | Support terminal de la base slim. Le chemin infocmp/analyze_string n'est appelé par aucune commande Harnois documentée ; aucun terminfo utilisateur n'est traité.                                                                                                                                 |
| perl-base                                                                                                     | CVE-2026-9538                                                                   | Non, correction reportée par Debian                                    | Perl minimal nécessaire à l'outillage Debian. Le module Archive::Tar concerné est **absent** (chargement vérifié en échec) ; les scripts Harnois sont Node.                                                                                                                                       |
| effect 3.20.0                                                                                                 | CVE-2026-121707                                                                 | Sans objet : paquet npm, correctif 3.22.1                              | Imposé par @prisma/config ; configuration locale Prisma. Aucun TemplateLiteral vulnérable sur une entrée utilisateur identifié. Attendre Prisma compatible, sans résolution forcée.                                                                                                               |
| tar 7.5.22, deux copies                                                                                       | 22 avis × 2 = 44 occurrences, liste ci-dessous                                  | Sans objet : paquets npm                                               | Une copie vient de npm global 11.21.3, l'autre de @vercel/nft → @mapbox/node-pre-gyp dans le verrou. Les commandes administratives font `npm run`, sans installation ni extraction d'archives utilisateur. Attendre npm et les consommateurs compatibles ; ne pas forcer tar 8 dans leurs arbres. |

Sources Debian : [util-linux](https://security-tracker.debian.org/tracker/CVE-2026-76642),
[ACL](https://security-tracker.debian.org/tracker/CVE-2026-54369),
[SQLite](https://security-tracker.debian.org/tracker/CVE-2026-119373),
[systemd](https://security-tracker.debian.org/tracker/CVE-2026-16742),
[ncurses](https://security-tracker.debian.org/tracker/CVE-2025-69720),
[Perl](https://security-tracker.debian.org/tracker/CVE-2026-9538).
Ces constats de chemins non utilisés ne valent pas exemption générale ni preuve
d'impossibilité d'exploitation après compromission. Les alertes restent suivies.

Les deux copies npm de tar sont
`/app/node_modules/tar/package.json` et
`/usr/local/lib/node_modules/npm/node_modules/tar/package.json`.
Pour chaque avis suivant, la raison de présence et l'usage sont ceux de la ligne
tar ci-dessus ; il n'existe pas de correctif APT pour ces copies.

| Avis tar (deux copies pour chaque ligne)                       | Version corrective annoncée |
| -------------------------------------------------------------- | --------------------------- |
| [CVE-2026-140118](https://avd.aquasec.com/nvd/cve-2026-140118) | 8.0.0                       |
| [CVE-2026-140119](https://avd.aquasec.com/nvd/cve-2026-140119) | 8.0.0                       |
| [CVE-2026-140229](https://avd.aquasec.com/nvd/cve-2026-140229) | 8.0.0                       |
| [CVE-2026-140230](https://avd.aquasec.com/nvd/cve-2026-140230) | 8.0.0                       |
| [CVE-2026-140231](https://avd.aquasec.com/nvd/cve-2026-140231) | 8.0.0                       |
| [CVE-2026-140234](https://avd.aquasec.com/nvd/cve-2026-140234) | 8.0.0                       |
| [CVE-2026-140235](https://avd.aquasec.com/nvd/cve-2026-140235) | 8.0.0                       |
| [CVE-2026-140236](https://avd.aquasec.com/nvd/cve-2026-140236) | 8.0.0                       |
| [CVE-2026-140238](https://avd.aquasec.com/nvd/cve-2026-140238) | 8.0.0                       |
| [CVE-2026-140239](https://avd.aquasec.com/nvd/cve-2026-140239) | 8.0.0                       |
| [CVE-2026-140240](https://avd.aquasec.com/nvd/cve-2026-140240) | 8.0.2                       |
| [CVE-2026-140241](https://avd.aquasec.com/nvd/cve-2026-140241) | 8.0.0                       |
| [CVE-2026-140242](https://avd.aquasec.com/nvd/cve-2026-140242) | 7.5.24                      |
| [CVE-2026-140244](https://avd.aquasec.com/nvd/cve-2026-140244) | 8.0.0                       |
| [CVE-2026-140245](https://avd.aquasec.com/nvd/cve-2026-140245) | 8.0.0                       |
| [CVE-2026-140246](https://avd.aquasec.com/nvd/cve-2026-140246) | 8.0.0                       |
| [CVE-2026-140247](https://avd.aquasec.com/nvd/cve-2026-140247) | 8.0.0                       |
| [CVE-2026-140248](https://avd.aquasec.com/nvd/cve-2026-140248) | 8.0.0                       |
| [CVE-2026-140249](https://avd.aquasec.com/nvd/cve-2026-140249) | 8.0.0                       |
| [CVE-2026-140250](https://avd.aquasec.com/nvd/cve-2026-140250) | 8.0.0                       |
| [CVE-2026-140251](https://avd.aquasec.com/nvd/cve-2026-140251) | 8.0.0                       |
| [CVE-2026-140252](https://avd.aquasec.com/nvd/cve-2026-140252) | 8.0.0                       |

## Preuves fonctionnelles dans les images de production

- **Photo / sharp / file-type / S3 réel** : JPEG avec GPS envoyé par la Route
  Handler, stocké dans SeaweedFS privé puis relu via HTTP. 2 046 050 →
  **1 518 222 octets** ; **3165 × 2334** conservés ; 7 champs EXIF dont GPS avant,
  zéro EXIF et zéro GPS après. Sortie indépendante Pillow :
  [exif.txt](examples/phase12-base-images/exif.txt). Réencodage contrôlé visuellement,
  pas de dégradation notable. Suppression par l'API ensuite vérifiée.
- **PDFKit / polices locales** : [attestation](examples/phase12-base-images/handover.pdf)
  et [planche L7160](examples/phase12-base-images/labels.pdf), obtenues par les routes
  de l'image de production, signatures PDF vérifiées, pages rendues avec Poppler
  et inspectées. Données fictives uniquement.
- **Worker / SMTP réel local** : 14 notifications mises en file, 14 reçues par
  Mailpit, toutes SENT, zéro NotificationSecret après envoi. Un
  [email reçu](examples/phase12-base-images/mail/factor_added.html) et le
  [compte rendu](examples/phase12-base-images/mail-delivery.txt) sont conservés.
- **SIGTERM** : worker arrêté en 1,365 s, code 0, journal WORKER_STOPPED,
  heartbeat STOPPED et stoppedAt présent. Application arrêtée en 1,596 s,
  code **143**, convention explicite de Next après fermeture du serveur et
  nettoyage (`next/dist/server/lib/start-server.js`). Pas de SIGKILL ni OOM.
  Mesure au repos après les essais, pas une simulation de coupure pendant SMTP.
- **Non root / tmpfs / healthcheck** : app/worker UID/GID 65532 ; tmpfs 96 Mio,
  mode 0700, nosuid/noexec, écriture/lecture/suppression réussies. Healthcheck exec
  Node réellement `healthy`, sans shell. migrate reste UID 1000.
- **Aucune couche npm dans le runtime** : inspection des 24 couches et de leurs
  6147 entrées, sans npm/npx/corepack ni whiteout de suppression de ces outils.
  Résultats : [runtime.json](examples/phase12-base-images/runtime.json) et
  [runtime-layers.json](examples/phase12-base-images/runtime-layers.json).
- **Commandes migrate** : migrate deploy ; db:seed et db:seed:demo exécutés deux
  fois ; auth:invite-admin avec présence en base vérifiée et URL non publiée ;
  auth:reset-mfa avec confirmation, facteurs/sessions supprimés et notification
  créée ; crypto:rotate sur les trois catégories, pause/reprise et refus d'une
  clé inconnue/d'un chiffré altéré ; db:seed:checklists ; checklists:scan-overdue ;
  tasks:run storage-cleanup. Toutes terminées avec code 0 sur une base jetable
  distincte. [Sorties](examples/phase12-base-images/migrate-commands.txt).
- **Contrôles locaux** : typecheck, **1054 tests Vitest / 46 fichiers**, build et
  lint. Build Docker sans fichier .env ni secrets. Parcours Chromium
  [375 px](examples/phase12-base-images/photo-375.png) et
  [1280 px](examples/phase12-base-images/photo-1280.png), aucune erreur console.

## Exploitation et limites

Procédure de renouvellement mensuel des digests et audit après chaque faille
critique pertinente : [EXPLOITATION.md](EXPLOITATION.md). Le changement d'UID du
runtime est accompagné par celui du tmpfs Compose ; aucun volume applicatif
persistant ne demande de changement de propriétaire sur le serveur.

L'image migrate conserve les dépendances JavaScript verrouillées du dépôt ;
pas d'élagage des outils npm dans cette PR courte. Aucun client PostgreSQL ajouté,
puisqu'aucune commande actuelle ne l'utilise. Aucun contournement de la règle des
14 jours pour Node ou npm, aucune modification transitive de Prisma.

Tests réalisés sur **Linux amd64 via Docker Desktop**. Arm64 non exécuté,
déploiement staging/production non effectué, Brevo/SMTP public, imprimante réelle,
caméra/téléphones physiques et restauration de sauvegarde non retestés.
Le serveur et `.github/workflows/` restent inchangés.
