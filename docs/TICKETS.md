# Tickets et support interne

## Accès et données

ADMIN, IT_MANAGER et TECHNICIAN consultent tous les tickets et peuvent créer pour
un employé non parti, même si leur propre compte n’a pas de fiche employé.
EMPLOYEE consulte uniquement les tickets de sa fiche liée. À la création, le
demandeur est fixé par le serveur ; toute propriété `requesterId` envoyée par
EMPLOYEE est refusée. Ses équipements doivent être actuellement assignés et ses
logiciels liés par une licence ou un accès non révoqué. Ces règles sont relues
en transaction, pas seulement dans les sélecteurs.

Le numéro `#1042` est stable et recherchable avec le titre normalisé, dans la
recherche globale et la liste. La recherche filtre les droits dans la base.
Elle ne porte ni sur les descriptions, ni sur les commentaires. Les textes sont
affichés tels quels, avec leurs retours à la ligne, sans interprétation HTML.

Une création réussie consomme un des **20 tickets par heure glissante** de son
auteur. Le compteur est le nombre d’événements CREATED dans cette fenêtre ;
le verrou utilisateur sérialise les créations et le rollback ne consomme rien.
Les listes sont paginées, filtrées et comptées après application des droits.
Les onglets employé/équipement et Mon espace montrent les dix plus récents,
avec lien vers la liste complète. Les sélecteurs affichent au plus 100 choix,
avec recherche pour affiner les choix du formulaire de création.

## Machine à états

Dans ce tableau, « actif » regroupe OPEN, IN_PROGRESS et WAITING. IT désigne
ADMIN, IT_MANAGER et TECHNICIAN ; le demandeur désigne le compte lié à l’employé
demandeur, quel que soit son rôle.

| Départ                     | Action et acteur                                 | Arrivée             | Effets                                                                     |
| -------------------------- | ------------------------------------------------ | ------------------- | -------------------------------------------------------------------------- |
| Création                   | IT pour un employé non parti ; EMPLOYEE pour soi | OPEN                | Nouveau cycle, échéance selon priorité                                     |
| OPEN                       | IT : prendre en charge                           | IN_PROGRESS         | Assignation à soi                                                          |
| IN_PROGRESS                | IT : remettre dans la file                       | OPEN                | Désassignation                                                             |
| OPEN / IN_PROGRESS         | IT : mettre en attente                           | WAITING             | Motif public obligatoire ; délai non suspendu                              |
| WAITING                    | IT : reprendre, ou réponse publique du demandeur | IN_PROGRESS ou OPEN | IN_PROGRESS si assigné à un membre IT actif ; sinon OPEN et désassignation |
| Actif                      | IT : proposer une résolution                     | RESOLVED            | Résolution publique obligatoire, resolvedAt renseigné                      |
| RESOLVED avant 168 h       | Demandeur ou IT : confirmer                      | CLOSED              | closedAt renseigné                                                         |
| RESOLVED avant 168 h       | Demandeur : contester explicitement              | IN_PROGRESS ou OPEN | Motif public, nouveau cycle selon assignation valide                       |
| RESOLVED à partir de 168 h | Politique de lecture                             | CLOSED effectif     | Aucune écriture ; date effective = resolvedAt + 168 h                      |
| RESOLVED / CLOSED          | IT : rouvrir                                     | IN_PROGRESS ou OPEN | Motif public, nouveau cycle, dates de résolution/clôture effacées          |

À exactement sept jours, la contestation du demandeur est refusée. Un simple
commentaire du demandeur sur RESOLVED est refusé : utiliser « Contester et
rouvrir ». Les notes internes restent possibles sur CLOSED, par l’IT.
Les commentaires publics sur CLOSED sont refusés à tous. Les commentaires et
leur visibilité ne peuvent pas être modifiés ou supprimés.

La priorité et l’assignation sont modifiables par l’IT sur un ticket actif,
avec contrôle `updatedAt` pour détecter les modifications concurrentes.
Une désassignation en IN_PROGRESS remet OPEN. Aucun utilisateur inactif ou de
rôle EMPLOYEE ne peut être assigné. Un ticket en attente n’est pas repris par
une note interne ou la réponse d’un tiers IT.

## Délais et statut unique

`effectiveTicketStatus` est la politique pure de référence ; `ticketStatusWhere`
et `ticketStatusSql` sont ses équivalents de requête, comparés à elle par les
tests. Fiche, liste, filtres, compteurs, opérations et accès aux fichiers utilisent
le même état effectif. La persistance des clôtures automatiques attend la phase 11.

URGENT = 4 h, HIGH = 24 h, MEDIUM = 72 h, LOW = 168 h **continues**. L’échéance
est `cycleStartedAt + durée`. Le changement de priorité repart du début du cycle,
pas de l’heure de modification. WAITING ne suspend rien ; une réouverture crée
un nouveau cycle. Les instants sont enregistrés en UTC, affichés en Europe/Paris.
Le retard signifie ticket actif avec `dueAt < maintenant` ; à l’échéance exacte
il n’est pas encore en retard. Week-ends et changements d’heure n’interrompent
pas le décompte.

## Fichiers et confidentialité

Les fichiers initiaux ont `ticketId` comme seul parent et sont publics pour les
personnes autorisées à lire le ticket. Un fichier de commentaire a seulement
`ticketCommentId` ; sa visibilité vient de `TicketComment.isInternal`. La CHECK
`Attachment_exactly_one_parent_check` impose exactement un des cinq parents.

Le quota commun est **20 fichiers / 100 000 000 octets par ticket**, y compris les
notes internes ; 10 000 000 octets par fichier. Vérification sous verrou du ticket
après écriture S3, avec relecture des droits et nettoyage durable en cas d’échec.
Le pipeline phase 07 reste utilisé : PDF, JPEG, PNG, WEBP, décodage réel, EXIF
retirées, concurrence mémoire bornée et téléchargement privé via Route Handler.
L’envoi sur un commentaire est réservé à son auteur. Les fichiers publiés font
partie de l’historique et ne sont pas supprimables via l’interface ou l’API.

Pour EMPLOYEE, les notes internes sont exclues **avant** pagination et comptage
du fil. Ni leur texte, ni leurs identifiants, noms, tailles ou nombres de fichiers
n’entrent dans le HTML, le RSC ou les réponses JSON. Un accès direct au fichier
interne répond 404, GET comme HEAD. Le message de quota n’indique aucun nombre
interne. L’interface ne présente pas de quota global consommé au demandeur.

Le ticket/commentaire est enregistré avant l’envoi de ses fichiers. Une erreur
d’envoi est indiquée clairement et permet de réessayer les fichiers restants sans
recréer le ticket/commentaire. Les fichiers déjà publiés restent conservés.

## Événements et audit

`emitTicketEvent` écrit dans la même transaction l’événement durable et l’audit
à schéma fermé. Points de branchement : `ticket.created`, `ticket.commented`,
`ticket.status_changed`, `ticket.assigned`, `ticket.priority_changed`.
Ils ne déclenchent **aucune notification** en phase 09. La phase 11 pourra traiter
ces événements après commit. L’audit conserve auteur, identifiants et transitions,
jamais titre, description, commentaire ou contenu des fichiers.

## Déploiement

Appliquer la migration `20261202152040_ticketing` avec `prisma migrate deploy`.
Elle remplit le texte de recherche et le début de cycle des tickets existants,
complète les échéances manquantes, ajoute les index et étend la CHECK à cinq
parents. Elle refuse explicitement un ancien RESOLVED sans resolvedAt ou un CLOSED
sans closedAt, afin de ne pas inventer l’historique. Faire corriger ces données
en amont le cas échéant ; aucune correction automatique des dates.

Voir [SELF-HOSTING.md](SELF-HOSTING.md) pour les deux nouvelles variables,
les limites anonymes et les exemples de proxies. Avec le modèle Nginx du dépôt,
définir `TRUSTED_PROXY_IP_HEADER=x-real-ip` dans le fichier serveur et appliquer
la nouvelle expression de routage des envois (`ticket` et `ticketComment`).
Pas de nouveau paquet serveur, service, dépendance npm ou secret.
