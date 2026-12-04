# Checklists d’arrivée et de départ

Les modèles sont gérés par ADMIN et IT_MANAGER. L’équipe IT lance et suit les
checklists ; EMPLOYEE n’accède ni aux pages, ni aux actions, ni aux PDF.
Les tâches reprennent les droits de leur domaine : un technicien manipule le
matériel et les tâches manuelles ; ADMIN/IT_MANAGER manipulent licences, accès
et invitations ; seul ADMIN désactive Harnois après preuve récente.

Pour déplacer les tâches d’un modèle, « Réordonner les tâches » replie les champs
et laisse les libellés, poignées et boutons Monter/Descendre visibles. Le clavier
et le toucher utilisent ces boutons ; « Modifier les champs » revient à l’édition.

## Verrous et concurrence

Ordre des acquisitions nouvelles dans une transaction métier :

1. Verrous applicatifs `harnois:active-administrators`, `harnois:staff`, puis
   `harnois:inventory` si le matériel est concerné.
2. Lignes User, identifiants triés (acteur, utilisateur lié et responsable ciblé).
3. Référentiels : Organization, Department, Location, puis catégories/fournisseurs
   utilisés par la transaction ; identifiants triés dans chaque ensemble.
4. Employee, puis Checklist, identifiants triés.
5. Subscription, SoftwareAccount, Equipment, chacun par identifiant croissant.
6. Lignes dépendantes (assignations, licences, accès, tâches), puis événements/audit.

Le verrou staff existant est conservé : il sérialise les mutations métier et
protège les lectures qui déterminent les ensembles à verrouiller. Il n'est pas
une nouvelle parallélisation. Les appels composés peuvent réacquérir des verrous
déjà détenus, jamais découvrir un nouvel identifiant à un niveau antérieur.
Les insertions d'enfants prennent aussi les verrous de clé étrangère PostgreSQL ;
leurs parents sont stables sous le même verrou métier.

Les branches authentification/MFA seules verrouillent les User triés puis leurs
sessions/facteurs, sans acquérir ensuite staff/inventory ou une ligne métier.
Le verrou d'email d'invitation est une branche terminale après User et, pour une
checklist, Employee/Checklist ; il ne remonte pas vers un autre utilisateur.
Le verrou d'allocation d'inventaire est pris sous inventory et n'est jamais un
point d'entrée vers staff. Le seed a son verrou dédié et ne compose pas de services.

Services adaptés : attributions/retraits de licences, attributions/retraits
d'accès, retrait global au départ, retours/attributions de matériel, import de
matériel (ensemble des employés puis équipements existants), invitations.
Les services employés/import employés et utilisateurs préverrouillaient déjà
les utilisateurs liés avant les référentiels/employés ; leurs validateurs et
leur persistance sont réutilisés pour la proposition de statut après checklist.
Les abonnements/comptes acquièrent leur parent après le même verrou staff/User.

Le journal est append-only. Le numéro de version de tâche refuse un double clic
ou une modification concurrente périmée ; les versions de checklist protègent
replanification, annulation et réouverture. Toute action, ses audits, ses rappels
générés et sa validation sont dans la même transaction, hors transport email.

## États et unicité

- Lancement : PENDING ; démarrage ou première intervention : IN_PROGRESS.
- Toutes les tâches obligatoires effectivement terminées : DONE automatiquement.
  Les tâches facultatives restantes exigent une confirmation de clôture.
- PENDING/IN_PROGRESS → CANCELLED avec motif, sans annuler les actions réalisées.
- DONE → IN_PROGRESS : ADMIN/IT_MANAGER, motif et tâche obligatoire à reprendre.
  CANCELLED reste terminal. Une nouvelle checklist peut être lancée.
- ONBOARDING/OFFBOARDING : une seule active par employé/type.
- OTHER : plusieurs modèles simultanés, une seule active par employé/modèle.
  Les instances créées par le service ont toujours un modèle.

Une checklist clôturée conserve ses validations historiques. Une réattribution
ultérieure apparaît comme un écart avec l'état réel, sans réouverture automatique.
Dans une checklist active, une action dont la condition réelle n'est plus satisfaite
est « À revérifier ». Aucun forçage n'est proposé. « Vérifier et valider » constate
un travail déjà fait, avec les mêmes droits que l'action. Les identifiants servant
de preuve sont construits côté serveur et ne proviennent jamais d'un champ caché.

À la fin d'une arrivée, l'interface propose de passer l'employé en Actif ; à la fin
d'un départ, en Parti si la date est atteinte. Confirmation obligatoire, mêmes
validateurs et persistance que la phase 04 (droits, dates, hiérarchie, compte lié).
Aucun changement automatique du statut de l'employé.

## Actions et rappels

Huit actions : récupérer le matériel, retirer les licences, révoquer les accès,
désactiver Harnois, inviter dans Harnois, attribuer du matériel, des licences ou
des accès. Un retour exige l'état constaté de chaque équipement ; une perte
exige un motif. Le groupe confirmé doit correspondre exactement à l'état courant.
Les sièges, comptes non partagés et sessions utilisent les services existants.

Chaque licence/accès effectivement retiré crée une tâche obligatoire distincte
« Libérer [logiciel] chez l'éditeur » dans le départ actif. Source durable unique
par checklist, responsable initial = auteur du retrait, échéance = jour du retrait
à Paris. Les retraits unitaires, groupés et depuis une checklist partagent ce hook.
Sans checklist de départ active, le rappel immédiat demeure ; aucun rattrapage
automatique de tous les anciens retraits. Lancez le départ avant de retirer.
La libération externe est attestée manuellement : aucun appel à un éditeur.

L'invitation utilise l'email de la fiche et le rôle EMPLOYEE. Sa réservation est
commitée avant SMTP. Une erreur laisse la tâche non validée ; une relance révoque
l'invitation précédente et en crée une nouvelle. Le succès signifie que le transport
a accepté l'envoi, pas que l'employé a lu le message. Un compte lié actif satisfait
aussi cette tâche. Aucun jeton ni adresse n'est copié dans le journal/audit.

## Dates et responsables

Référence copiée : startDate pour l'arrivée, endDate pour le départ, date choisie
pour OTHER. Sans référence, les tâches relatives sont « À planifier ». Sans
décalage, une tâche n'a pas d'échéance. Le rôle par défaut préremplit le responsable
uniquement si une seule personne active et autorisée correspond ; sinon choix explicite.
TECHNICIAN voit la référence et les échéances ici, sans extension des données
personnelles de la fiche employé.

Une modification de date sur la fiche ne déplace rien silencieusement. La
replanification ADMIN/IT_MANAGER touche seulement les tâches relatives non terminées,
jamais les rappels éditeur ni les tâches déjà terminées.

Le retard commence au lendemain de l'échéance dans le calendrier de Paris. Une
checklist est en retard si une tâche obligatoire non terminée est échue ; le total
des tâches en retard inclut les facultatives. Les deux tuiles ont des liens distincts.
Exemples : arrivée le 14/12/2026, J−7 = 07/12 ; départ le 31/03/2027, J−3 = 28/03
malgré le changement d'heure ; référence absente puis 25/01/2027, J+1 = 26/01 après
replanification explicite. La règle générale « sous N jours » reste inclusive.

## Commandes et exploitation

- `npm run db:seed:checklists` : crée Arrivée/Départ sans toucher aux modèles
  existants, même renommés ou désactivés. Une collision de nom est signalée et ignorée.
  Le seed général appelle aussi ce seed ; la commande dédiée ne crée pas de démo.
- `npm run checklists:scan-overdue` : scanner opérateur manuel, idempotent par
  tâche/date. Émet durablement `checklist.item_overdue`. Les affectations émettent
  `checklist.item_assigned` au même point central. Aucune notification envoyée.
  Pas de cron/service installé dans cette phase ; orchestration en phase 11.
- Dans l'image migrate : remplacer l'entrypoint Prisma par `npm` pour exécuter
  `run db:seed:checklists` ou `run checklists:scan-overdue`, avec l'env-file habituel.

Le PDF utilise pdfkit et les polices locales du standalone. Il contient le suivi,
les responsables, les commentaires et la distinction historique/état actuel,
sans montants ni secrets. Chaque export est audité sans copier son contenu.
La migration ajoute deux index partiels déclarés en Prisma et le CHECK limitant
la source d'un rappel à une licence ou un accès. Les quatre index historiques
et le CHECK Attachment à cinq parents sont conservés.
