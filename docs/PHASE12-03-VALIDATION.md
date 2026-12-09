# Phase 12 — PR 3 : sécurité

Contrôles du 9 décembre 2026. Branche `feat/12-security`, issue de `main`
`61f3fbd` après passage en Ready for review et merge autorisé de la PR #15.
Le statut et la durée de la CI sont consignés dans la PR de cette livraison.
Aucun workflow, paramètre GitHub ou serveur de l'installation n'a été modifié.

## CSP et navigateur

Production standalone, PostgreSQL 17 et SeaweedFS privés réels, données fictives.
Chromium à 375 × 812 et 1280 × 900 : **86 parcours distincts validés**, dont
84 parcours historiques (les deux parcours du mode `none` sont exécutés dans
ce mode séparément) et deux nouveaux parcours qui ouvrent systématiquement
**70 URL chacun** : les 64 pages de `(app)` et six pages publiques. Les pages MFA
sont couvertes par les parcours spécialisés.

**Zéro erreur CSP** dans la console et zéro événement `securitypolicyviolation`
sur les parcours réussis. L'observateur est actif pendant chaque test, avant le
premier chargement, et conserve les événements à travers les navigations.
Cela couvre scan/caméra simulée, affichage et envoi de photos, clé WebAuthn
virtuelle, QR TOTP et codes de secours, graphiques SVG, fenêtres Radix,
notifications Sonner, thèmes clair/sombre et rafraîchissements RSC.
La sortie du scan crée bien un nouveau document où la caméra est de nouveau
interdite ; l'entrée crée un document où elle est autorisée.

Les parcours authentification/MFA et le balayage des pages ont aussi été exécutés
derrière le **modèle Nginx en HTTPS local** : 14 cas validés (7 par largeur).
Le certificat est autosigné et accepté explicitement par le navigateur de test ;
cela ne vérifie pas la confiance du certificat du staging.
Un premier lancement groupé a atteint le plafond normal de connexions par IP
(HTTP 429) : Nginx remplace correctement les IP fictives des tests par l'unique IP
du client local. Les cas concernés ont été validés après expiration de la fenêtre,
sans relever ni désactiver la limite. Le journal conserve ces tentatives.

Preuves : [parcours et événements](examples/phase12-03/browser-checks.json),
[cookies navigateur](examples/phase12-03/browser-cookies.json).
Les chemins d'invitation sont neutralisés, les valeurs des cookies supprimées.
Les captures ont été inspectées visuellement ; le bandeau worker arrêté du tableau
de bord est attendu pendant les tests, qui suspendent les envois concurrents.

- [Configuration MFA mobile](screenshots/phase12-03/mfa-setup-mobile.png)
- [Sécurité bureau](screenshots/phase12-03/security-desktop.png)
- [Photos mobile](screenshots/phase12-03/photos-mobile.png)
- [Tableau de bord sombre bureau](screenshots/phase12-03/dashboard-desktop-dark.png)
- [Tableau de bord clair mobile](screenshots/phase12-03/dashboard-mobile-light.png)

Les en-têtes complets de quatre réponses HTTPS 200 sont reproduits en annexe :
`/dashboard`, `GET /api/assignments`, PDF téléchargé et photo JPEG. La CSP HTML
porte un nonce aléatoire différent par requête ; les API et fichiers portent une
politique restrictive sans script. Un nonce et une CSP forgés dans la requête
sont remplacés. HSTS vaut 31536000 secondes, sans includeSubDomains ni preload.
Les erreurs propres à Nginx sont également vérifiées :
[413](examples/phase12-03/nginx-413.txt), [502](examples/phase12-03/nginx-502.txt).

## Cookies réellement observés

Attributs communs : **HttpOnly, SameSite=Lax, Path=/, aucun Domain**.
En HTTPS, **Secure** est présent, même pour localhost ; en HTTP local il est
absent. Les cookies Better Auth prennent alors le préfixe `__Secure-` en HTTPS.
Les cookies de flux `harnois.*` gardent leur nom, avec Secure en HTTPS.

- Connexion par mot de passe : `better-auth.session_token`, Max-Age=604800
  (7 jours). Une connexion refusée ne crée pas de session.
- Préparation d'invitation : `harnois.invitation`, Max-Age=600 et Expires à
  l'échéance du flux. Consommation/fin du flux : effacement avec Max-Age=0.
- Connexion Google/Microsoft : `better-auth.state`, Max-Age=300 ; callback :
  effacement du state, création du session_token (604800), nettoyage des cookies
  invitation/account-link. Un refus ne crée pas de session.
- Liaison explicite Google/Microsoft : `harnois.account-link`, Max-Age=600,
  et state (300). Le callback nettoie ces cookies ; la session existante demeure.
- Enrôlement et vérification TOTP/WebAuthn, codes de secours et preuve récente :
  pas de nouveau cookie MFA ni cookie « appareil de confiance ». L'état reste
  dans la session PostgreSQL ; le cookie de session décrit ci-dessus est réutilisé.
- Demande de réinitialisation, changement de mot de passe avec jeton, envoi et
  validation d'email : aucun nouveau cookie dans les réponses observées.
  La consultation d'une session invalidée efface les cookies de session.
- Déconnexion : effacement de session_token, session_data et dont_remember,
  avec Max-Age=0 et les mêmes attributs. **session_data et dont_remember sont
  uniquement observés comme suppressions**, pas comme cookies persistants créés
  par les parcours testés ; le cache de session reste désactivé.
- Thème, graphiques, scan, photos, navigation métier : aucun cookie fonctionnel
  supplémentaire ; le thème utilise localStorage.

Inventaire détaillé par réponse, HTTP/HTTPS, incluant les attributs Expires :
[OAuth et récupération](examples/phase12-03/oauth-recovery-cookies.json).
32 tests OAuth avec fournisseurs simulés, jetons IdP signés et vraie base ;
8 tests de récupération/vérification email. Ces essais n'appellent pas Google,
Microsoft ni Brevo réels. Aucun contenu de cookie ou jeton n'est livré.

## Contrôle des gardes

`npm run security:guards` : **54 entrées protégées contrôlées**, incluant les
wrappers relus ; trois méthodes publiques explicitement exemptées :

1. `GET /api/auth/[...all]`, délégation à `handleAuthRequest`.
2. `POST /api/auth/[...all]`, même délégation.
3. `POST /api/invitations/prepare`, délégation à `prepareInvitation`.

Les chemins autorisés et les gardes internes Better Auth restent décrits dans
[SECURITY.md](SECURITY.md#contrôle-des-gardes). L'exception du routeur Better Auth
n'autorise pas un nouveau chemin arbitraire. MFA et tickets utilisent uniquement
les wrappers nommés du registre ; leurs définitions sont elles-mêmes inspectées.
Ce contrôle AST structurel complète les tests de droits, sans prétendre prouver
tous les flux possibles d'un programme.

Test négatif exécuté comme commande indépendante : suppression de `requireUser`
dans une copie **en mémoire** de `GET /api/assignments`, **code de sortie 1**.
Résultat exact :

```text
src/app/api/assignments/route.ts#GET: missing awaited requireUser() or reviewed guard wrapper
```

[Sortie positive](examples/phase12-03/guard-positive.txt),
[sortie négative](examples/phase12-03/guard-negative.txt).
Le test Vitest attend cet échec, et refuse aussi six leurres syntaxiques et la
suppression de la garde d'un wrapper. Aucun fichier applicatif n'a été laissé
sans garde pour réaliser ce contrôle.

## Rotation des clés

Migration `20261209161604_encryption_rotation` : journal de progression durable,
phase, catégorie, curseur, compteurs, identifiant et empreinte de la clé cible.
Les formats v1 sont lus transitoirement ; toutes les nouvelles écritures sont en
v2, AES-256-GCM, avec version/identifiant/contexte authentifiés.

Essai réel via **npm dans l'image migrate**, sur une instance PostgreSQL jetable
distincte (base `harnois_test`) :

- TOTP historique v1, licence v2 avec ancienne clé, secrets de notification v1
  et secret d'invitation créé par `auth:invite-admin`.
- Pause `--batch-size 1 --max-batches 1` : TOTP=1, licences=0, notifications=0,
  état ROTATE. Le processus termine ; reprise dans un autre conteneur avec le
  même identifiant de journal.
- Fin **COMPLETE** : **1 TOTP, 1 licence, 2 secrets de notifications** migrés.
  Les trois catégories de fixture se déchiffrent avec la nouvelle clé seule.
- Identifiant de clé inconnu et composant de chiffré modifié : refus, sans
  tentative de clé alternative en v2 ni révélation de secret.

[Transcript des commandes](examples/phase12-03/migrate-commands.txt).
La sortie confidentielle d'auth:invite-admin a été supprimée avant collecte ;
sa réussite est vérifiée en base. Sept tests d'intégration couvrent : trois
catégories et reprise/idempotence, clé inconnue, altération, valeur changée sous
le même identifiant, notification PROCESSING, deux demandeurs concurrents, et
ancienne écriture apparue derrière le curseur. L'échec annule le lot et son
curseur ; les dates métier restent inchangées.

L'interruption réelle testée est une **pause entre lots** ; aucun arrêt électrique
ni SIGKILL au milieu d'un COMMIT n'a été simulé. Le protocole s'appuie dans ce cas
sur l'atomicité PostgreSQL. Tous les écrivains doivent être redémarrés avant
rotation ; la passe finale n'empêche pas un ancien processus survivant d'écrire
après sa fin. Procédure complète : [ENCRYPTION-ROTATION.md](ENCRYPTION-ROTATION.md).

Nouvelles variables facultatives : `ENCRYPTION_KEY_ID=primary` et
`ENCRYPTION_DECRYPTION_KEYS={}` (JSON, huit anciennes clés au maximum).
La clé active existante suffit au premier déploiement ; ne pas la changer avant
la procédure de rotation. Fournir ensuite le même trousseau à app/worker/migrate.

Second `migrate dev` : **Already in sync, no schema change or pending migration
was found.** Les six index partiels et les deux CHECK sont intacts :
[sortie Prisma](examples/phase12-03/migration-second-run.txt),
[définitions PostgreSQL](examples/phase12-03/database-constraints.txt).

## Image applicative et outillage

App et worker utilisent la même image finale, sous l'utilisateur `node` :
`node server.js` et `node .next/worker/worker.mjs`. Le healthcheck appelle Node.
`command -v npm`, `npx`, `corepack` ne trouve rien ; les répertoires globaux npm,
corepack et `/usr/local/lib/node_modules/npm/node_modules/tar` sont absents.
[Inventaire app](examples/phase12-03/app-inventory.json),
[processus](examples/phase12-03/runtime-processes.txt),
[heartbeat RUNNING puis STOPPED](examples/phase12-03/worker-heartbeat.txt).

Taille Docker non compressée, même machine et mêmes bases épinglées :

- App PR 2 : 470990642 octets ; PR 3 : **471006045 octets** ; **+15403 octets**.
- Migrate PR 2 : 3179256091 octets ; PR 3 : 3179398482 octets ; +142391 octets.
- npm/corepack retirés du système visible représentaient respectivement
  11609364 et 1060594 octets. Les whiteouts ne retirent pas les octets de leur
  couche inférieure : **aucun gain de taille d'image revendiqué**.

[Identifiants et tailles](examples/phase12-03/image-sizes.json).
La copie compilée de tar dans Next reste présente ; elle n'est pas le tar global
de npm. La copie compilée cross-spawn conserve son SHA-256 validé, sans modification.

Migrate conserve npm/npx/corepack et ses dépendances globales. Exécutés avec
succès : migrate deploy, db:seed deux fois, db:seed:demo deux fois (50 puis 0
employés créés), auth:invite-admin, auth:reset-mfa (facteur supprimé, sessions
révoquées, notification durable), db:seed:checklists, checklists:scan-overdue,
tasks:run storage-cleanup et crypto:rotate/reprise. Les commandes de production
de la documentation passent désormais par `--entrypoint npm migrate` ; celles
de développement peuvent toujours utiliser npm dans l'étape development.
Migrate reçoit le réseau/paramétrage S3 pour les tâches de nettoyage.

## Nouvel audit des images

Docker Scout exigeait une connexion ; utilisation de **Trivy 0.76.2**, version
stable du 5 novembre 2026, image officielle épinglée par digest dans les preuves.
Scan des images finales exportées, vulnérabilités seulement, le 9 décembre.
Les nombres ci-dessous sont des **occurrences paquet/avis**, pas des preuves
d'exploitation ni nécessairement des vulnérabilités distinctes :

- App/worker : **6 critiques, 38 élevées, 149 moyennes, 108 faibles, 21 inconnues**,
  toutes attribuées à Debian ; 6 avis critiques distincts et 23 élevés distincts.
  Aucun paquet Node signalé par ce scan ne signifie pas que tous les bundles
  compilés ont été identifiés.
- Migrate : **172 critiques, 2472 élevées, 7892 moyennes, 3007 faibles, 233 inconnues**.
  36 avis critiques distincts. La partie Node compte 1 critique, 52 élevées,
  18 moyennes et 2 faibles ; le reste vient de Debian et de l'outillage de la base.
- `npm audit` du verrou Harnois reste à **5 entrées : 4 élevées, 1 faible**,
  sans critique. Il n'a pas le même périmètre que Trivy : npm global et Debian
  ne figurent pas dans ce verrou.

Les critiques app portent sur libgnutls30 (CVE-2026-33845, CVE-2026-42010),
perl-base (CVE-2026-13221, CVE-2026-42496, CVE-2026-8376) et zlib1g
(CVE-2023-45853). Les bases Node/Debian sont identiques à la PR 2 ; aucune mise à
jour OS n'était incluse dans cette PR. Debian publie notamment un correctif
GnuTLS en `3.7.9-2+deb12u7`, contre u5 dans l'image
([avis Debian](https://security-tracker.debian.org/tracker/CVE-2026-33845)).
La classification du scanner doit être triée selon les binaires réellement
utilisés ; aucune exemption d'exploitabilité n'est revendiquée ici.

Dans migrate, le **tar global 7.5.4 de npm** est signalé critique pour
CVE-2026-59873 (correctif indiqué : 7.5.19). Il est absent du système de fichiers
app/worker. Le tar du projet, le tar compilé Next et les alertes Effect/minimatch
restent suivis séparément ; aucune résolution transitive forcée n'est ajoutée.
**L'audit global n'est donc pas vert.** Une mise à jour validée des images de base
et de npm dans migrate, puis un nouvel audit, restent nécessaires avant de
conclure à la préparation de production.

Preuves : [app](examples/phase12-03/app-audit.json),
[migrate](examples/phase12-03/migrate-audit.json),
[npm](examples/phase12-03/npm-audit.json).
Les listes intégrales d'occurrences normalisées sont conservées en JSON gzip,
avec empreinte SHA-256 dans les résumés ; aucune occurrence n'est tronquée.
Les copies intégrées non versionnées restent une limite du scan automatique.

## Validation, écarts et limites

Lint, contrôle TypeScript séparé et build local/standalone sont vérifiés.
Suite finale : **1054 tests Vitest** (995 existants + 59 cas supplémentaires),
sur PostgreSQL jetable, avec les quatre variables applicatives de CI seulement.
Les images sont construites sans secret externe ; les essais navigateur utilisent
une configuration fictive séparée, avec SeaweedFS et Mailpit locaux.

Écarts techniques justifiés : deux empreintes CSS fixes pour Sonner (feuille vide
puis contenu exact), `get-nonce@1.0.1` déclaré directement alors qu'il était déjà
transitif, mode Zod `jitless` pour éviter sa sonde Function() bloquée par CSP.
Ces changements ne permettent aucun script inline arbitraire ni unsafe-eval en
production. En développement seulement, le rechargement Next conserve ses
permissions nécessaires. Aucun autre paquet du verrou n'est monté.

Les tâches d'exploitation, PWA, effacement des données et sauvegardes des PR
suivantes ne sont pas commencées. Le modèle Nginx modifié reste à adapter et
installer par l'exploitant. Les commandes d'administration doivent utiliser
l'image migrate ; aucun script serveur hors Git n'a été consulté/modifié.

Non vérifié réellement : YubiKey physique pour cette PR, caméra physique,
Android/iPhone et WebAuthn hybride par QR, Safari/Firefox, certificat public du
staging, OAuth Google/Microsoft et Brevo réels, rotation sur les données de
production ou restauration d'une sauvegarde chiffrée ancienne. Les équivalents
virtuels et PostgreSQL/SeaweedFS locaux sont distingués ci-dessus.

## Annexe — en-têtes HTTPS complets observés

Les noms sont normalisés en minuscules par Playwright ; les valeurs sont celles
reçues, nonce compris. Aucun Set-Cookie n'était émis par ces quatre lectures.

### Page /dashboard

```http
HTTP/1.1 200
connection: keep-alive
content-encoding: gzip
content-security-policy: default-src 'self'; script-src 'self' 'nonce-lko9vsyHXRSVoOaBbICFM84AtVESggXB' 'strict-dynamic'; style-src 'self' 'nonce-lko9vsyHXRSVoOaBbICFM84AtVESggXB' 'sha256-StEaX+se6YS7pqjzrzMIA0KaX9zF/8zAhvQXZAe5epY=' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='; style-src-attr 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests
content-type: text/html; charset=utf-8
date: Wed, 09 Dec 2026 16:48:53 GMT
link: </_next/static/chunks/1_n725ife7fcm.css>; rel=preload; as="style"; nonce="lko9vsyHXRSVoOaBbICFM84AtVESggXB"
permissions-policy: camera=(), microphone=(), geolocation=()
referrer-policy: no-referrer
server: nginx/1.30.0
strict-transport-security: max-age=31536000
transfer-encoding: chunked
vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch, Accept-Encoding
x-content-type-options: nosniff
x-frame-options: DENY
cache-control: private, no-store
```

### API GET /api/assignments

```http
HTTP/1.1 200
server: nginx/1.30.0
date: Wed, 09 Dec 2026 16:48:53 GMT
content-type: application/json
transfer-encoding: chunked
connection: keep-alive
cache-control: private, no-store
vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch, Accept-Encoding
content-encoding: gzip
referrer-policy: no-referrer
content-security-policy: default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox
permissions-policy: camera=(), microphone=(), geolocation=()
strict-transport-security: max-age=31536000
x-content-type-options: nosniff
x-frame-options: DENY
```

### Téléchargement PDF

```http
HTTP/1.1 200
server: nginx/1.30.0
date: Wed, 09 Dec 2026 16:48:53 GMT
content-type: application/pdf
transfer-encoding: chunked
connection: keep-alive
cache-control: private, no-store
vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch
content-disposition: attachment; filename="facture-fictive.pdf"; filename*=UTF-8''facture-fictive.pdf
referrer-policy: no-referrer
content-security-policy: default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox
permissions-policy: camera=(), microphone=(), geolocation=()
strict-transport-security: max-age=31536000
x-content-type-options: nosniff
x-frame-options: DENY
```

### Photo JPEG

```http
HTTP/1.1 200
server: nginx/1.30.0
date: Wed, 09 Dec 2026 16:48:54 GMT
content-type: image/jpeg
transfer-encoding: chunked
connection: keep-alive
cache-control: private, no-store
vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch
content-disposition: inline; filename="photo-fictive.jpg"; filename*=UTF-8''photo-fictive.jpg
referrer-policy: no-referrer
content-security-policy: default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox
permissions-policy: camera=(), microphone=(), geolocation=()
strict-transport-security: max-age=31536000
x-content-type-options: nosniff
x-frame-options: DENY
```
