# Sécurité des dépendances

## Périmètre du correctif de phase 12, PR 1

Le 9 décembre 2026, `cross-spawn` est épinglé à **7.1.1** par un override global
dans `package.json`. Toutes les occurrences npm du verrou doivent utiliser cette
version, y compris les dépendances d'ESLint et de l'outillage Prisma. Il ne s'agit
pas d'une nouvelle dépendance applicative directe.

Cette version stable a été publiée le **28 novembre 2026 à 23:09:49.985 UTC**.
Le propriétaire autorise explicitement l'exception aux 14 jours et à la date
limite npm pour ce correctif de sécurité uniquement. La date de `.npmrc` reste
au 10 novembre dans cette PR ; son passage au 25 novembre appartient à la PR 2.

Le verrou a été résolu avec :

```bash
npm install --package-lock-only --ignore-scripts --no-audit --no-fund --before=2026-11-29T00:00:00.000Z
```

Le diff doit rester limité à l'entrée `node_modules/cross-spawn` : version, URL
et intégrité. Aucun autre paquet n'est mis à jour. `npm ci` utilise ensuite le
verrou avec la configuration npm normale, sans exception de date en CI et sans
`--force` ou `--legacy-peer-deps`.

## Avis corrigés pour les copies npm

| Avis                                                                     | Gravité  | Condition                                                                                              | Correctif |
| ------------------------------------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------ | --------- |
| [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) | Critique | Injection de commandes lors du lancement d'un fichier batch Windows avec des arguments non fiables     | 7.1.0     |
| [GHSA-m6qr-m48x-3xhh](https://github.com/advisories/GHSA-m6qr-m48x-3xhh) | Élevée   | Injection d'arguments sous Windows, avec antislashs précédant un guillemet                             | 7.1.0     |
| [GHSA-w3gc-668g-rf8f](https://github.com/advisories/GHSA-w3gc-668g-rf8f) | Élevée   | Injection de commandes sous Windows lorsque la commande n'est pas un simple nom de programme ou chemin | 7.1.1     |

`7.1.1` couvre les trois avis. `npm audit` inspecte les dépendances npm et ne
prouve pas l'absence de copies intégrées dans un autre paquet.

## Copie compilée de Next.js : conservée intacte

Next.js **16.4.6** embarque également :

```text
node_modules/next/dist/compiled/cross-spawn/index.js
Taille : 7862 octets
SHA-256 : d491d28d390ba0da47cdf9b376f4adf1f1e1bec32ca2c201cbc2bfd6ea3119ce
```

Son `package.json` ne déclare pas de version. Cette copie est présente dans
l'image standalone de l'application, donc aussi dans celle du worker, et dans
l'image `migrate`. Elle n'est ni remplacée, ni supprimée, ni modifiée par un
script d'installation ou de build. L'override npm ne peut pas la corriger.

L'examen du code retrouve le traitement Windows antérieur au correctif : le
double échappement est conditionné aux lanceurs `.cmd` de `node_modules/.bin`.
Les archives npm Next.js **16.5.0** et **16.5.1**, examinées lors de la
planification, contiennent le même fichier, avec la même empreinte. Ces versions
ne constituent donc pas une correction de ce composant.

### Pourquoi ce chemin n'est pas exploitable dans notre déploiement

- Les images app, worker et migrate sont des images **Linux**. Un hôte Windows
  avec Docker Desktop exécute ces conteneurs en Linux également.
- Dans ce composant, le chemin concerné est conditionné par
  `process.platform === "win32"`. Sous Linux, `parseNonShell` retourne avant
  le traitement de `cmd.exe` et des fichiers batch.
- Aucun lancement de batch Windows avec des arguments provenant des utilisateurs
  n'a été identifié dans les services Harnois. Le worker ne lance pas cette
  fonctionnalité de Next.
- La télémétrie Next est désactivée dans les images. Ce réglage n'est pas la
  justification de sécurité principale : c'est l'absence du chemin Windows
  dans le déploiement Linux qui écarte les conditions des trois avis.

Cela ne signifie pas que la copie intégrée est corrigée. Une exécution native
sous Windows n'entre pas dans cette justification. Le développement pris en
charge par le projet utilise Compose ; les commandes d'outillage locales ne
doivent pas accepter de commandes ou d'arguments non fiables.

### Contrôle obligatoire à chaque montée de Next.js

1. Relever la version Next, la présence du composant, sa taille et son SHA-256
   dans les images app/worker et migrate effectivement construites.
2. Relire les trois avis et comparer le code ou la provenance amont du composant
   avec les versions corrigées. Un changement d'empreinte seul ne prouve rien.
3. Vérifier les plateformes et les chemins d'exécution de l'app et du worker.
4. Retirer cette mention seulement si la copie a disparu ou si sa correction
   est attestée. Si les conditions d'exposition changent, réévaluer avant livraison.
5. Conserver l'override npm tant que toutes les chaînes concernées ne garantissent
   pas elles-mêmes une version corrigée ; contrôler à nouveau le verrou après retrait.

## Autres avis suivis

- **Effect 3.20.0 / Prisma 7.10.1** :
  [GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw),
  ReDoS de `Schema.TemplateLiteral`, corrigé en Effect 3.22.1. Prisma impose
  exactement 3.20.0. Ce paquet est dans l'outillage migrate, absent de l'image
  app/worker. Aucun appel au mécanisme vulnérable sur des entrées utilisateur
  n'a été identifié dans notre usage. Attendre une version stable compatible de
  Prisma qui embarque la correction ; aucune résolution transitive forcée.
- **tar 7.5.22** : présent via `@vercel/nft` → `@mapbox/node-pre-gyp` dans
  l'outillage. Les avis exigent collectivement au moins 8.0.2, alors que le
  consommateur demande tar 7. Attendre une mise à jour compatible et admissible.
  Next embarque aussi une copie compilée non versionnée de tar dans le runtime ;
  ne pas confondre l'absence du paquet npm autonome et l'absence de ce composant.
  Sa version exacte n'est pas attestée. Aucun traitement d'archives provenant
  d'un utilisateur n'a été identifié dans le chemin applicatif utilisé.
  L'inspection étendue à `/usr/local/lib/node_modules` trouve également
  **tar 7.5.4 dans npm fourni par l'image Node 24.13.1**, hors du verrou Harnois.
  Cette copie n'est pas couverte par `npm audit` du projet. Les points d'entrée
  app, worker et migrate exécutent Node directement, sans lancer npm ni extraire
  d'archive utilisateur. Suivre aussi cette copie lors des mises à jour de l'image
  Node/npm ; ne pas annoncer l'absence de tar dans l'image complète.
- **glob/minimatch et consommateurs ESLint/TypeScript ESLint** : montées coordonnées
  dans la PR 2 : glob 14.0.6 et minimatch 11.0.9, acceptés par les nouveaux
  consommateurs, sans override de majeure. Les alertes modérées précédentes
  disparaissent. Il reste l'avis faible
  [GHSA-3924-r96c-gp9w](https://github.com/advisories/GHSA-3924-r96c-gp9w) :
  pollution du cache partagé par des options contenant une clé `__proto__`.
  Le correctif 11.0.10 est postérieur au 25 novembre ; ne pas élargir la date
  limite validée. La version 11.0.5 réintroduit plusieurs avis plus graves et
  n'est pas une solution de repli. Aucun objet d'options issu d'une requête
  utilisateur n'est transmis à minimatch dans le chemin Harnois identifié.
  La copie 11.0.9 du verrou appartient à l'outillage et n'est pas tracée sous
  `/app/node_modules` dans le standalone. L'image de base contient toutefois
  une autre copie, **minimatch 10.1.1 dans npm global** : elle n'est pas couverte
  par l'audit du verrou Harnois et restera à réévaluer avec le retrait de npm en PR 3.

## Résultat de la montée de dépendances, phase 12 PR 2

L'audit du verrou le 9 décembre 2026 passe de **14 entrées** (4 élevées,
10 modérées) à **5 entrées** (4 élevées, 1 faible), sans entrée critique.
Les quatre entrées élevées correspondent à Effect, ses consommateurs
`@prisma/config` et `prisma`, et tar. Aucun override de ces paquets n'est ajouté.
Ce décompte concerne les paquets signalés par npm, pas cinq failles indépendantes.

L'override cross-spawn 7.1.1 est conservé. Son composant intégré à Next garde
l'empreinte documentée ci-dessus. L'inspection des images confirme toujours tar
7.5.4 et minimatch 10.1.1 dans npm global, ainsi que tar compilé de Next non
versionné. La suppression
de npm, npx et corepack dans l'image finale app/worker appartient à la PR 3 :
elle devra contrôler les commandes Compose, le healthcheck et la documentation,
mesurer la taille et refaire l'audit. L'image migrate conservera npm pour les
commandes d'administration. Aucun de ces retraits n'est effectué dans la PR 2.

Versions, dates, contrôles et limitations :
[PHASE12-02-VALIDATION.md](PHASE12-02-VALIDATION.md).

## Vérification reproductible

```bash
npm ci
npm ls cross-spawn --all
npm audit --json
```

Le code de sortie de `npm audit` reste non nul tant que les autres avis sont
présents ; le critère de cette PR est l'absence de l'entrée npm `cross-spawn`,
pas un audit global sans alerte. Inspecter aussi les copies imbriquées du verrou
et les fichiers réellement présents dans les images. Résultats de livraison :
[PHASE12-01-VALIDATION.md](PHASE12-01-VALIDATION.md).
