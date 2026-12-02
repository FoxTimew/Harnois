# Recherche globale

Le bouton d’en-tête et Ctrl+K/Cmd+K ouvrent le même dialogue. Minimum deux
caractères normalisés, maximum 100, attente de 250 ms, annulation des réponses
obsolètes. Les liens restent navigables au clavier. Entrée ouvre directement
un numéro d’inventaire exact autorisé ; une correspondance ambiguë reste listée.

`POST /api/search` reçoit un JSON borné à 2 Kio. Origine contrôlée, session active
et MFA requises par `requireUser`, contrôle répété dans le service. Limitation
atomique de 120 recherches par minute et utilisateur, avec une clé dérivée de
l’identifiant utilisateur ; le texte n’entre jamais dans cette clé.

Les résultats sont groupés en employés, équipements, logiciels, comptes et
factures, cinq par type. Aucun montant ni clé. ADMIN/IT_MANAGER cherchent toutes
ces catégories ; TECHNICIAN ne lance pas la requête factures. EMPLOYEE recherche
uniquement sa fiche, son matériel courant, les logiciels de ses licences/accès
non révoqués et ses comptes. Sans employé lié : résultat vide. Les liens logiciels
et comptes EMPLOYEE ouvrent `/my-space` avec un identifiant filtré, sans accéder
aux fiches globales. La propriété est filtrée **dans SQL avant LIMIT**.

Le texte passe dans le corps POST, jamais dans l’URL. Pas d’audit de recherche,
pas de journalisation de paramètres SQL. Réponses privées sans cache, erreurs
génériques, aucune donnée trouvée dans une exception. Nginx ne doit pas être
configuré pour enregistrer les corps de ces requêtes.

Les champs `searchText` sont produits par les services : NFD Unicode, suppression
des marques d’accent, minuscules, espaces normalisés. Les nouvelles projections
contiennent logiciel + éditeur, identifiant du compte, numéro de facture, nom du
fournisseur. Les jointures consultent les parents au moment de la recherche :
renommer un logiciel ou fournisseur ne laisse pas de copie périmée sur ses enfants.
Le navigateur ne peut pas écrire ces champs.

Les index GIN `pg_trgm` accélèrent les recherches par contenu ; ceux d’Employee
et Equipment existaient déjà. Les caractères `%`, `_` et `\\` sont échappés.
L’identifiant numérique d’inventaire utilise aussi sa contrainte unique ; le
numéro lisible est comparé sans casse. Une recherche de deux caractères peut
nécessiter un parcours complet ; le résultat n’est pas tronqué arbitrairement
avant les droits. Le délai SQL est borné à 2 secondes, puis le dialogue invite
à préciser la recherche et réessayer.

La migration `dashboard_global_search` ajoute quatre champs obligatoires,
leurs index GIN et l’index `Employee.locationId`. Les champs sont remplis avant
NOT NULL avec la même normalisation que la migration employés. Aucune extension
nouvelle : `pg_trgm` est déjà un prérequis. Les quatre index partiels et la CHECK
Attachment sont conservés.
