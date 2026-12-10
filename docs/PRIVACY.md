# Données personnelles : notice, export et conservation

Depuis la PR 6, le parcours d'effacement, son registre indépendant et le rejeu sont
documentés dans [PRIVACY-ERASURE.md](PRIVACY-ERASURE.md). Les mentions « future PR 6 »
ci-dessous décrivent le périmètre historique de la PR 5 ; les gardes d'archive et
l'effacement des fichiers sont désormais actifs après confirmation ADMIN.

Cette politique initiale a été validée par le propriétaire. L'organisation qui
installe Harnois complète sa justification et ses obligations particulières.
Les historiques restent des données personnelles : il n'est pas revendiqué
d'anonymisation. L'effacement et le registre de réapplication après restauration
sont réservés à la PR suivante.

## Notice de l'installation

`/privacy` est accessible à tous les utilisateurs avec une session complète.
Configurer `PRIVACY_NOTICE_PATH` avec un chemin **dans le conteneur** vers un
fichier UTF-8 de 64 Kio maximum. Texte brut, jamais HTML/Markdown exécuté ;
aucun téléchargement distant. Le modèle est [privacy-notice.example.txt](privacy-notice.example.txt).
Le fichier est lu à chaque consultation. S'il manque, est vide, illisible,
invalide ou trop grand, un texte générique apparaît et ADMIN voit un avertissement
sur cette page et dans `/admin/privacy`. Aucun chemin local ni erreur brute n'est
exposé. Un modèle non rempli mais lisible reste à la responsabilité de l'opérateur.

Exemple d'installation, chemins à adapter :

```bash
sudo install -d -m 0755 /etc/harnois
sudo install -m 0644 docs/privacy-notice.example.txt /etc/harnois/privacy.txt
sudoedit /etc/harnois/privacy.txt
```

Ajouter au fichier d'environnement serveur :

```dotenv
PRIVACY_NOTICE_PATH=/etc/harnois/privacy.txt
AUDIT_RETENTION_MONTHS=12
NOTIFICATION_UNREAD_RETENTION_MONTHS=12
```

Ajouter un fichier Compose d'installation (non secret) :

```yaml
services:
  app:
    volumes:
      - /etc/harnois/privacy.txt:/etc/harnois/privacy.txt:ro
```

Utiliser ce même fichier avec **toutes** les commandes Compose de l'installation,
y compris le wrapper `compose` des scripts d'exploitation. Le fichier est une
notice publique pour les utilisateurs ; ne pas y mettre de secret. Worker et
migrate ne lisent pas la notice. Aucun paquet serveur supplémentaire n'est requis.

## Export sur demande

ADMIN ouvre la fiche employé → **Données personnelles**. Il renouvelle sa preuve
MFA si nécessaire, prépare l'aperçu puis examine chaque texte et fichier.
Les notes internes ne sont ni exclues par principe ni remises automatiquement.
Chaque texte peut être inclus, remplacé par un extrait minimisé ou exclu avec
un motif fermé. Chaque fichier doit être examiné puis autorisé ou exclu.
Un remplacement de fichier nécessiterait un traitement séparé : il n'est pas
fabriqué automatiquement par Harnois.

La revue est paginée par 20 éléments et conservée uniquement dans la mémoire de
l'onglet. Les lignes en base sont lues par lots de 200 dans une transaction
`RepeatableRead`. Une preuve HMAC lie l'empreinte du contenu à l'ADMIN, à sa
session et à l'employé, pour 30 minutes. Chaque téléchargement reconstruit le
périmètre et vérifie cette empreinte ; changement, ajout ou retrait de données
impose une nouvelle revue. Aucune copie permanente ou temporaire d'export n'est
écrite en base, sur disque ou dans S3. Un rechargement perd les décisions.

Les téléchargements JSON, PDF et copies de fichiers utilisent POST, contrôle
d'origine et `requireUser` avec preuve récente ; le service recontrôle ces droits.
Le PDF et le JSON utilisent exactement la même projection revue, avec date de
génération propre à chaque requête. Les copies autorisées sont téléchargées
séparément, via le serveur, sans URL S3. Les originaux peuvent être examinés par
la route de fichier ADMIN existante ; leur **remise dans l'export** exige la revue.
Les réponses sont `private, no-store`, noms de téléchargement génériques.

L'export n'a pas de troncature silencieuse. Une borne de sécurité (50 000 lignes,
budget de projection 12 Mo) refuse entièrement un dossier trop volumineux.
L'opérateur doit alors organiser une extraction dédiée ; aucun résultat partiel
n'est annoncé comme complet. Ce n'est pas une limite légale au droit d'accès.

## Périmètre implémenté

| Domaine                                          | Données remises                                                                                     | Exclusions / revue                                                                                               |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Employee et rattachements                        | Fiche, coordonnées, fonction, dates, statut, organisation/pôle/site                                 | Manager soumis à revue ; pas d'annuaire ni de collaborateurs                                                     |
| User                                             | Identité, rôle, actif, email vérifié, MFA imposée, création et dernière connexion                   | Aucun secret ; pas d'autre utilisateur                                                                           |
| Account                                          | Fournisseurs, dates de création/modification                                                        | Pas de mot de passe, jeton, scope ou identifiant technique fournisseur                                           |
| Session                                          | Dates, IP et navigateur propres, méthode et vérification MFA                                        | Jamais le jeton                                                                                                  |
| Facteurs                                         | Nature, nom revu de clé, dates, synchronisation ; état d'utilisation des codes                      | Pas de secret TOTP, clé publique/identifiant WebAuthn ni empreinte de secours                                    |
| Invitation                                       | Invitations liées à l'employé ou à ses adresses courantes, rôle et dates                            | Jamais tokenHash ; pas d'identité de l'invitant                                                                  |
| Verification / RateLimit                         | Métadonnées du namespace MFA et compteurs des adresses connues                                      | Pas de valeur, jeton ni empreinte ; les traces non attribuables sûrement ne sont pas rapprochées par supposition |
| EquipmentAssignment                              | Tous ses mouvements, contexte du matériel, états et notes revues                                    | Aucun détenteur suivant ni état actuel du matériel après restitution                                             |
| License / Subscription / SoftwarePlan / Software | Ses attributions et retraits, logiciel et offre                                                     | Pas de clé, de licence d'un tiers ou de facturation d'entreprise                                                 |
| AccountAccess / SoftwareAccount                  | Ses accès, rôle revu, identifiant revu, partage, état et MFA                                        | Pas d'autres bénéficiaires, notes de compte ou emplacement du coffre                                             |
| Ticket / Comment / Event                         | Tickets demandés, dates et chronologie ; titres, descriptions, commentaires et notes internes revus | Auteurs tiers désignés « Autre intervenant » ; metadata sélectionnée, aucun objet JSON libre                     |
| Checklist / Item / Event                         | Checklists propres, tâches, échéances, exécution, messages revus                                    | Aucun auteur tiers nommé ni actionEvidence JSON libre                                                            |
| Notification / préférences / réglages            | Notifications propres, textes revus, dates, état de livraison, préférences et silence SMS           | Pas de payload libre, bail, déduplication ou NotificationSecret                                                  |
| Attachment                                       | Inventaire des fichiers des tickets, du matériel associé, et fichiers déposés par son utilisateur   | Nom revu et autorisation explicite de copie ; pas de storageKey ; aucune inclusion binaire automatique           |
| AuditLog                                         | Actions/date/domaine/auteur minimisé concernant la personne ou ses objets                           | Pas de changes libre ni d'IP d'un tiers ; événements d'export exclus du périmètre pour stabiliser la revue       |
| Référentiels / finances                          | Contexte strictement nécessaire ci-dessus                                                           | Pas de catalogue ou de comptabilité entière                                                                      |

Une donnée pertinente dans un dossier d'un tiers ou dans un ancien email qui
n'est plus relié peut nécessiter un examen complémentaire ADMIN. Le logiciel
ne prétend pas identifier une personne dans tous les textes/photos de l'entreprise.
L'ADMIN organise la remise sécurisée à la personne ; aucun email automatique
contenant cet export n'est envoyé.

Les décisions `RetentionHold` propres au dossier sont également remises : décision,
dates et auteur minimisé ; leur justification passe par la même revue explicite
des textes. Les gels globaux de purge ne sont pas des décisions individuelles.

Audit de préparation et de téléchargement : auteur, date, employé ciblé, format,
nombres d'éléments/exclusions uniquement. Aucun texte relu, email, contenu exporté
ou motif libre. « Préparé » n'atteste pas la réception effective par le navigateur.

## Conservation appliquée

| Données                                        | Règle initiale                                                          | Exécution                                              |
| ---------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------ |
| AuditLog                                       | Antérieur au début du jour Paris à J moins 12 mois civils, borne exclue | `purge-audit`, tous les jours 00:50 Paris, lots de 200 |
| Notifications lues / envoyées                  | Lecture in-app ou envoi externe depuis plus de 90 jours                 | `purge-notifications`, lundi 03:00, lots de 200        |
| Notifications annulées                         | `completedAt` depuis plus de 90 jours                                   | Même tâche                                             |
| Notifications in-app non lues                  | Plus de 12 mois civils, même convention que l'audit                     | Même tâche                                             |
| FAILED / UNCERTAIN / PENDING / PROCESSING      | Aucune purge automatique                                                | Résolution ADMIN préalable                             |
| Déduplication                                  | Conservée sans contenu nominatif                                        | Aucune suppression dans cette PR                       |
| Sessions / vérifications / secrets temporaires | Expiration, purge quotidienne ; compteurs après 24 h sans utilisation   | `purge-technical` existante, recontrôle concurrent     |
| Événements et historiques métier               | Aucune purge automatique ; revue annuelle de nécessité                  | `/admin/privacy`, liste paginée des employés partis    |
| Fichiers                                       | Politique du dossier                                                    | Aucun fichier supprimé par cette PR                    |
| Sauvegardes                                    | 30 jours                                                                | restic, procédure d'exploitation                       |

`NOTIFICATION_RETENTION_DAYS` existait déjà. Les deux variables de mois ont un
défaut 12 et acceptent 1 à 120. Le jour d'un mois plus court est ramené à son
dernier jour, selon le calendrier de Paris. Les purges laissent leur propre audit
de compteurs. Aucun montant ni événement métier structuré n'est supprimé.

`RetentionHold` conserve les décisions ADMIN et leur justification, sous accès
ADMIN. La preuve récente est exigée pour décider. Une archive vise un employé
LEFT ; les gels d'audit et de notifications sont **globaux**, par prudence, sans
rapprochement incomplet de toutes les références d'un employé. Une décision
suivante clôt l'ancienne sans l'effacer. Un gel reste actif même après son échéance
de revue ; seule une décision explicite le lève. Les décisions et les purges sont
sérialisées par le verrou du scheduler, avant les verrous staff/User/Employee.

Consulter mensuellement `/admin/privacy` : examiner les dossiers sans décision
ou dont la revue est due, justifier une nouvelle date à un an maximum, ou soumettre
le dossier à une future revue d'effacement. Cette dernière décision **n'efface
rien**. Les archives déjà existantes ne changent pas de droits ordinaires dans
cette PR ; les archives après effacement et leur accès restreint arriveront avec
l'état de confidentialité de la PR 6. Les décisions elles-mêmes restent ADMIN.

Commandes manuelles (mêmes protections et créneaux que le worker) :

```bash
docker compose --env-file <ENV_FILE> -f compose.prod.yml --profile tools run --rm --entrypoint npm migrate run tasks:run -- purge-audit
docker compose --env-file <ENV_FILE> -f compose.prod.yml --profile tools run --rm --entrypoint npm migrate run tasks:run -- purge-notifications
```

Compléter avec le fichier Compose local de notice si utilisé. Aucun npm n'est
nécessaire dans app/worker. La migration `privacy_retention` ajoute seulement
les enums de conservation et RetentionHold ; les états d'effacement, PrivacyOperation
et PrivacyOperationItem appartiennent à la PR 6.
