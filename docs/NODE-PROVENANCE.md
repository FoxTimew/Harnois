# Provenance du binaire Node 24.22.3

## Contrôle ajouté avant le merge de PR #17

Le Dockerfile initial épinglait le digest de l'image Node officielle, mais ne
contrôlait pas explicitement son binaire contre une liste signée de Node.js.
Ce complément applique l'option des **SHA-256 épinglés après vérification GPG** :
GPG est vérifié lors de la revue de version, pas à chaque build Docker.

Le 10 décembre 2026, `SHASUMS256.txt` et sa signature détachée ont été téléchargés
depuis [la publication officielle v24.22.3](https://nodejs.org/dist/v24.22.3/).
GnuPG 2.4.9 retourne **VALIDSIG**, code de sortie 0. Le signataire est
**Antoine du Hamel**, avec l'empreinte primaire :

```text
5BE8A3F6C8A5C01D106C0AD820B1A390B168D356
```

Cette empreinte figure dans la liste des responsables de publication actifs de
[nodejs/release-keys, commit 481637f813e912c4aa3622d7964ab426c97b8e8d](https://github.com/nodejs/release-keys/tree/481637f813e912c4aa3622d7964ab426c97b8e8d).
La vérification utilise son trousseau `gpg-only-active-keys`, dans un dossier
isolé ; aucune clé personnelle n'est importée ou modifiée. Le message GPG
`TRUST_UNDEFINED` concerne l'absence de certification personnelle dans ce
trousseau : la confiance est fondée ici sur l'empreinte publiée par le projet
Node officiel, pas sur le nom ou l'adresse email du signataire.

Preuves conservées, sans normalisation des octets signés :
[liste](examples/phase12-base-images/node-provenance/SHASUMS256.txt),
[signature détachée](examples/phase12-base-images/node-provenance/SHASUMS256.txt.sig),
[clé publique](examples/phase12-base-images/node-provenance/release-key.asc),
[statut GPG](examples/phase12-base-images/node-provenance/gpg-status.txt).
Le SHA-256 de la liste complète est
`06d17307d84ec057dd2783863f12cb228c9273f9424b330532e4e3699f5d47c9`.

## Chaîne de vérification au build

1. L'étape temporaire `node-verifier` sélectionne l'archive selon `TARGETARCH`.
   Toute architecture inconnue est refusée. Les empreintes sont des constantes
   dans Dockerfile, sans argument permettant de les remplacer.
2. L'archive est téléchargée par HTTPS, puis contrôlée par
   `sha256sum --check --strict`. Une différence fait échouer le build **avant
   extraction**. Les sommes suivantes proviennent toutes de la liste signée :

| Architecture Docker | Archive Node                       | SHA-256 épinglé                                                    |
| ------------------- | ---------------------------------- | ------------------------------------------------------------------ |
| amd64               | node-v24.22.3-linux-x64.tar.xz     | `4f2b175a6d53a5c617a80dba2676238a0688cef28c6da4eba35c7d844e66fcfb` |
| arm64               | node-v24.22.3-linux-arm64.tar.xz   | `6e51a2ada00f0011cc266f65d98922b403d7ad88f809ca2aa615a5fe1ce6e86c` |
| ppc64le             | node-v24.22.3-linux-ppc64le.tar.xz | `c4b446699171f64763304a0bc6fb972b0fb4acb1de5358e52b4c52a95883593a` |
| s390x               | node-v24.22.3-linux-s390x.tar.xz   | `b5dbeb563ffb81946478fd765ae92efc21117e410e4e9b7d966bf59b00cee55d` |

3. Seul `bin/node` est extrait. L'étape `base` le monte temporairement en lecture
   seule et fait `cmp` avec `/usr/local/bin/node`, avant toute exécution de Node
   dans cette étape. Build, développement et migrate dépendent de ce contrôle.
   Le montage n'ajoute pas une deuxième copie du binaire à l'image d'outillage.
4. Le runtime copie directement `/verified/node` depuis `node-verifier`.
   Les outils de téléchargement/décompression de cette étape ne sont copiés
   ni dans le runtime ni dans migrate. npm/npx/corepack restent absents des
   couches applicatives.

La liste signée décrit les **archives**, pas les binaires nus. On ne prétend donc
pas qu'un hash de `bin/node` figure directement dans cette liste. Le binaire
Linux x64 extrait indépendamment de l'archive vérifiée a pour SHA-256 :

```text
a7ec1b37e6ff9d187e4198c5b6df9a4eb1c74dd31804fb3bac55cc4ceca1ac01
```

## Refaire la vérification et mettre à jour

Pour une nouvelle version, contrôler d'abord que le signataire est toujours
autorisé par le projet Node et relever son empreinte complète depuis la source
officielle. Ne pas importer aveuglément une clé nommée dans un message d'erreur.
Exemple pour reproduire le contrôle de cette publication depuis la racine du dépôt :

```bash
verification_home=$(mktemp -d)
chmod 700 "$verification_home"
gpg --homedir "$verification_home" --batch --import docs/examples/phase12-base-images/node-provenance/release-key.asc
gpg --homedir "$verification_home" --with-colons --fingerprint 5BE8A3F6C8A5C01D106C0AD820B1A390B168D356
gpg --homedir "$verification_home" --batch --status-fd 1 --verify docs/examples/phase12-base-images/node-provenance/SHASUMS256.txt.sig docs/examples/phase12-base-images/node-provenance/SHASUMS256.txt
```

Exiger le code 0 et `VALIDSIG` avec cette empreinte complète. Une clé inconnue,
révoquée ou une signature invalide interdit de mettre à jour les sommes dans
Dockerfile. Retélécharger les nouveaux fichiers et répéter la vérification à
chaque montée ; conserver sa preuve dans la PR. `.gitattributes` empêche Git de
modifier les fins de ligne du manifeste signé.

La maintenance mensuelle privilégie le **retour à l'image distroless Node
officielle** dès qu'elle embarque une version stable publiée depuis plus de
14 jours ; supprimer alors cet assemblage et sa vérification manuelle suivant
[EXPLOITATION.md](EXPLOITATION.md).

## Vérifications du complément

Les résultats de construction et des tests de refus sont conservés dans
[checks.json](examples/phase12-base-images/node-provenance/checks.json).
Les constructions et l'exécution sont vérifiées en **Linux amd64** ; les trois
autres empreintes sont authentifiées par la même signature mais leurs binaires
ne sont pas exécutés sur cette machine. La version et les octets du Node amd64
restent identiques à ceux des images déjà auditées dans PR #17.
