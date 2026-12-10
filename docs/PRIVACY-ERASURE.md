# Effacer les données identifiantes

Cette opération ne garantit pas une anonymisation : les identifiants, dates,
rattachements et faits conservés permettent encore des recoupements. Ils restent
des données personnelles, dans une archive réservée à ADMIN, à réexaminer chaque
année. La politique de conservation et l'export restent dans [PRIVACY.md](PRIVACY.md).

## Parcours ADMIN

1. Le worker propose chaque jour à 01:00 Paris les dossiers LEFT assez anciens
   (24 mois civils par défaut). Sa notification contient seulement un nombre ;
   l'âge est un présélectionnement, pas une autorisation d'effacer.
2. Ouvrir le dossier depuis `/admin/privacy`, puis vérifier son identité dans le
   parcours de confidentialité. Une preuve récente est exigée pour l'aperçu.
3. Examiner les blocages : âge, matériel/licences/accès actifs, tickets/checklists
   ouverts, collaborateurs à réaffecter, traitements encore attribués, conservation
   justifiée et envois en cours/échoués/incertains. Régler ces situations d'abord.
4. Relire le périmètre et tous les textes/fichiers. L'aperçu comprend aussi les
   commentaires rédigés ailleurs et les tâches validées dans d'autres dossiers.
   Les comptes partagés ou passés à une autre personne nécessitent un nettoyage
   manuel : ils ne sont pas effacés automatiquement.
5. Rechercher manuellement les autres mentions dans les référentiels, factures,
   dossiers de tiers et photos. Aucun rapprochement automatique ne peut garantir
   de retrouver toutes les mentions d'une personne, notamment d'anciennes adresses.
6. Attester ces deux revues et saisir EFFACER. La preuve d'aperçu expire après
   30 minutes, est liée à l'ADMIN et à sa session, et devient invalide si les
   données changent. La preuve d'identité récente est recontrôlée. Aucun forçage.
7. La confirmation fige le dossier, désactive son compte, révoque ses sessions et
   invitations, annule ses envois en attente. Le worker écrit d'abord le registre
   dans ses deux emplacements, puis efface par lots de 100. Un arrêt reprend au
   prochain lot ; les erreurs sont retentées après 60 secondes sans bloquer les
   autres notifications. Le suivi indique l'attente de registre ou de stockage.
8. L'état COMPLETE n'est enregistré qu'après suppression S3 et vérification de
   l'absence des objets. Consulter ensuite l'archive explicite de confidentialité.
   Aucune réactivation, nouvelle attribution ou retour à un état normal n'existe.

## Périmètre irréversible

- Employee/User : coordonnées, fonction, nom, image et recherche remplacés par
  des valeurs neutres. Les emails deviennent des identifiants `@example.invalid`.
  Les faits, dates, rôle et rattachements restent archivés ; le manager est retiré.
- Account, Session, facteurs, codes de secours, vérifications et compteurs
  attribuables : suppression technique. Invitations : email/empreinte neutralisés
  et révocation, dates et historique conservés.
- Mouvements de matériel : notes retirées, dates et états conservés. Licences :
  clés supprimées ; accès : rôle libre supprimé. Comptes individuels qui n'ont
  jamais été attribués à un tiers : identifiant, notes, URL, coffre et recherche
  effacés, état DELETED. Les comptes partagés restent soumis à la revue manuelle.
- Tickets propres : titres, descriptions, recherche, commentaires et notes internes
  effacés. Les commentaires rédigés par la personne ailleurs sont également
  effacés. Les événements gardent seulement leurs valeurs structurées autorisées.
- Checklists propres : textes libres effacés ; tâches et événements structurés
  conservés. Les tâches validées et événements écrits ailleurs sont aussi nettoyés ;
  leurs textes sont dans le périmètre de revue. Les preuves JSON libres sont retirées.
- Notifications liées : destinataires, contenu, payload, erreurs, baux et secrets
  supprimés ; réglages/préférences supprimés. Les faits de livraison restent.
- Fichiers des tickets/commentaires, des équipements historiquement attribués et
  tous ceux déposés par l'utilisateur : suppression après commit, même si le
  fichier est aujourd'hui rattaché à un dossier de tiers. L'ADMIN doit vérifier
  la nécessité de conservation avant de confirmer ce périmètre strict.
- Audit attribuable : acteur, identifiant cible, IP et changements libres retirés.
  Les actions et dates restent ; les décisions de conservation perdent leur motif.
  L'audit d'effacement ne contient que l'opération et des compteurs.
- Les organisations, fournisseurs, factures, montants et historiques structurés
  ne sont pas supprimés. Leurs éventuelles mentions libres relèvent de la revue
  ADMIN préalable. Un dossier de plus de 50 000 éléments ou 12 Mo de données à
  examiner est refusé sans troncature : prévoir une revue assistée spécifique.

Les listes/recherches ordinaires excluent les dossiers figés, y compris pour ADMIN.
Les contributions dans les dossiers de tiers sont masquées dès confirmation,
avant l'effacement effectif. Les modifications concurrentes passent par les
verrous existants ; le worker prend scheduler → staff → inventory → User →
Employee → Checklist → Subscription → SoftwareAccount → Equipment → dépendances.

## Registre et restauration

Le registre contient uniquement des identifiants opaques, types, date de confirmation
et clés techniques S3 nécessaires au rejeu ; aucune ancienne coordonnée, nom,
texte, clé de licence ou empreinte de mot de passe. Ce registre reste sensible.
Chaque entrée est chaînée par SHA-256 et authentifiée par HMAC-SHA-256 avec une clé
distincte. Les fichiers et répertoires sont synchronisés avant toute suppression.
Deux copies POSIX sont obligatoires, dont une montée depuis un serveur indépendant.
L'absence, une altération ou une divergence bloque ; seule une extension valide
d'un préfixe signé peut être réparée après une écriture interrompue.

Les signatures ne prouvent pas à elles seules la fraîcheur : deux anciennes copies
valides pourraient être cohérentes. La base vérifie ses opérations connues pendant
l'exécution normale. Après restauration, l'exploitant fournit le dernier
`head.json` hors serveur, séparément du snapshot. Le rejeu exige exactement son
compteur et son empreinte. Préserver la clé sous la responsabilité du propriétaire,
séparément des sauvegardes, comme les clés de chiffrement et le mot de passe restic.

La restauration compare d'abord toutes les données du snapshot, puis rejoue les
effacements courants, y compris les lignes anciennes qui n'existaient plus lors de
la confirmation. Les nettoyages S3 doivent réussir avant la revue opérateur et la
réouverture. Toute erreur laisse app/worker arrêtés. Un changement du registre
entre rejeu et réouverture impose un nouveau rejeu.

Un snapshot datant d'avant cette PR peut contenir un schéma et des images sans ce
mécanisme. Ne pas le rouvrir avec l'ancien logiciel : restaurer et comparer hors
ligne avec sa version, mettre ensuite à niveau le schéma et les outils d'effacement,
rejouer le registre courant, puis valider la réouverture. Cette chaîne interversions
nécessite une répétition dédiée ; le scénario automatisé de cette PR utilise un
snapshot antérieur à l'effacement mais possédant déjà les migrations de confidentialité.

Configuration et compaction : [EXPLOITATION.md](EXPLOITATION.md#registre-deffacement-et-restauration).
