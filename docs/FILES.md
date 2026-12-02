# Fichiers privés

## Stockage et droits

SeaweedFS 4.48, épinglé par digest, stocke les objets dans le volume `s3-data`.
Il appartient uniquement au réseau Compose `storage`, déclaré `internal: true`,
sans aucun port publié. Le navigateur passe exclusivement par Harnois : aucune
URL présignée, aucun secret S3 envoyé au client. Les services d'initialisation
accèdent temporairement au stockage ; le service de configuration n'a pas de réseau.

Les identifiants applicatifs ont `Read`, `Write` et `List` limités au bucket.
Les identifiants d'initialisation ont `Admin` limité au même bucket, restent
distincts et ne sont jamais injectés dans `app`. Le script crée le bucket de façon
idempotente puis supprime toute configuration CORS. Les options SeaweedFS
`-s3.allowedOrigins=` et `-filer.allowedOrigins=` désactivent aussi le repli global.

- Facture : dix PDF/images, lecture et modification ADMIN/IT_MANAGER.
- Équipement : cinq photos, mêmes droits que l'équipement. EMPLOYEE lit seulement
  les photos du matériel qui lui est actuellement assigné ; après retour, même
  l'URL directe est refusée et l'historique ne reçoit plus ces photos.
- Logiciel : un logo, remplacement ADMIN/IT_MANAGER, lecture équipe IT et employés
  ayant une licence ou un accès lié au logiciel. Les anciennes initiales servent
  de repli quand aucun logo n'existe.
- Tickets : relation réservée ; aucun endpoint de fichier ticket ouvert en phase 07.

## Flux et cohérence

`POST /api/attachments/upload/{invoice|equipment|software}/{id}` reçoit le corps
binaire et un nom encodé dans `X-File-Name`. Validation Zod, contrôle d'origine,
`requireUser`, contrôle du parent, puis lecture en flux vers un répertoire privé.
La limite est comptée sur les octets reçus, indépendamment de Content-Length.

Le type est détecté par signature binaire. PDF, JPEG, PNG et WEBP seulement ; les
photos/logos refusent aussi PDF. Les images sont décodées puis réencodées par
sharp : qualité 90 JPEG/WEBP, PNG sans perte, orientation appliquée, aucune
métadonnée conservée, aucun redimensionnement. Images animées, tronquées ou de
plus de 40 millions de pixels refusées. Le SHA-256 porte sur les octets stockés.
La reconnaissance binaire n'est pas un antivirus : les PDF restent téléchargés,
sans prévisualisation HTML ni exécution dans l'application.

Une réservation `StorageCleanup` est commitée avant PUT S3, avec bail d'une heure.
Après PUT, une transaction verrouille le parent et recontrôle droits et quotas,
crée l'Attachment et son audit, puis retire la réservation. Un échec nettoie
l'objet ; une panne laisse la réservation durable pour la phase 11. Le futur
nettoyeur devra verrouiller la réservation, vérifier son échéance et l'absence
d'Attachment avant suppression. Un bail expiré interdit la finalisation.

Le logo précédent reste en place pendant l'envoi. La transaction remplace sa
référence seulement après succès du nouveau PUT. Son objet est supprimé après
commit, comme pour `DELETE /api/attachments/{id}`. Les audits sont conservés.
Un échec de DELETE augmente le compteur de reprise sans annuler l'action métier.

`GET` et `HEAD /api/attachments/{id}` recontrôlent session, MFA et parent à chaque
requête. MIME validé, nom assaini, `nosniff`, CSP `sandbox`, `private, no-store`
et `no-referrer`. Images inline, PDF en téléchargement. Aucun nom de fichier,
empreinte, contenu ou clé S3 n'est écrit dans l'audit.

La migration impose exactement un parent par CHECK SQL, en plus du service.
Les relations parent sont en Restrict. La suppression physique d'un logiciel
inutilisé exige d'abord le retrait explicite de son logo.

## Limites de ressources et iPhone

10 Mo = 10 000 000 octets ; 512 Ko = 512 000 octets pour un logo. La limite vaut
pour l'entrée et le résultat réencodé. Deux envois au maximum sont traités à la
fois par processus, deux attendent ; les suivants reçoivent HTTP 503 et un message
« Réessayez ». Le créneau couvre lecture, réencodage, PUT et finalisation.
sharp utilise un thread interne par image, sans cache ; traitement borné à
20 secondes. Un signal à 120 secondes annule l'attente, la lecture et le PUT ;
la transaction finale est bornée à 20 secondes. Le nettoyage après commit reste
une tentative S3 séparée (délai client 60 secondes, deux tentatives maximum).

Le tmpfs est de 96 Mio, mode 0700, noexec/nosuid : deux entrées et deux sorties
de 10 Mo représentent au plus 40 Mo, avec une marge pour le nettoyage et les
allocations du système de fichiers. Les pixels décodés résident dans la mémoire
native, pas dans ce tmpfs. Le test de deux images de 40 MP mesure 754,0 Mio au pic
du conteneur et 800,2 Mio de RSS maximal du processus ; conserver une marge mémoire
au-delà de cette mesure, qui ne constitue pas un plafond garanti.

Les champs photo/logo déclarent `accept="image/jpeg,image/png,image/webp"` pour
favoriser la conversion par Safari iOS. Un HEIC reçu est refusé avec une consigne
d'export JPEG/PNG/WEBP. Vérification physique à faire sur iPhone : choisir une photo
HEIC avec localisation, vérifier la conversion, l'orientation et l'affichage,
puis vérifier le message de refus en envoyant un HEIC depuis Fichiers. Ce parcours
n'a pas été validé sur un appareil réel pendant cette phase.

## Déploiement staging

Dans `staging.env`, compléter les variables existantes et ajouter les deux clés
bootstrap avec des valeurs différentes (générer accès par `openssl rand -hex 16`
et secret par `openssl rand -hex 32`, séparément pour chaque identité) :

```dotenv
S3_ENDPOINT=http://seaweedfs:8333
S3_REGION=us-east-1
S3_BUCKET=harnois-staging
S3_ACCESS_KEY=<identifiant applicatif>
S3_SECRET_KEY=<secret applicatif>
S3_FORCE_PATH_STYLE=true
S3_BOOTSTRAP_ACCESS_KEY=<identifiant initialisation distinct>
S3_BOOTSTRAP_SECRET_KEY=<secret initialisation distinct>
```

`UPLOAD_TMP_DIR` est fixé par Compose ; rien à ajouter sur le serveur pour cette
variable. Aucune nouvelle variable requise dans le job CI. Le propriétaire a
confirmé l'absence de pièces jointes existantes avant la migration.
Garder un nom de bucket stable ; sa modification ne déplace pas les objets.

Déployer les migrations puis démarrer l'application avec le fichier Compose de
production habituel. `s3-config` et `s3-bucket` doivent sortir avec le code 0.
Après rotation des clés, recréer ces services, SeaweedFS et l'application pour
recharger la configuration. Sauvegarder ensemble PostgreSQL et `s3-data` en
phase 12 ; ne jamais utiliser `down -v` sur les données du staging.

Installer le modèle Nginx actualisé via `scripts/render-nginx.mjs`, en conservant
les chemins de certificat, le domaine et l'upstream du serveur. Deux locations
ajoutées : logos à 512000 octets, facture/équipement à 10000000 octets. Elles
désactivent `proxy_request_buffering`, `proxy_buffering` et les fichiers de corps,
utilisent HTTP/1.1 en amont et des délais bornés. Les autres limites restent inchangées.
Puis `sudo nginx -t` et recharge gracieuse. Aucun nouveau module Nginx, paquet
système, port S3 ou collecteur à installer. Le conteneur contient sharp/libvips.

## Tests et limite SeaweedFS observée

Vitest utilise PostgreSQL réel et un stockage mémoire injecté ; les pannes et
courses sont ainsi reproductibles sans service externe en CI. Playwright local
utilise le vrai SeaweedFS et l'image standalone. Voir [PHASE07-VALIDATION.md](PHASE07-VALIDATION.md).

Les requêtes GET/OPTIONS avec Origin externe ou `null` sur les chemins objets
sont refusées sans en-tête CORS. SeaweedFS 4.48 présente toutefois un défaut sur
OPTIONS `/` ou `/bucket` sans barre finale : sa branche globale de refus ferme la
connexion au lieu de renvoyer proprement 403. Aucun droit CORS n'est accordé.
Ce chemin n'est utilisé ni par Harnois ni par l'initialisation ; le service reste
inaccessible au navigateur. Suivre une correction amont lors d'une mise à jour.
