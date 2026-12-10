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
  La PR `chore/12-base-images` remplace **tar 7.5.4 de npm global par 7.5.22**
  via npm 11.21.3, dernière version npm 11 admissible. L'avis critique disparaît,
  mais 22 avis élevés restent sur cette copie, en plus de celle du verrou.
  Debian ne corrige pas ces paquets npm. Attendre les montées compatibles de
  npm et des consommateurs, sans remplacement manuel de leurs dépendances.
  Les commandes `npm run` de migrate lancent les scripts administratifs ; elles
  n'installent pas de paquets et n'extraient aucune archive fournie par un utilisateur.
  La copie globale n'existe dans aucune couche de l'image applicative distroless.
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
  une autre copie dans npm global : le passage à npm 11.21.3 et le retrait total
  de npm du runtime sont réévalués dans [PHASE12-BASE-IMAGES.md](PHASE12-BASE-IMAGES.md).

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

## Sécurité du navigateur et des points d'entrée — phase 12 PR 3

Les documents HTML ont un nonce cryptographique de 24 octets par requête,
transmis à Next.js dans les en-têtes de requête et de réponse. Une valeur fournie
par le client est remplacée. Le layout dynamique lit ce nonce et le transmet au
thème. Aucun HTML personnalisé n'est mis en cache. Les assets Next versionnés
restent statiques. Les rafraîchissements RSC conservent côté navigateur le nonce
**du document**, dont la CSP reste en vigueur.

En production, scripts : self + nonce + strict-dynamic ; aucun unsafe-inline ni
unsafe-eval. Zod utilise son mode `jitless` dans instrumentation-client avant
l'interactivité : son test de disponibilité de Function() émettait une violation
même lorsque l'exception était interceptée. Aucun validateur n'est désactivé.

Styles : self + nonce, attributs style autorisés pour les positions Radix/React.
Sonner 2.0.8 insère sans nonce une feuille vide, puis sa feuille fixe. Deux
empreintes SHA-256 autorisent exactement ces contenus, avec un test contre le
paquet installé ; elles n'autorisent pas une feuille arbitraire. `get-nonce@1.0.1`
(déjà transitif, publié le 17 avril 2020) devient une dépendance directe pour
transmettre le nonce aux styles de react-remove-scroll utilisés par Radix.

Images : self/data/blob pour les QR et aperçus ; polices, connexions, manifest et
workers limités à self. Objects, base-uri et frame-ancestors refusés. API et fichiers
ont une CSP distincte : `default-src 'none'; base-uri 'none'; form-action 'none';
frame-ancestors 'none'; sandbox`. Les photos autorisées restent utilisables comme
ressources img ; le PDF est proposé en pièce jointe.

En-têtes communs : X-Frame-Options DENY, X-Content-Type-Options nosniff,
Referrer-Policy no-referrer, Cache-Control private/no-store. HSTS vaut un an,
sans includeSubDomains ni preload, uniquement lorsque BETTER_AUTH_URL est HTTPS.
Ce choix vient de la configuration, jamais d'un X-Forwarded-Proto librement fourni.
Le modèle Nginx applique également les en-têtes à ses erreurs 413/502, sans
remplacer le nonce de l'application par une seconde politique contradictoire.

Caméra : Permissions-Policy l'autorise seulement sur /scan ; microphone et
localisation sont toujours refusés. Les liens qui entrent/sortent du scan
rechargent le document, y compris les liens du menu et les résultats de recherche.
Le résultat d'un scan et le retour MFA vers /scan utilisent aussi une navigation
complète. Le sélecteur natif de fichier ne dépend pas de getUserMedia.

### Cookies

Tous les cookies d'authentification observés sont HttpOnly, SameSite=Lax, Path=/,
sans Domain ; Secure suit le protocole de BETTER_AUTH_URL, même sur localhost.
Les valeurs ne figurent jamais dans les preuves. L'inventaire par parcours et les
attributs réellement observés sont dans PHASE12-03-VALIDATION.md. Les parcours
OAuth utilisent un fournisseur de test avec jetons signés, sans contact Google ou
Microsoft. Le thème est conservé dans localStorage, sans cookie.

### Contrôle des gardes

`npm run security:guards` analyse l'AST TypeScript des méthodes HTTP exportées et
Server Actions (y compris les déclarations inline). Il exige un appel attendu à
requireUser, ou une délégation aux seuls wrappers relus : handleMfaRequest dans
server/auth/mfa-http et ticketRead/ticketMutation dans server/tickets/http. Les
wrappers sont eux-mêmes contrôlés ; le helper local download des pièces jointes
est résolu dans son fichier. Les alias de méthodes HTTP sont suivis.

Exceptions publiques **exhaustives** :

- GET et POST `/api/auth/[...all]`, délégués uniquement à handleAuthRequest ;
- POST `/api/invitations/prepare`, délégué uniquement à prepareInvitation.

Cela ne rend pas tous les endpoints Better Auth publics : le hook central
refuse les chemins inconnus. Ses chemins publics autorisés sont sign-in/email,
sign-up/email (invitation obligatoire), sign-in/social, callback/:id, get-session,
sign-out, send-verification-email, verify-email, request-password-reset,
reset-password, reset-password/:token, error et ok. Les chemins link-social,
unlink-account, list-accounts et change-password passent par requireUser et leurs
contrôles spécifiques. Une session MFA incomplète reste limitée à get-session et
sign-out, plus les routes MFA individuellement autorisées par état.

Le test de mutation retire réellement un appel dans une copie en mémoire et
vérifie l'erreur du contrôleur. Des leurres (commentaire, fonction inutilisée,
appel sans await, branche conditionnelle, paramètre qui masque l'import et garde
dans une autre méthode) sont refusés. Ce contrôle structurel ne prouve pas tous
les flux de contrôle ni les droits métier ; il complète les tests de refus
non authentifiés et par rôle. Toute nouvelle exception ou tout wrapper exige une
revue explicite, sans wildcard.

### Images d'exécution et outils

App et worker lancent uniquement node. npm/npx/corepack et leurs shims sont
absents de toutes les couches de l'image distroless ; migrate garde npm et les scripts
administratifs, dont tasks:run et crypto:rotate. Le healthcheck utilise fetch dans
Node. Les commandes npm de développement continuent d'utiliser l'étape development.

Depuis la PR `chore/12-base-images`, le binaire officiel Node est copié sur
distroless Debian 13 ; aucune couche de suppression ne masque npm. Cette
construction remplace celle de PR 3 qui conservait ces fichiers dans une couche
inférieure. Mesures et maintenance : [EXPLOITATION.md](EXPLOITATION.md).
La copie compilée tar de Next reste distincte du tar global livré avec npm ;
sa présence n'est pas masquée dans l'audit.

Rotation : voir [ENCRYPTION-ROTATION.md](ENCRYPTION-ROTATION.md).
