# Validation de phase 09

Branche `feat/09-tickets`, issue de `main` au commit `0ae984b`. Huit commits,
sans nouvelle dépendance, changement de workflow ou intervention sur le serveur.
La PR reste à relire et ne doit pas être mergée par l’agent. Son contrôle GitHub
fait foi pour le résultat et la durée de CI ; le rapport de livraison les précise.

## Vérifications locales

- `lint`, `typecheck`, `test`, `build` exécutés avec seulement DATABASE_URL,
  BETTER_AUTH_SECRET, BETTER_AUTH_URL et ENCRYPTION_KEY comme variables applicatives.
- **878 tests Vitest** (37 fichiers), sur la base PostgreSQL réelle `harnois_test`.
  70 cas ajoutés depuis la phase 08. Stockage simulé pour les tests d’intégration
  de fichiers ; aucun service externe nécessaire au test de CI.
- Image Docker de production construite sans secrets de services externes.
- Les parcours Chromium sont exécutés à **375 × 812** et **1280 × 900**, avec le
  vrai SeaweedFS privé de test. Les deux modes IP sont vérifiés séparément.
  Le benchmark mémoire de phase 07, désactivé par défaut, n’est pas recompté.
- **76 parcours Playwright réussis** : 74 avec le mode proxy, puis deux avec
  `none` (bandeau, 50 connexions/minute et blocage du compte attaqué). Les quatre
  skips du premier passage sont ces deux essais none et les deux benchmarks
  mémoire de phase 07. Total vérifié : **954 tests**, sans compter les répétitions.
- Avertissement de démarrage observé dans le journal de l’image en mode none :
  « Adresse IP des visiteurs non configurée : la limitation de débit est globale.
  Voir docs/SELF-HOSTING.md. » Les deux tests none terminent en 17,9 secondes,
  chacun incluant cinquante connexions de comptes distincts dans une minute.

## Couverture des exigences

| Exigence                                                              | Preuves automatisées                                                                                                               | Résultat                   |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| EMPLOYEE ne voit pas les tickets d’autrui, notes et fichiers internes | services, requêtes filtrées, HTML/RSC, GET/HEAD par identifiant ; fichier réel SeaweedFS                                           | OK                         |
| Équipement/logiciel d’autrui refusé                                   | association, retour matériel et révocation d’accès contrôlés côté service                                                          | OK                         |
| Commentaire sur CLOSED refusé au demandeur                            | service et parcours de clôture navigateur ; note IT interne permise                                                                | OK                         |
| Demandeur non falsifiable                                             | service et POST réel avec requesterId forgé                                                                                        | OK                         |
| Transitions interdites et contestation à sept jours refusées          | motifs, droits, version obsolète, limite exacte de 168 h                                                                           | OK                         |
| CLOSED effectif après sept jours sans écriture                        | ligne inchangée, filtres Prisma/SQL comparés à la fonction pure                                                                    | OK                         |
| Échéances par priorité                                                | 4/24/72/168 h continues, changements d’heure, changement de priorité et nouveau cycle                                              | OK                         |
| Limite de création                                                    | vingtième réussite sous concurrence, échec sans consommation, libération après une heure                                           | OK                         |
| Texte absent de l’audit                                               | titres, descriptions, commentaires et motifs exclus ; texte HTML rendu littéralement                                               | OK                         |
| Auto-hébergement et préfixe                                           | en-têtes forgés ignorés, dernier élément XFF, valeur absente/invalide, numéros existants préservés, aperçu périmé après changement | OK                         |
| Mode none : cinquante comptes/minute                                  | connexions réussies sous le compteur partagé ; tests de service et image de production                                             | OK (production)            |
| Mode none : protection d’un compte                                    | dix échecs réservent les dix places ; tentative suivante refusée même avec le bon mot de passe et IP forgée                        | OK (service et production) |
| Mode x-real-ip                                                        | compteurs distincts selon les adresses de proxy configurées                                                                        | OK                         |
| Signalement ADMIN et démarrage                                        | bandeau dashboard/administration, absence pour TECHNICIAN, journal sans donnée personnelle                                         | OK (production)            |

Compléments : création par les trois rôles IT sans fiche employé ; recherche
exacte/normalisée avec droits SQL ; état/retard/priorité et organisation des
indicateurs ; quotas concurrents (nombre et octets, notes comprises) ; relecture
des droits après écriture S3 ; suppression de l’objet non publié ; immutabilité
et auteur des commentaires ; EXIF ; contrôle d’origine, taille JSON, authentification
et MFA des Route Handlers ; anciens demandeurs/assignés filtrables ; affichage
du transfert d’assignation ; navigation des quatre rôles.

Répartition des 70 nouveaux tests Vitest : IP 11, authentification proxy 3,
préfixe 7 + 2 intégrations, politique tickets 11, migration 4, services 17,
fichiers 7, intégrations/navigation 8. Le fichier de permissions conserve ses 324 tests verts.
Les fichiers dédiés sont `tests/unit/client-ip.test.ts`, `asset-tag.test.ts`,
`ticket-policy.test.ts`, et `tests/integration/proxy-auth.test.ts`,
`ticket-migration.test.ts`, `tickets.test.ts`, `ticket-files.test.ts`,
`ticket-integrations.test.ts`. Les parcours sont dans `tests/e2e/tickets.spec.ts`.

## Migration et intégrité

Migration `20261202152040_ticketing` créée avec Prisma. Le backfill et la CHECK
SQL non représentable dans Prisma sont inclus dans cette nouvelle migration.
Le second `prisma migrate dev`, immédiatement après application, a répondu :

```text
Already in sync, no schema change or pending migration was found.
```

Aucune migration supplémentaire créée. Les quatre index uniques partiels restent
présents : `AccountAccess_active_account_employee_key`,
`EquipmentAssignment_active_equipment_key`, `Invitation_pending_email_key`,
`License_active_subscription_employee_key`. Un dernier contrôle après les tests
répond également « Already in sync ». La CHECK (`convalidated=true`) est désormais :

```sql
CHECK (num_nonnulls("invoiceId", "ticketId", "equipmentId", "softwareId", "ticketCommentId") = 1)
```

Les insertions directes avec zéro ou deux parents sont refusées ; le parent
commentaire seul est accepté. Les relations vers Ticket et TicketComment sont
en Restrict. Les lectures ne matérialisent pas la clôture automatique en base.

## Captures

Données fictives, aucune donnée utilisateur réelle. Les captures sont générées
dans l’image de production ; les contrôles vérifient l’absence de débordement horizontal.

| Écran                          | Mobile 375 px                                              | Bureau 1280 px                                              |
| ------------------------------ | ---------------------------------------------------------- | ----------------------------------------------------------- |
| Liste IT filtrée avec retard   | [Mobile](screenshots/phase09/liste-it-mobile.png)          | [Bureau](screenshots/phase09/liste-it-desktop.png)          |
| Création EMPLOYEE              | [Mobile](screenshots/phase09/creation-employee-mobile.png) | [Bureau](screenshots/phase09/creation-employee-desktop.png) |
| Fiche IT, fil et note interne  | [Mobile](screenshots/phase09/detail-it-mobile.png)         | [Bureau](screenshots/phase09/detail-it-desktop.png)         |
| Même fiche, demandeur          | [Mobile](screenshots/phase09/detail-demandeur-mobile.png)  | [Bureau](screenshots/phase09/detail-demandeur-desktop.png)  |
| Indicateurs du tableau de bord | [Mobile](screenshots/phase09/dashboard-mobile.png)         | [Bureau](screenshots/phase09/dashboard-desktop.png)         |
| Bandeau ADMIN sans IP fiable   | [Mobile](screenshots/phase09/bandeau-none-mobile.png)      | [Bureau](screenshots/phase09/bandeau-none-desktop.png)      |

## Configuration et limites

Deux variables applicatives, documentées dans `.env.example` :

- `TRUSTED_PROXY_IP_HEADER=none` : valeurs none, x-real-ip, x-forwarded-for.
- `ASSET_TAG_PREFIX=HRN` : 1 à 12 caractères ASCII alphanumériques, majuscules.

Le lanceur de tests accepte aussi `HARNOIS_E2E_IP_MODE` (défaut x-real-ip)
pour émuler le proxy local ou contrôler none ; ce n’est pas une variable de production.
Le proxy de staging Nginx doit remplacer X-Real-IP et être le seul point d’entrée
de l’application ; ajouter `TRUSTED_PROXY_IP_HEADER=x-real-ip` dans staging.env.
ASSET_TAG_PREFIX est facultatif. Déployer aussi le modèle d’envoi Nginx étendu.

| Limite anonyme, par endpoint                  | IP fiable, par adresse | Sans IP fiable, partagé |
| --------------------------------------------- | ---------------------- | ----------------------- |
| Connexion email / OAuth                       | 10/min                 | 300/min                 |
| Inscription / préparation invitation          | 5/10 min               | 100/10 min              |
| Envoi vérification / demande réinitialisation | 3/15 min               | 100/15 min              |
| Vérification / réinitialisation               | 10/10 min              | 300/10 min              |
| Callback OAuth                                | 20/min                 | 600/min                 |
| Autres endpoints Better Auth                  | 120/min                | 1 200/min               |

Dans les deux modes : dix tentatives/email/15 minutes, compteur réinitialisé au
succès ; trois envois/email/endpoint/15 minutes. MFA inchangée. Sans adresse
valide dans un mode proxy configuré, le compteur partagé s’applique aussi.
Voir [SELF-HOSTING.md](SELF-HOSTING.md) pour les fenêtres et la confiance réseau.

## Écarts et limites de vérification

Pas d’écart de périmètre, pas de dépendance ajoutée. Les tests de navigation
historiques ont été actualisés pour l’entrée Tickets devenue disponible.
La recherche des choix des filtres inclut les employés partis et anciens assignés
pour retrouver l’historique ; les choix de création restent limités aux personnes
éligibles. L’envoi des fichiers se reprend sans recréer un texte déjà enregistré.

Non vérifiés : reverse proxy et filtrage réseau du staging, chaîne réelle CDN /
équilibreur, certificats HTTPS et téléphones physiques, Safari/Firefox et lecteur
d’écran. Les exemples Nginx/Caddy/Traefik sont documentés, pas déployés ici.
Pas de notification envoyée ; leur branchement et les clôtures planifiées restent
en phase 11. Les avertissements Node Web Crypto et pg déjà présents n’ont pas
été masqués, ni la configuration Vitest parallélisée.
