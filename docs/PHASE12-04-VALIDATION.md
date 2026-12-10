# Phase 12 — PR 4 : exploitation, preuves et limites

Les [compléments demandés avant merge](PHASE12-04-COMPLEMENTS.md) remplacent
la politique de diagnostic décrite ici et ajoutent les mesures après optimisation.
Les mesures ci-dessous restent celles de l'essai initial.

Branche `feat/12-operations`, issue du merge autorisé de la PR #17 (`7752f72`).
La nouvelle PR reste à relire et ne doit pas être mergée automatiquement. L'état
et la durée de sa CI sont ceux du dernier contrôle GitHub, indiqués dans le
rapport de livraison. Aucun workflow ni script serveur n'a été modifié.

## Périmètre réellement exécuté

Essais du 10 décembre 2026, Docker Desktop Linux amd64 sur le PC de développement,
16 CPU et 16 657 870 848 octets de mémoire annoncés par Docker. Deux projets
indépendants `harnois-ops-source` et `harnois-ops-restored`, bases `harnois_test`,
volumes PostgreSQL/SeaweedFS distincts ; destinations SFTP et S3 dans un troisième
projet. **Cela teste les protocoles et l'isolation des volumes, pas une panne du
serveur physique ni un WAN.** Les images étaient déjà disponibles localement.

Fixture entièrement fictive : 47 tables inventoriées, 107 lignes au second
snapshot, quatre comptes/rôles et employés, dix factures, un équipement, une
licence, trois objets S3 (3 094 671 octets), des secrets v1/v2 sous deux clés et
deux notifications différées. Un envoi abandonné est nettoyé avant capture.
Les objets de contrôle incluent une photo, un petit contenu PDF synthétique et
un bloc binaire de 1 Mio ; ce dernier n'est pas un document métier rendu.

Images exactes des mesures :

- app/worker : `sha256:d2dc0ef27fc098c4fe7783227d8f07bbfdd767bfce381a39727b83f42c4bcb2e` ;
- migrate : `sha256:5ae5554af20892573099aeecc67bcc96d0ead0da4a3bc3bdb9e2a0bfa3328f1a` ;
- Node 24.22.3, PostgreSQL 17.10, SeaweedFS 4.48, restic 0.20.0.

Le manifeste identifie le checkout applicatif `fd6dcb3` et les images ci-dessus.
Les corrections ultérieures concernent les scripts d'échec/restauration, les
preuves et la garde de runtime Node de l'instrumentation ; aucun modèle métier
ni format de sauvegarde n'a changé. Les builds et contrôles finaux portent sur
le dernier état de la branche.

## Deux sauvegardes complètes

Mesures réelles en secondes, issues de [timings.json](examples/phase12-04/timings.json).
Le stockage entier est arrêté, lu et chiffré par restic ; pas de copie simulée.

| Étape                                             |   Première | Seconde sans modification métier |
| ------------------------------------------------- | ---------: | -------------------------------: |
| Arrêt et drainage app/worker                      |      0,837 |                            0,962 |
| Nettoyages S3 en attente                          |      2,065 |                            3,299 |
| Inventaire logique DB et tous les objets          |      2,238 |                            2,904 |
| `pg_dump` personnalisé PostgreSQL 17              |      0,249 |                            0,399 |
| Arrêt propre SeaweedFS                            |     25,440 |                           25,411 |
| Manifeste et SHA-256 du volume complet            |      0,034 |                            0,035 |
| Capture restic vers SFTP                          |      0,817 |                            0,826 |
| Redémarrage et attente des trois healthchecks     |     43,304 |                           41,642 |
| Publication du tag `complete`                     |      0,720 |                            0,903 |
| Rétention `forget --keep-daily 30 --prune`        |      0,742 |                            0,756 |
| Intégrité avec lecture partielle                  |      0,960 |                            1,037 |
| **Interruption de service**                       | **76,256** |                       **76,840** |
| Du premier arrêt à la fin du contrôle d'intégrité |     79,503 |                           80,446 |

Les précontrôles de configuration/accès au dépôt, avant le premier arrêt, ne sont
pas chronométrés séparément. Les petites différences entre somme des étapes et
temps écoulé comprennent les inspections Docker et l'écriture des preuves.
Le temps d'arrêt de SeaweedFS est observé, pas remplacé par un arrêt forcé.

Taille physique du répertoire distant (`du -sb`, métadonnées comprises) :

| Mesure                    |     Octets |
| ------------------------- | ---------: |
| Après première sauvegarde |  2 107 452 |
| Après seconde sauvegarde  |  2 170 089 |
| **Ajout**                 | **62 637** |

Les deux snapshots restent présents : restic conserve aussi le plus ancien
lorsque le nombre de jours disponibles est inférieur à la politique demandée.
`restic stats --mode raw-data` mesure respectivement 2 101 099 et 2 158 275 octets
de données compressées, soit 57 176 octets supplémentaires hors métadonnées du
dépôt. Preuves [première](examples/phase12-04/first-stats.json) et
[seconde](examples/phase12-04/second-stats.json).
La déduplication n'implique pas zéro octet : battements du worker, dump,
manifestes et journaux internes SeaweedFS changent même sans mutation métier.

Snapshots complets :

- premier : `b4707be838b84c938bdb42b88cc82e3f6da4fa775af80a866e79aed4636778c6` ;
- second, utilisé pour restaurer : `2ed0593608850bf49985eebd19de97da5b7a972777554d928c6c172341028a37`.

## Restauration depuis le second snapshot

Nouveau projet, PostgreSQL vide et volume S3 sans fichier préexistant. L'image
SeaweedFS crée un répertoire vide `filerldb2` lors du montage : le script accepte
des répertoires vides, mais refuse tout fichier/lien préexistant. Ce cas a été
corrigé après un premier refus sûr, avant de rejouer la restauration complète.

| Étape                                             |   Secondes |
| ------------------------------------------------- | ---------: |
| `restic restore --verify`                         |      0,768 |
| Vérification du manifeste et des fichiers         |      0,054 |
| Création des conteneurs/volumes vierges           |      2,001 |
| Copie du volume SeaweedFS restauré                |      0,009 |
| Démarrage PostgreSQL et attente de santé          |      4,876 |
| `pg_restore --exit-on-error`                      |      2,484 |
| Démarrage S3 et bucket idempotent                 |     14,013 |
| Inventaire de la restauration                     |      2,291 |
| Comparaison intégrale                             |      0,089 |
| Quarantaine des envois et révocation des sessions |      2,431 |
| **Commande de restauration, total mesuré**        | **31,507** |
| Reprise worker, santé comprise                    |      9,162 |
| Reprise app, santé comprise                       |      9,148 |
| **Exécution automatisée cumulée**                 | **49,817** |

De l'entrée dans la restauration à la disponibilité finale : **78,288 secondes**,
dont environ 28,47 secondes entre la fin de restauration et la commande explicite
de reprise (revue du résultat et préparation du Mailpit restauré). Installation
de l'OS, téléchargement des images, récupération des clés et bascule DNS/proxy
ne sont pas compris. Ce résultat n'est donc pas un RTO garanti sur le serveur.

[Comparaison complète](examples/phase12-04/restore-comparison.json) : **tout égal**,
avant les changements intentionnels de quarantaine. L'[inventaire](examples/phase12-04/second-inventory.json)
contient les empreintes des 47 tables, les montants, séquences, migrations,
définitions d'index/CHECK, objets et empreintes des chiffrés, jamais leur clair.

- 47 tables : même nombre de lignes et même SHA-256 de leurs lignes ordonnées ;
- six colonnes Decimal : sommes exactes, notamment factures **12 345,60 € HT**,
  **2 469,10 € TVA**, **14 814,70 € TTC**, équipement **1 234,56 € HT**, prix
  d'abonnement **19,99 € HT** ; la colonne sans valeur conserve son total NULL ;
- deux séquences : `Equipment_inventoryNumber_seq` et `Ticket_number_seq`,
  chacune à `1` avec `is_called=true`, valeurs et états identiques ;
- 13 migrations : noms, checksums et états identiques ;
- six index partiels valides, unicités et définitions identiques ;
- `Attachment_exactly_one_parent_check` (exactement un des cinq parents) et
  `ChecklistItem_at_most_one_source_check` (au plus une source) toujours validées ;
- trois objets : tailles et SHA-256 identiques, y compris les octets binaires ;
- trois secrets TOTP v1, une clé de licence v2, une charge NotificationSecret v2 :
  chiffrés identiques et déchiffrement réussi avec le trousseau courant/ancien.

Après comparaison : zéro session, zéro envoi EMAIL/SMS PENDING/PROCESSING, deux
envois UNCERTAIN avec `RESTORE_REVIEW_REQUIRED`, **zéro email reçu dans le Mailpit
restauré**. Reconnexion EMPLOYEE et téléchargement HTTP de la photo restaurée
réussis, SHA-256 identique. Les deux autres objets synthétiques ont été comparés
via S3 ; leur téléchargement comme documents métier n'est pas revendiqué.

## Échecs réellement provoqués

1. **SIGTERM pendant un véritable envoi SFTP**, ralenti volontairement à 128 Kio/s,
   après ajout d'un objet fictif aléatoire de 32 Mio. Code de sortie 143 ; app,
   worker et S3 sains après reprise ; ancien snapshot complet inchangé et aucun
   candidat `pending` restant. Interruption mesurée : **108,531 secondes**.
2. **Code restic 3 injecté après création d'un vrai snapshot candidat**. Ce test
   ne prétend pas simuler une panne physique du disque : il vérifie précisément
   la branche d'erreur « snapshot partiel ». Le candidat existe sans tag complete,
   est supprimé par son ID, les trois services redémarrent sains et l'ancien
   snapshot reste inchangé. Interruption du dernier essai : **74,616 secondes**.

Preuves : [SIGTERM](examples/phase12-04/failure-backup.json),
[code 3](examples/phase12-04/partial-backup-verified.json),
[durées code 3](examples/phase12-04/partial-failure-timings.jsonl).
Le test a détecté puis fait corriger l'utilisation de `forget` avec seulement des
filtres : il faut fournir explicitement les IDs à supprimer. La restauration
refuse de toute façon les snapshots pending, même si le dépôt devient inaccessible
pendant leur suppression.

Après les échecs, `restic check --read-data` lit **les deux snapshots et les onze
packs** sans erreur. Il signale un fichier supplémentaire non critique après
l'interruption, récupérable par `prune` ; cette trace n'est pas dissimulée dans
la [sortie conservée](examples/phase12-04/restic-final-check.log).
Une coupure du moteur Docker a aussi été observée localement (code 255, sans OOM),
mais elle n'est pas présentée comme une simulation contrôlée de panne électrique.
Le dernier scénario a été rejoué jusqu'à son verdict explicite après reprise.

## Santé et confidentialité des journaux

Réponses HTTP réelles avec tous les en-têtes dans
[http-health.json](examples/phase12-04/http-health.json) :

| Appel                               | Résultat                                          |
| ----------------------------------- | ------------------------------------------------- |
| Anonyme, GET `/api/health`          | 200, `{"status":"ok"}`, `Cache-Control: no-store` |
| Anonyme, GET `/api/health/ready`    | 401                                               |
| ADMIN avec session MFA vérifiée     | 200, database/worker/storage `ok`                 |
| IT_MANAGER, TECHNICIAN, EMPLOYEE    | 403 chacun                                        |
| ADMIN, worker arrêté                | 503, worker `stale`, vivacité 200                 |
| ADMIN, S3 arrêté                    | 503, storage `unavailable`, vivacité 200          |
| PostgreSQL arrêté, contrôle interne | sortie 1, database/worker `unavailable`           |

Les pannes sont [consignées séparément](examples/phase12-04/degraded.json).
Quand la base est indisponible, la garde HTTP ne peut pas vérifier une session :
le diagnostic utilisé est le contrôle interne, sans prétendre avoir authentifié
un ADMIN pendant cette panne.

Healthchecks Compose réels :

```json
{"status":"ready","checks":{"database":"ok","worker":"ok","storage":"ok"}}
{"status":"ready","checks":{"database":"ok","worker":"ok"}}
```

Les [sorties app](examples/phase12-04/compose-app-health.json) et
[worker](examples/phase12-04/compose-worker-health.json) font foi. Intervalle 30 s,
délais maximaux Compose 12 s/app et 10 s/worker ; démarrage 60 s/app et 30 s/worker,
trois échecs avant unhealthy. Les contrôles utilisent Node directement, sans npm
ni shell. SeaweedFS a désormais `restart: unless-stopped`, comme app/worker/db.

Parcours de confidentialité : connexion des quatre rôles fictifs, création HTTP
d'un ticket EMPLOYEE avec nom, email et téléphone fictifs, puis envoi par le worker
à Mailpit (au moins deux emails SENT observés). Les 12 lignes app et 24 lignes
worker collectées sont du JSON valide et ne contiennent aucun marqueur personnel,
mot de passe, clé ou jeton de la fixture. Extrait **réel**, sans réécriture :

```json
{"timestamp":"2026-12-10T09:34:11.211Z","level":"info","event":"AUDIT_WRITE","component":"app","correlationId":"28b92afd-8abe-4b83-8f15-9528c5584d8f"}
{"timestamp":"2026-12-10T09:34:14.928Z","level":"info","event":"AUDIT_WRITE","component":"worker","correlationId":"06bfc856-0ce6-4a9a-af95-eacf32894ed5"}
```

`AUDIT_WRITE` désigne l'appel technique d'écriture, pas une preuve de COMMIT.
Le vrai audit métier reste transactionnel en base. Les sorties libres des
dépendances sont masquées ; la contrepartie est la perte de leur détail dans les
logs de production. Les logs du proxy, des fournisseurs et des autres conteneurs
restent hors de cette garantie. Les secrets ne sont pas fournis au logger.

## Vérifications et installation serveur

- **1 080 tests Vitest**, dont 26 nouveaux : schéma fermé du logger, suppression
  réelle des sorties libres, seuils et progression du worker, contrôle de son
  propre identifiant même si un autre worker est sain, 401/403 et quatre rôles,
  configuration avec les seules variables CI. Le test du journal de seuil des
  abonnements a été adapté au logger partagé, sans changer son assertion métier.
- **9 tests Python** des manifestes : symlink, sortie de répertoire, racine,
  snapshot pending, manifeste absent, contenu modifié, montant ou chiffré différent,
  comparaison exacte. ShellCheck passe. Ces contrôles hôte sont exécutés localement,
  distinctement de la CI npm qui ne demande ni Docker, ni restic, ni Python.
- **2 parcours Chromium**, 375 et 1280 px, HTTP 200, sans débordement horizontal,
  erreur console ou violation CSP. Captures inspectées :
  [375 px](screenshots/phase12-04/login-375.png),
  [1280 px](screenshots/phase12-04/login-1280.png).
- **1 091 tests/parcours comptabilisés**, hors répétitions et essais opérationnels
  SFTP/S3, pannes, restauration et téléchargements décrits ci-dessus.
- `operations_health` ajoute seulement `WorkerHeartbeat.lastProgressAt`.
  Le [second migrate dev](examples/phase12-04/second-migrate.log) indique
  `Already in sync, no schema change or pending migration was found.` Les six
  index partiels et deux CHECK sont vérifiés dans la restauration réelle.
- restic S3 : dépôt initialisé, sauvegarde, `check --read-data`, restauration et
  comparaison du fichier réussis ; [preuve](examples/phase12-04/s3-smoke.json).
- Timer : calendrier validé par systemd-analyze, prochain déclenchement
  11 décembre 2026 à 03:15 UTC, soit 04:15 Paris. Pas de timer installé sur le serveur.

Variables applicatives ajoutées : `LOG_LEVEL=info` et
`WORKER_HEALTH_MAX_AGE_SECONDS=90`. `HARNOIS_PROCESS=worker` est fixé par Compose,
pas un secret ni un réglage à ajouter dans staging.env. Configuration hôte séparée
dans `ops/operations.conf.example` et `ops/restic.env.example`.

Les **commandes exactes à exécuter sur le serveur**, les fichiers root 0600,
les deux destinations, l'initialisation du dépôt, le timer et l'alternative cron,
le verrou à ajouter au déploiement et la restauration sont dans
[EXPLOITATION.md](EXPLOITATION.md). La version, date, signature GPG et SHA-256
restic sont dans [RESTIC-PROVENANCE.md](RESTIC-PROVENANCE.md). Aucun secret n'est
placé dans Git ; le propriétaire conserve hors serveur les trois secrets distincts.

## Écarts et points non vérifiés

- Pas de registre d'effacement inventé en avance : format, copie indépendante et
  rejeu restent dans la PR RGPD. Le répertoire est sauvegardé, et un registre non
  vide bloque actuellement la restauration/réouverture. Le hook de copie devient
  obligatoire dès qu'il contient des fichiers.
- Aucun essai sur serveur réel, WAN, destination externe réelle, coffre de clés,
  timer systemd en service, arm64, coupure électrique contrôlée ou SIGKILL pendant
  COMMIT. Les services SMTP sont Mailpit ; pas de Brevo réel, staging HTTPS ni
  appareil physique dans cette PR sans modification d'interface.
- Le contrôle final Linux est isolé du checkout Windows : après redémarrage de
  Docker, le worker de développement régénérait Prisma en boucle (46 redémarrages
  observés), provoquant ENOTEMPTY puis des lectures de fichiers générés incomplets
  pendant les builds Windows. Ses données et sa configuration ne sont pas modifiées.
- Les tests locaux ont d'abord rencontré une ancienne base de tests et des
  fixtures laissées par ses échecs de nettoyage ; migrations appliquées et données
  de test nettoyées avant validation complète. Aucune base de développement modifiée.
- Le laboratoire a utilisé temporairement le socket Docker avec autorisation
  explicite du propriétaire après refus du contrôle automatique ; seuls ses volumes
  nommés étaient montés. Le contrôleur est retiré après collecte des preuves.
