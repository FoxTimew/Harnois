# Validation de phase 10

Branche `feat/10-checklists`, depuis `main` au commit `6f58106` (phase 09 mergée).
Aucune nouvelle dépendance ni variable. Aucun changement de workflow, de serveur
ou de paramètres GitHub. La PR est laissée ouverte à la relecture du propriétaire.

## Contrôles

`lint`, `typecheck`, `test` et `build` passent localement avec uniquement les quatre
variables applicatives de CI. **937 tests Vitest, 41 fichiers**, soit 59 cas ajoutés
par rapport à la phase 09. PostgreSQL réel dédié `harnois_test` ; transport email
injecté et stockage simulé pour les intégrations qui utilisent ces services.
Les images applicative standalone et migrate se construisent sans secret externe.

**80 parcours Playwright distincts réussis** dans l’image de production : 78 en
mode proxy et 2 en mode `none`, à 375 et 1280 px. Total : **1 017 tests**.
La première régression a validé 73 cas et révélé cinq assertions d’anciennes
interfaces à adapter (menu Checklists désormais actif et rappels logiciels
persistants). Les dix parcours concernés par ces assertions ont ensuite tous
réussi. Aucun changement de comportement applicatif pour satisfaire ces assertions.
Les deux variantes du benchmark mémoire de phase 07 ne sont pas relancées ni
comptées. Les quatre nouveaux parcours de phase 10 passent dans les deux formats.

L’état et la durée de la CI sont indiqués dans la PR et le rapport de livraison.

## Huit exigences du prompt

1. **Snapshot du modèle** : modification, désactivation et retrait d’un élément
   ne changent aucune tâche déjà lancée ; version périmée refusée.
2. **Actions de départ** : restitutions avec état explicite, retrait des licences
   et accès, désactivation et révocation des sessions ; audits et validation
   atomiques. Une saisie incomplète ou un groupe périmé ne change rien.
3. **État réel** : refus de valider une action incomplète, comparaison des huit
   politiques pures avec leur SQL (32 variantes), état « À revérifier » actif,
   historique figé après clôture. La vérification explicite peut constater
   une nouvelle attribution faite hors checklist et reconstruire sa preuve.
4. **Rappels éditeur** : une tâche obligatoire par licence ou accès retiré,
   avec source durable, assignation et événement. Aucun appel à l’éditeur.
5. **Cycle et retards** : DONE automatique, annulation motivée, réouverture explicite,
   calendrier de Paris/changement d’heure, échéance absente, replanification
   des seules tâches relatives non terminées ; scanner idempotent.
6. **Concurrence** : double coche, décochage/commentaire concurrents ; un seul
   résultat admis par version et aucun historique écrasé.
7. **Droits** : TECHNICIAN exécute les tâches manuelles/matériel, mais pas les
   actions de compte, licences, accès ou invitation ; EMPLOYEE refusé dans les
   services, pages et PDF. Preuve récente expirée et responsable incompatible refusés.
8. **Seed** : relance sans modifier un modèle personnalisé, renommé ou désactivé,
   ni ses éléments. Les créations de test sont annulées par rollback.

## Ajustements et compléments

- Unicité : deuxième arrivée active refusée ; OTHER de modèles différents accepté,
  même modèle refusé en concurrence ; réouverture dans un périmètre occupé refusée.
- Départ depuis checklist simultané au retrait unitaire de la même licence :
  les deux appels aboutissent, zéro licence restante et un seul rappel.
- Proposition explicite de statut : aucune transition automatique ; activation
  d’arrivée acceptée ; départ futur ou manager avec collaborateurs refusé ;
  départ autorisé après réaffectation. Validateurs de phase 04 réutilisés.
- Huit actions couvertes, dont envoi après commit avec transport injecté : échec
  laisse la tâche en attente, nouvelle tentative révoque l’ancienne invitation.
- Clôture avec tâches facultatives : confirmation obligatoire et rollback de la
  dernière coche non confirmée. Invitation/retraits de licences et accès refusés
  à TECHNICIAN avant écriture.
- Source CHECK vérifiée par insertion directe invalide ; PDF audité et refus EMPLOYEE ;
  filtres Mes tâches/retard, indicateurs, preuves client forgées, capacités de matrice.
- 31 tests dédiés : 11 workflows, 15 actions, 4 politiques, 1 migration.
  28 cas supplémentaires dans la matrice (16 CRUD + 12 capacités).

## Migration et intégrité

Migration `20261204160738_checklist_workflows`, créée avec Prisma. Le CHECK
`ChecklistItem_at_most_one_source_check` limite une tâche à zéro ou une source.
Les deux prédicats partiels sont déclarés dans Prisma avec la forme SQL canonique
PostgreSQL (`ANY(ARRAY[...])`) pour que l’introspection retrouve exactement le schéma.
Aucun index manuel séparé ni migration supplémentaire de suppression/recréation.

Second `prisma migrate dev`, exécuté le 4 décembre 2026 après application :

```text
Already in sync, no schema change or pending migration was found.
```

Aucune nouvelle migration. Le [relevé PostgreSQL](examples/checklist-schema-proof.json)
confirme six index partiels et les deux CHECKs avec `convalidated=true`.

Les six index partiels attendus : les quatre historiques (assignation, licence,
accès, invitation) et `Checklist_active_employee_type_key`,
`Checklist_active_other_template_key`. Les CHECKs validés sont
`Attachment_exactly_one_parent_check` (cinq parents) et
`ChecklistItem_at_most_one_source_check`.

## Verrous et services

Ordre : administrateurs → staff → inventory si concerné → User triés → référentiels
→ Employee → Checklist → Subscription → SoftwareAccount → Equipment → enfants/journal.
Les ensembles sont pris intégralement, triés, avant le niveau suivant ; les appels
composés ne réacquièrent que des verrous déjà détenus. La réouverture inclut la
checklist clôturée dans l’ensemble trié avant d’acquérir les lignes de domaine.

Services corrigés : `licenses`, `account-accesses`, `employee-entitlements`,
`equipment-assignments`, `equipment-import`, `invitations`. Les services employés,
import employés et utilisateurs préverrouillaient déjà les utilisateurs concernés ;
leurs règles de transition/désactivation sont réutilisées. Détail et branches
MFA/authentification dans [CHECKLISTS.md](CHECKLISTS.md).

## PDF et captures

Le [PDF de départ fictif](examples/checklist-departure.pdf) est produit par le
Route Handler de l’image Docker de production, avec pdfkit et les polices locales.
Le rendu des deux pages a été contrôlé : texte lisible, aucun débordement,
polices et accents corrects, séparation des rappels éditeur et de l’historique.
Les captures se trouvent dans [screenshots/phase10](screenshots/phase10).

- `list-mine-overdue` : liste Mes tâches avec retards.
- `template-editor` : réordonnancement au clavier puis glisser-déposer.
- `departure-actions-reminders` : état réel, actions et rappels générés.
- `status-proposal` : proposition explicite de passage en Parti après clôture.
- `dashboard-checklists` : tuiles des retards avec liens filtrés.

Chaque vue existe aux suffixes `mobile` (375 × 812) et `desktop` (1280 × 900).
Les données et identités des captures sont fictives ; les fixtures sont nettoyées.

## Écarts et limites

- Mode compact ajouté à l’éditeur pour réordonner les longues fiches de tâches
  au clavier et par glisser-déposer ; champs conservés et réaffichables.
- Préparations de session e2e réunies dans un helper utilisant l’horloge PostgreSQL :
  évite une preuve artificiellement future quand Windows est légèrement en avance
  sur Docker. La politique de sécurité applicative reste inchangée.
- Aucun changement fonctionnel de périmètre ; prédicats Prisma canonicalisés pour
  éviter une dérive d’introspection. Le verrou global existant reste conservé,
  sans revendication d’amélioration de parallélisme.
- Aucun envoi Brevo réel, action chez un éditeur, téléphone physique, impression,
  lecteur d’écran ni nouveau test Safari/Firefox. Pas d’accès au serveur du propriétaire.
- Scanner manuel uniquement : notifications et planification réservées à la phase 11.
