# Provenance du binaire restic

Version retenue : **0.20.0**, publication GitHub du **19 novembre 2026 à
12:11:52 UTC**, vérifiée le 10 décembre 2026. Elle respecte le délai de 14 jours.
Le téléchargement se fait depuis la [publication officielle](https://github.com/restic/restic/releases/tag/v0.20.0).

`ops/install-restic.sh` compare l'archive téléchargée à un SHA-256 épinglé, puis
seulement la décompresse et exécute le binaire. Les deux empreintes proviennent
du fichier **SHA256SUMS signé** :

- Linux amd64 : `0ccd9fa7885074a24603b051e01bf9bd8b5e45d6a1791e9d9887e9e9372107f7`.
- Linux arm64 : `1188daded239bccb5952a01d2ad33e77a0d3dc34f9d9fc1e7fdda618d44938ef`.

La signature détachée a été vérifiée dans un trousseau GPG isolé avec la clé de
publication d'Alexander Neumann, obtenue depuis
[restic.net](https://restic.net/gpg-key-alex.asc), selon la
[documentation d'installation](https://restic.readthedocs.io/en/stable/020_installation.html).
Empreinte complète : **CF8F18F2844575973F79D4E191A6868BD3F7A907**.
GPG a rendu `VALIDSIG` pour cette empreinte, signature datée du 19 novembre 2026
à 12:30:21 UTC, code de sortie 0. Le téléchargement amd64 a ensuite été comparé
à la somme signée et exécuté : `restic 0.20.0`.

Les trois fichiers amont sont conservés sans transformation dans
[examples/phase12-04/restic-provenance](examples/phase12-04/restic-provenance).
L'avertissement GPG « unknown trust » signifie que le trousseau local ne contient
pas de certification personnelle de cette clé ; l'identité est contrôlée par
l'empreinte publiée sur le site officiel, pas par un serveur de clés arbitraire.

Pour une actualisation, vérifier à nouveau date et identité avant de modifier les
empreintes. Exemple dans un répertoire temporaire privé :

```bash
install -d -m 0700 /tmp/harnois-restic-verification
cd /tmp/harnois-restic-verification
curl --fail --location --proto '=https' -O https://github.com/restic/restic/releases/download/v0.20.0/SHA256SUMS
curl --fail --location --proto '=https' -O https://github.com/restic/restic/releases/download/v0.20.0/SHA256SUMS.asc
curl --fail --location --proto '=https' -o release-key.asc https://restic.net/gpg-key-alex.asc
install -d -m 0700 gnupg
gpg --homedir ./gnupg --import release-key.asc
gpg --homedir ./gnupg --fingerprint CF8F18F2844575973F79D4E191A6868BD3F7A907
gpg --homedir ./gnupg --status-fd 1 --verify SHA256SUMS.asc SHA256SUMS
curl --fail --location --proto '=https' -O https://github.com/restic/restic/releases/download/v0.20.0/restic_0.20.0_linux_amd64.bz2
grep ' restic_0.20.0_linux_amd64.bz2$' SHA256SUMS | sha256sum --check --strict
```

Arm64 : somme vérifiée dans le manifeste signé, mais binaire non exécuté sur la
machine amd64 de cet essai. Les scripts ne prétendent pas tester cette architecture.
