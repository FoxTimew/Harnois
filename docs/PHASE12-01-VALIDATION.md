# Phase 12 — PR 1 : validation du correctif cross-spawn

Vérifications locales du **9 décembre 2026**, branche `fix/12-cross-spawn`,
depuis `main` au commit `ee46cd8`. Aucun serveur ni workflow modifié.

## Dépendances et audit

- `package.json` : override global exact `cross-spawn: 7.1.1`.
- Comparaison structurée du verrou avec main : une seule entrée modifiée,
  `node_modules/cross-spawn` (version, URL et intégrité). Aucun autre paquet changé.
- `npm ci` : réussi avec `.npmrc` inchangé, sans option de date en installation.
- `npm ls cross-spawn --all` : ESLint et Prisma/dev/foreground-child utilisent
  tous 7.1.1, dédupliqué. Aucun ajout de dépendance directe applicative.
- Audit : **14 paquets signalés**, dont **0 critique**, **4 élevés**, **10 modérés**.
  L'entrée npm cross-spawn a disparu ; les autres avis restent suivis.
- La copie compilée Next reste présente et intacte : 7 862 octets, SHA-256
  `d491d28d390ba0da47cdf9b376f4adf1f1e1bec32ca2c201cbc2bfd6ea3119ce`.

Les avis, conditions d'exposition et exceptions sont détaillés dans
[SECURITY.md](SECURITY.md). La disparition d'une entrée de l'audit npm n'est pas
une preuve de correction de la copie compilée Next.

## Contrôles et tests

| Contrôle                   | Résultat                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------ |
| `npm run lint`             | OK, ESLint et Prettier                                                                                 |
| `npm run typecheck`        | OK, génération Next et TypeScript strict                                                               |
| Vitest                     | **987 tests / 43 fichiers verts**, 211,11 s                                                            |
| `npm run build`            | OK dans les builds Docker Linux app et migrate, sans variables ou secrets applicatifs fournis au build |
| Accueil Chromium à 375 px  | OK : HTTP 200, français, titre et contenu, aucune erreur JavaScript ni débordement horizontal          |
| Accueil Chromium à 1280 px | OK, mêmes contrôles ; captures inspectées visuellement                                                 |

Total : **989 tests/parcours distincts** (987 Vitest + 2 Playwright existants).
Aucun test Windows ajouté, conformément à l'ajustement validé. Aucun composant
React ni parcours métier modifié.

Vitest a utilisé une vraie base PostgreSQL `harnois_test` dédiée, avec `CI=true`
et les seules quatre variables applicatives : DATABASE_URL, BETTER_AUTH_SECRET,
BETTER_AUTH_URL et ENCRYPTION_KEY, toutes avec des valeurs fictives. Les services
externes ne sont pas nécessaires à cette suite.

Le premier essai navigateur a rencontré `ERR_CONNECTION_REFUSED` : le port du
conteneur placé uniquement sur un réseau Docker interne n'était pas publié.
Le serveur répondait HTTP 200 dans le conteneur. Un second réseau limité au
montage de test a rendu le port loopback accessible ; les deux parcours ont alors
réussi. Aucun changement de code ou de Compose livré n'a été nécessaire.

## Images réellement inspectées

| Image locale                               | Paquet npm autonome cross-spawn | Copie compilée Next           | Plateforme                |
| ------------------------------------------ | ------------------------------- | ----------------------------- | ------------------------- |
| `harnois-phase12-01:latest`, app et worker | Absent                          | Présente, empreinte ci-dessus | linux/amd64, Node 24.13.1 |
| `harnois-phase12-01-migrate:latest`        | 7.1.1, aucune autre copie npm   | Présente, même empreinte      | linux/amd64, Node 24.13.1 |

Identifiants locaux des images inspectées :

```text
app/worker: sha256:e2e4b165952e4a1e34c0d209f9f3d68de4de9405a966e8b16f4e2110b229428c
migrate:    sha256:17b4200020c29bd98c86aff2c8a1018220fe5e6423b69db1fbbedbb3141d2424
```

L'inspection a parcouru `/app/node_modules` et `/usr/local/lib/node_modules`.
Effect 3.20.0 reste dans migrate uniquement. tar 7.5.22 est dans les dépendances
d'outillage ; la copie Next non versionnée et tar 7.5.4 fourni avec npm dans
l'image de base sont aussi signalés dans SECURITY.md.

L'image migrate a réellement déployé les migrations existantes sur un second
PostgreSQL 17.10 éphémère, base `harnois_test`. L'app et le worker ont démarré
sur cette base avec les seules quatre variables applicatives fictives. Leur
identifiant d'image est identique ; le battement RUNNING du worker a été vérifié
en base. Après SIGTERM : `WORKER_STOPPED`, code de sortie 0.

## Base de données

Aucune modification du schéma ni nouvelle migration. Le second `migrate dev`
est donc sans objet pour cette PR. Après le déploiement des migrations existantes
sur la base éphémère, vérification de :

- **6 index uniques partiels** ;
- `Attachment_exactly_one_parent_check` :
  `num_nonnulls(invoiceId, ticketId, equipmentId, softwareId, ticketCommentId) = 1` ;
- `ChecklistItem_at_most_one_source_check` :
  `num_nonnulls(sourceLicenseId, sourceAccessId) <= 1`.

## Exploitation et limites

- Aucune variable ajoutée, aucun logiciel ni réglage serveur nécessaire à cette PR.
  Reconstruire les images depuis le verrou lors du déploiement habituel.
- Date limite `.npmrc` du 10 novembre conservée : la montée générale au 25 novembre
  et les autres dépendances relèvent de la PR 2.
- Pas de nouveau test matériel, de staging HTTPS ou de déploiement serveur.
- Aucun test d'exploitation Windows demandé ; la copie Next n'est pas corrigée,
  son chemin vulnérable Windows est absent du déploiement Linux documenté.
- Le fichier généré `next-env.d.ts`, modifié avant la tâche, est préservé et exclu
  des commits de la PR.
- État et durée de la CI du commit livré : PR associée et rapport de livraison.
  Ne pas démarrer la PR 2 avant le feu vert du propriétaire ; ne pas merger cette PR.
