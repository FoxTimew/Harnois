# Validation de la phase 11

Branche `feat/11-notifications`, depuis `d50a09a`. Contrôles locaux du 8 décembre
2026 sur bases PostgreSQL 17 jetables `harnois_test`. Aucun fichier .env réel lu,
aucun serveur ou workflow modifié. CI et lien de PR : rapport de livraison et PR.

## Vérifications automatiques

- Lint, TypeScript strict et build : réussis. Build Linux dans Docker sans secrets
  externes ; suite Vitest avec seulement les quatre variables applicatives CI.
- Vitest : **987 tests, 43 fichiers**, tous verts. Dont **24 nouveaux tests d'intégration**,
  **22 tests unitaires** notifications/horaires/gabarits, **4 cas de permissions**.
- Chromium : quatre nouveaux parcours (deux scénarios à 375 et 1280 px), tous verts.
  Régressions complémentaires authentification, MFA et checklists : 16 parcours
  distincts. Total : **1 007 tests/parcours distincts** (987 Vitest + 20 navigateur).

Les onze attentes du prompt :

1. Deux workers sans doublon : OK, claims PostgreSQL concurrents et transport simulé ;
   aussi deux conteneurs réels et 14 emails Mailpit reçus exactement une fois.
2. Un seul scheduler : OK, deux appels concurrents au même créneau, un seul lot accepté.
3. Rattrapage sans doublon : OK, relance du même créneau sans nouvelle exécution.
4. Anti-doublon quotidien : OK, empreinte par objet/échéance/seuil/destinataire/canal ;
   problèmes persistants répétés le jour suivant, sans répétition le même jour.
5. SMTP : OK, trois refus certains simulés aux délais prévus, FAILED puis renvoi ADMIN
   réussi ; résultat ambigu et bail abandonné UNCERTAIN sans retry automatique.
6. Statuts persistés identiques aux lectures : OK, expiration effective des abonnements
   et frontière exacte de 168 h des tickets, avec événements/audits durables.
7. Contenus sensibles : OK pour les quinze gabarits (dont un SMS), validation fermée,
   corps/erreurs historiques assainis, secret chiffré séparé, supprimé après envoi.
8. Sécurité obligatoire : OK, préférence refusée ; notification de sa propre action
   de sécurité conservée, auteur exclu pour les événements métier.
9. SMS absent sans fournisseur : OK, service, API et préférences/navigation Chromium.
10. Worker absent : OK, politique à cinq minutes, jamais démarré/en arrêt/arrêté ;
    bandeaux réellement capturés avec SMTP absent et worker arrêté.
11. Nettoyage S3 : OK, vraie base PostgreSQL et stockage simulé ; réservation active
    et objet référencé préservés. Ce test n'est pas présenté comme un essai SeaweedFS.

Ajustements : LOW/MEDIUM sans email par défaut, HIGH/URGENT avec email ; choix
Toutes/Aucun, revérification avant envoi et absence d'email créé a posteriori : OK.
Reprise à 17 h, lendemain avant 08 h et après 08 h, changements d'heure : OK.
SMTP absent => FAILED/SMTP_NOT_CONFIGURED et zéro tentative ; lot ADMIN après
configuration, invitation expirée annulée : OK. Compléments : rollback transactionnel,
invitation de checklist en attente jusqu'à acceptation, rôle non autorisé, preuve
récente périmée, fuite inter-destinataires, SMS obsolète, purge conservant empreintes,
messages non lus/incertains/échoués, priorité sans famine.

Un diagnostic de régression MFA a observé une preuve située 587 ms dans le futur
par rapport à clock_timestamp() dans l'environnement Docker local. Le refus était
conforme à la politique. Les fixtures attendent désormais un âge positif d'au moins
une seconde avant l'action sensible suivante, sans modifier la preuve ni la politique
applicative. Les horloges du staging restent à contrôler lors de son déploiement.

La première CI complète a révélé deux échecs de fixture : les invitations étaient
chiffrées avec la configuration du processus, mais le faux worker utilisait la clé
fixe de la fixture d'authentification. Reproduction locale avec une autre clé fictive,
puis correction du helper pour partager la configuration applicative. Les 24 tests
de notifications passent avec cette configuration différente ; un cas négatif
supplémentaire confirme qu'une clé worker incorrecte refuse l'envoi sans tentative.
Le code applicatif et les contrôles cryptographiques n'ont pas été assouplis.

## Migration

`notifications_scheduler` ajoute la file, les préférences, la charge chiffrée, les
battements, les créneaux et les événements d'expiration. Les anciennes notifications
reçoivent une clé `legacy:<id>` ; les anciens PENDING sont annulés plutôt que renvoyés
sans charge validée. Relation User en SetNull pour préserver l'historique.

Second `prisma migrate dev` : **Already in sync, no schema change or pending migration
was found.** Six index uniques partiels et deux CHECK conservés, définitions complètes
[dans la preuve SQL](evidence/phase11/database-constraints.txt). Résultat brut :
[migration-check.txt](evidence/phase11/migration-check.txt).
Un contrôle intermédiaire `--create-only` avait créé une migration vide ; elle a été
retirée avant publication, ainsi que son enregistrement dans la base jetable.
Aucune migration mergée n'a été modifiée.

## Compose et fonctionnement réel

`up -d` démarre le worker avec chacun des deux fichiers, sans profil. Identifiant
d'image partagé explicitement, même utilisateur que app (node en production, root
comme app dans le développement existant), aucun port publié, init, redémarrage
unless-stopped et grâce de 60 s : [preuve](evidence/phase11/compose-worker.json).
En développement, Prisma est généré avant `exec node` pour un checkout propre.
Les migrations restent une étape préalable au démarrage utile du worker.

SIGTERM pendant DATA SMTP, acceptation volontairement retardée de huit secondes :
arrêt en **7,944 s**, une tentative, notification SENT, battement STOPPED et log
WORKER_STOPPED. [Preuve](evidence/phase11/worker-sigterm.json).
Arrêt normal du Compose de développement également confirmé STOPPED.
`npm run tasks:run -- daily-digest` fonctionne dans l'image, sans rejouer un créneau
réussi. Les outils de compilation, Prisma CLI, @visx, gensync et tar sont absents
du runtime vérifié.

## Mémoire du worker de production

RSS du processus Node lu dans `/proc`, échantillonnage Docker (21 relevés pendant
5,521 s), plus VmHWM pour ne pas manquer un pic entre relevés. Données produites par
`scripts/dashboard-volume.ts`, sans seed démo : 500 employés, 3 000 équipements,
100 abonnements, 2 000 licences, 1 500 comptes, 3 000 accès et 5 000 factures.
Cinq ADMIN fictifs, dix notifications produites (email et in-app), créneau SUCCEEDED.

- Au repos, après initialisation et livraison des exemples : **208,2 Mio RSS**.
- Pic pendant le récapitulatif : **325,7 Mio RSS / VmHWM**.

[Mesures brutes](evidence/phase11/worker-memory.json). Ce sont des mesures locales,
pas une garantie de consommation maximale en exploitation ; laisser une marge et
mesurer avec le nombre réel de destinataires. Le runtime app n'est pas inclus.

## Emails et captures

Quatorze paires HTML/texte réellement reçues par Mailpit, avec données fictives,
dans [examples/notifications](examples/notifications/README.md). Deux conteneurs
worker simultanés : 14 réservations, 14 messages, zéro secret conservé après envoi.
TICKET_URGENT est un gabarit SMS, sans exemple email.

[Captures](screenshots/phase11/README.md) à 375 et 1280 px : cloche, notifications,
préférences, historique ADMIN, échecs, incertains, confirmation du renvoi, état du
worker et des tâches, bandeaux. Débordement horizontal contrôlé automatiquement et
captures inspectées visuellement.

## Configuration, écarts et limites

- SMS_PROVIDER=none ; `brevo` exige les variables Brevo existantes.
- NOTIFICATION_RETENTION_DAYS=90 (1 à 3650).
- WORKER_CONCURRENCY=2 (1 à 4 par processus).

SMTP existant transmis à app/worker. Exemple minimal de relais et procédure de
renvoi dans [SELF-HOSTING.md](SELF-HOSTING.md). Aucun ajout Nginx nécessaire.

Écart d'exécution justifié : Compose appelle directement Node, car npm intermédiaire
ne transmettait pas correctement SIGTERM dans l'essai réel. La commande npm reste
fournie. L'image de test e2e garde le worker dans un profil de diagnostic pour ne pas
faire tourner des tâches sur les fixtures ; les deux Compose d'exploitation n'ont
aucun profil worker.

esbuild 0.28.2 et @vercel/nft 1.11.1 sont des dépendances de développement. Les 32
entrées transitives ajoutées/modifiées sont stables et antérieures au 10 novembre :
[versions et dates](evidence/phase11/dependencies.json). Audit npm : 15 entrées
signalées (10 modérées, 4 hautes, 1 critique), comprenant les avis existants et
les nouvelles transitives d'outillage tar/glob. Aucun correctif transitive forcé ;
les chemins utilisés et le suivi prévu sont documentés dans NOTIFICATIONS.md.

Non vérifiés : relais SMTP public/Brevo, SMS réel, délivrabilité externe, déploiement
serveur, HTTPS réel et appareils physiques. Le propriétaire a confirmé l'absence de
`/opt/harnois-ci/deploy.sh` sur VMGIT ; aucune commande de démarrage serveur n'a pu
être contrôlée. Les mesures et essais Compose sont locaux uniquement.
