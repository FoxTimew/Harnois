# Logiciels, abonnements, licences et comptes

## Catalogue et droits

Un logiciel possède des offres catalogue ; chaque abonnement conserve son prix
réel, indépendamment d’une modification ultérieure du tarif catalogue. EUR est
la seule devise acceptée. Les initiales remplacent les logos : aucune image
distante et aucun usage de `logoUrl`.

ADMIN et IT_MANAGER gèrent le catalogue, les contrats, les licences, les comptes
et leurs accès. TECHNICIAN consulte les logiciels, licences et comptes sans
prix, montant, clé, attribution, retrait, export ou validation de revue.
EMPLOYEE consulte uniquement les licences et accès de son employé lié, y compris
son historique. Aucun autre détenteur, note interne, emplacement de gestionnaire,
montant ou clé n’entre dans ses réponses. Sans employé lié, ces pages sont refusées.

L’organisation de l’abonnement sert uniquement à ventiler les coûts. Elle ne
limite pas les employés auxquels ses sièges peuvent être attribués.

La suppression d’un logiciel est refusée s’il possède des offres, comptes ou
tickets. Une offre utilisée par un abonnement ne peut pas être supprimée. Les
abonnements, licences et accès sont conservés ; les comptes sont archivés via
DELETED après retrait de tous leurs accès. Un compte archivé ne peut être réactivé.

## Statut unique, dates civiles et renouvellement

`effectiveSubscriptionStatus` dans `src/lib/subscription-status.ts` est l’unique
politique de statut effectif. Les listes, filtres, compteurs, exports, attributions,
coûts et fiches employés l’utilisent, directement ou via `subscriptionIndicators`.
Le jour courant est celui du calendrier de Paris ; les dates PostgreSQL sont
des dates civiles. La date de fin reste incluse : fin au 30 novembre signifie
expiration à partir du 1er décembre à Paris.

- TRIAL → ACTIVE : activation explicite d’un essai en cours.
- TRIAL ou ACTIVE → CANCELLED : annulation immédiate explicite.
- EXPIRED, enregistré ou calculé → ACTIVE : action Renouveler, nouvelles dates
  valides et passage du statut enregistré à ACTIVE.
- CANCELLED est terminal ; créer un nouveau contrat.
- Avant la date de début, un contrat autrement actif ou en essai est « À venir ».
  Il ne permet pas d’attribuer de licences et n’entre pas dans le récurrent courant.
- Après la date de fin incluse, TRIAL/ACTIVE est affiché EXPIRED sans écriture.
  Aucune lecture ne persiste une expiration. La phase 11 pourra le faire.

Une édition ordinaire ne réactive pas une expiration ; utiliser Renouveler pour
changer ses dates. L’arrêt du prochain renouvellement conserve ACTIVE avec
`autoRenew=false` et une date de fin. Les licences non retirées restent occupantes
après expiration ou annulation : elles sont inactives, sans révocation automatique.

`nextRenewalDate` calcule l’échéance sans modifier `renewalDate`. Pour un
renouvellement automatique dont la date enregistrée est passée, il avance les
cycles civils jusqu’à une date égale ou postérieure à aujourd’hui. Le jour d’ancrage
initial est conservé : 31 janvier → dernier jour de février → 31 mars ;
29 février → 28 février hors année bissextile → 29 février en année bissextile.
Une date exactement aujourd’hui reste l’échéance courante.

**Sans date de renouvellement renseignée**, le début sert d’ancrage et la première
échéance vaut début + un cycle. Les cycles suivants gardent cet ancrage.
ONE_TIME n’a ni renouvellement automatique ni date de renouvellement.
Une échéance au-delà de la date de fin n’est pas proposée. Une échéance passée
sans renouvellement automatique reste enregistrée, mais ne produit pas d’alerte.
Depuis la phase 08, « Sous 30 jours » couvre aujourd’hui à J+30, bornes incluses.
Les fenêtres de 30 et 60 jours partagent la règle décrite dans [DASHBOARD.md](DASHBOARD.md).
Les tris et exports utilisent l’échéance calculée, jamais une réécriture en base.

Les filtres de base sont appliqués en SQL. Les projections de statut/échéance,
leur filtrage, leur tri et la pagination finale sont effectués côté serveur pour
appeler la même fonction pure. Il n’y a pas de limite silencieuse de sélection.
À grande échelle, cette projection et les sélecteurs devront être optimisés sans
dupliquer la politique de dates. Les exports sont refusés au-delà de 10 000 lignes.

## Coûts exacts

Tous les prix et coûts sont hors taxes (HT), y compris les exports.

`src/lib/subscription-costs.ts` utilise un clone Decimal de précision 40, sans
modifier la précision globale des autres modules. Aucun montant ne passe par
un `number`. Les chaînes décimales circulent dans les réponses et formulaires.

- Coût par cycle : sièges × prix réel par siège.
- MONTHLY : annuel = cycle × 12 ; YEARLY : annuel = cycle.
- Mensuel : annuel ÷ 12. Pour les totaux, additionner d’abord les bases annuelles.
- Arrondir uniquement pour l’affichage, au centime avec ROUND_HALF_UP, en fr-FR.
- ONE_TIME est affiché à part et exclu du récurrent.
- Un essai gratuit a un prix réel égal à zéro.
- Les sièges d’employés LEFT non retirés sont comptés et chiffrés avec le même
  module. Un contrat inactif a un coût récurrent courant nul.

## Attribution et départ

Chaque mutation valide Zod, vérifie les droits, prend les verrous puis écrit et
journalise dans la même transaction. L’ordre commun des verrous employés est
réutilisé, puis le parent Subscription ou SoftwareAccount est verrouillé par
`FOR UPDATE`. Une attribution en lot est atomique, limitée à 100 employés par
requête : capacité insuffisante, doublon ou employé parti annule tout le lot.
Les retraits manuels sont également limités à 100 ; au-delà, le bouton de la fiche
compte annonce explicitement les 100 premiers accès. Le retrait global au départ
n’a pas cette limite : il relit tout l’ensemble côté serveur.
Une réduction de sièges sous le nombre de licences non révoquées est refusée.
Un compte non partagé ne peut pas avoir plus d’un accès actif ; sa conversion
depuis un compte partagé est refusée si plusieurs accès restent actifs.

Les retraits écrivent `revokedAt`. Chaque retrait rappelle l’action externe :

- « Retiré dans Harnois. Pensez à libérer la licence chez l’éditeur. »
- « Retiré dans Harnois. Pensez à révoquer l’accès sur la plateforme. »

La fiche de modification d’employé présente les logiciels et comptes à clôturer.
Le bouton global relit l’ensemble des attributions sous verrou et les retire dans
une transaction avec audits individuels et récapitulatif. Ces attributions ne
proviennent pas de la liste affichée au chargement : les libellés du récapitulatif
sont aussi relus dans la transaction, afin de refléter les retraits réels. Ils ne
sont jamais inscrits dans l’audit. Les attributions ne
bloquent pas le départ ; la gestion du compte Harnois conserve les règles de phase 04.
La liste de contrôle après retrait reste affichée dans l’onglet courant ; elle
n’est pas une synchronisation ni une preuve de révocation chez un fournisseur.

## Clés de licence

1. Les lectures ordinaires sélectionnent seulement la présence d’une clé, jamais
   son texte chiffré. Les exports excluent les clés.
2. L’utilisateur choisit explicitement « Afficher la clé ».
3. POST `/api/licenses/[id]/reveal-key` vérifie l’origine, `requireUser()` et
   `licenses:reveal-key` (ADMIN/IT_MANAGER).
4. La session et la preuve MFA récente de moins de dix minutes sont recontrôlées
   dans le service sous verrou, après l’éventuelle attente.
5. Déchiffrement AES-256-GCM `v1`, avec contexte authentifié `license:<id>`.
6. L’audit sécurité `LICENSE_KEY_REVEALED` est commité avant la réponse. Aucun
   contenu de clé, texte chiffré ou empreinte n’entre dans l’audit.
7. La réponse utilise `private, no-store`, `no-referrer` et `nosniff`.
8. La clé reste dans la mémoire du composant, sans stockage navigateur, URL ou
   propriété serveur. Elle est masquée après 20 secondes, changement d’onglet,
   navigation ou démontage ; une réponse tardive est invalidée.
9. La copie est explicite et dépend du presse-papiers du navigateur. Son effacement
   système n’est pas garanti : l’interface demande de le vider après utilisation.

L’ajout et le remplacement exigent la même permission et preuve récente, plus
un contrôle `updatedAt`. Une clé transplantée vers une autre licence ne se déchiffre pas.

## Comptes, revue et exports

Un identifiant email est normalisé avec `emailSchema` ; les autres identifiants
conservent leur casse après trim. Aucun champ de mot de passe tiers n’existe.
Les notes rappellent « Ne saisissez jamais de mot de passe ici. » L’emplacement
facultatif indique seulement un chemin dans un gestionnaire externe.

La revue liste chaque compte non archivé une fois avec tous ses motifs. Ordre :
accès actif d’un employé parti, compte partagé sans MFA, revue absente ou datant
de plus de 90 jours. Les égalités sont départagées par dernière revue puis ID.
Depuis la phase 08, ce calcul utilise les dates civiles de Paris en SQL ; une
revue exactement à J−90 n’est pas ancienne. Le tableau de bord, les listes et les
exports partagent la même politique. Le filtre d’organisation suit les accès
actifs ; le motif « employé parti » est lui aussi limité à cette organisation.
Marquer comme revu actualise la date et crée un audit ; les deux premiers motifs
restent affichés jusqu’à résolution réelle.

Les exports abonnements, licences et comptes sont réservés à ADMIN/IT_MANAGER.
CSV UTF-8 avec BOM, point-virgule, échappement des cellules et protection contre
les formules. Audit sécurité avec auteur/date, filtres et nombre de lignes ;
pas de contenu exporté ni valeur de recherche textuelle. L’audit atteste la
préparation du fichier, pas sa réception sur le poste.

## Exploitation

Aucune dépendance ni variable d’environnement ajoutée. Migration :
`20261130145727_software_subscription_accounts`. Elle ajoute uniquement les
champs et index approuvés, sans modifier les quatre index partiels ni les données
de statut. `ENCRYPTION_KEY` reste la clé existante de 32 octets en hexadécimal.
La migration et le build n’appellent aucun éditeur de logiciel.
