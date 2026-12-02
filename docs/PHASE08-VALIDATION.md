# Validation de la phase 08

Branche `feat/08-dashboard`, base `f7167c4`, PostgreSQL 17 et Node.js 24.
Aucune modification de `.github/workflows/`, du serveur, de package.json ou du
verrou. La CI et sa durée sont reportées dans la PR et le rapport de livraison.

## Critères et tests

| Attendu du prompt                          | Vérification                                                                                                                                                                            | Résultat local |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Tous les indicateurs sur données connues   | Parc, garantie J+60/J+61, départ, prêt en retard d’un jour, compte cumulant trois motifs, factures annulées, renouvellement aujourd’hui, licence expirée occupante, coûts et mois vides | OK             |
| VNC neuve, à mi-vie, amortie               | SQL numeric : 1 200 €, 600 €, 0 € ; maintien à zéro après la fin ; achat futur exclu, LOST conservé, RETIRED exclu                                                                      | OK             |
| TECHNICIAN sans finances                   | Inspection des projections, réponses et SQL ; aucune requête de facture/valorisation/prix ; abonnements opérationnels seuls                                                             | OK             |
| EMPLOYEE propriétaire, Assignations refusé | Recherche SQL, inventaire exact autorisé/refusé, absence d’employé lié, accueil propre, service et API refusés                                                                          | OK             |
| Tuiles et listes concordantes              | Statuts, catégorie exacte, garanties, valorisation, retards, revue par motif, abonnements complets/disponibles/renouvellements et coûts                                                 | OK             |
| Filtre organisation                        | Parc/factures inchangés, coûts et assignations filtrés, compte partagé compté une fois par organisation, motif départ limité à son organisation                                         | OK             |
| CSV audité selon droits                    | ADMIN/IT_MANAGER acceptés, TECHNICIAN/EMPLOYEE refusés ; filtre textuel absent de l’audit ; plafond 10 000 sans troncature                                                              | OK             |

Compléments : bornes aujourd’hui/J+N/J+N+1 pour 30 et 60, équivalence SQL autour
des deux changements d’heure, limite de concurrence, seuil 2 000/2 001 sans
troncature, recherche sans accents et caractères SQL littéraux, normalisation
aux écritures et renommage des parents, quatre index partiels/CHECK conservés,
redirections sûres, actualisation après mutation et retour navigateur,
Ctrl+K/Cmd+K, aperçu tactile, bornes HTTP/origine/session/MFA de la recherche.

**808 tests Vitest** réussis avec seulement DATABASE_URL, BETTER_AUTH_SECRET,
BETTER_AUTH_URL et ENCRYPTION_KEY comme variables applicatives ; lint, typecheck
et build réussis dans la même séquence. La matrice conserve 272 combinaisons
CRUD et ajoute 16 combinaisons pour les quatre capacités de phase 08, avec
inactivité et mauvaise ressource également vérifiées.

**70 parcours Playwright réussis**, dont 6 de phase 08, contre l’image Docker
standalone de production sur la base de test : **878 tests réussis au total**.
La suite a validé 62 parcours, puis les 8 tests historiques de fichiers ont été
repris avec succès avec l’accès Docker nécessaire au nettoyage de leurs objets.
Les 2 occurrences du benchmark mémoire de phase 07 restent explicitement ignorées
dans la suite standard ; elles ne sont pas incluses dans ce total.
Le stockage n’est pas requis par les tests métier de cette phase ; la suite
navigateur historique conserve ses essais du vrai SeaweedFS.

## Migration

Migration créée par Prisma, puis remplissage des quatre champs avant NOT NULL :
`20261202122633_dashboard_global_search`. Les index GIN utilisent `pg_trgm`, déjà
installé en phase 04. Seul autre index ajouté : `Employee.locationId`.

Second `prisma migrate dev`, immédiatement après application puis recontrôlé :

```text
Already in sync, no schema change or pending migration was found.
```

Tests PostgreSQL : **4 index UNIQUE partiels** présents et
`Attachment_exactly_one_parent_check` validée avec `num_nonnulls`. Aucune
migration supplémentaire créée ; aucune tentative de suppression de ces garanties.
Le benchmark rejoue aussi les migrations précédentes dans son propre schéma,
vérifie ces garanties et les 5 000 factures remplies après migration.

## Performances

Le script [benchmark-dashboard.ts](../scripts/benchmark-dashboard.ts) génère
500 employés, 3 000 équipements, 100 abonnements, 2 000 licences, 1 500 comptes,
3 000 accès et 5 000 factures. Ce n’est pas le seed de démonstration. Base
`harnois_test` exclusivement ; trois échauffements puis **20 essais par mesure**.
La mesure HTTP comprend la réception complète du HTML/JSON, sans téléchargement
des assets ni hydratation du navigateur. Les cinq utilisateurs sont distincts.

Mesure du 2 décembre 2026 : Docker Linux 29.8.2, 16 processeurs logiques et
15,51 Gio de mémoire disponibles dans Docker. PostgreSQL 17 et application
standalone sur la même machine ; détails du poste dans le JSON.

| Mesure HTTP, réponse complète               | Médiane (ms) | Maximum (ms) |
| ------------------------------------------- | -----------: | -----------: |
| Tableau de bord ADMIN                       |        72,72 |        98,03 |
| Assignations, première page                 |        50,29 |        96,99 |
| Recherche de trois caractères « vol »       |        24,30 |        26,77 |
| 5 utilisateurs ADMIN simultanés, fin du lot |       202,68 |       218,62 |

Migration sur ce volume : **330,74 ms** (une exécution, hors génération des
données et migrations précédentes). Les 5 000 factures sont remplies.
Les mesures chiffrées et 20 échantillons par scénario sont dans
[phase08.json](benchmarks/phase08.json). Aucun maximum mesuré ne dépasse
1 seconde. Les [plans EXPLAIN ANALYZE](benchmarks/phase08-plans.json) sont conservés
même en dessous de ce seuil ; aucun index supplémentaire n’a été ajouté.

Pool : **10** connexions, agrégats limités à **2** simultanés. Service ADMIN :
11 lectures (4 contrôles puis 7 données), TECHNICIAN : 9. GET HTML complet :
**27 commandes ADMIN / 25 TECHNICIAN**, pic observé **2** ; renouvellement HTTP
de session du navigateur séparé : 8, parfois 9 avec entretien Better Auth.
Voir [le comptage instrumenté](benchmarks/phase08-query-counts.json) et
[l’explication du budget](DASHBOARD.md#abonnements-et-budget-de-connexions).
L’instrumentation était temporaire, hors image livrée, sans texte SQL ni valeurs.

## Captures

Données fictives, Chromium, sans débordement horizontal. Les variantes clair et
sombre ont été contrôlées dans le navigateur ; chaque graphique contient son
tableau de données accessible.

| Écran                       | 375 clair                                                        | 375 sombre                                                      | 1280 clair                                                        | 1280 sombre                                                      |
| --------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------- |
| Tableau de bord ADMIN       | [PNG](screenshots/phase08/dashboard-admin-mobile-light.png)      | [PNG](screenshots/phase08/dashboard-admin-mobile-dark.png)      | [PNG](screenshots/phase08/dashboard-admin-desktop-light.png)      | [PNG](screenshots/phase08/dashboard-admin-desktop-dark.png)      |
| Tableau de bord TECHNICIAN  | [PNG](screenshots/phase08/dashboard-technician-mobile-light.png) | [PNG](screenshots/phase08/dashboard-technician-mobile-dark.png) | [PNG](screenshots/phase08/dashboard-technician-desktop-light.png) | [PNG](screenshots/phase08/dashboard-technician-desktop-dark.png) |
| Assignations, aperçu ouvert | [PNG](screenshots/phase08/assignments-preview-mobile-light.png)  | [PNG](screenshots/phase08/assignments-preview-mobile-dark.png)  | [PNG](screenshots/phase08/assignments-preview-desktop-light.png)  | [PNG](screenshots/phase08/assignments-preview-desktop-dark.png)  |
| Mon espace EMPLOYEE         | [PNG](screenshots/phase08/my-space-mobile-light.png)             | [PNG](screenshots/phase08/my-space-mobile-dark.png)             | [PNG](screenshots/phase08/my-space-desktop-light.png)             | [PNG](screenshots/phase08/my-space-desktop-dark.png)             |
| Recherche avec résultats    | [PNG](screenshots/phase08/search-mobile-light.png)               | [PNG](screenshots/phase08/search-mobile-dark.png)               | [PNG](screenshots/phase08/search-desktop-light.png)               | [PNG](screenshots/phase08/search-desktop-dark.png)               |

## Écarts et limites

Aucun écart fonctionnel au plan validé, aucune nouvelle dépendance ou variable
d’environnement. Limites protectrices précisées pour la recherche : corps 2 Kio,
120 requêtes/minute/utilisateur, délai SQL 2 s. La correction locale d’un checksum
de migration 07 liée à un CRLF est consignée dans PROGRESS ; aucun SQL mergé modifié.

Non vérifiés : performances du runner/staging, HTTPS et réseau réel, téléphones
physiques, Safari/Firefox et lecteur d’écran. Aucune intervention sur Nginx ou
le serveur. Les mesures locales ne garantissent pas la latence en production.
L’alerte npm cross-spawn et les alertes antérieures restent suivies dans les
[points ouverts](PROGRESS.md#points-ouverts), sans modification forcée des transitives.
