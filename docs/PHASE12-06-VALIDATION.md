# Phase 12 — PR 6 : effacement des données identifiantes

PR #19 passée en Ready for review puis mergée sur autorisation explicite, commit
`d2941e8`. Branche `feat/12-privacy-erasure`. Aucune modification du serveur,
des paramètres GitHub ou de `.github/workflows/`. Aucune nouvelle dépendance.

## Vérification fonctionnelle

La demande initiale d'« anonymisation » est traitée selon l'arbitrage validé :
effacement des données identifiantes, historiques encore personnels sous accès
restreint. Le parcours et les limites sont décrits dans [PRIVACY-ERASURE.md](PRIVACY-ERASURE.md).

16 tests d'intégration PostgreSQL dédiés, avec stockage simulé pour les scénarios
de panne reproductibles :

1. Tous les domaines du dossier effacés, authentification retirée, faits et montants
   conservés, archive ordinaire et réactivation refusées, recherche sans résultat.
2. IT_MANAGER refusé, même avec preuve récente.
3. TECHNICIAN refusé.
4. EMPLOYEE refusé.
5. Aperçu périmé après modification, preuve d'identité récente expirée : refus.
6. Blocages âge, matériel, licence, accès, ticket, checklist et envoi incertain.
7. Interruption après écriture du registre, suppression S3 non effective puis reprise,
   audit final unique ; aucun COMPLETE tant que HEAD indique encore l'objet.
8. Miroir indisponible : aucun effacement de contenu.
9. Registre altéré, mauvaise clé, entrée manquante : refus.
10. Deux confirmations et deux workers concurrents : une seule opération/entrée.
11. Compte partagé préservé ; commentaire écrit dans un dossier tiers effacé.
12. Rejeu sur une vue ancienne, y compris une ligne absente du registre initial,
    idempotence et checkpoint ancien refusé.
13. Capacités effacement/archive ADMIN uniquement et confirmations explicites.
14. Seuil inclusif de 24 mois civils autour du changement d'heure de Paris.
15. Plus de 200 commentaires : lots de 100 et chronologie conservée.
16. Proposition quotidienne réservée à ADMIN, idempotente et sans contenu personnel.

Suite complète : **1 158 tests / 54 fichiers**, dont les tests antérieurs de
permissions et couverture AST des gardes. Lint, typecheck et build vérifiés avec
les quatre seules variables applicatives de CI. `CI=true` sélectionne la base de
test dédiée ; aucun appel à un stockage externe dans cette suite.
Les **14 tests Python** des métadonnées de sauvegarde/restauration passent également.

12 parcours Chromium en image de production (6 à 375 px et 6 à 1280 px) : aperçu
éligible et confirmations manquantes, dossier bloqué, traitement terminé/archive,
refus TECHNICIAN page/API, refus anonyme API et anciennes URL de dossiers effacés
redirigées vers « Accès refusé ». Aucun débordement horizontal ni
violation CSP détectée par la fixture navigateur. Captures relues visuellement :
[revue mobile](screenshots/phase12-06/review-mobile.png),
[revue bureau](screenshots/phase12-06/review-desktop.png),
[blocages mobile](screenshots/phase12-06/blocked-mobile.png),
[blocages bureau](screenshots/phase12-06/blocked-desktop.png),
[suivi mobile](screenshots/phase12-06/completed-mobile.png),
[suivi bureau](screenshots/phase12-06/completed-desktop.png),
[administration mobile](screenshots/phase12-06/administration-mobile.png),
[administration bureau](screenshots/phase12-06/administration-desktop.png).

Ces parcours nécessitent le laboratoire dédié, ses fixtures `tests/operations/seed.ts`
et `tests/privacy-erasure/lab.ts`, puis son effacement réel. Ils sont ignorés par
défaut dans la suite e2e générale. Avec DATABASE_URL pointant exclusivement vers
son `harnois_test`, lancer `HARNOIS_ERASURE_LAB=true`, renseigner
`HARNOIS_E2E_ORIGIN`, puis `npx playwright test --config tests/privacy-erasure/playwright.config.ts`.

## Migrations

`privacy_erasure` ajoute les états, dates et opérations reprenables. Une seconde
migration `privacy_erasure_lookup` ajoute l'index `(kind, entityId)` pour les gardes
d'archive. Aucune migration déjà mergée modifiée. Résultat du second migrate dev :

```text
Already in sync, no schema change or pending migration was found.
```

Les six index partiels et les deux CHECK sont intacts :
`Attachment_exactly_one_parent_check` (exactement un des cinq parents),
`ChecklistItem_at_most_one_source_check` (au plus une source).
[Sortie complète](examples/phase12-06/schema.txt).

## Sauvegarde antérieure, effacement et restauration réelle

Laboratoire Docker Desktop, PostgreSQL 17, SeaweedFS 4.48, images applicative et
migrate de production, dépôt restic SFTP. Registres primaire et miroir sur deux
volumes distincts ; ils restent sur le même ordinateur pour cet essai. Clés et
données exclusivement fictives. Fixture reproductible : `tests/privacy-erasure/`.

Une sauvegarde est prise avant la confirmation. Le vrai worker effectue ensuite
l'effacement et DELETE/HEAD dans le vrai SeaweedFS. Le snapshot est restauré sur
une nouvelle base et des volumes vides, puis le registre courant est rejoué avant
quarantaine des envois et réouverture.

- Interruption de la sauvegarde : **46,588 s**. Arrêts app/worker concurrents :
  0,765 / 0,881 s ; vérification registre 2,044 s ; nettoyages 2,154 s ; inventaire
  2,504 s ; pg_dump 0,319 s ; arrêt SeaweedFS 15,465 s ; restic 0,873 s ; reprise
  et contrôles de santé 20,790 s. Les sous-étapes concurrentes ne s'additionnent pas.
- Restauration et rejeu avant revue opérateur : **35,023 s**. restic 0,820 s,
  contrôle archive 0,036 s, création 1,537 s, copie stockage 0,011 s,
  démarrage DB 2,413 s, pg_restore 0,745 s, stockage 18,072 s,
  inventaire vérifié 2,269 s, comparaison 0,038 s, registre courant 2,107 s,
  rejeu 2,494 s, quarantaine 2,107 s (plus orchestration).
- Avant rejeu : **50 tables et 4 objets** identiques au snapshot ; montants,
  séquences, migrations, six index partiels, deux CHECK, contenus SHA-256 et
  secrets chiffrés comparés avec succès.
- Après rejeu : dossier ERASED, opération COMPLETE, aucune authentification ni
  clé de licence du sujet, objet S3 absent. Objet et secret de licence du dossier
  témoin préservés et lisibles. Un rejeu répété n'ajoute pas d'opération.
- Checkpoint hors serveur volontairement altéré : code de sortie 1,
  `LEDGER_FRESHNESS_UNCONFIRMED`, app et worker toujours arrêtés. Après remise du
  checkpoint courant valide, réouverture réussie et quatre services sains.

[Mesures structurées et comparaison](examples/phase12-06/restoration.json).
Le commit de la fixture y est indiqué ; les protections de lecture et les captures
ont été complétées ensuite, sans changement du mécanisme de restauration.

## Compaction réelle

Le marqueur du fichier fictif supprimé restait présent dans un fichier `.dat` après
DELETE/HEAD. Après `volume.vacuum -garbageThreshold=0.0001`, il n'est plus trouvé
dans les 14 fichiers `.dat`. Leur taille cumulée passe de **2 095 144 à 2 053 952
octets**. L'inventaire des objets survivants et leurs empreintes est revérifié.
Cette preuve porte sur les fichiers de volume accessibles, pas sur les anciens
blocs physiques, SSD ou snapshots de l'hôte. Procédure et limites dans
[EXPLOITATION.md](EXPLOITATION.md#suppression-logique-et-compaction-seaweedfs).

## Configuration et limites

- `PRIVACY_ERASURE_AFTER_MONTHS=24` (1–1200) ; chemins internes facultatifs
  `PRIVACY_LEDGER_DIR`, `PRIVACY_LEDGER_MIRROR_DIR`, `PRIVACY_LEDGER_KEY_PATH`.
  L'overlay les fixe à partir de trois chemins hôte documentés dans `.env.example`.
- Préparer la clé distincte, les deux répertoires privés et le montage hors serveur,
  inclure `compose.privacy.yml` dans l'exploitation, initialiser les têtes et
  configurer le checkpoint courant de restauration. Commandes dans
  [EXPLOITATION.md](EXPLOITATION.md#registre-deffacement-et-restauration).
- Le registre utilise un miroir POSIX synchrone ; il n'implémente pas lui-même un
  transport SFTP/S3. Le dépôt restic SFTP est, lui, réellement utilisé pendant l'essai.
- Non vérifiés : montage hors serveur réel et ses pannes réseau, infrastructure
  Kerberos/NFS, effacement matériel, restauration interversions d'un snapshot
  antérieur au schéma de cette PR, staging HTTPS et appareils physiques.
- Les mentions dans des dossiers sans relation attribuable restent soumises au
  contrôle ADMIN. Si une mention ne peut pas être corrigée par un parcours existant,
  ne pas confirmer avant traitement ciblé validé. Aucune prétention de conformité
  universelle ou d'effacement automatique de tous les textes/photos de l'entreprise.

La PR est livrée en brouillon pour relecture ; aucune fusion de cette PR n'est autorisée.
