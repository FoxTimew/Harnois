# Notifications et tâches planifiées

La transaction métier écrit l'événement et la notification durable. Le worker
réserve la notification après commit, puis appelle le fournisseur hors transaction.
Une requête HTTP ne fait aucun envoi réseau. Les invitations de checklist restent
« Envoi programmé » jusqu'à l'acceptation SMTP ; leur preuve et leur version sont
recontrôlées avant validation automatique de la tâche.

## Événements et contenu

- Ticket créé : équipe IT, sauf auteur ; in-app par défaut, email seulement pour
  HIGH/URGENT. Préférence Toutes / Haute et urgente / Aucun. Une hausse ultérieure
  de priorité ne crée jamais un nouvel email « Ticket créé ».
- Commentaire public et changement de statut : demandeur, sauf auteur, in-app et
  email. Aucun événement de notification pour les commentaires internes.
- Attribution : technicien assigné, sauf auteur, in-app et email.
- Ticket urgent : SMS à l'assigné, sauf auteur, si le fournisseur et son téléphone
  E.164 sont présents. Aucun envoi sans employé lié ou sans téléphone valide.
- Tâche assignée ou en retard : responsable, sauf auteur, in-app et email.
- Facteur ajouté/supprimé, code de secours utilisé, réinitialisation MFA : utilisateur
  concerné, email prioritaire et in-app obligatoires, même auteur de l'action.
- Invitation, vérification d'adresse, récupération : email prioritaire obligatoire.
- Récapitulatif : ADMIN et IT_MANAGER, email et in-app par défaut.

Les charges sont validées par un schéma fermé : événement, date, identifiant opaque,
numéro/type/priorité du ticket, statuts avant/après, type/échéance de checklist ou
compteurs agrégés du récapitulatif. Aucun nom, description, commentaire, clé ou
secret. La lecture reconstruit le texte validé et masque les anciens corps libres.
Les erreurs sont des codes fermés ; aucune réponse brute du fournisseur n'est conservée.
Les gabarits HTML et texte contiennent un lien et les préférences.

Seule exception : l'URL d'authentification est chiffrée AES-256-GCM dans
NotificationSecret, avec le contexte lié à l'identifiant de notification. Seul le
worker la déchiffre, pour l'email. Aucun accès depuis les listes, l'audit ou les logs.
Suppression après acceptation, annulation ou expiration ; les invitations révoquées,
acceptées ou expirées sont annulées avant envoi. Le callback Better Auth enregistre
l'email après la création officielle du jeton, sans modifier son adaptateur : une
panne entre les deux laisse seulement un jeton inutilisé qui expirera.

## Réservation, échecs et arrêt

- Réservation atomique `FOR UPDATE SKIP LOCKED`, propriétaire aléatoire, jeton et
  bail de 120 s. Une réservation finie n'est modifiable qu'avec le même jeton.
- Deux envois simultanés par défaut. Priorité 0 aux messages obligatoires, 50 aux
  autres ; une réservation sur cinq prend d'abord la file ordinaire.
- Trois tentatives par cycle : immédiate, puis une minute après le premier échec
  certain, puis cinq minutes après le deuxième. Épuisement : FAILED.
- Résultat ambigu (réponse perdue après DATA, SMS 5xx/coupure) ou bail abandonné :
  UNCERTAIN, aucun renvoi automatique. Le transport n'effectue pas de retry caché.
- Un ADMIN peut relancer FAILED/UNCERTAIN avec preuve récente, contrôle de version
  et confirmation du risque de doublon. Le compteur recommence pour un nouveau
  cycle audité. Les échecs SMTP_NOT_CONFIGURED peuvent être relancés par lots de 100.
- Sans SMTP : FAILED immédiat, zéro tentative ; bandeau ADMIN. Configurer SMTP sur
  app **et** worker puis recréer les services avant le renvoi.
- SIGTERM arrête les nouvelles réservations, attend les envois et le lot en cours,
  écrit STOPPED puis ferme PostgreSQL. Battement toutes les 30 s, avertissement
  après 5 min sans worker vivant, distinction jamais démarré / en arrêt / arrêté.
  Un arrêt forcé laisse un bail qui devient UNCERTAIN au redémarrage.

Compose utilise directement Node comme enfant de `init` : un intermédiaire npm
ne transmettait pas correctement SIGTERM lors de l'essai réel. `npm run worker`
reste utilisable en terminal. Les deux commandes exécutent le même programme.
Le worker n'a ni profil ni port publié ; même image/utilisateur que l'application,
`restart: unless-stopped`, `init: true`, délai d'arrêt de 60 s. Aucun service externe
n'est nécessaire au build ou aux tests CI.

## Planification en Europe/Paris

- Expiration des abonnements : 00 h 10, lots de 50.
- Clôture des tickets résolus depuis 168 h : chaque heure à :05, lots de 50.
- Retards de checklist : 00 h 20, lots de 50, même déduplication que le scanner manuel.
- Nettoyage S3 : 00 h 30, un objet par lot, réservation verrouillée et contrôle des
  références avant suppression. Une réservation d'envoi non échue est préservée.
- Purge technique : 00 h 40, 200 lignes par table/lot ; sessions, vérifications et
  secrets expirés, compteurs inactifs depuis 24 h.
- Récapitulatif : 08 h, cinq destinataires par lot ; abonnements lus par pages de
  200 et écritures anti-doublon par groupes de 200.
- Purge du journal d'audit : 00 h 50, après 12 mois civils par défaut, lots de 200.
- Purge des notifications : lundi 03 h, 200 lignes par lot. Après 90 jours par
  défaut : in-app lues, messages externes envoyés ou envois annulés. Les non-lus
  sont purgés après 12 mois civils ; FAILED et UNCERTAIN restent conservés.
  Les gels ADMIN suspendent la purge concernée. Les empreintes NotificationDedupe
  survivent à la purge. Détails et variables : [PRIVACY.md](PRIVACY.md).

Un verrou transactionnel global `harnois:scheduler` précède tous les verrous métier.
Le lot, ses effets et son curseur sont commités ensemble. Deux instances peuvent
alterner les lots mais jamais exécuter le même lot simultanément. Les expirations
et clôtures utilisent les fonctions pures de lecture existantes et créent événement
et audit. Les heures répétées ont des clés de créneau UTC distinctes.

Au redémarrage : dernier créneau échu seulement. Exception récapitulatif : seulement
le jour civil courant à Paris ; reprise à 17 h => envoi du jour, lendemain 07 h 30
=> attendre 08 h, lendemain après 08 h => seulement le nouveau jour.
Une alerte de renouvellement est unique par objet/échéance/seuil/destinataire/canal
(le seuil le plus proche si manqué) ; garantie unique par objet/échéance. Les problèmes
persistants sont répétés chaque jour. Rien n'est envoyé si aucun compteur nouveau
n'est retenu. Les échéances « sous N jours » gardent les deux bornes incluses.

## Exploitation et interfaces

`npm run tasks:run -- <nom>` exécute les lots du créneau courant d'une des huit tâches
ci-dessus. En production, utiliser l'image d'outillage (app/worker n'ont pas npm) :

```bash
docker compose -f compose.prod.yml --env-file <ENV_FILE> --profile tools \
  run --rm --entrypoint npm migrate run tasks:run -- daily-digest
```

La commande respecte le verrou et l'anti-doublon ; elle ne force pas un créneau déjà
réussi et ne rattrape pas le récapitulatif d'hier. Les erreurs sont visibles dans
l'administration ; ne jamais supprimer les empreintes pour « débloquer » un envoi.

La cloche interroge toutes les 30 s uniquement quand la page est visible, ainsi
qu'au retour de focus. `/notifications` : lecture personnelle, pagination SQL,
marquage individuel ou global. `/profile/notifications` : préférences personnelles.
`/admin/notifications` : ADMIN uniquement, historique filtré, état, codes d'erreur,
renvoi confirmé, battements et dernière exécution des tâches. Une rétrogradation de
rôle est appliquée avant comptage/pagination et avant envoi différé.

SMS_PROVIDER=none masque le canal dans toutes ces interfaces. Avec Brevo :
BREVO_API_KEY et BREVO_SMS_SENDER requis ; plage silencieuse 20 h–08 h Paris par
défaut, modifiable. Au réveil : recontrôle du rôle, téléphone, préférence, assignation,
priorité URGENT et ticket non résolu/fermé. Aucun SMS devenu obsolète n'est envoyé.

## Empaquetage et dépendances

Le worker est compilé avec esbuild 0.28.2, puis tracé avec @vercel/nft 1.11.1 dans
le standalone. Les entrées ESM et CommonJS sont résolues selon leur type réel. Les
seuls avertissements de trace sont pg-native et cloudflare:sockets, branches
optionnelles inutilisées avec pg sur Node. Aucun esbuild, nft, Prisma CLI, @visx,
gensync ni tar dans l'image applicative vérifiée.

Les 32 entrées ajoutées/modifiées du verrou pour l'outillage sont stables et publiées
avant le 10 novembre 2026. L'audit npm signale néanmoins des avis plus récents, dont
[tar](https://github.com/advisories/GHSA-mhqm-9wj8-w7r4) et
[glob](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) dans l'outillage nft.
Le chemin exécuté trace des fichiers locaux du dépôt ; il n'extrait pas d'archive
non fiable et n'accepte pas de motifs utilisateur. Pas de résolution transitive
forcée ni mise à jour de stack hors phase. Suivre une version stable corrigée de
l'outillage et les avis existants recensés dans PROGRESS.md.
