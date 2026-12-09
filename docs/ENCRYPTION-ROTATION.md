# Rotation des clés de chiffrement

La rotation concerne **TotpFactor.secretEncrypted**, **License.licenseKey** et
**NotificationSecret.ciphertext**. Les clés WebAuthn publiques, empreintes de codes
et mots de passe hachés ne sont pas des chiffrés à migrer. BETTER_AUTH_SECRET est
un secret distinct : cette commande ne le modifie pas.

## Configuration et format

- `ENCRYPTION_KEY` : 32 octets en 64 caractères hexadécimaux, clé d'écriture.
- `ENCRYPTION_KEY_ID` : identifiant non secret unique pour cette clé, défaut `primary`.
- `ENCRYPTION_DECRYPTION_KEYS` : JSON `identifiant → clé hexadécimale`, défaut `{}`,
  huit anciennes clés au maximum. L'identifiant actif ne doit pas être répété.

Générer une clé avec `openssl rand -hex 32`, directement dans un terminal privé,
jamais dans un journal de déploiement. Ne pas réutiliser un identifiant pour une
nouvelle valeur. Fournir ces variables à app, worker et migrate via le même
`--env-file`, avec des permissions limitées au propriétaire de l'installation.

Les nouvelles écritures utilisent `v2:<keyId>:<iv>:<tag>:<ciphertext>`, AES-256-GCM,
IV aléatoire de 12 octets, tag de 16 octets, encodage base64url canonique. L'AAD est
`harnois:v2:<keyId>:<contexte>` ; le contexte lie le secret à son usage et son
propriétaire. Un keyId inconnu est refusé sans essayer une autre clé. Un chiffré
altéré est refusé. Les erreurs ne contiennent ni chiffré ni valeur déchiffrée.

Le lecteur v1 reste transitoirement disponible. Comme v1 n'a pas d'identifiant,
il essaie la clé active puis au plus huit anciennes clés ; son AAD historique est
conservé. Il n'existe plus d'écrivain v1 dans l'application.

## Procédure en huit étapes

1. Vérifier une sauvegarde restaurable et mettre les clés actuelles à l'abri,
   séparément du serveur et des sauvegardes. Une sauvegarde chiffrée sans sa clé
   applicative ne permet pas de retrouver TOTP, licences ou liens d'envoi.
2. Déployer cette version du lecteur sur **tous** les processus et outils, avec
   l'ancienne clé active. Ajouter la nouvelle clé au dictionnaire de lecture sous
   un nouvel identifiant, sans encore changer la clé d'écriture.
3. Basculer la nouvelle valeur dans ENCRYPTION_KEY et son identifiant dans
   ENCRYPTION_KEY_ID ; placer l'ancienne valeur dans ENCRYPTION_DECRYPTION_KEYS.
   Recréer app et worker, et fermer les anciennes consoles d'outillage. Un ancien
   processus ne doit plus écrire avec l'ancienne clé. Le déploiement et ces
   commandes sont à effectuer par l'exploitant ; aucun serveur n'est modifié par
   cette livraison.
4. Lancer la commande ci-dessous. Elle crée un journal EncryptionRotation et
   affiche son identifiant non secret. La migration SQL doit avoir été déployée.
5. Chaque lot modifie les chiffrés par comparaison conditionnelle, puis le curseur
   et les compteurs dans **la même transaction**. Un changement concurrent n'est
   jamais écrasé. Les dates métier (dont License.updatedAt) restent inchangées.
   L'audit contient seulement l'identifiant de rotation, la clé cible, les
   catégories et compteurs.
6. Après interruption, reprendre avec `--resume <identifiant>`. SIGINT/SIGTERM
   laisse finir le lot courant ; un arrêt brutal annule sa transaction. Le verrou
   PostgreSQL transactionnel est libéré à la fermeture de connexion. Une ligne
   déjà migrée est vérifiée mais pas réécrite ni recomptée. Une notification
   PROCESSING suspend le lot : laisser terminer l'envoi ou résoudre son état
   incertain par le parcours ADMIN avant de reprendre. La rotation ne provoque
   aucun renvoi et ne change aucun état de livraison.
7. Attendre **COMPLETE**. Un second passage déchiffre chaque ligne, y compris les
   lignes déjà en v2 ; toute ancienne écriture découverte derrière un curseur
   relance un passage de migration. Contrôler les trois catégories et réaliser
   une nouvelle sauvegarde. Ce contrôle n'empêche pas un ancien processus encore
   vivant de réécrire ensuite : la bascule de tous les écrivains à l'étape 3 est
   indispensable.
8. Retirer l'ancienne clé du runtime et recréer app/worker. La conserver hors ligne
   tant qu'une sauvegarde restaurable en dépend. Lors d'une restauration ancienne,
   réintroduire les clés nécessaires avant de démarrer et refaire la rotation.

```bash
docker compose -f compose.prod.yml --env-file <ENV_FILE> --profile tools \
  run --rm --entrypoint npm migrate run crypto:rotate -- --batch-size 100

# Reprise : identifiant du journal, jamais une clé
docker compose -f compose.prod.yml --env-file <ENV_FILE> --profile tools \
  run --rm --entrypoint npm migrate run crypto:rotate -- --resume <ROTATION_ID>
```

Les lots acceptent 1 à 500 lignes. `--max-batches 1` permet de vérifier une pause
contrôlée ; il ne signifie pas que la rotation est terminée. Une seule rotation
non terminée peut exister. Une autre clé cible ou une valeur changée sous le même
identifiant est refusée par comparaison de l'empreinte SHA-256 de la clé cible.

Le journal reprend après une erreur de configuration ou un chiffré invalide,
une fois la cause résolue ; aucun fichier ou secret n'est supprimé pour contourner
le refus. Ne jamais modifier les données directement pour faire passer un lot.
L'opérateur conserve les clés de lecture jusqu'au contrôle final.

## Transactions et accès

Cette commande est réservée à l'opérateur disposant de l'env-file et de la base,
sans endpoint HTTP. Son verrou applicatif dédié est acquis en premier. Les lots
ne remontent jamais d'une ligne dépendante à un verrou métier. Pour un secret de
notification, la ligne Notification est verrouillée avant NotificationSecret,
comme lors de la finalisation par le worker. Aucun réseau n'est effectué dans ces
transactions. Les autres catégories sont traitées dans des transactions séparées.
