# Validation de la phase 07

Validation locale du 2 décembre 2026, données fictives, PostgreSQL 17 réel.
La CI n'exécute pas de Docker et simule uniquement le transport de stockage.
Les parcours navigateur locaux utilisent l'image standalone et le vrai SeaweedFS 4.48.

## Dix critères et compléments

1. EXE renommé, SVG et HTML déguisés : refusés. Vitest avec stockage simulé et
   Playwright avec vrai SeaweedFS (aucun objet écrit).
2. 10 000 001 octets : refusés. En-tête mensonger vérifié dans le service par un
   Request à flux réel et stockage simulé ; dépassement HTTP réel vérifié en e2e.
3. JPEG GPS : EXIF/GPS supprimés, orientation et empreinte vérifiées en intégration
   simulée ; photo réaliste envoyée et relue depuis SeaweedFS, preuve ExifTool ci-dessous.
4. TECHNICIAN : facture et pièce jointe refusées, y compris GET/HEAD et export connus.
   Intégration simulée et navigateur réel.
5. EMPLOYEE : seules photos du matériel actuellement assigné ; refus sur autrui
   et après retour. Intégration simulée et navigateur réel.
6. En-têtes : helper testé sans stockage ; réponses HTTP PDF/image GET et HEAD
   vérifiées depuis l'image de production avec vrai SeaweedFS.
7. HT + TVA différent du TTC, doublon fournisseur/numéro : refusés par service,
   messages français. PostgreSQL réel, stockage simulé non sollicité.
8. Sommes SQL sur toute la sélection, indépendantes de la pagination et du nombre
   de rattachements : intégration PostgreSQL. Liste et totaux affichés en e2e réel.
9. Suppression : référence et audit commités avant DELETE ; panne persistée en file
   de reprise. Ordre et panne testés avec stockage simulé ; nettoyage HTTP/S3 réel
   exécuté après chaque scénario navigateur.
10. Isolement : fichiers Compose vérifiés en test unitaire ; inspection Docker réelle
    `internal=true`, `PortBindings={}`. GET/OPTIONS avec Origin externe et null sur
    objet : 403 sans Access-Control-*. Création/écriture d'un autre bucket : 403.
    ListBuckets ne retourne que le bucket autorisé ; GetBucketCors : NoSuchCORSConfiguration.

Compléments : quatre rôles, cinq taux TVA, arrondis, EUR seul, concurrence des
doublons et quotas 5/10, états/date de paiement/édition verrouillée, conflit de
version, liens bidirectionnels et audit d'export ; changement de rôle pendant PUT,
échec de remplacement du logo, nettoyage en panne ; parent zéro/deux refusé par
CHECK ; HEIC, animation, troncature, >40 MP, PNG sans perte, deux traitements et
file bornée, origine externe refusée, accept iPhone explicite.

Les nouveaux fichiers Vitest contiennent 47 cas (25 intégration, 22 unitaires).
Un cas supplémentaire couvre la compatibilité CSV du prix HT. La suite complète
réussit : **776 tests Vitest**, **64 parcours Playwright** (3,8 minutes), puis
**un benchmark de production**, soit **841 tests exécutés avec succès**.
Lint, typecheck et build réussissent avec les quatre variables applicatives de CI :
[résultats locaux](examples/phase07/local-checks.json). Le benchmark possède deux
emplacements ignorés dans la suite courante et s'exécute séparément sur desktop.
Playwright ajoute dix parcours courants (cinq à chaque largeur), plus un benchmark
de production explicite. Ce benchmark est ignoré lors des suites courantes.

## Migration

Migration `20261202102317_invoice_files_storage`, générée avec Prisma puis complétée
uniquement par la CHECK autorisée :

```sql
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_exactly_one_parent_check"
CHECK (num_nonnulls("invoiceId", "ticketId", "equipmentId", "softwareId") = 1);
```

Second `prisma migrate dev` immédiatement après application :
`Already in sync, no schema change or pending migration was found.`
Aucune migration supplémentaire, CHECK conservée. Le test d'insertion directe
utilise la base réelle sans passer par le service et vérifie les refus zéro/deux parents.

## Photo, EXIF et qualité

[Photo source avec GPS fictif](../tests/fixtures/files/laptop-gps.jpg), CC0,
3165 × 2334 pixels, **2 046 050 octets**. Après envoi HTTP à l'image de production,
stockage SeaweedFS et téléchargement : [photo nettoyée](examples/phase07/photo-clean.jpg),
mêmes dimensions, **1 518 222 octets** (−25,8 %), JPEG qualité 90.
Comparaison visuelle des deux fichiers : pas de dégradation notable observée,
notamment sur les détails de l'écran et les contours ; ce n'est pas une identité
de pixels (JPEG est avec perte).

Commande ExifTool exécutée dans un conteneur éphémère, sans installation serveur :

```sh
exiftool -json -FileSize# -ImageWidth -ImageHeight -Orientation -EXIF:all -GPS:all laptop-gps.jpg photo-clean.jpg
```

[Sortie complète](examples/phase07/exif-before-after.json) : avant, GPSLatitude
48°51′24″ N et GPSLongitude 2°21′8″ E (coordonnées ajoutées pour ce test) ; après,
aucun tag EXIF/GPS. Les tests vérifient également la rotation d'une orientation 6.

## Mémoire

[Mesure brute](examples/phase07/memory.json), image de production redémarrée,
deux requêtes lancées avec Promise.all vers la même fiche, JPEG 8000 × 5000,
**7 053 354 octets chacune**. Deux réponses 201, sorties **5 196 237 octets chacune**,
**811 ms** pour la paire sur cette machine. Le digest de l'image est conservé
dans la mesure brute.

- Pic cgroup `memory.peak` : **790 585 344 octets = 754,0 Mio**.
- RSS maximal du processus Node (`VmHWM`) : **819 396 Kio = 800,2 Mio**.
- Mémoire courante du conteneur : 200 097 792 avant, 322 093 056 octets après.
- tmpfs : capacité 100 663 296 octets, occupation zéro avant et après.

Les deux compteurs ont des méthodes de comptabilisation différentes. Le pic
cgroup comprend tout le conteneur, dont la brève commande de mesure sh/cat ;
VmHWM concerne le processus Node. Cette mesure n'est pas une garantie de maximum
pour tout contenu ou toute charge. Le tmpfs borne seulement les fichiers temporaires.

Reproduction : démarrer la pile e2e, redémarrer son app puis définir
`HARNOIS_E2E_EXTERNAL=true` et `HARNOIS_STORAGE_BENCHMARK=true`, et exécuter
`npx playwright test tests/e2e/invoices.spec.ts --project=desktop --grep "production memory"`.

## HTTP et captures

En-têtes HTTP complets, issus des téléchargements réels :
[PDF](examples/phase07/pdf-headers.txt), [JPEG](examples/phase07/image-headers.txt).
Next.js transmet le corps en chunked ; aucun en-tête Content-Length n'est promis.
Les deux réponses contiennent MIME validé, nosniff, sandbox, private/no-store et
une disposition sûre (attachment PDF, inline JPEG).

- Liste et totaux : [375 px](screenshots/phase07/invoice-list-mobile.png), [1280 px](screenshots/phase07/invoice-list-desktop.png).
- Facture et fichiers : [375 px](screenshots/phase07/invoice-detail-mobile.png), [1280 px](screenshots/phase07/invoice-detail-desktop.png).
- Formulaire TVA : [375 px](screenshots/phase07/invoice-form-mobile.png), [1280 px](screenshots/phase07/invoice-form-desktop.png).
- Équipement et photos : [375 px](screenshots/phase07/equipment-photos-mobile.png), [1280 px](screenshots/phase07/equipment-photos-desktop.png).
- Catalogue et logos : [375 px](screenshots/phase07/software-logos-mobile.png), [1280 px](screenshots/phase07/software-logos-desktop.png).
- Mon matériel : [375 px](screenshots/phase07/my-equipment-mobile.png), [1280 px](screenshots/phase07/my-equipment-desktop.png).

## Dépendances et déploiement

Versions directes approuvées : AWS SDK 3.1165.0 (9 novembre), file-type 22.3.0
(29 octobre), sharp 0.35.5 (27 septembre, déjà présent transitivement).
[Dates des 39 entrées nouvelles/modifiées](examples/phase07/dependency-check.json) :
toutes stables, antérieures à la date limite `.npmrc` du 10 novembre 2026.
Aucune exception de préversion supplémentaire. Les alertes d'outillage antérieures
restent suivies dans PROGRESS.md.

Le chargement dynamique de file-type exige son externalisation et la conservation
de strtok3 dans le standalone ; l'essai réel a détecté puis validé ce correctif.
Nginx 1.30.0 : configuration générée validée par `nginx -t` dans un conteneur local.
[Sortie Nginx](examples/phase07/nginx-check.txt) et
[contrôles réseau, bucket et CORS](examples/phase07/storage-isolation.txt).
L'image `migrate` est construite et `prisma migrate deploy` confirme :
`No pending migrations to apply.` Le démarrage de l'application de développement
dans Compose et la seconde initialisation idempotente du bucket sont vérifiés.
Variables staging, tmpfs, initialisation et installation : [FILES.md](FILES.md).

Non vérifié : iPhone/HEIC réel, Android, Safari/Firefox, lecteur d'écran, HTTPS et
Nginx du staging, stockage sous charge durable et restauration de sauvegarde.
La limite OPTIONS globale de SeaweedFS est documentée dans FILES.md. Aucun
changement du serveur, de ses paramètres GitHub ou de `.github/workflows/`.
