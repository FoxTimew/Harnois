# Factures

ADMIN et IT_MANAGER peuvent consulter, créer, modifier, annuler, rattacher des
équipements/abonnements et exporter les factures. TECHNICIAN et EMPLOYEE n'ont
aucun accès, y compris au téléchargement d'une pièce jointe connue par son URL.

## Montants et états

Tous les prix du parc et des logiciels sont HT. Une facture distingue HT, TVA et
TTC, en EUR, avec deux décimales au maximum. Le service vérifie exactement
HT + TVA = TTC en Decimal. Les avoirs et montants négatifs sont reportés.
Le numéro est unique pour un fournisseur ; le même numéro chez deux fournisseurs
reste possible. Le fournisseur est obligatoire.

Le formulaire calcule une proposition de TVA pour les taux 20 %, 10 %, 5,5 %,
2,1 % ou 0 %, arrondie au centime en ROUND_HALF_UP. L'utilisateur peut remplacer
la TVA pour une facture à plusieurs taux. Le service recontrôle toujours le total.

- Création : À payer (`PENDING`) ou Payée (`PAID`) avec date de paiement.
- À payer → Payée : date non future obligatoire.
- Payée → À payer : correction explicite, date de paiement effacée, audit.
- À payer → Annulée (`CANCELLED`) : confirmation explicite ; état terminal.
- Payée → Annulée directement : refusée. Corriger d'abord le paiement.

Numéro, fournisseur, dates d'émission/échéance, devise et montants sont verrouillés
pour une facture payée ou annulée. Notes, lien externe, rattachements et fichiers
restent modifiables selon les droits. Les mutations verrouillent la facture et
contrôlent `updatedAt` pour refuser une écriture depuis un écran périmé.
Aucune suppression de facture : l'annulation conserve l'historique.

« En retard » signifie PENDING avec échéance strictement antérieure à la date
civile du jour à Paris. Une facture due aujourd'hui n'est pas en retard.

## Liste, liens et comptabilité

Les filtres portent sur la date d'émission (bornes inclusives), le fournisseur,
le statut, le retard et la recherche du numéro/fournisseur. Pagination, tri,
comptage et sommes HT/TTC sont exécutés dans PostgreSQL. Les totaux couvrent toute
la sélection, y compris les annulations si elles sont sélectionnées. Les relations
M:N ne multiplient jamais les montants.

Un équipement ou abonnement peut être rattaché depuis sa fiche, ou depuis le
formulaire de facture. Les liens ne modifient pas le prix d'achat ni le coût
d'abonnement. Ils sont journalisés sans recopier les documents ou notes.

L'export exige les deux dates d'émission et reprend les autres filtres. Une ligne
par facture, UTF-8 avec BOM, séparateur point-virgule, valeurs de tableur protégées :
`numero;fournisseur;date_emission;echeance;date_paiement;montant_ht_eur;tva_eur;montant_ttc_eur;devise;statut`.
Plafond 10 000 lignes, refus explicite au-delà. L'audit enregistre les filtres et
le nombre de lignes, jamais le contenu ni la valeur de recherche textuelle.

Les fichiers et leurs droits sont décrits dans [FILES.md](FILES.md).
