# Emails reçus dans Mailpit

Ces 14 paires `.html` / `.txt` sont les corps réellement reçus dans Mailpit depuis
l'image de production, pendant un essai avec deux workers simultanés. Données et
destinataires fictifs ; les liens d'authentification contiennent une valeur explicite
`lien-fictif-non-utilisable`, qui ne correspond à aucun jeton valide.

Gabarits : ticket_created, ticket_commented, ticket_status_changed, ticket_assigned,
checklist_assigned, checklist_overdue, daily_digest, invitation, verification,
password_reset, factor_added, factor_removed, recovery_used et mfa_reset.
TICKET_URGENT est réservé au SMS. Les fichiers HTML ne sont pas reformattés après
réception. Résultat : 14 messages mis en file, 14 reçus, zéro charge secrète restante.
