# Tableau de bord et assignations

ADMIN, IT_MANAGER et TECHNICIAN arrivent sur `/dashboard`. EMPLOYEE arrive sur
`/my-space`. La redirection passe par `/` après la connexion et les étapes MFA ;
la liaison explicite d’un fournisseur reste sur Sécurité. Aucun contrôle MFA
n’est retiré. Les pages, services et API relisent les droits en base.

## Dates et données fraîches

**« Sous N jours » signifie aujourd’hui ≤ échéance ≤ aujourd’hui + N jours,
bornes incluses, dans le calendrier de Paris.** La date du jour est figée pour
chaque chargement. `isWithinDays` et `withinDaysSql` utilisent les mêmes bornes
civiles ; ajouter un jour ne signifie pas ajouter 24 heures à une heure locale.
Les garanties (60), renouvellements (30 et 60) et listes partagent cette règle.
Aujourd’hui et J+N sont inclus ; J−1 et J+N+1 sont exclus, y compris au changement
d’heure. Une date de retour prévue hier est en retard ; celle d’aujourd’hui ne l’est pas.

Pas de cache métier entre requêtes, ni écriture de statut à la lecture.
`connection()` impose le rendu à la demande ; réponses sans stockage navigateur.
Actualiser, revenir par l’historique ou réafficher l’onglet recharge le tableau
de bord. Les liens de navigation n’anticipent pas les lectures des autres pages.
Une mutation concurrente peut naturellement changer un compteur entre le tableau
de bord et l’ouverture de sa liste.

## Indicateurs et organisation

| Groupe                             | Calcul                                                                                              | Portée du filtre d’organisation                   |
| ---------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Parc par statut/catégorie          | GROUP BY PostgreSQL, six statuts même à zéro ; catégorie exacte                                     | Global                                            |
| Matériel non restitué après départ | Assignations `returnedAt IS NULL`, employé LEFT                                                     | Organisation de l’employé                         |
| Prêts en retard                    | Assignations courantes LOAN, retour prévu < aujourd’hui                                             | Organisation de l’employé                         |
| Garanties sous 60 jours            | Fenêtre inclusive, hors RETIRED                                                                     | Global                                            |
| Sièges disponibles/complets        | Occupation SQL des licences non révoquées ; disponibilité seulement ACTIVE/TRIAL effectif           | Organisation budgétaire de l’abonnement           |
| Renouvellements sous 60 jours      | `nextRenewalDate`, puis prédicat commun                                                             | Organisation budgétaire                           |
| Comptes à revoir                   | Non DELETED ; accès d’un employé LEFT, partagé sans MFA, revue absente ou >90 jours civils          | Accès non révoqués des employés de l’organisation |
| Mensuel/annuel HT                  | Fonctions Decimal de phase 06 ; ACTIVE/TRIAL courant, hors ONE_TIME                                 | Organisation budgétaire                           |
| Achats uniques HT de l’année       | ONE_TIME commencé, année de startDate, non annulé                                                   | Organisation budgétaire                           |
| Coût des sièges d’employés partis  | Nombre SQL de licences non révoquées LEFT × coût courant par siège                                  | Organisation budgétaire                           |
| Achat/VNC/non évaluables           | Agrégats SQL numeric, règle ci-dessous                                                              | Global                                            |
| Dépenses sur 12 mois               | Mois courant jusqu’à aujourd’hui + 11 précédents, issueDate, HT, hors CANCELLED ; mois vides à zéro | Global                                            |
| Factures en retard                 | PENDING, dueDate < aujourd’hui, nombre et somme TTC                                                 | Global                                            |

Les comptes partagés peuvent être comptés dans plusieurs organisations : leurs
sous-totaux ne s’additionnent pas. Le total « comptes à revoir » compte chaque
compte une fois ; les motifs peuvent se cumuler. Le motif d’un employé parti
ne fuit pas vers une autre organisation du compte partagé.

Les finances exigent `financials:read` : TECHNICIAN ne lance pas les requêtes de
factures/valorisation et ne sélectionne aucun prix d’abonnement. Sa lecture
opérationnelle des abonnements exclut aussi contrat et notes. Tickets masqués.

## Valeur nette comptable

Soient P le prix HT, A la date d’achat, N la durée en mois et E = A + N mois
civils (jour ramené à la fin du mois si nécessaire). À la date D :

`VNC = P × (1 − min(1, max(0, (D − A) / (E − A))))`.

La division utilise les jours civils réels et PostgreSQL `numeric`, jamais un
montant flottant JavaScript. Les valeurs sont additionnées avant l’arrondi
HALF_UP au centime à l’affichage. Valeur résiduelle nulle. RETIRED exclu, LOST
conservé. Prix/date/durée manquants, durée non positive et achat futur sont
non évaluables ; un prix nul est valide. La valeur d’achat porte sur le même
périmètre évaluable que la VNC.

Exemple : 1 200 € achetés le 01/01/2024, 36 mois, fin le 01/01/2027 (1 096 jours).
Neuf : 1 200 € ; au 02/07/2025 (548 jours) : 600 € ; en fin de vie : 0 €.

## Abonnements et budget de connexions

Exception volontaire : la projection des abonnements réutilise exclusivement
`effectiveSubscriptionStatus`, `nextRenewalDate` et `subscriptionCosts`.
Les comptes de licences sont agrégés en SQL ; la projection ne charge ni clé,
ni historique de licences, ni notes. Au-delà de 2 000 lignes **après le filtre
d’organisation**, avertissement `DASHBOARD_SUBSCRIPTION_THRESHOLD` avec nombre
et seuil seulement. Aucune troncature. Une licence expirée non révoquée occupe
toujours un siège ; son coût récurrent courant vaut zéro.

Le pool PostgreSQL est explicitement fixé à **10 connexions** dans `db.ts`
(valeur auparavant implicite de pg-pool). Depuis la phase 09, le tableau de bord effectue **8 lectures
de données ADMIN/IT_MANAGER**, dont 7 agrégats/projections et le sélecteur
d’organisations ; **6** pour TECHNICIAN. L’agrégat des tickets suit l’organisation
du demandeur et compte OPEN, IN_PROGRESS et WAITING par priorité, ainsi que les
échéances strictement dépassées. Il utilise le prédicat SQL de la politique des tickets.
`boundedQueries` limite ces lectures à
**2 simultanées**, en dessous de la moitié du pool. Les quatre lectures de
contrôle du service sont séquentielles et précèdent les agrégats.

Mesure de phase 08 dans l’image de production (avant l’agrégat tickets) : **27 commandes SQL** pour le GET HTML ADMIN,
**25** pour TECHNICIAN, contrôles du layout/de la page/du service inclus ; pic
observé **2**. Le renouvellement de session déclenché par le navigateur est une
requête HTTP séparée : 8 commandes SQL, parfois 9 avec entretien Better Auth.
Il est séquentiel ; même son chevauchement avec les agrégats et le contrôle du
layout reste sous 5 connexions par chargement. Les réévaluations d’accès sont
conservées. Preuve : [phase08-query-counts.json](benchmarks/phase08-query-counts.json).

## Assignations et liens

Une ligne par employé ONBOARDING/ACTIVE/OFFBOARDING. Comptages indépendants en
SQL, sans multiplication par jointure. Matériel courant, licences et accès non
révoqués ; un abonnement inactif reste signalé. Aperçus de trois noms au survol
ou au focus, panneau tactile par pages de 20. Liste principale paginée en SQL,
cartes mobiles. Les filtres d’organisation/pôle/site/statut/sans matériel/sans
licence et le tri appartiennent à l’URL.

L’export ADMIN/IT_MANAGER produit une ligne par employé, listes complètes,
UTF-8 BOM, séparateur point-virgule et protection des formules. Instantané
REPEATABLE READ et plafond de 10 000 lignes : au-delà, refus explicite, jamais
de troncature. Audit de sécurité `ASSIGNMENTS_EXPORTED`, sans contenu ni texte
du filtre. EMPLOYEE n’accède ni à cette vue ni à son endpoint de détail.

Chaque tuile cible un filtre de liste partagé : catégories exactes, garanties,
valorisation, prêts en retard, départs, abonnements complets/disponibles,
renouvellements, coûts courants, achats uniques de l’année, motifs de revue et
factures non annulées. Les unités sont indiquées : une tuile de sièges indique
aussi le nombre d’abonnements et la liste rappelle le total de sièges.

## Mesures reproductibles

Sur la base locale dédiée `harnois_test`, avec l’image de test de production
accessible sur localhost:3041 :

```bash
node --conditions=react-server --import tsx scripts/benchmark-dashboard.ts --confirm-test-data
```

Le script génère son propre volume, mesure la migration dans un schéma temporaire
rejouant les migrations précédentes, puis les services et réponses HTTP complètes
(3 échauffements, 20 essais). Cinq identités distinctes servent au test simultané.
Il nettoie uniquement ses identifiants générés. Aucun changement de configuration
du serveur PostgreSQL ni du seed de démonstration. Un index ne doit pas être ajouté
à la suite d’un résultat lent sans EXPLAIN ANALYZE et proposition préalable.
Résultats et protocole : [PHASE08-VALIDATION.md](PHASE08-VALIDATION.md).
