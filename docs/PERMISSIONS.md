# Permissions de Harnois

Phase 12 PR 6 : `privacy:erase` et `privacy:archive` sont réservées à ADMIN.
L'aperçu et la confirmation exigent une preuve récente, recontrôlée dans le service.
Le suivi de traitement exige une session ADMIN complète. Les dossiers ERASING et
ERASED sont exclus des listes, recherches et lectures ordinaires, même ADMIN ;
l'archive se consulte dans le parcours explicite de confidentialité existant,
dont les exports exigent une preuve récente. Aucune réactivation ni attribution
n'est permise. Les contributions dans d'autres dossiers sont masquées dès confirmation.

Phase 12 PR 5 : `privacy:export` et `privacy:retention` (ressource `privacy`)
sont réservées à ADMIN actif, session complète. Préparation et téléchargements
JSON/PDF/fichiers, ainsi que décisions de conservation : preuve récente exigée
au point d'entrée et dans le service. IT_MANAGER, TECHNICIAN et EMPLOYEE sont
refusés, même pour leur propre fiche. `/privacy` est lisible par tous les rôles
avec session complète. La revue des archives et ses motifs sont ADMIN uniquement.
Les deux capacités sont testées pour les quatre rôles, l'inactivité et une
mauvaise ressource (24 assertions), en plus des refus réels sur PostgreSQL.

Exploitation : `operations:read` (ressource `operations`) est réservée à ADMIN
actif avec session complète. Elle autorise `GET /api/health/ready` ; IT_MANAGER,
TECHNICIAN, EMPLOYEE et les visiteurs anonymes sont refusés. `GET /api/health`
reste public et ne retourne que la vivacité, sans version ni détail interne.

Matrice de phase 03, complétée jusqu’à la phase 10. Source exécutable : `src/server/auth/permissions.ts`.
`can(user, action, resource)` est réservé au serveur ; un utilisateur inactif,
une action inconnue ou une ressource inconnue sont refusés.

R = lire, C = créer, U = modifier, A = archiver. « Propre » signifie que
l'identifiant employé vient de la relation en base, jamais de la requête.
« Destinataire » utilise l'identifiant utilisateur de la notification en base.

Phase 09 : les capacités tickets deviennent effectives, sans nouvelle capacité.
Les services restreignent les transitions et commentaires selon [TICKETS.md](TICKETS.md).
L’équipe IT peut créer pour un employé non parti sans être elle-même liée à un
employé. EMPLOYEE doit être lié ; le demandeur est fixé côté serveur.
Les notes internes et leurs fichiers sont invisibles à EMPLOYEE, même par URL.
Archiver un ticket signifie le clôturer selon la machine à états, jamais le supprimer.

| Ressource          | ADMIN          | IT_MANAGER                       | TECHNICIAN     | EMPLOYEE                     |
| ------------------ | -------------- | -------------------------------- | -------------- | ---------------------------- |
| categories         | R C U A        | R C U A                          | R              | —                            |
| suppliers          | R C U A        | R C U A                          | R              | —                            |
| organizations      | R C U A        | R C U A                          | R              | —                            |
| employees          | R C U A        | R C U A                          | R              | R propre                     |
| equipment          | R C U A        | R C U A                          | R C U A        | R propre                     |
| assignments        | R C U A        | R C U A                          | R C U A        | R propre                     |
| software           | R C U A        | R C U A                          | R              | —                            |
| subscriptions      | R C U A        | R C U A                          | R opérationnel | —                            |
| licenses           | R C U A        | R C U A                          | R              | R propre                     |
| accounts           | R C U A        | R C U A                          | R              | R propre                     |
| invoices           | R C U A        | R C U A                          | —              | —                            |
| tickets            | R C U A        | R C U A                          | R C U A        | R propre, C avec employé lié |
| checklists         | R C U A        | R C U A                          | R C U A        | —                            |
| checklistTemplates | R C U A        | R C U A                          | —              | —                            |
| notifications      | R destinataire | R destinataire                   | R destinataire | R destinataire               |
| users              | R U A          | —                                | —              | —                            |
| invitations        | R C A          | R C A pour TECHNICIAN / EMPLOYEE | —              | —                            |
| audit              | R, export      | R, export métier                 | —              | —                            |

## Capacités particulières

- Phase 10 : `checklists:export` autorise toute l’équipe IT ; `checklists:reopen`
  et `checklists:reschedule` autorisent ADMIN/IT_MANAGER. Les actions liées gardent
  les droits de leur domaine, y compris preuve récente pour désactiver Harnois.
- TECHNICIAN peut consulter les choix minimaux de modèles actifs pour lancer une
  checklist, sans lire ou modifier l’éditeur de modèles. Il voit les échéances et
  la date de référence dans les checklists uniquement.
- L’activation/le départ proposés après DONE exigent `employees:update` et les
  validateurs de phase 04 ; la désactivation associée exige ADMIN et preuve récente.
- Matrice exhaustive actuelle : 288 combinaisons (4 rôles × 18 ressources × 4 actions),
  plus 12 cas des trois capacités checklist, avec inactivité et mauvaise ressource.

- Phase 08 : `dashboard:read`, `assignments:overview` et
  `subscriptions:read-operational` autorisent ADMIN, IT_MANAGER et TECHNICIAN.
  `assignments:export` autorise ADMIN/IT_MANAGER seulement. Ces quatre capacités
  sont testées pour les quatre rôles, l’inactivité et la mauvaise ressource.
- « R opérationnel » est une capacité distincte de `subscriptions/read`, qui reste
  refusée à TECHNICIAN : logiciel/offre, organisation budgétaire, dates, état calculé,
  capacité et occupation uniquement. Aucun prix, montant, note, référence de contrat,
  export ou mutation n’est sélectionné/transmis dans ce parcours.
- EMPLOYEE ne voit pas la vue globale Assignations. `/my-space` et la recherche
  utilisent son employé lié en base ; aucun identifiant propriétaire fourni par
  le navigateur. Les logiciels liés uniquement par un accès restent recherchables.
- `POST /api/search` filtre chaque type en SQL avant LIMIT 5. TECHNICIAN ne lance
  aucune recherche de facture. Les recherches ne produisent pas d’AuditLog.
- `ASSIGNMENTS_EXPORTED` est un audit de sécurité : auteur/date, filtres structurés,
  présence d’une recherche et nombre de lignes ; aucun contenu ni texte recherché.

- Phase 06 : `subscriptions:export`, `licenses:export`, `accounts:export` et
  `accounts:review` sont réservées à ADMIN / IT_MANAGER (16 combinaisons testées).
- `licenses:reveal-key` exige en plus une preuve récente, pour la lecture comme
  pour l’ajout/remplacement d’une clé. Chaque consultation est auditée.
- TECHNICIAN ne reçoit aucun prix catalogue, montant d’abonnement ou clé ;
  il ne peut ni attribuer/retirer une licence ou un accès, ni exporter, ni marquer
  un compte comme revu. Les contrôles sont répétés dans les services.
- EMPLOYEE accède à « Mes logiciels », « Mes comptes » et aux onglets de sa fiche,
  selon son employé lié en base. Les réponses excluent les autres détenteurs,
  les clés, montants, notes internes et emplacements de gestionnaires.
- Le retrait global au départ utilise les mêmes droits ADMIN / IT_MANAGER, sans
  modifier les règles ADMIN et preuve récente applicables au compte Harnois.

- `equipment:import` et `equipment:export` : ADMIN / IT_MANAGER.
- `equipment:documents`, `equipment:labels`, `equipment:scan` : ADMIN / IT_MANAGER / TECHNICIAN.
- Le prix d'achat est exclu des sélections de lecture et des réponses TECHNICIAN
  et EMPLOYEE. Son écriture exige `financials:read`.
- EMPLOYEE : fiche du matériel actuellement attribué, historique propre sans
  détenteur suivant ni état actuel après restitution. Aucun accès à la liste globale.
- Catégories/fournisseurs : suppression physique uniquement lorsqu'inutilisés,
  avec verrou et refus détaillé ; équipement et assignation ne sont jamais supprimés.
- La matrice indépendante vérifie 272 combinaisons rôle/ressource/action,
  complétées par les capacités et les cas de propriété.

La ressource `organizations` couvre organisations, pôles et sites. En phase 04,
la suppression physique concerne uniquement les référentiels sans rattachement ;
un employé n'est jamais supprimé. Le passage à Parti est une mise à jour contrôlée.

- `employees:import` et `employees:export` : ADMIN et IT_MANAGER uniquement.
- `employees:restart` : ADMIN uniquement, avec preuve récente dans le service.
- Lecture EMPLOYEE : identifiant de sa fiche liée, sans annuaire ni options.
- TECHNICIAN : téléphone et dates d'arrivée/départ absents des requêtes et réponses.
- Départ immédiat : ADMIN/IT_MANAGER, confirmation et invariants de départ.
- Désactivation associée : `users:set-active`, ADMIN et preuve récente,
  dans la transaction du départ ; les mêmes refus sur soi/dernier ADMIN s'appliquent.
- Liaison à un compte existant : ADMIN et preuve récente via le service des utilisateurs.
- Audit d'export employés : sécurité ; aucun contenu ni filtre textuel libre.

La navigation conserve invitations et journal métier pour IT_MANAGER sous « Gestion ».
« Administration » reste réservé à ADMIN, et « Référentiels » forme une entrée distincte.

| Capacité               | Règle                                                                        |
| ---------------------- | ---------------------------------------------------------------------------- |
| financials:read        | ADMIN et IT_MANAGER ; retirer les montants des requêtes/DTO des autres rôles |
| licenses:reveal-key    | ADMIN et IT_MANAGER ; jamais de clé dans une lecture ordinaire               |
| tickets:comment        | ADMIN, IT_MANAGER, TECHNICIAN ; EMPLOYEE propriétaire seulement              |
| notifications:read-all | ADMIN seulement, pour l'historique prévu en phase 11                         |
| users:change-role      | ADMIN, preuve récente, interdit sur soi                                      |
| users:set-active       | ADMIN, preuve récente même pour réactiver ; désactivation interdite sur soi  |
| users:reset-mfa        | ADMIN, preuve récente, interdit sur soi ; service de phase 02                |
| users:revoke-sessions  | ADMIN, preuve récente, interdit sur soi ; conserve le compte actif           |
| sessions:revoke        | Ses propres sessions, preuve récente ; une session ou toutes les autres      |
| sessions / read        | Ses propres sessions ; ADMIN peut consulter celles d'autrui                  |
| audit:export           | ADMIN : tout ; IT_MANAGER : événements métier seulement                      |
| ui / read              | ADMIN seulement ; démonstration non publiée dans la navigation               |

Les notifications sont créées par les services : aucun rôle n'obtient C/U/A
depuis le navigateur. `read-all` est distinct de la lecture destinataire,
y compris pour ADMIN.

Pour EMPLOYEE, l'absence d'employé lié refuse toute lecture propriétaire et
toute création de ticket. En phase 09, le service de création fixera
`requesterId = context.user.employeeId` et n'acceptera aucun demandeur fourni
par le navigateur. Commentaires et réouverture ne sont pas implémentés ici.
La révélation de licence et les autres opérations métier sont déclarées, sans
ajouter les fonctionnalités des phases suivantes.

Une invitation est immuable : révoquer puis recréer. IT_MANAGER ne peut ni
lister, ni révoquer, ni remplacer implicitement une invitation ADMIN/IT_MANAGER,
même expirée. La vérification précède toute révocation dans la transaction.

## Application des contrôles

- Chaque page utilise `requirePageUser()`, qui appelle `requireUser()`.
  Chaque mutation et export appelle directement `requireUser()`.
- Les services relisent la session, l'utilisateur actif, sa MFA et les permissions.
  Pour les mutations sensibles, la relecture a lieu après les verrous.
- Un verrou transactionnel commun protège les modifications de rôle/statut.
  Les lignes utilisateur sont verrouillées dans l'ordre de leurs identifiants.
  Un administrateur rétrogradé ou désactivé par une requête concurrente ne peut
  plus terminer sa propre mutation avec ses anciens droits.
- Au moins un ADMIN actif subsiste. Une désactivation révoque les sessions
  dans la même transaction que le changement et son audit.
- Les sessions d'autrui restent consultables uniquement : pas de révocation
  individuelle par ADMIN ; seule la commande explicite « toutes les sessions »
  est ajoutée à la fiche utilisateur.
- Les mises à jour techniques de `lastSeenAt` sont conditionnelles, espacées
  d'au moins une minute, sans prolongation d'expiration ni audit.

## Audit

Le registre central distingue métier et sécurité. Un événement non enregistré
est visible uniquement par ADMIN. Authentification, MFA, fournisseurs,
invitations, utilisateurs, sessions et exports appartiennent à la sécurité.
Le filtrage IT_MANAGER s'applique en SQL avant le comptage, la pagination,
le détail et l'export. Il n'existe aucun annuaire d'auteurs contournant ce filtre :
la recherche auteur accepte son identifiant.

Les écritures utilisent des charges utiles autorisées par action, avec
identifiants, états et valeurs nécessaires uniquement. La liste d'exclusion
récursive supprime secrets, empreintes, jetons, clés, emails et métadonnées
personnelles, aussi lors de la lecture d'anciennes entrées.

L'export porte sur toute la sélection, pas seulement la page visible.
Au-delà de 10 000 lignes, il est refusé et demande d'affiner les filtres.
Les lignes sont lues par lots de 500 dans un instantané cohérent. Encodage
UTF-8 avec BOM, séparateur point-virgule, échappement des guillemets et protection
contre les formules de tableur.
Un export réussi crée `AUDIT_EXPORTED` avec auteur/date, filtres et nombre de
lignes, sans son contenu. Le transport jusqu'au poste n'est pas garanti par
cette entrée : elle atteste la préparation du fichier.

## Navigation et tableaux

`src/lib/navigation.ts` décrit les entrées, leur ordre, leur état `enabled`
et la permission requise. `src/server/auth/navigation.ts` transmet uniquement
les liens autorisés. Une future phase active son entrée lorsque sa page et ses
tests existent. Le mobile présente jusqu'à quatre entrées disponibles et « Plus ».
Les contrôles serveur restent obligatoires même si un lien est masqué.

Exemple :
`/admin/users?q=alice&role=TECHNICIAN&active=true&page=2&pageSize=25&sort=lastLoginAt&order=desc&columns=name,email,role,lastLoginAt`.
Recherche, filtres, tri et pagination des tableaux historiques sont exécutés en base. Zod borne les
valeurs et autorise seulement les colonnes prévues. L'identifiant départage
les valeurs de tri égales. Le choix des colonnes ne peut pas ajouter de données
absentes du DTO. Le mobile utilise les mêmes lignes sous forme de cartes.

Exception documentée en phase 06 : les projections de statut et échéance
sont filtrées/triées côté serveur avant pagination, après sélection SQL des
candidats. Cela conserve une seule politique pure de statut, sans écriture lors
des lectures. Voir [SOFTWARE.md](SOFTWARE.md) pour les limites de volume.
Depuis la phase 08, les motifs de revue des comptes, leur filtrage, comptage et
pagination sont calculés en SQL, avec la même politique que le tableau de bord.

L'accès refusé d'une page redirige vers `/forbidden`, en français
(réponse finale HTTP 200). Les API refusées répondent réellement HTTP 403.
L'option expérimentale Next.js `authInterrupts` n'est pas activée.

## Couverture

Phase 07 : factures et capacité `invoices:export` réservées à ADMIN/IT_MANAGER.
Pièces jointes de facture : même règle, y compris GET/HEAD par URL directe.
Photos : lecture selon la propriété courante du matériel, écriture selon
`equipment:update` ; EMPLOYEE perd l'accès après restitution. Logos : écriture
selon `software:update`, lecture équipe IT ou employé lié au logiciel par ses
licences/accès. Les quotas sont recontrôlés sous verrou après l'écriture S3.
Ces règles et leurs refus sont testés dans les services et avec le vrai stockage.

Le test tabulaire indépendant vérifie **272 combinaisons** :
4 rôles × 17 ressources × 4 actions. Les tests complémentaires portent sur la
propriété, le destinataire, les rôles invités, les capacités, les utilisateurs
inactifs et la navigation. Voir `PHASE03-VALIDATION.md` pour les résultats.
La phase 04 ajoute douze cas pour les capacités import, export et retour en
arrivée (quatre rôles), ainsi que les refus d'accès et la confidentialité des
services employés : voir [PHASE04-VALIDATION.md](PHASE04-VALIDATION.md).
La phase 05 ajoute les catégories et fournisseurs à la matrice et vingt cas
pour les capacités import, export, documents, étiquettes et scan des équipements :
voir [PHASE05-VALIDATION.md](PHASE05-VALIDATION.md).

## Notifications (phase 11)

- Tous les rôles : lecture et marquage de leurs notifications in-app visibles,
  préférences personnelles (`notifications:mark-read`, `notifications:preferences`).
- ADMIN seul : `notifications:read-all` pour l'historique et la santé,
  `notifications:retry` avec preuve récente et confirmation de doublon.
- Aucun rôle ne crée de notification depuis le navigateur. Les services créent
  la file dans leur transaction ; le worker effectue les envois.
- Les événements de sécurité sont obligatoires. Les droits actuels sur les tickets,
  checklists et finances sont revérifiés avant lecture et avant envoi différé.
