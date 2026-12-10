# Avancement de Harnois

## Fait

### Phase 12 — PR 6 : effacement des données identifiantes

- PR #19 passée en Ready for review et mergée sur autorisation explicite ; branche
  `feat/12-privacy-erasure` depuis `d2941e8`. Revue ADMIN avec preuve récente,
  blocages métier, confirmation irréversible, traitement par lots et archive restreinte.
- Registre minimal signé, deux copies durables avant suppression ; reprise et
  rejeu courant obligatoires après restauration. Fichiers supprimés après commit,
  état terminé seulement après vérification d'absence S3.
- Migrations `privacy_erasure` et `privacy_erasure_lookup` ; second migrate dev
  sans dérive, six index partiels et deux CHECK conservés. Aucun changement de stack.
- Validation : 1 158 tests, 10 parcours navigateur à 375/1280 px, vrai worker et
  SeaweedFS, sauvegarde SFTP puis restauration de 50 tables/4 objets sur volumes
  vierges et rejeu. Checkpoint altéré : réouverture refusée. Compaction testée sans
  promesse d'effacement matériel. Détails : [PHASE12-06-VALIDATION.md](PHASE12-06-VALIDATION.md).

### Phase 12 — PR 5 : notice, export et conservation

- PR #18 passée en Ready for review et mergée sur autorisation explicite ; branche
  `feat/12-privacy-export` depuis main `500f2a8`.
- Notice UTF-8 configurable pour les sessions complètes, modèle fourni et alerte
  ADMIN si la configuration manque. Export ADMIN JSON/PDF avec preuve récente,
  revue explicite des textes, notes internes et fichiers ; projection commune,
  pagination exhaustive, empreinte liée à la session et aucune copie serveur.
- Migration `privacy_retention` : décisions de conservation justifiées,
  revue annuelle des employés partis et gels globaux de purge ADMIN. Audit purgé
  après 12 mois civils ; notifications terminales après 90 jours et non lues après
  12 mois. Échecs et envois incertains préservés jusqu'à résolution ADMIN.
- Tests des refus, secrets et tiers exclus, pagination de 205 commentaires,
  dossier trop volumineux refusé sans troncature, preuve expirée/altérée et
  sérialisation des purges. Parcours navigateur en production à 375 et 1280 px,
  JSON/PDF et copie d'une pièce jointe depuis le vrai SeaweedFS.
- Second migrate dev sans différence ; six index partiels et deux CHECK conservés.
  Validation finale : 1 141 tests Vitest / 53 fichiers, 12 parcours Playwright ;
  purges audit/non-lus exécutées par le vrai worker de production, santé et arrêt
  propres. Aucun secret ou fichier d'environnement réel lu pendant les essais.
  Détails, captures et limites : [PHASE12-05-VALIDATION.md](PHASE12-05-VALIDATION.md).

### Phase 12 — PR 4 : exploitation

- Complément volumétrie avant merge : inventaire S3 clé/taille et SHA-256 repris
  de la base, sans relecture de contenu ni hash physique pendant l'arrêt ; contrôle
  restic par sept portions après reprise et contrôle mensuel des objets en service,
  par lots avec curseur et rapports privés. Nouveau timer de vérification à 05:30.
- Jeu synthétique de 5 Go, puis passages de référence à 5,2 Go et +200 Mo :
  interruption 181,469 s puis 50,947 s ; passage supplémentaire à 5,6 Go avec cache
  Linux écarté : 56,754 s, 5,604 Go de lectures bloc confirmées. Extrapolation
  quotidienne prudente 20 Go : 2–4 min, selon disque/réseau/base ; pas un SLA.
- Restauration réelle de 543 objets / 5,4 Go sur volumes vierges : comparaison
  complète réussie, 369,488 s avant revue opérateur. Healthcheck PostgreSQL corrigé
  en TCP après détection du serveur temporaire d'initdb. Contrôle en service des
  543 objets : zéro écart, 73,179 s, application et worker disponibles.
- Deux pannes rejouées sur le jeu volumineux : SIGTERM pendant un transfert réel
  et code 3 après création d'un candidat ; services sains, aucun candidat publié,
  suppression du candidat et snapshot complet précédent préservé.
- Source maps Next/worker privées et résolution native des piles : erreurs réelles
  vers `src/`, URL de maps en 404, aucune map publique. Image +63,55 Mio ; pic RSS
  médian de diagnostic +11,10 Mio app et +5,95 Mio worker. Mesures, hypothèses,
  limites et preuves : [PHASE12-04-VOLUME.md](PHASE12-04-VOLUME.md).
- Validation locale finale de ces compléments : 1 104 tests Vitest / 51 fichiers,
  14 tests Python, ShellCheck, lint, typecheck et build verts ; images finales
  app/worker et migrate contrôlées. La CI de référence est celle du dernier commit
  de la PR #18, suivie avant livraison du rapport.

- Compléments avant merge de la PR #18 : erreurs structurées avec nom/code/appels
  et causes, messages exclus en info et filtrés en debug avec avertissement au
  démarrage. Treize tests supplémentaires, dont six injections dans les vrais
  points d'entrée Route Handler/worker/commande. Les sorties JSON des commandes
  restent séparées de tous les journaux, y compris les avertissements debug.
- Interruption médiane après réduction des attentes : 50,136 s sur trois essais
  (49,434–54,943), contre 66,263 s lors de la nouvelle référence détaillée.
  Restauration du snapshot optimisé et deux pannes de sauvegarde rejouées avec
  succès. Détail des anciennes 76 s, sous-étapes et estimation 500 Mo / 20 Go :
  [PHASE12-04-COMPLEMENTS.md](PHASE12-04-COMPLEMENTS.md).

- PR #17 passée en Ready for review et mergée sur autorisation explicite ; branche
  `feat/12-operations` depuis main `7752f72`.
- Vivacité publique minimale, disponibilité ADMIN, healthchecks Node app/worker,
  identité propre au worker et progression distincte du battement ; migration
  `operations_health`, second migrate dev sans différence.
- Journal JSON fermé, sorties libres des dépendances masquées ; parcours réel
  ticket avec données fictives et emails Mailpit, sans données personnelles dans
  les logs. Interface de connexion restaurée vérifiée à 375 et 1280 px.
- restic 0.20.0 vérifié contre sa liste signée, scripts hôte avec verrou partagé,
  sauvegarde cohérente, publication après redémarrage sain, rétention et contrôle
  d'intégrité. Deux snapshots réels sur SFTP et essai indépendant du backend S3.
- Restauration réelle sur volumes vierges : 47 tables, montants, deux séquences,
  13 migrations, six index partiels, deux CHECK, trois objets et trois catégories
  de secrets identiques. Sessions révoquées et deux envois mis en quarantaine.
- SIGTERM pendant un transfert réel et code 3 injecté après un vrai candidat :
  services remis en route, candidat exclu/supprimé, snapshot complet conservé.
- Guide serveur, timer 04:15 Europe/Paris, conservation des clés et commandes
  détaillées dans [EXPLOITATION.md](EXPLOITATION.md). Mesures et limites dans
  [PHASE12-04-VALIDATION.md](PHASE12-04-VALIDATION.md). État CI : contrôles du
  dernier commit de la PR ; aucune modification des workflows ni du serveur.

### Phase 12 — images de base, avant PR 4

- PR #16 mergée sur autorisation explicite ; `chore/12-base-images` depuis main
  `6ca0531`. Node 24.22.3 partout dans les images, Debian 13 Trixie, npm 11.21.3
  dans l'outillage slim ; correctifs APT disponibles intégrés.
- Runtime app/worker distroless, même binaire Node officiel ; npm/npx/corepack
  absents de toutes les couches, healthcheck exec Node, UID et tmpfs 65532.
- Complément PR #17 : signature GPG de SHASUMS256.txt vérifiée avec une clé active
  de publication Node ; SHA-256 des archives épinglés dans Dockerfile, extraction
  après contrôle et comparaison octet pour octet avec le Node de build/migrate.
  Retour obligatoire à distroless Node officiel dès qu'une version admissible
  est disponible ; détails et preuves dans NODE-PROVENANCE.md.
- Photos sans EXIF via S3 réel, PDF d'attestation/étiquettes, 14 emails Mailpit,
  arrêts SIGTERM et toutes les commandes migrate vérifiés ; 1054 tests verts.
- Audit Trivy avant/après, limites des bundles compilés et analyse des alertes
  restantes dans [PHASE12-BASE-IMAGES.md](PHASE12-BASE-IMAGES.md).
  Maintenance mensuelle et commandes d'audit dans [EXPLOITATION.md](EXPLOITATION.md).

### Phase 12 — PR 3 : sécurité

- PR #15 passée en Ready for review puis mergée sur autorisation explicite ;
  branche `feat/12-security` créée depuis main `61f3fbd`.
- CSP par document avec nonce, politiques restrictives API/fichiers, HSTS HTTPS,
  caméra limitée au document scan ; cookies contrôlés par parcours HTTP/HTTPS.
- Contrôle AST de 54 entrées protégées, trois méthodes publiques explicitement
  exemptées, retrait volontaire d'une garde effectivement refusé.
- Chiffrement v2 et trousseau de lecture, journal EncryptionRotation ; trois
  catégories migrées dans l'image migrate, pause/reprise et refus d'altération.
  Second migrate dev sans différence ; six index partiels et deux CHECK conservés.
- App/worker sans npm, npx, corepack ni tar global de npm ; commandes administratives
  conservées et testées dans migrate, y compris les seeds et tasks:run.
- 1054 tests Vitest et 86 parcours navigateur distincts validés ; balayage de
  70 URL aux deux largeurs, zéro violation CSP. Contrôles HTTPS Nginx locaux,
  cookies Secure, erreurs 413/502, worker démarré puis arrêté proprement.
- Audit Trivy élargi aux images : alertes Debian et npm global de migrate à
  traiter, audit global non vert. Résultats, limites et en-têtes complets :
  [PHASE12-03-VALIDATION.md](PHASE12-03-VALIDATION.md).

### Phase 12 — PR 2 : dépendances

- 22 dépendances directes aux versions validées ; date npm au 25 novembre 2026.
  109 entrées nouvelles/modifiées contrôlées, aucune préversion supplémentaire.
- 995 tests Vitest, dont 8 régressions du résolveur Zod ; 26 parcours Playwright
  sur le standalone à 375/1280 px ; lint, typecheck et build verts.
- Trois PDF de production régénérés et leurs six pages inspectées ; cinq QR
  décodés. Les 14 modèles d’email sont reçus dans Mailpit via le worker.
- Audit npm : 14 → 5 entrées (4 élevées, 1 faible), sans override Effect/tar.
  Schéma inchangé, six index partiels et deux CHECK conservés.
- Rapport et preuves : [PHASE12-02-VALIDATION.md](PHASE12-02-VALIDATION.md).

### Phase 12 — PR 1 : correctif cross-spawn

- Override npm global `cross-spawn@7.1.1`, avec exception de date autorisée par le
  propriétaire ; aucune autre version du verrou modifiée. La date limite npm
  reste inchangée dans cette PR, sa montée appartient à la PR 2.
- Copie compilée de Next.js laissée intacte. Présence, SHA-256, conditions Windows
  absentes du déploiement Linux, suivi Effect/tar et contrôle à chaque montée de
  Next documentés dans [SECURITY.md](SECURITY.md).
- Résultats des contrôles et inspections d'images :
  [PHASE12-01-VALIDATION.md](PHASE12-01-VALIDATION.md).
- Lint, typecheck, 987 tests Vitest et builds Linux app/migrate réussis ; deux
  parcours Chromium à 375/1280 px, soit 989 tests/parcours. App et worker démarrés
  sur base éphémère, arrêt propre du worker, six index partiels et deux CHECK
  vérifiés. Audit npm : 14 paquets signalés, aucun critique ; copies intégrées
  hors verrou suivies séparément. Aucune migration ni variable ajoutée.

### Phase 11 — notifications et tâches planifiées

- File durable dans les transactions métier, gabarits fermés HTML/texte, secrets
  d'authentification chiffrés séparément ; invitations, MFA, tickets et checklists.
- Worker dans les deux Compose, réservation atomique, priorité équitable, trois
  tentatives, états incertains sans retry automatique, renvoi ADMIN avec preuve récente.
- Planification Paris, lots et curseurs atomiques, rattrapage journalier limité au
  jour courant pour le récapitulatif, empreintes persistantes après purge.
- Cloche, lecture personnelle, préférences et administration avec santé/bandeaux.
- 987 tests Vitest verts et 20 parcours navigateur distincts ; contrôles types/lint/build
  réussis. Exemples Mailpit réels,
  mesures mémoire, captures 375/1280 px et vérifications Compose dans
  [PHASE11-VALIDATION.md](PHASE11-VALIDATION.md).
- Second migrate dev sans différence ; six index partiels et deux CHECK intacts.

### Phase 10 — checklists

- Modèles versionnés, snapshots au lancement, responsables, échéances civiles et
  replanification explicite. Liste filtrable, Mes tâches, onglet employé et tuiles.
- Huit actions via les services métier, vérification de l’état réel sans forçage,
  journal durable, tâches éditeur uniques, clôture automatique et réouverture motivée.
- Propositions explicites Actif/Parti réutilisant les règles de transition employé.
- Migration checklist_workflows : deux index partiels et CHECK de source ; six
  index partiels au total, CHECK Attachment à cinq parents conservé.
- Seed create-only et scanner manuel idempotent ; PDF audité dans le standalone.
- Aucune nouvelle dépendance, variable, modification de workflow ou du serveur.
- Lint, typecheck, 937 tests Vitest et build réussis avec les quatre variables CI ;
  80 parcours navigateur distincts validés dans l’image de production (dont deux
  en mode none), soit 1 017 tests. Dix captures à 375/1280 px et PDF fictif de deux pages.
- Second migrate dev sans différence ; six index partiels et deux CHECKs validés.
  Résultats, limites et services corrigés dans [PHASE10-VALIDATION.md](PHASE10-VALIDATION.md).
  État et durée de la CI dans la PR et le rapport de livraison.

- Phase 09 implémentée depuis `main` (`0ae984b`) sur `feat/09-tickets`, après
  merge de la PR #10 explicitement autorisé par le propriétaire.
- Auto-hébergement : résolution centrale des IP, mode `none` par défaut avec
  avertissement de démarrage et bandeau ADMIN, compteurs anonymes adaptés,
  préfixe d’inventaire configurable et inclus dans l’empreinte des imports.
  Exemples Nginx/Caddy/Traefik dans [SELF-HOSTING.md](SELF-HOSTING.md).
- Tickets : demandeur imposé côté serveur pour EMPLOYEE, état effectif unique,
  cycles de résolution, délais continus, commentaires immuables, fichiers
  internes privés, quotas sous verrou et événements durables sans notification.
  Intégrations recherche, tableau de bord, fiches employé/équipement et Mon espace.
- Migration `20261202152040_ticketing` : recherche normalisée, événements, index,
  relation commentaire et CHECK à cinq parents. Second migrate dev sans dérive ;
  les quatre index partiels restent intacts. Détails et preuves dans
  [PHASE09-VALIDATION.md](PHASE09-VALIDATION.md).
- Phase 09 vérifiée : lint, typecheck, 878 tests Vitest et build avec les seules
  quatre variables CI ; 76 parcours Playwright dans l’image de production avec
  SeaweedFS privé, dont deux contrôles complets du mode none. Total : 954 tests.
  Douze captures fictives à 375/1280 px dans `docs/screenshots/phase09/`.

- Phase 08 implémentée depuis `main` (`f7167c4`) sur `feat/08-dashboard`, après
  merge de la PR #9 explicitement autorisé par le propriétaire.
- Accueils par rôle, tableau de bord sans finances pour TECHNICIAN, assignations
  paginées et export audité, recherche POST filtrée en SQL, lecture opérationnelle
  des abonnements. Graphiques SVG et tableaux accessibles, sans dépendance ajoutée.
- Fenêtre civile inclusive commune aux garanties et renouvellements ; revue des
  comptes désormais filtrée/comptée/paginée en SQL. Champs de recherche remplis
  par les services, migration `20261202122633_dashboard_global_search` sans dérive.
  Les quatre index partiels et la CHECK Attachment restent intacts.
- Lint, typecheck, 808 tests Vitest et build réussis avec les quatre variables CI.
  70 parcours Playwright réussis dans l’image de production : 878 tests au total.
  Mesures sur volume synthétique séparé du seed ; détails, preuves navigateur
  et résultat de livraison dans [PHASE08-VALIDATION.md](PHASE08-VALIDATION.md).

- Phase 07 implémentée depuis `main` (`567b42d`) sur `feat/07-invoices`, après
  merge de la PR #8 explicitement autorisé par le propriétaire.
- Factures, TVA Decimal, états, totaux PostgreSQL, liens équipement/abonnement,
  export comptable audité ; photos du matériel et logos privés.
- SeaweedFS interne en développement et production ; application dev dans Compose,
  initialisation idempotente et identités S3 séparées. Pipeline de fichiers borné,
  nettoyage durable, réencodage sans EXIF et restriction à un seul parent en base.
- Migration `20261202102317_invoice_files_storage` appliquée, puis second migrate dev :
  `Already in sync, no schema change or pending migration was found.`
  CHECK conservée, insertions avec zéro ou deux parents refusées.
- Preuves et résultats : [PHASE07-VALIDATION.md](PHASE07-VALIDATION.md).
- Lint, typecheck, 776 tests Vitest et build réussis avec les quatre variables CI.
  64 parcours Playwright à 375/1280 px et un benchmark dans l'image de production
  avec le vrai SeaweedFS réussis, soit 841 tests. Douze captures relues.

- Phase 06 implémentée depuis `main` (`90d2936`) sur `feat/06-software` :
  catalogue et offres, abonnements et coûts Decimal, licences chiffrées,
  comptes, accès, revue et retrait global au départ. Pages personnelles et
  onglets employés renseignés ; exports CSV auditables sans clé.
- Premier commit `6553aeb` : espaces insécables des deux côtés du tiret cadratin
  dans les PDF. Étiquette étroite et attestation rendues et relues ; exemple
  [régénéré](examples/equipment-label-typography.pdf). La coquille « fctif »,
  non reproduite, reste ignorée à la demande du propriétaire.
- Migration `20261130145727_software_subscription_accounts` créée par Prisma.
  Second `migrate dev` immédiatement après :
  `Already in sync, no schema change or pending migration was found.`
- Le périmètre, les règles et les résultats de phase 06 sont décrits dans
  [SOFTWARE.md](SOFTWARE.md) et [PHASE06-VALIDATION.md](PHASE06-VALIDATION.md).
  Aucune dépendance, variable d’environnement, configuration serveur ni workflow ajouté.
- Vérification locale finale avec les quatre variables de CI : lint, typecheck,
  728 tests Vitest et build réussis. 54 scénarios Playwright validés à 375/1280 px,
  soit 782 cas automatisés ; 18 captures fictives dans `docs/screenshots/phase06/`.
- Image Docker de production construite et démarrée localement sous UID 1000 ;
  connexion HTTP 200 et redirection des visiteurs anonymes des abonnements vérifiées.
- [PR #8](https://github.com/FoxTimew/Harnois/pull/8) ouverte pour relecture, sans merge.
  Le statut du dernier commit est consultable dans ses contrôles GitHub.
- Récapitulatif de départ relu dans la transaction : le test navigateur vérifie
  aussi un compte modifié après chargement de la page, sans libellé dans l’audit.

- Plan de phase 00 validé le 5 novembre 2026.
- Base de travail : `main`, commit `60e3d6c963c68537e650b555064db2238a32875b`.
- Socle implémenté sur `chore/00-bootstrap` : Next.js App Router, TypeScript strict,
  TailwindCSS, shadcn/ui, ESLint, Prettier et page provisoire française.
- Client Prisma généré hors Git, singleton serveur, migration initiale et seed
  idempotent (1 organisation, 2 pôles, 1 site, 5 catégories).
- Migration `20261105160024_init` générée par `prisma migrate dev --name init` :
  quatre `CREATE UNIQUE INDEX ... WHERE`, sans retouche du SQL.
  Le second `prisma migrate dev`, exécuté immédiatement après, répond :
  `Already in sync, no schema change or pending migration was found.`
  Une seule migration existe ; les quatre index sont présents et valides en base.
- Validation Zod au démarrage ; refus des configurations invalides avec code de
  sortie 1 et messages sans valeurs sensibles. Build Docker sans variable applicative.
- `emailSchema` partagé (trim + minuscules), validation EUR et tests unitaires.
- 30 tests Vitest réussis, dont 7 tests PostgreSQL : écriture/relecture, nettoyage
  transactionnel, seed relançable, présence et comportement des quatre index partiels.
- Contrôles locaux avant publication : lint, typecheck, test et build réussis.
- Séquence du runner également reproduite avec succès dans un conteneur Linux
  Node 24, sans fichier .env, avec CI=true et les seules quatre variables applicatives :
  npm ci, prisma generate, migrate deploy, lint, typecheck, test, build.
  Cette reproduction locale utilise harnois_test ; elle ne remplace pas la CI GitHub.
- 2 tests Playwright réussis ; captures relues à 375 px et 1280 px dans
  `docs/screenshots/`, sans débordement horizontal ni erreur JavaScript.
- Services locaux opérationnels : PostgreSQL 17, SeaweedFS 4.48, Mailpit.
  Bucket créé automatiquement et création relançable ; écriture/relecture S3
  signées vérifiées avec suppression du seul objet de test.
- Images de production construites, migration appliquée sur une base jetable,
  serveur standalone sain (HTTP 200) sous l'utilisateur node, UID 1000.
  L'image applicative ne contient ni fichier .env, ni CLI Prisma, ni @visx, ni gensync.
- Schéma, configuration Prisma et workflows du commit de départ inchangés.
  Ancien `partial_indexes.sql` supprimé conformément au plan révisé.
- [PR #1](https://github.com/FoxTimew/Harnois/pull/1) mergée, base de la phase 01 :
  `cac5326b36b8be76785219d6c4045733e82ccdc8`.
  CI GitHub validée le 16 novembre 2026 sur le runner Linux VMGIT :
  [verify réussi en 4 min 22 s](https://github.com/FoxTimew/Harnois/actions/runs/42228834110/attempts/3),
  avec npm ci, génération Prisma, migration initiale sur base jetable, lint,
  typecheck, 30 tests et build. Le statut du dernier commit reste consultable sur la PR.
  Le déploiement est volontairement ignoré pour une PR.

### Phase 01

- [PR #2](https://github.com/FoxTimew/Harnois/pull/2) mergée le 24 novembre 2026
  sur autorisation explicite du propriétaire, au commit
  `f9b1143cd489ccaa838037b3728803e5a31f8227`. La CI de la PR était verte avant merge.
- Authentification Better Auth 1.7.15 : email/mot de passe, Google et Microsoft,
  inscription uniquement sur invitation ; aucune adaptation interne de la bibliothèque.
- Réservation atomique par updateMany conditionnel, rôle/employé fixés dès la création,
  email vérifié par le lien, cookie d'invitation signé et temporaire sans jeton brut.
- Liaison automatique Google vérifié uniquement, Microsoft explicite avec session
  récente recontrôlée au callback ; dernière méthode protégée même en concurrence.
- requireUser central, sessions de 7 jours sans cache cookie, renouvellement à 24 h,
  utilisateurs désactivés refusés ; champs additionnels non modifiables par le client.
- Compteurs RateLimit PostgreSQL, limite par IP et SHA-256 d'email, journal sans
  données personnelles ni secrets, télémétrie Better Auth désactivée.
- Seule évolution du schéma : RateLimit et migration auth_rate_limit. Second
  migrate dev : « Already in sync, no schema change or pending migration was found. »
- Pages françaises de connexion, invitation, récupération, sécurité et administration
  des invitations. 8 tests Playwright verts à 375/1280 px ; captures relues dans
  `docs/screenshots/phase01/`, sans débordement ni erreur JavaScript du parcours principal.
- 96 tests Vitest verts : 30 existants et 66 nouveaux (9 unitaires, 57 intégration).
  Les tests attendus sont détaillés dans `docs/PHASE01-VALIDATION.md`.
- lint, typecheck et build réussis localement. Images app/migrate construites sans
  variables applicatives au build ; migration sur base vide et standalone non root
  sain sous UID 1000. Absence de Prisma CLI, @visx, gensync et fichier .env dans app.
- Commande premier ADMIN vérifiée localement et dans le projet Docker local nommé
  harnois-staging, lien accepté par HTTP et seconde commande correctement refusée.
- Envoi SMTP réel vers Mailpit local reçu en HTML français et texte. Transport
  externe non nécessaire pour les tests ; absence de SMTP gérée sans bloquer le serveur.
- Documentation des callbacks, SMTP, récupération des réservations, Nginx et
  changements IP/URL ; commande exacte sous harnois-deploy avec l'env-file serveur.
- Séquence complète du runner reproduite sous Linux Node 24, sans .env et avec
  uniquement les quatre variables applicatives : npm ci, generate, migrate deploy,
  lint, typecheck, 96 tests et build réussis. Le statut GitHub de référence reste
  celui du dernier commit de la PR phase 01.

### Correctif Next.js préalable à la phase 02

- Branche `chore/deps-next-16.4.6`, depuis le main `f9b1143`.
  Next.js et son plugin ESLint passent de 16.4.2 à 16.4.6. Les onze versions
  modifiées du verrou appartiennent à Next.js ; elles sont stables et publiées
  le 9 novembre 2026. Aucune résolution transitive de Prisma n'est forcée.
- Lint, typecheck, 96 tests Vitest et build réussis avec les seules quatre
  variables applicatives de CI ; la base locale reste `harnois_test`.
  Huit tests Playwright réussis à 375 et 1280 px ; captures Accueil et Sécurité
  relues sans régression visible ni débordement horizontal.
- Images Docker app et migrate construites sans variables applicatives au build.
  L'app démarre sous UID 1000 et répond HTTP 200 sur `/`, `/login` et
  `/api/auth/get-session` avec les quatre variables de test.
- Effect 3.20.0 est absent du standalone et de l'image app, présent dans
  l'outillage et l'image migrate via `@prisma/config@7.10.1`.
  Aucun appel à `Schema.TemplateLiteral` ou à son compilateur d'expressions
  régulières pendant `prisma generate` et `prisma migrate deploy` : lecture
  du code et mesure V8 avec témoin positif. Détails et limites dans
  [la vérification des dépendances](DEPENDENCIES-2026-11-24.md).
- Aucun changement applicatif, de schéma, de migration, de variable ou de workflow.
- [PR #3](https://github.com/FoxTimew/Harnois/pull/3) mergée sur autorisation explicite
  du propriétaire ; base de la phase 02 : `54b0be078e5fecf4ca18a369be95ca653978f528`.
  Le diagnostic demandé avant reprise compare les logs des PR #2 et #3 dans
  [CI-2026-11-26.md](CI-2026-11-26.md). Ralentissement surtout npm, compilation et
  checkout ; cause précise du runner non vérifiable sans métriques. Serveur inchangé.

### Phase 02

- Branche `feat/02-mfa` depuis main à jour. Couche MFA maison, sans plugin 2FA/passkey
  Better Auth, sans changement du schéma ni des migrations.
- Politique relue à chaque requête : rôles obligatoires, mfaEnforced, activation
  volontaire, facteurs confirmés et état de session. Pages, Server Actions, Route
  Handlers et hook Better Auth protégés ; 13 routes MFA explicitement autorisées.
- TOTP chiffré AES-256-GCM versionné et lié à son propriétaire, confirmation,
  fenêtre ±1 pas et refus du rejeu. WebAuthn multi-clés, challenges liés à la
  session et à usage unique, origine/RP/signature/compteur vérifiés.
- Dix codes de secours à 80 bits, empreintes SHA-256 versionnées liées à l'utilisateur,
  consommation atomique et régénération. Verrous utilisateur, limite commune de
  cinq échecs, audits sans secrets, notifications après commit.
- Preuve récente sur les actions sensibles ; Google et Microsoft exigent désormais
  une liaison explicite. Réinitialisation d'autrui par ADMIN et commande opérateur.
- 137 tests Vitest verts dans 11 fichiers (96 précédents, 41 supplémentaires),
  14 tests Playwright verts à 375/1280 px. Résultats détaillés des onze exigences
  dans [PHASE02-VALIDATION.md](PHASE02-VALIDATION.md). Six captures relues dans
  `docs/screenshots/phase02/`.
- Lint, typecheck, tests et build réussis avec les seules quatre variables de CI,
  sur `harnois_test`. Génération Prisma et migrate deploy réussis, aucune migration ajoutée.
- Images app/migrate construites sans variables applicatives au build ; démarrage
  app non root UID 1000 et HTTP 200 avec les quatre variables. Effect, Prisma CLI,
  @visx, gensync et fichiers .env absents de l'image app.
- Commande de secours vérifiée en local : EOF et annulation sans mutation, confirmation
  avec révocation/audit. Commande vérifiée aussi dans l'image migrate ; notification
  SMTP française HTML/texte reçue dans Mailpit, seul message de test nettoyé.
- YubiKey physique : enregistrement, déconnexion et reconnexion réussis le 26 novembre
  sous Chrome/Windows sur localhost:3041, avec intervention du propriétaire dans les
  fenêtres système. Accès Sécurité observé, dernière utilisation enregistrée et
  suppression du dernier facteur ADMIN désactivée. Compte jetable nettoyé.
- Rotation Nginx vérifiée dans un conteneur local : USR1 seul laisse les workers
  écrire dans l'ancien fichier ; USR1 puis validation et HUP les basculent vers
  le nouveau. Modèle logrotate exécuté, compression et refus de lecture non root vérifiés.
- Aucun changement de `.github/workflows/`, des paramètres GitHub ou du serveur.
  Publication de la PR et contrôle CI suivis dans le rapport de livraison.

### Phase 03

- [PR #4](https://github.com/FoxTimew/Harnois/pull/4) mergée sur autorisation
  explicite du propriétaire. Base de phase 03 : `de1c5ea639d82b9d6183e99e83e42b3c4e9de561`.
- Branche `feat/03-app-foundation`, travail isolé pour préserver la modification
  locale préexistante de `next-env.d.ts`.
- Permissions centralisées pour quinze ressources, quatre rôles et capacités
  particulières. Corrections validées : EMPLOYEE lit sa fiche et peut créer
  un ticket avec son employé lié ; commentaires déclarés pour ses tickets ;
  notifications destinataire pour tous, historique global ADMIN seulement.
- Utilisateurs ADMIN : rôle, statut, lien employé, reset MFA réutilisé,
  sessions consultables et révocation globale d'autrui avec preuve récente.
  Transactions verrouillées, interdiction sur soi et protection du dernier ADMIN.
  La création de session recontrôle aussi l'état actif sous verrou après insertion,
  pour fermer la course entre connexion et désactivation.
- `Session.lastSeenAt` nullable ; aucune activité historique inventée.
  Écriture conditionnelle une fois par minute, sans renouvellement ni audit.
  Migration `20261127103847_session_last_seen` ; second migrate dev sans dérive.
- Journal filtré côté serveur, détail nettoyé récursivement et export CSV borné
  à 10 000 lignes. Chaque export préparé produit un audit sécurité sans contenu.
  IT_MANAGER ne peut accéder aux événements sécurité, même via détail ou export.
- Navigation serveur, barre latérale repliable, navigation mobile, trois choix
  de thème mémorisés ; tableau URL/serveur, cartes mobiles et composants partagés.
  Page stable `/forbidden` en HTTP 200 final ; API refusée en HTTP 403.
- Aucun changement de variable, de workflow ou du serveur.
  Lint, typecheck, 464 tests Vitest et build réussis avec uniquement les quatre
  variables applicatives de CI. Les 26 tests Playwright couvrent les deux tailles ;
  24 captures de phase 03 sont conservées. PR et résultat CI suivis dans le rapport
  de livraison ; la phase n'est pas mergée par l'agent.
  Résultats détaillés et captures : [PHASE03-VALIDATION.md](PHASE03-VALIDATION.md).
  Matrice finale : [PERMISSIONS.md](PERMISSIONS.md).

### Phase 04

- Base : `main` au commit `fa6f52f507137a3fe7b853b8f39505b1a2f5a752`,
  après merge de la PR #5 ; branche `feat/04-employees`.
- Référentiels organisations/pôles/sites, suppression sous verrou uniquement
  sans rattachement, contrôle des versions et messages avec compteurs.
- Employés : liste filtrée/triée, fiches, édition, états français, hiérarchie
  vérifiée sans limite de profondeur, départ immédiat avec confirmation,
  désactivation atomique ADMIN et bandeau des comptes actifs de personnes parties.
- Invitations préremplies, liaison de compte existant ADMIN avec preuve récente,
  lien Ma fiche, navigation Référentiels et Gestion pour IT_MANAGER.
- Confidentialité TECHNICIAN : téléphone/dates exclus de la requête SQL et
  des réponses. EMPLOYEE : uniquement sa fiche liée, sans liste ni export.
- Import CSV en mémoire : UTF-8/Windows-1252, aperçu, approbation des référentiels,
  justificatif lié à la session, revalidation, transaction tout ou rien et audit
  sans valeurs personnelles. Export filtré sans téléphone, plafonné à 10 000.
- Migration `20261127132955_employee_search_text` : backfill puis champ obligatoire,
  index GIN pg_trgm autorisé par le propriétaire. Second migrate dev :
  `Already in sync, no schema change or pending migration was found.`
  Quatre index partiels initiaux conservés ; aucune autre modification du schéma.
- Seed fictif de 50 employés, idempotent, manifeste d'identités et double
  confirmation : `HARNOIS_ALLOW_DEMO_SEED=true` et `--confirm-demo`.
- Modèle Nginx bornant les imports à 3 Mio (CSV limité à 2 Mio) sans
  fichier temporaire ; test local des tailles et du transfert chunked.
- Tests, résultats et dix captures à 375/1280 px :
  [rapport de validation](PHASE04-VALIDATION.md).
- Contrôles locaux avec les quatre variables applicatives de CI : lint,
  typecheck, 594 tests Vitest et build réussis. Images app/migrate construites ;
  serveur standalone HTTP 200 sous UID 1000, protections CLI du seed vérifiées.
- 36 parcours Playwright réussis (dont 10 nouveaux) ; dix captures finales
  relues à 375 et 1280 px. PR et état CI référencés dans le rapport de livraison.

### Phase 05

- Branche `feat/05-equipment` depuis `main` (`33a6e68`). Premier commit
  `perf(ci): skip redundant build work` : écriture du cache de build supprimée en
  CI, double vérification TypeScript supprimée. `typecheck` reste bloquant,
  vérifié avec une erreur volontaire. Vitest et les workflows restent inchangés.
- Catégories hiérarchiques et fournisseurs, caractéristiques typées/héritées,
  parc filtrable, inventaire séquentiel, états et mouvements transactionnels,
  prêts, retours et pertes, historique personnel et confidentialité financière.
- Import CSV atomique avec socle partagé employés, export audité, documents PDF,
  étiquettes L7160 et scan ZXing. Navigation et onglet Matériel activés.
- Migration `20261127155619_equipment_foundation` appliquée à `harnois_test` ;
  second `migrate dev` : aucune différence, aucune migration supplémentaire.
- 686 tests Vitest et 44 parcours Playwright validés ; douze captures relues.
  Attestation et planche générées par les endpoints de l'image Docker de production
  sous UID 1000, rendus relus et QR décodé. Données fictives nettoyées ensuite.
- Résultats détaillés, CSV, PDF et captures dans
  [PHASE05-VALIDATION.md](PHASE05-VALIDATION.md). État et durée de la CI dans la PR
  et le rapport de livraison ; aucune modification du serveur.

## Décisions

- PR 6 : miroir POSIX synchrone hors serveur obligatoire pour activer l'effacement ;
  clé indépendante détenue par le propriétaire. L'archive conserve des données
  personnelles structurées et n'est pas présentée comme anonyme.

- PR 5 : seules les capacités `privacy:export` et `privacy:retention` ADMIN
  ouvrent les opérations de confidentialité. Les textes tiers nécessitent une
  décision explicite ; les copies de fichiers restent séparées. Refus complet
  au-delà de 50 000 lignes ou du budget de 12 Mo, sans troncature silencieuse.
  Les gels audit/notifications sont globaux et explicites ; ils n'expirent pas
  sans décision. Les archives d'employés partis ont une revue annuelle tracée.

- Phase 12 PR 4 : restic 0.20.0 (19 novembre 2026), mot de passe dans un fichier
  root, destination hors serveur SFTP ou S3. Snapshots `pending` interdits à la
  restauration ; `complete` seulement après redémarrage vérifié. Lectures de
  contrôle restic par fractions quotidiennes après reprise, comparaison mensuelle
  des objets à leurs empreintes en base pendant le service, exercice de restauration
  trimestriel. Timer de sauvegarde non persistant pour éviter une coupure surprise
  en journée ; alerte obligatoire si le dernier succès dépasse 24 h.
- Le registre d'effacement et son rejeu appartiennent à la PR RGPD. Le répertoire
  est inclus au snapshot ; un registre non vide exige une copie séparée, et bloque
  actuellement toute réouverture restaurée. Ne jamais le vider pour contourner ce refus.
- Les sorties libres des bibliothèques ne sont pas publiées dans les logs ; le
  diagnostic repose sur des codes fermés et une reproduction sur données fictives.
  L'identifiant aléatoire du journal n'est pas un traçage utilisateur interrequêtes.

- Phase 12 images : distroless Debian 13 + binaire officiel Node 24.22.3, car
  l'image distroless Node directe embarque une version trop récente ; aucune
  couche npm dans le runtime. migrate reste slim avec npm 11.21.3 et correctifs
  Debian lors du build. Réviser les digests chaque mois et aux alertes critiques.

- Phase 12 PR 3 : deux hashes CSS fixes pour Sonner ; get-nonce 1.0.1 déjà
  transitif devient direct pour Radix. Zod client jitless évite sa sonde eval.
  Aucun unsafe-eval ni script unsafe-inline en production. Le nonce du document
  reste actif lors des rafraîchissements RSC.
- Rotation : ENCRYPTION_KEY_ID=primary et ENCRYPTION_DECRYPTION_KEYS={} par défaut,
  huit anciennes clés au maximum. Tous les écrivains sont redémarrés avant la
  rotation ; les anciennes clés restent hors ligne pour les sauvegardes concernées.
- Retrait npm : absence dans le système de fichiers final, mais couches de base
  inchangées ; image app +15403 octets, aucun gain de taille revendiqué.
  npm reste dans migrate ; les tâches administratives n'utilisent plus worker npm.

- Phase 12 livrée en sept PR successives, avec arrêt après chaque CI et rapport,
  sans merge par l'agent. PR 1 uniquement : correction des copies npm de cross-spawn,
  sans modification de la copie Next et sans test Windows demandé.
- PR 1 (#14) passée en revue puis mergée le 9 décembre 2026 sur autorisation
  explicite du propriétaire ; PR 2 depuis main 196f4c6, arrêt après son rapport.
- Ajout validé pour PR 3 `feat/12-security` : retirer npm, npx et corepack de
  l'étape finale app/worker, conserver npm dans migrate pour toutes les commandes
  d'administration documentées. Vérifier les commandes Compose, le healthcheck et
  la documentation ; mesurer la différence de taille et refaire l'audit des images,
  avec preuve de l'absence de npm et de sa copie globale de tar dans app/worker.
  Ce retrait n'appartient pas à la PR 2.
- Ajustements validés pour les PR suivantes : restic remplace age pour les
  sauvegardes cohérentes, à 4 h 15 Europe/Paris sur l'hôte ; rétention
  `forget --keep-daily 30 --prune`, dépôts hors serveur SFTP ou S3 configurables.
  RPO 24 h, restauration mesurée et déduplication démontrée sur deux sauvegardes.
  Le propriétaire conserve séparément clés de chiffrement, mot de passe restic
  et clé du registre d'effacement. Dimensionnement : 4 vCPU, 8 Go recommandés,
  4 Go minimum avec swap et SSD. Essais physiques de PR 7 non bloquants tant que
  le staging HTTPS n'est pas disponible ; les signaler comme non vérifiés.

- Phase 11 : SMTP absent = FAILED immédiat sans tentative ; relance explicite après
  configuration. Résultat ambigu ou bail expiré = UNCERTAIN, décision ADMIN.
- Récapitulatif à 08 h Paris, persistance des problèmes chaque jour ; pas de rattrapage
  du récapitulatif d'hier. Sécurité obligatoire, email de création HIGH/URGENT par défaut.
- Worker Node directement sous init pour SIGTERM ; même image/utilisateur que app.
  Garde du scheduler avant les verrous métier ; réseau de livraison hors transaction.
- Dépendances d'outillage esbuild 0.28.2/nft 1.11.1, date limite npm inchangée.

- Phase 10 : ONBOARDING/OFFBOARDING uniques par employé/type actif ; OTHER unique
  par employé/modèle actif. L’historique clôturé ne se rouvre jamais automatiquement.
- Verrous : administrateurs → staff → inventory si nécessaire → User triés →
  référentiels → Employee → Checklist → Subscription → SoftwareAccount → Equipment
  → dépendances/journal. Ensembles complets et triés avant le niveau suivant.
  Les services corrigés et les branches d’authentification sont décrits dans CHECKLISTS.md.
- Invitations de checklist : réservation en transaction, transport après commit ;
  une erreur laisse la tâche en attente. Aucun appel de libération aux éditeurs.

- Phase 09 : aucune nouvelle dépendance. `TRUSTED_PROXY_IP_HEADER=none`,
  `ASSET_TAG_PREFIX=HRN` par défaut. La confiance IP exige un accès à l’app
  exclusivement via le proxy ; X-Forwarded-For n’accepte que le dernier élément
  d’un unique proxy. Avec CDN/amont, rétablir l’adresse au proxy puis X-Real-IP.
- Sans IP fiable : connexion 300/minute/endpoint, contre 10 avec IP fiable ;
  limite par email inchangée à 10 tentatives/15 minutes. Valeurs complètes dans
  SELF-HOSTING.md ; pas de `disableIpTracking`.
- Tickets : 20 créations réussies par heure glissante ; 20 fichiers / 100 Mo
  par ticket, notes internes comprises. Pas de suppression des fichiers publiés.
  L’enregistrement du texte précède les envois ; une reprise ne recrée pas le texte.
- Délais 4/24/72/168 heures continues, attente non suspensive, nouveau cycle à
  la réouverture ; refus de contestation à exactement 168 heures. Politique pure
  et prédicats de requête testés ensemble. Aucune clôture écrite lors d’une lecture.

- Phase 08 : pool explicite de 10 connexions, deux requêtes d’agrégats simultanées
  au maximum par tableau de bord. Maintien des relectures d’authentification.
  Le GET HTML complet mesure 27 commandes SQL ADMIN, 25 TECHNICIAN ; pic observé 2.
- « Sous N jours » : aujourd’hui et J+N inclus, calendrier de Paris. Les fenêtres
  de 30/60 jours partagent la fonction pure et son équivalent SQL.
- Matériel et factures globaux ; abonnements par organisation budgétaire ;
  assignations et comptes via les employés. Comptes partagés non additionnables.
- Abonnements : projection minimale sans troncature, avertissement numérique
  au-delà de 2 000 après filtre d’organisation ; politiques pures de phase 06 conservées.
- Recherche : texte dans le corps POST, sans audit ni log ; 120/min/utilisateur,
  corps 2 Kio et délai SQL 2 s. Les erreurs ne renvoient ni requête ni paramètres.
- Contrôle local de migration : l’ancienne copie de la migration 07 appliquée à
  `harnois_test` contenait un CRLF supplémentaire. Identité SQL et hash après
  normalisation vérifiés ; seul son checksum dans cette base de test a été aligné
  sur le fichier Git. Aucun SQL mergé, serveur distant ni donnée métier modifié.

- Phase 07 : 10 Mo = 10 000 000 octets, logo 512 000 octets, 40 MP maximum.
  JPEG/WEBP qualité 90, PNG sans perte, aucune réduction de dimensions.
  Deux traitements simultanés et deux en attente ; tmpfs 96 Mio dans les deux Compose.
- Les PDF sont téléchargés. Aucun accès S3 navigateur, aucune URL présignée.
  `file-type` est externalisé pour préserver son chargement dynamique de strtok3
  dans le standalone ; sharp est aussi externalisé et testé dans l'image finale.
- Contrôle CHECK SQL autorisé par le propriétaire, préservé par Prisma 7.10.1.
  Les avoirs restent reportés. Les libellés existants sont explicitement HT,
  avec compatibilité de l'ancien nom de colonne d'import d'équipement.

- Phase 06 : une seule fonction pure de statut effectif, dates civiles de Paris,
  fin inclusive. Aucune persistance d’expiration en lecture. Renouveler remet
  explicitement ACTIVE, que l’expiration soit enregistrée ou calculée.
- Échéance automatique absente : début + un cycle, puis rattrapage jusqu’à
  aujourd’hui avec conservation du jour d’ancrage (31 et 29 février compris).
  Les tris et exports utilisent cette échéance calculée sans modifier la date stockée.
- Coûts en Decimal de précision 40 ; total des bases annuelles avant division,
  arrondi HALF_UP au centime seulement à l’affichage. ONE_TIME hors récurrent.
- Licences non révoquées toujours occupantes, même après annulation/expiration.
  L’organisation ventile seulement les coûts. Aucune action auprès des fournisseurs.
- Droits de modification, export et revue réservés ADMIN/IT_MANAGER. TECHNICIAN
  sans montants ni clés ; EMPLOYEE limité à son employé lié. Clés liées à leur
  ID par AES-GCM, révélation auditée après preuve récente et masquée à 20 secondes.
- Les nouveaux tableaux calculent leurs projections de dates/revue côté serveur
  avant pagination pour conserver une politique unique. Le socle de validation
  et les composants communs sont regroupés, les services restent par domaine.

- Phase 05 : règles, machine à états, CSV, QR et impression dans
  [EQUIPMENT.md](EQUIPMENT.md). Prix exclu des réponses TECHNICIAN ; historique
  EMPLOYEE sans détenteurs suivants. Documents et scan réservés à l'équipe IT.
- `inventoryNumber` utilise une séquence, allocation sérialisée et saut des tags
  occupés manuellement. Les trous de séquence sont normaux. Identifiant immuable
  dans les QR, origine issue de BETTER_AUTH_URL.
- PDFKit 0.20.2 externalisé avec données et police locale Noto Sans incluses dans
  le standalone. Les 23 nouvelles entrées du verrou sont stables et antérieures
  au 10 novembre 2026 ; détail dans DEPENDENCIES_PHASE05.md.
- Mutualisation du parsing CSV et des justificatifs d'aperçu, sans mélanger les
  règles métier employés/équipements. Confirmation tout ou rien, même état de base.
- RETIRED définitif ; récupération de LOST avec note depuis la fiche. Suppression
  technique limitée aux référentiels inutilisés, jamais aux équipements/historiques.

- Phase 04 : machine à états, confidentialité et règles des référentiels dans
  [EMPLOYEES.md](EMPLOYEES.md), format et limites dans
  [EMPLOYEE-IMPORT.md](EMPLOYEE-IMPORT.md).
- Recherche : normalisation Unicode dans le service, jamais dans le navigateur ;
  pg_trgm sert seulement à l'index de recherche par contenu, sans unaccent.
- Verrou commun aux mutations d'employés, référentiels, imports, seed et
  liaisons de comptes ; ordre compatible avec le verrou du dernier ADMIN.
- Aperçu conservateur : toute modification des employés/référentiels ou des
  comptes liés pris en compte demande un nouvel aperçu. Aucun contenu CSV stocké
  dans Verification ; preuves techniques bornées à vingt par session.
- CSV : libellés français, cellules vides conservées en modification, `__CLEAR__`
  pour effacer un champ facultatif ; sites inconnus refusés. Départ immédiat
  également possible dans un import, avec confirmation.
- csv-parse 7.0.3 (25 septembre 2026), libphonenumber-js 1.13.15
  (8 octobre 2026), sans dépendance transitive ajoutée ; date limite npm inchangée.
- Les trois petits référentiels partagent un service et un écran paramétré :
  mêmes verrous, droits et audits, avec champs/comptages propres à chaque type.

- Phase 03 : permissions et limites détaillées dans PERMISSIONS.md. Sans modules
  métier, leurs entrées restent masquées ; pas de lien mort vers un employé.
  Les notifications sont exclusivement créées par les services ; les exports
  d'audit sont eux-mêmes des événements de sécurité.

- Phase 02 : otplib 13.6.0, SimpleWebAuthn serveur 14.1.0 / navigateur 14.0.0,
  qrcode 1.5.4, types qrcode 1.5.6. Les 62 entrées nouvelles/modifiées du verrou
  sont stables et antérieures au 10 novembre ; aucune nouvelle exception transitive.
- WebAuthn : residentKey/userVerification preferred, attestation none, aucun
  attachment imposé ; 20 clés maximum. Compteur nul constant accepté, compteur
  positif strictement croissant, y compris pour les identifiants synchronisés.
- Fenêtre récente strictement inférieure à 10 minutes ; preuve primaire seulement
  sans facteur. freshAge natif Better Auth remplacé par ce contrôle central car
  l'âge de création d'une session ne mesure pas sa dernière vérification MFA.
- Désactivation volontaire permise à EMPLOYEE sans obligation ; jamais de suppression
  du dernier facteur obligatoire. Liaison Google implicite de phase 01 remplacée
  par une liaison explicite récente, conformément à la validation du propriétaire.
- Nginx : répertoire root:root 0700, logrotate quotidien, 7 fichiers, compression
  différée. USR1 puis nginx -t et HUP autorisés par le propriétaire après reproduction
  du problème de réouverture ; aucun rsyslog ni nouveau service systemd.
- Tests WebAuthn sur localhost:3041, pas sur une IP littérale ; origine/rpID toujours
  dérivés de BETTER_AUTH_URL. Aucun nouveau paramètre d'environnement.
- Correctif Next.js : date limite de résolution `.npmrc` avancée au
  `2026-11-10T00:00:00.000Z`, nécessaire pour les paquets du 9 novembre et
  conforme à la limite de quatorze jours au 24 novembre. Aucun ajout MFA.
- Le composant embarqué `react-is@19.3.0-canary-278794d7-20261002`, déjà autorisé,
  reste identique dans Next.js 16.4.6. Aucune nouvelle exception de préversion.
- Effect : conserver la version imposée par Prisma, sans override. Attendre
  une version stable de Prisma embarquant Effect corrigé, publiée depuis plus
  de quatorze jours, puis revalider migrations, génération et images.
- Phase 01 : better-auth et @better-auth/prisma-adapter 1.7.15, nodemailer 10.3.1.
  Les 19 nouvelles versions du verrou sont stables et antérieures au 2 novembre 2026,
  vérifiées auprès du registre npm. Date limite .npmrc actualisée ; exceptions
  transitives de phase 00 maintenues, aucune nouvelle exception dans le verrou.
- Contrôle approfondi du standalone : le propriétaire autorise le 16 novembre 2026
  le composant embarqué `next/dist/compiled/react-is@19.3.0-canary-278794d7-20261002`
  de Next.js 16.4.2, déjà présent dans cette version stable. Il n'a pas d'entrée
  distincte dans le verrou et reste dans l'image, contrairement aux exceptions Prisma/Babel.
- Réservation indépendante de la création native : si celle-ci échoue après réservation,
  l'ADMIN révoque puis réinvite. Ce cas résiduel est accepté, documenté et testé.
- Suppression du Account technique lors d'une déliaison autorisée avec audit durable.
- Seuls les endpoints Better Auth nécessaires à cette phase sont exposés ; édition
  générique du profil, changement d'email et autres mutations restent fermés.
- Compteur email : réservation provisoire d'une tentative pour limiter la concurrence,
  puis remise à zéro à la connexion réussie. Aucun email clair dans RateLimit.
- Nginx écrase X-Real-IP ; app liée à 127.0.0.1 par défaut. Proxy distant : IP privée
  et pare-feu obligatoire. Modèle générable sans secrets, aucune recharge automatique.
- Le modèle de phase 01 supprimait les logs d'erreur ; la phase 02 les rétablit
  dans un répertoire réservé à root. Les logs d'accès restent limités à date,
  méthode, statut, taille et catégorie.
- Playwright utilise le port 3041, le port 3000 étant utilisé par un autre projet local.

- Node.js 24 ; TypeScript 6.0.3 fonctionne avec Next.js 16.4.2 et typescript-eslint 8.72.0.
- Index partiels Prisma déclaratifs : aucune modification manuelle des migrations.
- SeaweedFS en développement ; bucket créé automatiquement.
- Clé de chiffrement : hexadécimal, 64 caractères.
- Base d'intégration locale dédiée `harnois_test` ; base jetable DATABASE_URL en CI.
- Seed de démonstration sans utilisateurs ni données personnelles.
- Versions npm exactes et verrou contrôlé : 477 entrées publiées avant la date
  limite du 21 octobre 2026 à 22:00 UTC. Images épinglées par version et digest.
- Exceptions transitives autorisées : @visx alpha et engines-version de Prisma,
  gensync beta de l'outillage Babel/ESLint ; absentes de l'image applicative.
- @hookform/resolvers 5.9.2 : la version 6.0.0 provoque un conflit npm ERESOLVE
  entre des dépendances homologues exigeant Effect 4 et Effect 3.
- shadcn/ui initialisé manuellement (configuration, utilitaires et composant Card),
  sans conserver sa CLI dans les dépendances de développement.
- Aucun wrapper de génération Prisma ni URL factice. `prepare-standalone.mjs`
  copie seulement les assets public/static omis par Next.js, pour npm start et Docker.
- Image Node complète pour build/migrate afin de fournir OpenSSL à Prisma ; image
  slim et sortie standalone uniquement pour le serveur applicatif.
- SeaweedFS dispose de 32 emplacements de volumes : cinq étaient insuffisants
  après l'allocation de la collection par défaut, empêchant les écritures du bucket.
- Le propriétaire a installé les prérequis et le script `/opt/harnois-ci/ci.sh`
  sur Ubuntu 26.04, sous Node 24.13.1 et PostgreSQL 17.10. Ce script serveur reste
  hors Git et utilise une base jetable par exécution ; aucun Docker dans le job.

## Points ouverts

- PR 6 : installer et éprouver le montage indépendant du registre en production,
  sa durabilité et ses pannes réseau. Le laboratoire utilise des volumes distincts
  sur le même ordinateur. Répéter séparément une restauration interversions d'un
  snapshot antérieur au schéma de confidentialité avant toute réouverture.
- PR 6 : les mentions libres hors relations connues requièrent un contrôle ADMIN ;
  prévoir un traitement ciblé validé lorsqu'un parcours existant ne permet pas
  leur correction. Ni la compaction ni l'effacement applicatif ne garantissent
  l'effacement physique des disques et sauvegardes.

- PR 5 : le propriétaire doit compléter la notice, la monter en lecture seule
  et fixer `PRIVACY_NOTICE_PATH`. Vérifier les durées selon les obligations de
  l'installation et examiner les archives ; aucun avis de conformité juridique
  n'est fourni. Les mentions dans les dossiers tiers ou d'anciens identifiants
  non reliés nécessitent un contrôle ADMIN complémentaire. Les dossiers au-delà
  des bornes interactives nécessitent une extraction dédiée.

- Confirmer les mesures 20 Go et base 500 Mo sur le disque/réseau du serveur :
  l'estimation 2–4 min n'est pas une garantie. Installer aussi le timer mensuel
  des objets et surveiller l'âge d'un cycle terminé sans écart. Au-delà de cinq
  minutes quotidiennes, réévaluer la stratégie ; sauvegarde en ligne seulement
  documentée, aucune suspension globale des suppressions implémentée ici.
- PR 4 : choisir la destination réellement hors serveur, déposer les clés dans
  le coffre du propriétaire, installer le timer et raccorder le verrou au script
  de déploiement. Aucun accès ni modification du serveur effectués. RPO 24 h à
  superviser ; RTO mesuré localement, pas encore sur le serveur et son réseau.
- Exécuter un exercice de restauration avec volume représentatif, images venant
  du registre et secrets provenant du coffre. Le laboratoire de cette PR utilise
  le même hôte Docker et des données entièrement fictives ; pas de test WAN réel.
- PR RGPD : livrer le registre signé/chiffré, sa copie indépendante et son rejeu
  avant réouverture. Les scripts actuels refusent un registre non vide.
- Le worker de développement local régénérait Prisma en boucle après un redémarrage
  de Docker ; les contrôles finaux sont isolés dans Linux. Sa configuration et ses
  données ne sont pas modifiées par cette PR.

- Audit images du 10 décembre 2026 : zéro critique/élevée détectée dans le
  runtime distroless ; migrate n'a plus de critique mais conserve des alertes
  élevées Debian et npm. Attendre les correctifs Trixie et les mises à jour
  compatibles de npm/Prisma/nft ; ne pas forcer leurs transitives. Détail complet
  et réserves d'analyse dans PHASE12-BASE-IMAGES.md. Bundles Next toujours suivis.
- Images actualisées testées en amd64 seulement ; arm64 et déploiement réel
  restent à vérifier. L'exploitation de la PR 4 est décrite ci-dessus.
- PR 3 : staging HTTPS, appareils réels, OAuth et Brevo réels non retestés ;
  modèle Nginx à installer par l'exploitant. Pause/reprise entre lots testée,
  pas d'arrêt électrique/SIGKILL pendant COMMIT. La PR 4 vérifie une restauration
  réelle avec secrets v1 et v2 et anciennes clés.

- Phase 12 PR 1 : la copie compilée de cross-spawn dans Next reste présente et
  non corrigée ; exposition Windows écartée pour les conteneurs Linux. Ne pas
  retirer ce suivi sur la seule disparition de l'alerte npm. Voir SECURITY.md.
- Les montées de la PR 2 sont livrées ; Effect/tar et l’avis faible minimatch
  restent suivis dans SECURITY.md. Aucune résolution
  forcée d'Effect ou de tar. Aucun changement de serveur ou de workflow en PR 1.
- Ancienne copie globale tar 7.5.4 remplacée par tar 7.5.22 dans npm 11.21.3
  (migrate seulement), sans supprimer ses avis élevés plus récents. Suivre
  cette copie hors verrou et la copie compilée Next non versionnée dans SECURITY.md.

- Phase 11 : relais SMTP public, SMS Brevo réel, délivrabilité, HTTPS/appareils réels
  et déploiement serveur non vérifiés. Script deploy.sh absent sur VMGIT d'après le
  propriétaire ; vérifier que le déploiement lance tous les services, dont worker.
- Mesure locale du worker : 208,2 Mio au repos, pic 325,7 Mio pendant le récapitulatif
  volumineux avec cinq destinataires ; dimensionnement à confirmer en exploitation.
- Nouveaux avis d'outillage tar/glob via nft : paquets absents du runtime, aucun
  traitement d'archives ou de motifs non fiables dans le chemin de build utilisé.
  Attendre une version stable corrigée compatible avec la date limite ; ne pas
  forcer de résolution transitive. Les avis Prisma/Next/cross-spawn existants restent suivis.

- Phase 10 : validation des envois Brevo réels, manipulation tactile sur téléphone
  et lecteur d’écran à effectuer en exploitation. Aucune intervention sur le serveur.
- Le verrou staff global est conservé pour la cohérence ; pas de gain de parallélisme
  revendiqué. Si le volume l’exige, revoir ce périmètre avec des mesures et tests dédiés.

- Phase 09 : appliquer au staging `TRUSTED_PROXY_IP_HEADER=x-real-ip` avec le
  modèle Nginx, et ses nouvelles routes d’envoi ticket/ticketComment ; vérifier
  l’inaccessibilité directe de l’app. Aucun accès ou changement serveur effectué.
- Exemples Nginx/Caddy/Traefik relus contre leurs documentations officielles,
  mais pas déployés sur un réseau réel avec CDN/équilibreur. Tests automatisés
  de la frontière de confiance applicative et du repli sans IP réalisés localement.
- Phase 09 : Chromium à 375/1280 px ; pas de nouveau test sur téléphone physique,
  Safari/Firefox, lecteur d’écran ou infrastructure HTTPS réelle.

- Phase 08 : mesures locales Docker/PostgreSQL 17, pas un engagement de latence
  sur VMGIT ou sur le staging. Confirmer après déploiement avec les données et
  ressources réelles. Aucun changement de serveur ou de workflow effectué.
- Navigateur Chromium local à 375/1280 px ; pas de nouvelle vérification physique
  Android/iPhone, Safari/Firefox, lecteur d’écran ni navigation HTTPS du staging.
- Audit npm de phase 08 : nouvelle alerte Windows `cross-spawn@7.0.6`
  ([GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)),
  via ESLint et l’outillage Prisma. Correctifs 7.1.x publiés les 28/29 novembre :
  encore trop récents et après la date limite `.npmrc`. Aucune résolution forcée.
  Suivi historique : corrigé pour les copies npm en phase 12 PR 1, par exception
  explicite ; la copie Next reste suivie dans SECURITY.md. Le report initial était
  de réévaluer après le 13 décembre et validation de la
  date limite. Les commandes vérifiées ont des arguments contrôlés ; l’avis vise
  l’exécution de scripts Windows avec arguments non fiables, pas le runner Linux.
  L’image app ne contient pas le paquet npm autonome, mais Next embarque aussi
  `next/dist/compiled/cross-spawn` sans version déclarée : ne pas confondre les deux
  ni conclure à l’absence de ce composant. L’image de production est Linux.

- Phase 07 : conversion HEIC et envoi depuis Safari iOS sur iPhone réel, Android,
  HTTPS/Nginx du staging, lecteur d'écran et restauration du volume S3 non testés.
  Aucun accès au serveur ni modification de ses services/workflows.
- Installer le modèle Nginx d'envoi et compléter les variables S3 du staging,
  notamment les deux identifiants bootstrap distincts, selon [FILES.md](FILES.md).
- SeaweedFS 4.48 ferme la connexion sur certaines routes OPTIONS globales refusées
  (`/` ou `/bucket` sans barre finale), au lieu de renvoyer 403. Aucun en-tête CORS
  autorisé, routes objets vérifiées ; suivre la correction amont lors d'une mise à jour.
- La mesure de deux images de 40 MP atteint 754,0 Mio au pic du conteneur ; prévoir
  une marge et mesurer la charge réelle du staging. Le tmpfs ne borne pas la mémoire
  native du décodage. La limite de concurrence vaut par processus applicatif.

- Phase 06 : validation HTTPS et presse-papiers sur les postes réels, Android/iPhone,
  Safari/Firefox et lecteur d’écran non réalisée. Les preuves navigateur utilisent
  Chromium local et des données fictives. Aucun appel réel à un éditeur de logiciel.
- Les rappels après retrait et la liste de contrôle ne prouvent pas la suppression
  effective sur les plateformes externes ; elle reste à effectuer par l’équipe IT.
- Le test PDF porte sur le rendu local. Impression physique et autres lecteurs PDF
  non vérifiés pour ce correctif.

- Phase 05 : essais de caméra réels Chrome Android/Safari iOS en HTTPS, et impression
  L7160 à 100 % sur l'imprimante cible. Les PDF et QR ont été validés numériquement.
- Déployer l'extension du modèle Nginx aux endpoints d'import équipements ; aucun
  nouveau logiciel requis. Aucun accès au serveur effectué pour cette phase.
- Les gains de CI doivent être interprétés avec les variations de charge du
  runner ; parallélisation des tests abandonnée conformément à l'arbitrage.

- Phase 04 : installation du modèle Nginx d'import et disponibilité de pg_trgm
  dans la base du staging à vérifier par le propriétaire avant déploiement.
  Le module est vérifié localement ; aucune modification du serveur effectuée.
- Nouveau seed de démonstration désactivé par défaut : le propriétaire doit
  définir la variable uniquement en local/staging, jamais en production.
- Import Excel validé avec des octets Windows-1252 et dates françaises ;
  aucun export effectué depuis une installation réelle de Microsoft Excel.
- Phase 04 : Chromium à 375/1280 px ; pas de nouvelle vérification physique
  Android/iPhone, Safari/Firefox, lecteur d'écran, ni charge multi-utilisateur
  à grande échelle. Validation Nginx locale, pas du virtual host HTTPS réel.

- Phase 03 : parcours validés dans Chromium à 375/1280 px, sans nouvelle
  vérification sur téléphone physique, Safari, Firefox ou lecteur d'écran.
  Les alertes de flux interrompu observées dans le serveur Next de développement
  pendant les navigations automatisées sont documentées dans la validation.

- Test téléphone Android/iPhone par QR WebAuthn/hybrid en HTTPS : à faire après
  déploiement, sur accord du propriétaire. Une seconde clé physique, NFC, Windows
  Hello et Touch ID n'ont pas été testés réellement ; authentificateurs virtuels testés.
- Réenrôlement après changement de domaine documenté, non réalisé sur un staging réel.
- Les identifiants résidents de la YubiKey ne sont pas effacés par la suppression
  en base du compte de test ; seul le propriétaire peut nettoyer l'entrée de test
  dans son gestionnaire de clé, sans réinitialiser la clé entière.
- Installation effective du modèle Nginx/logrotate et vérification du PID/utilisateur
  sur le serveur à effectuer par le propriétaire ; aucun accès serveur utilisé.
- Diagnostic de lenteur VMGIT : ressources/IO, réseau et cache npm à mesurer par
  le propriétaire ; les logs CI seuls ne permettent pas d'isoler la cause.
- Vérification réelle Google/Microsoft avec les applications OAuth du propriétaire,
  consentements, tenant organisation et callbacks configurés.
- Validation réelle du relais SMTP Brevo et de son expéditeur (Mailpit local vérifié).
- Installation/relecture Nginx, certificat TLS, DNS LAN vers 192.168.1.63, position
  réelle du proxy et filtrage du port app : non accessibles depuis cette session.
- La réservation peut rester consommée sans compte en cas de panne après updateMany ;
  procédure de récupération documentée, pas de compensation silencieuse.

- Audit réévalué le 24 novembre 2026 après mise à jour : aucune entrée Next.js ;
  douze entrées restent signalées, dont trois hautes pour la chaîne Effect /
  @prisma/config / Prisma (un même avis) et neuf modérées liées à minimatch.
  Effect reste vulnérable selon sa version : son absence de l'image app et
  l'absence d'appel au chemin concerné dans les commandes vérifiées ne
  constituent pas un correctif du paquet. Suivre
  [GHSA-7589-6fvf-x4pw](https://github.com/Effect-TS/effect/security/advisories/GHSA-7589-6fvf-x4pw)
  et attendre une version stable compatible de Prisma ; ne pas forcer la transitive.
- Les neuf alertes modérées d'outillage proviennent de minimatch
  ([GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249)).
  Le correctif minimatch 11.0.1, publié le 27 octobre 2026 à 22:26 UTC, respecte
  désormais les 14 jours. Son intégration reste à valider : ESLint, config-array
  et typescript-estree demandent actuellement minimatch 10.x. Ne pas forcer une
  version majeure transitive sans valider ces consommateurs ; prévoir une mise
  à jour compatible de l'outillage et de la date limite de résolution npm.

## Plus tard

- Phase 12, PR 6 : effacement des identifiants, archives restreintes après
  effacement et registre de réapplication après restauration. Les décisions
  « Soumettre à une future revue d'effacement » de PR 5 ne modifient aucune donnée.

- Phase 11 : mesurer la croissance du registre anti-doublon et des notifications
  non lues/échouées ; aucune purge automatique de ces données sans politique validée.

- Réévaluer projection/pagination des abonnements au-delà du seuil de 2 000,
  à partir de mesures réelles ; aucun index supplémentaire sans analyse préalable.
- Réduire les lectures répétées d’authentification uniquement si cela préserve
  la réévaluation des droits et de la MFA à chaque requête ; pas de cache transversal.

- Compléter les métriques et alertes d'exploitation sur les échecs de nettoyage
  du stockage ; la reprise bornée de StorageCleanup est livrée en phase 11.
- PR 4 livrée : sauvegarde et restauration cohérentes PostgreSQL + volume s3-data ;
  compléter les exercices réguliers et les scénarios RGPD dans les PR suivantes.
- Avoirs et antivirus des PDF si le périmètre métier l'exige ultérieurement.

- Si le catalogue devient volumineux : paginer les sélecteurs, optimiser les
  projections de statut/revue et réduire le verrou global employés conservé pour
  la cohérence des départs, sans perdre les garanties transactionnelles.

- Si le volume du parc l'exige, paginer les sélecteurs et réduire le périmètre d'invalidation de l'aperçu
  CSV, en conservant les garanties de concurrence et de confirmation atomique.
- Si le volume d'employés le justifie, réduire le périmètre de l'empreinte
  d'aperçu et paginer les sélecteurs ; conserver les garanties transactionnelles.
- Rotation des clés livrée en phase 12 PR 3 ; tester la restauration d'une ancienne
  sauvegarde avec ses clés dans la PR d'exploitation. La purge des données
  techniques expirées est livrée en phase 11.
- Phases métier : invariants transactionnels décrits dans AGENTS.md.
- Phase 12 : PWA et service worker.
