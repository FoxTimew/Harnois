# Phase 12 — PR 5 : notice, export et conservation

Validation locale du 10 décembre 2026. PR #18 passée en Ready for review puis
mergée sur autorisation explicite ; base `500f2a8`, branche `feat/12-privacy-export`.
Cette livraison ne contient pas l'effacement des identifiants de la PR 6.

## Contrôles fonctionnels

- Export demandé : projection commune JSON/PDF de tous les domaines reliés à
  l'employé, avec contexte métier et métadonnées propres ; **OK**. Fixture couvrant
  comptes, sessions, MFA, invitations, vérifications et compteurs, mouvements,
  licences, accès, tickets/commentaires internes, checklists, notifications,
  fichiers, décisions de conservation et audit. Huit marqueurs de secrets absents,
  identité et dossiers de tiers exclus ou minimisés après revue.
- Refus sans preuve récente : **OK**, lors de la préparation et du téléchargement.
  Sessions incomplète, inactive, révoquée et anonyme refusées ; IT_MANAGER,
  TECHNICIAN et EMPLOYEE refusés pour l'export et la conservation. Matrice :
  24 assertions supplémentaires (4 rôles × 2 capacités × 3 états/ressources).
- Revue ADMIN : **OK**. Inclusion, remplacement et exclusion motivée ; note interne
  conservée après retrait d'une mention de tiers. Décision manquante, dupliquée,
  inconnue, sans motif ou confirmation refusée. Fichier exclu ou étranger refusé.
- Fraîcheur : **OK**. Empreinte du contenu, signature, expiration, session,
  acteur et employé contrôlés ; modification concurrente impose une nouvelle revue.
- Exhaustivité : **OK** pour 205 commentaires, au-delà d'une page SQL de 200.
  Une source de plus de 12 Mo est refusée en 413, sans résultat partiel.
- Conservation : **OK**. Bornes civiles Paris, fin de mois, année bissextile et
  changement d'heure ; purge par lots, conservation à la borne exacte, gel et levée
  explicite, non-lus expirés supprimés ; FAILED/UNCERTAIN/PENDING/PROCESSING et
  empreintes de déduplication préservés. Un verrou de décision empêche la tâche
  concurrente d'entrer dans la purge.
- Archives : **OK**. Revue annuelle due, décision historisée, nouvelle décision
  sans suppression de l'ancienne, date au-delà d'un an refusée. La proposition
  d'effacement ne modifie aucun dossier.
- Notice : **OK**. Texte UTF-8 borné et échappé ; fichier absent, invalide ou trop
  grand signalé. Notice visible pour les quatre rôles avec session complète.

## Tests et preuves de production

La suite Vitest contient **1 141 tests dans 53 fichiers**, dont **37 nouveaux**
(21 unitaires et 16 d'intégration PostgreSQL). Lint, typecheck, test et build
exécutés dans Linux avec les quatre seules variables applicatives de CI ; aucun
SMTP, SMS ou S3 requis par cette suite. Aucune nouvelle dépendance.

Dernier passage : Vitest 94,94 s ; Playwright 16,7 s. Image applicative testée :
`sha256:1f173545cca82410d1f6769b4dcdea73d2def2a99799fd49cc8d83077d3cee56`.

Les **12 parcours Playwright** (6 × 2 largeurs, 375 et 1280 px) utilisent Chromium,
l'image Docker de production et le vrai SeaweedFS privé. Contrôle du débordement
et des violations CSP ; téléchargement JSON/PDF réel et
pièce jointe dont le SHA-256 est identique à l'original. En-têtes `private, no-store`,
CSP restrictive et nom générique contrôlés. Les preuves MFA sont préparées par
fixture ; ce n'est pas un nouveau test matériel de clé physique.

Worker réel de la même image : tâches `purge-audit` et `purge-notifications`
`SUCCEEDED` le 10 décembre à 15:00:19 UTC. Un audit de janvier 2024 et une
notification non lue de janvier 2024, créés pour l'essai, ont été supprimés ;
zéro ligne restante pour leurs identifiants. Audits produits :
`{"count":1,"scope":"AUDIT"}` et `{"count":1,"scope":"NOTIFICATIONS"}`.
Le healthcheck répond `{"status":"ready","checks":{"database":"ok","worker":"ok"}}`.
SIGTERM aboutit à `WORKER_STOPPED`. [Sortie PostgreSQL](examples/phase12-05/worker-proof.txt).

Exemples exclusivement fictifs :

- [JSON généré](examples/phase12-05/export-desktop.json).
- [PDF généré dans l'image de production](examples/phase12-05/export-desktop.pdf),
  rendu et inspection visuelle des quatre pages.
- [En-têtes réels JSON et pièce jointe](examples/phase12-05/headers-desktop.json).
- Revue : [375 px](screenshots/phase12-05/export-review-mobile.png),
  [1280 px](screenshots/phase12-05/export-review-desktop.png).
- Conservation : [375 px](screenshots/phase12-05/retention-mobile.png),
  [1280 px](screenshots/phase12-05/retention-desktop.png).
- Notice : [375 px](screenshots/phase12-05/notice-mobile.png),
  [1280 px](screenshots/phase12-05/notice-desktop.png).

## Migration

`privacy_retention` ajoute uniquement RetentionHold et ses deux enums ; relations
Employee Restrict / décideur User SetNull, trois index non partiels. Aucune
migration mergée modifiée. Second `prisma migrate dev` :

```text
Already in sync, no schema change or pending migration was found.
```

Contrôle PostgreSQL réel : six index partiels toujours présents
(`Invitation_pending_email_key`, `EquipmentAssignment_active_equipment_key`,
`License_active_subscription_employee_key`, `AccountAccess_active_account_employee_key`,
`Checklist_active_employee_type_key`, `Checklist_active_other_template_key`).
Les deux CHECK restent identiques :

```sql
CHECK (num_nonnulls("invoiceId", "ticketId", "equipmentId", "softwareId", "ticketCommentId") = 1)
CHECK (num_nonnulls("sourceLicenseId", "sourceAccessId") <= 1)
```

## Installation, choix et limites

Trois nouvelles variables : `PRIVACY_NOTICE_PATH` vide par défaut,
`AUDIT_RETENTION_MONTHS=12`, `NOTIFICATION_UNREAD_RETENTION_MONTHS=12`.
`NOTIFICATION_RETENTION_DAYS=90` existait déjà. Appliquer la migration avant le
worker ; compléter et monter la notice UTF-8 en lecture seule. Commandes et
modèle Compose dans [PRIVACY.md](PRIVACY.md). Aucun paquet hôte ni changement
Nginx nécessaire. Aucun serveur ni workflow modifié.

Précisions d'implémentation :

- Gels de purge globaux pour audit/notifications : choix conservateur qui évite
  un rapprochement incomplet de toutes les références d'une personne. Les décisions
  d'archives restent individuelles et ADMIN.
- Borne interactive de 50 000 lignes / budget de 12 Mo, refus explicite plutôt que
  troncature. Une extraction spécifique reste nécessaire au-delà.
- Les archives existantes conservent leurs droits ordinaires ; l'état d'effacement,
  la restriction des archives après effacement et le registre de réapplication
  appartiennent à la PR 6. Aucun effacement de personne dans cette PR.
- Les fichiers autorisés sont remis séparément ; aucune archive ZIP temporaire.
  Une éventuelle copie expurgée d'un fichier est préparée hors de cette fonction.
- Les événements d'export sont audités mais exclus de leur propre projection,
  pour que chaque téléchargement ne rende pas immédiatement la revue obsolète.

Non vérifié : staging HTTPS et appareils physiques ; conformité de la notice et
des durées aux obligations propres à l'installation ; détection exhaustive d'une
personne dans les textes/photos de dossiers tiers ou ses anciennes adresses non
reliées. Ce dernier contrôle reste ADMIN. Tests et captures utilisent des données
fictives et HTTP sur localhost, sans envoi à une personne réelle.
