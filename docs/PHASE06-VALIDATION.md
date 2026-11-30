# Validation de la phase 06

Validation locale du 30 novembre 2026, sur `feat/06-software`, depuis `main`
`90d2936`. Les données des exemples, captures et clés sont fictives.

## Contrôles et totaux

- `npm run lint` : réussi (14,9 s).
- `npm run typecheck` : réussi (8,4 s).
- `npm run test` : **728 tests, 24 fichiers, tous réussis** (61,3 s, commande).
- `npm run build` : réussi (27,2 s), sortie standalone.
- Image Docker `harnois:phase06` construite sans secret de build ; démarrage
  local vérifié avec les quatre variables, utilisateur UID 1000, connexion
  HTTP 200 et `/subscriptions` anonyme redirigé vers la connexion (HTTP 307).
- Ces quatre commandes ont été exécutées avec uniquement DATABASE_URL,
  BETTER_AUTH_SECRET, BETTER_AUTH_URL et ENCRYPTION_KEY comme variables
  applicatives, plus l’environnement système, CI et la désactivation de télémétrie.
- PostgreSQL réel : base locale dédiée `harnois_test`, données de chaque test nettoyées.
- Playwright : **54 scénarios validés**, à 375 et 1280 px. Premier passage :
  50 réussis et 4 échecs ; après adaptation de deux sélecteurs au menu mobile
  « Plus » et correction d’une attente qui acceptait encore l’URL du formulaire,
  les 4 scénarios relancés réussissent (53 s). Aucun échec restant.
- Total : **782 cas automatisés** (728 Vitest + 54 Playwright). Ajouts de cette
  phase : 42 Vitest (20 unitaires dates/coûts/validation, 21 intégration logiciels,
  1 typographie PDF), et 10 scénarios navigateur.
- Les avertissements du serveur Next de développement lors de navigations
  interrompues restent observables, comme en phase 05. Ils ne sont pas un résultat
  de test réussi à eux seuls ; les assertions et codes de sortie ci-dessus le sont.

La CI GitHub et sa durée sont indiquées dans le rapport de livraison et sur la
PR ; les résultats locaux ne sont pas présentés comme une exécution du runner.

## Neuf tests attendus

| Attendu                                         | Résultat et preuve                                                                                                                                                                     |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Capacité des sièges, concurrence et lots        | OK : deux attributions concurrentes sérialisées ; lot trop grand ou mixte avec doublon intégralement refusé ; aucun dépassement.                                                       |
| Réduction sous le nombre de licences occupantes | OK : refus ; licences non révoquées encore comptées après annulation.                                                                                                                  |
| Coûts MONTHLY, YEARLY, ONE_TIME                 | OK : Decimal 40 chiffres, montant exact avant affichage, annuel additionné avant division, HALF_UP au centime, achat unique hors récurrent.                                            |
| Protection de la clé                            | OK : chiffrement v1 en base, absence des listes/exports/audits, preuve récente exigée, audit de chaque affichage ; tests HTTP de l’origine, masquage 20 s et changement de visibilité. |
| Compte non partagé                              | OK : deuxième accès concurrent refusé ; conversion partagé → personnel refusée tant que plusieurs accès sont actifs.                                                                   |
| TECHNICIAN                                      | OK : réponses sans montants ; attribution, retrait, clé, export et validation de revue refusés.                                                                                        |
| EMPLOYEE                                        | OK : seules ses licences et ses accès, sans clé, montants, notes internes ou emplacement de gestionnaire ; identifiant employé forgé sans effet.                                       |
| Revue des accès                                 | OK : les trois priorités respectées, un compte par ligne avec tous ses motifs ; « Marquer comme revu » conserve les deux premiers problèmes.                                           |
| Départ                                          | OK : licences et accès retirés atomiquement, audits individuels et récapitulatif ; rappels externes et liste de contrôle visibles.                                                     |

Sources : [intégration](../tests/integration/software.test.ts),
[unitaires](../tests/unit/subscriptions.test.ts),
[navigateur](../tests/e2e/software.spec.ts).

## Compléments

- 31 janvier mensuel : février court, année bissextile et retour au 31 mars.
- 29 février annuel : 28 février puis retour au 29 en année bissextile.
- Échéance exactement aujourd’hui, seuil J+29/J+30, renouvellement automatique
  sans date (début + un cycle), dépassement de l’année 9999.
- Fin inclusive et minuit de Paris en heure d’été et d’hiver ; « À venir »,
  annulation prioritaire et absence de mutation des objets de calcul.
- Renouvellement d’une expiration enregistrée et d’une expiration calculée.
- Même statut et même échéance dans les filtres, tris et CSV, sans écriture en base.
- Essai gratuit, sièges d’employés partis, organisations utilisées uniquement
  pour la ventilation, aucun changement rétroactif du prix réel.
- Historique de retrait et réattribution, employé parti refusé, compte suspendu
  non attribuable, archivage refusé avec accès actifs, versions périmées refusées.
- Chiffrement lié à l’ID : une clé transplantée ne peut pas être déchiffrée.
- Emails normalisés, devise EUR, dates cohérentes et champ mot de passe rejeté.
- Quatre capacités spécifiques contrôlées pour les quatre rôles, soit 16
  combinaisons, en plus de la matrice générale existante.
- Formulaires logiciel, offre, essai, abonnement et compte réellement soumis
  dans les deux formats d’écran ; attributions/retraits, exports, pages personnelles
  et restrictions HTTP vérifiés.
- Récapitulatif de départ produit par la transaction : un compte modifié après
  chargement de la page apparaît avec son libellé courant dans la liste de contrôle,
  sans ajouter ce libellé à l’audit. Parcours relancé aux deux largeurs après correction.

## Migration

`20261130145727_software_subscription_accounts`, créée par `prisma migrate dev` :
trois colonnes et quatre index, conformément au plan. Aucun changement manuel
du SQL et aucune dépendance ou variable ajoutée.

Second `prisma migrate dev` immédiatement après application :

```text
Already in sync, no schema change or pending migration was found.
```

Aucune seconde migration créée ; les quatre index partiels historiques restent
déclarés dans le schéma et couverts par les tests de base.

## Exemples de coûts affichés

Ces valeurs ont été produites par le module utilisé dans l’application ;
[source des résultats](examples/software-cost-examples.json).

| Cas             | Base                                   | Mensuel récurrent | Annuel récurrent | Achat unique |
| --------------- | -------------------------------------- | ----------------: | ---------------: | -----------: |
| Mensuel         | 7 sièges × 19,99 €/mois                |          139,93 € |       1 679,16 € |       0,00 € |
| Annuel          | 3 sièges × 100,10 €/an                 |           25,03 € |         300,30 € |       0,00 € |
| Achat unique    | 4 sièges × 249,90 €                    |            0,00 € |           0,00 € |     999,60 € |
| Essai gratuit   | 8 sièges × 0 €                         |            0,00 € |           0,00 € |       0,00 € |
| Employés partis | 2 sièges occupés sur 8, à 19,99 €/mois |           39,98 € |         479,76 € |       0,00 € |

Le dernier cas est la part des sièges d’employés partis, pas le coût total du contrat.

## Captures

| Écran                             | 375 px                                                   | 1280 px                                                   |
| --------------------------------- | -------------------------------------------------------- | --------------------------------------------------------- |
| Catalogue                         | [Mobile](screenshots/phase06/catalog-mobile.png)         | [Bureau](screenshots/phase06/catalog-desktop.png)         |
| Abonnement, sièges et indicateurs | [Mobile](screenshots/phase06/subscription-mobile.png)    | [Bureau](screenshots/phase06/subscription-desktop.png)    |
| Attribution en lot                | [Mobile](screenshots/phase06/bulk-assignment-mobile.png) | [Bureau](screenshots/phase06/bulk-assignment-desktop.png) |
| Clé masquée                       | [Mobile](screenshots/phase06/key-masked-mobile.png)      | [Bureau](screenshots/phase06/key-masked-desktop.png)      |
| Clé fictive affichée              | [Mobile](screenshots/phase06/key-revealed-mobile.png)    | [Bureau](screenshots/phase06/key-revealed-desktop.png)    |
| Revue des accès                   | [Mobile](screenshots/phase06/access-review-mobile.png)   | [Bureau](screenshots/phase06/access-review-desktop.png)   |
| Mes logiciels                     | [Mobile](screenshots/phase06/my-software-mobile.png)     | [Bureau](screenshots/phase06/my-software-desktop.png)     |
| Mes comptes                       | [Mobile](screenshots/phase06/my-accounts-mobile.png)     | [Bureau](screenshots/phase06/my-accounts-desktop.png)     |
| Départ avec licences et accès     | [Mobile](screenshots/phase06/departure-mobile.png)       | [Bureau](screenshots/phase06/departure-desktop.png)       |

Les captures de page entière conservent la barre mobile fixe à sa position
dans la fenêtre initiale. L’absence de débordement horizontal est testée.

## PDF et limites de vérification

Premier commit : `fix(pdf): keep em dashes attached to surrounding text`.
[Étiquette régénérée](examples/equipment-label-typography.pdf), format étroit
63,5 × 38,1 mm ; étiquette et attestation rendues en images et relues visuellement.
Espaces insécables avant et après les tirets cadratins.

Pas de nouvelle dépendance, pas de modification de workflow ni du serveur.
La coquille « Matériel fctif », non reproduite, est ignorée sur instruction du propriétaire.

Choix explicités :

- Renouvellement automatique sans date : début + un cycle puis progression civile.
- Lots manuels limités à 100 ; au-delà, la fiche compte annonce explicitement
  « Retirer les 100 premiers accès ». Le retrait global au départ relit tout en serveur.
- Les projections de statut/revue et la pagination finale restent côté serveur
  après présélection SQL pour conserver une seule politique pure. Optimisation et
  pagination des sélecteurs à prévoir si le volume augmente.

Non vérifié réellement : impression sur planche physique, autres lecteurs PDF,
téléphones physiques et presse-papiers en HTTPS sur le staging. Aucun appel aux
éditeurs n’est prévu ni testé ; Harnois ne révoque rien chez eux. Les contrôles
OAuth/Brevo et les essais matériels MFA déjà ouverts restent hors de cette phase.
