# Harnois — règles du projet

Ces règles s'appliquent à toutes les phases (00 à 12). Interface et documentation
en français ; code, variables, branches et commits en anglais.

## Stack

- Next.js App Router, TypeScript strict, Route Handlers et Server Actions ; pas d'API séparée.
- TailwindCSS, shadcn/ui, lucide-react ; formulaires React Hook Form et Zod.
- PostgreSQL 17, Prisma 7.x explicitement épinglé (jamais le tag npm latest de Prisma).
- Client généré dans `src/generated/prisma`, ignoré par Git ; instance unique dans `src/server/db.ts`.
- Authentification en phase 01 : Better Auth, Google, Microsoft et email + mot de passe.
- 2FA maison en phase 02 : otplib, @simplewebauthn/server et @simplewebauthn/browser.
- Tests Vitest (unitaires et intégration PostgreSQL réelle), Playwright (e2e séparés).
- Stockage compatible S3 : SeaweedFS privé en développement et en production.
  Les fichiers passent uniquement par les Route Handlers, jamais par une URL S3 navigateur.
  Application de développement dans Compose ; aucun port S3 publié ni CORS.
- Brevo pour emails/SMS ; Mailpit pour les emails en développement.
- Dépendances stables publiées depuis plus de 14 jours, versions exactes sans `^` ni `~`.
  Jamais de versions rc, beta, canary ou next. Vérifier aussi les dépendances transitives du verrou.
- Exceptions transitives autorisées par le propriétaire le 5 novembre 2026 :
  paquets @visx alpha et @prisma/engines-version imposés par Prisma 7.10.1,
  gensync@1.0.0-beta.2 imposé par Babel via eslint-plugin-react-hooks.
  Les conserver verrouillés ; ils ne doivent pas entrer dans l'image applicative standalone.
- Exception interne Next.js autorisée le 16 novembre 2026 :
  `next/dist/compiled/react-is@19.3.0-canary-278794d7-20261002`, livré à l'intérieur
  de Next.js stable 16.4.2 (sans entrée npm distincte). Il reste dans le standalone.
  Ne pas modifier ce composant embarqué ; réévaluer lors d'une mise à jour de Next.js.
- Node.js 24 (`>=24 <25`). Ne pas changer la stack sans accord.
- Exception de sécurité autorisée le 9 décembre 2026 : toutes les copies npm de
  `cross-spawn` sont épinglées en `7.1.1` par override (publication le 28 novembre,
  moins de 14 jours et après la date limite npm). La copie compilée dans Next.js
  reste intacte ; les avis visent Windows, alors que le déploiement Harnois est
  exclusivement en conteneurs Linux. Réexaminer son empreinte et les avis à chaque
  montée de Next, selon `docs/SECURITY.md`. Ne pas élargir cette exception aux
  autres dépendances ou aux préversions.
- PWA prévue en phase 12.

## Architecture

- Auto-hébergement : aucune valeur propre à une installation (domaine, IP, chemin
  serveur, nom d'organisation ou préfixe) dans le code. Utiliser une configuration
  documentée dans .env.example, avec une valeur par défaut sûre. Les organisations
  métier vivent en base ; les fixtures sont explicitement fictives. Les modèles
  Nginx/logrotate sont des exemples adaptables, jamais des dépendances applicatives.
- Résolution IP centrale : aucun en-tête fiable par défaut ; X-Forwarded-For prend
  uniquement le dernier élément derrière un seul proxy. Le port applicatif doit
  être inaccessible aux clients directs lorsque la confiance proxy est activée.

- `src/app/(auth)/` : connexion, invitation, `/mfa/setup`, `/mfa/verify`.
- `src/app/(app)/` : pages protégées de l'application.
- `src/app/api/` : Route Handlers.
- `src/server/auth/` : authentification, session, 2FA et permissions.
- `src/server/services/` : logique métier, un fichier par domaine, jamais dans les composants React.
- `src/lib/` : utilitaires partagés.
- `src/components/ui/` : composants shadcn ; `src/components/<domaine>/` : composants métier.
- `docs/PROGRESS.md` : avancement, décisions, points ouverts et idées pour plus tard.
- Toute mutation applicative suit : validation Zod → contrôle d'accès → service → AuditLog.
- Argent en Decimal, jamais en number flottant ; affichage en euros au format fr-FR.
- Tous les prix et coûts sont HT ; préciser HT dans les libellés et les exports.
  Seuls les champs TVA et TTC des factures font exception.
- Archiver au lieu de supprimer (`returnedAt`, `revokedAt`, `status`) ; ne jamais effacer les historiques.
- Exception de conservation validée en phase 12 : purger AuditLog après 12 mois
  civils, les notifications terminales après 90 jours et les non lues après
  12 mois (configuration documentée). Préserver les échecs/incertains, la
  déduplication et tous les événements métier. Respecter les gels RetentionHold ;
  décisions et purges partagent le verrou du scheduler. Revue annuelle ADMIN,
  sans purge automatique des archives métier.
- Export personnel : ADMIN et preuve récente à la préparation et à chaque
  téléchargement. Projection explicite commune JSON/PDF, revue des textes et
  fichiers, empreinte liée à l'acteur/session/dossier, aucune conservation de
  l'export ni des textes revus sur le serveur. Audit sans contenu exporté.
- Variables d'environnement validées par Zod au démarrage du serveur, pas au build.
  Le build ne demande aucun secret Google, Microsoft, Brevo ou S3.

## Règles métier

- Emails : toujours normalisés (trim + minuscules) avant écriture et avant recherche,
  via `emailSchema` dans `src/lib/validation.ts`, couvert par des tests unitaires.
- Devise : seule EUR est acceptée par la validation Zod ; conserver les champs currency pour l'avenir.
- Pôle et organisation : lorsqu'un employé a un pôle, le service fixe automatiquement
  son organisation à celle du pôle et refuse toute incohérence.
- Invitations : avant d'en créer une nouvelle, révoquer l'invitation en attente pour
  cette adresse, même expirée, dans la même transaction.
- Capacité des abonnements, comptes non partagés, cohérence HT/TVA/TTC et cycles
  hiérarchiques : contrôles dans les services, dans des transactions, avec des tests.

## Base de données

- Le verrou global du scheduler, lorsqu’il est nécessaire, précède tous les verrous
  métier. Réservation Notification isolée ; réseau hors transaction. Finalisation
  d’invitation : verrous métier avant la ligne Notification.
- Ordre unique des verrous pour toute transaction métier : verrous applicatifs
  `active-administrators` → `staff` → `inventory` si nécessaire ; puis lignes
  User (identifiants triés) → référentiels → Employee → Checklist → Subscription
  → SoftwareAccount → Equipment → lignes dépendantes et événements.
  Acquérir l'ensemble des identifiants d'un niveau avant de passer au suivant.
  Une réacquisition ne doit porter que sur un verrou déjà détenu. Les imports et
  actions groupées préverrouillent leurs ensembles complets. Les transactions
  d'authentification seules ne remontent jamais vers un verrou métier après User.
  Détails, branches sans cycle et services concernés : `docs/CHECKLISTS.md`.

- Schéma validé en amont ; toute modification doit être justifiée dans la PR.
- Migrations avec `prisma migrate dev --name <nom>` ; ne jamais modifier une migration mergée.
- Les quatre index partiels sont déclarés dans le schéma (`partialIndexes`).
  Ne pas maintenir de SQL manuel séparé ; vérifier l'absence de dérive au second migrate dev.
- Exception phase 07, étendue en phase 09 : CHECK Attachment_exactly_one_parent_check dans la migration,
  num_nonnulls(invoiceId, ticketId, equipmentId, softwareId, ticketCommentId) = 1. Préserver cette
  contrainte SQL non représentable dans Prisma et vérifier l'absence de dérive.
- Tests locaux uniquement sur `harnois_test`, via `.env.test`, jamais sur la base de développement.
  Phase 10 : deux index partiels de Checklist complètent les quatre historiques ;
  conserver aussi `ChecklistItem_at_most_one_source_check` (au plus une source
  License/AccountAccess). Les prédicats raw reprennent la forme normalisée PostgreSQL.
  Chaque test nettoie ses propres données, notamment par rollback transactionnel.
- En CI, utiliser directement la base jetable fournie par DATABASE_URL, sans Docker.

## Sécurité

- Confidentialité : `ERASING` et `ERASED` interdisent toute réactivation, nouvelle
  attribution ou lecture ordinaire du dossier. Seul ADMIN utilise l'archive de
  confidentialité. Ne pas appeler cette opération « anonymisation » : les faits,
  dates et identifiants conservés restent des données personnelles.
- Toute nouvelle table contenant des données d'une personne doit être évaluée dans
  les collecteurs d'export et d'effacement, les gardes d'archive et le rejeu après
  restauration. Les nouvelles contributions dans un dossier figé sont refusées.
- Aucun effacement de contenu avant écriture durable du registre signé dans ses
  deux emplacements ; aucun état COMPLETE avant DELETE et vérification d'absence
  S3. Un registre inaccessible, incomplet ou altéré bloque l'opération.
- Une restauration compare d'abord l'inventaire sauvegardé, puis rejoue le registre
  courant indépendant (pas celui du snapshot). La réouverture exige le checkpoint
  hors serveur actuel. Ne jamais ignorer une erreur de rejeu ou réactiver un écrivain
  ancien qui ne connaît pas les états de confidentialité.

- CSP de production : nonce serveur par document, scripts sans unsafe-inline ni
  unsafe-eval. Zod navigateur en mode jitless ; garder le nonce du document lors
  des rafraîchissements RSC. Les deux empreintes CSS Sonner (vide et contenu fixe)
  sont contrôlées par test. Les attributs style restent autorisés pour Radix.
- Toute entrée/sortie de `/scan` recharge le document pour appliquer la politique
  caméra. Étendre les parcours Playwright avec contrôle des violations CSP.
- Le contrôle AST `security:guards`, exécuté aussi par Vitest, couvre les méthodes
  de Route Handlers et les Server Actions. Toute nouvelle exception publique ou
  wrapper exige une revue explicite ; les tests de refus effectifs restent requis.
- Chiffrement : nouvelles écritures v2 avec identifiant de clé authentifié ; lecture
  v1 transitoire, au plus huit anciennes clés. Rotation uniquement par `crypto:rotate`
  dans migrate, après bascule de tous les écrivains. Ne jamais fournir une clé en
  argument. Préserver les anciennes clés hors ligne pour les sauvegardes.
- L'image app/worker ne contient pas les exécutables npm, npx ou corepack ; elle
  lance Node directement. Les commandes d'administration utilisent l'image migrate.

- Toute page, Server Action et Route Handler protégé passe par `requireUser()` :
  session valide, utilisateur actif, 2FA validée si requise, permission suffisante.
- 2FA obligatoire pour ADMIN, IT_MANAGER, TECHNICIAN et tout utilisateur avec
  mfaEnforced=true, y compris après Google ou Microsoft.
- Inscription uniquement sur invitation.
- Phase 01 validée : réservation conditionnelle de l'invitation dans le hook public
  avant création, audit après création ; ne jamais modifier l'adaptateur Better Auth.
  Si la création échoue après réservation, révoquer et réinviter.
- Phase 02 : Google et Microsoft exigent une liaison explicite depuis Sécurité,
  avec preuve récente recontrôlée au callback. Aucune liaison automatique par email.
  Ne jamais délier la dernière méthode de connexion.
  Exception validée : supprimer le Account technique délié, avec audit sans jetons.
- Les champs additionnels User/Session restent input:false. La politique MFA est
  recalculée en base à chaque requête, après toute connexion, y compris OAuth.
  Facteur confirmé = TOTP confirmé ou clé WebAuthn ; un code de secours n'est pas un facteur.
- Session incomplète : seulement GET /api/auth/get-session, POST /api/auth/sign-out
  et les routes MFA explicitement autorisées pour son état. Aucun plugin 2FA/passkey Better Auth.
- Actions sensibles : preuve MFA de moins de 10 minutes ; sans facteur, preuve primaire
  récente. Un EMPLOYEE sans obligation peut supprimer son dernier facteur après cette preuve.
- Opérations MFA sous verrou utilisateur ; challenges et codes à usage unique.
  Cinq échecs toutes méthodes confondues en 15 minutes bloquent pendant 15 minutes.
  Les échecs, compteurs et consommations doivent être commités avant de répondre en erreur.
- Notifications : file durable écrite dans la transaction métier ; envoi réseau uniquement
  par le worker après commit. Notifications MFA obligatoires, prioritaires ; échec audité
  sans annuler l’action. Aucun appel SMTP/SMS dans une requête HTTP.
  Suppression technique des facteurs/codes lors d'une réinitialisation autorisée,
  avec audit durable et révocation de toutes les sessions.
- Secrets TOTP et clés de licence chiffrés en AES-256-GCM avec ENCRYPTION_KEY.
  ENCRYPTION_KEY : 32 octets encodés en 64 caractères hexadécimaux ; codes de secours hachés.
- Exception de livraison phase 11 : URL d’authentification chiffrée dans
  NotificationSecret, jamais dans Notification, audit ou logs ; déchiffrement worker
  uniquement, suppression après envoi/annulation/expiration. Le callback officiel
  Better Auth crée la file après son jeton ; ne jamais modifier son adaptateur.
- Aucun mot de passe de logiciel tiers stocké dans l'application.
- Jamais de données personnelles, jetons ou secrets dans les logs.
- Ne jamais lire un fichier `.env` réel ; documenter les variables dans `.env.example`.
  Les processus peuvent charger les fichiers locaux nécessaires sans en afficher le contenu.

## Git et GitHub

- Jamais de push sur main. Une branche par phase/tâche : `feat/<phase>-<sujet>`,
  `fix/<sujet>`, `chore/<sujet>` ; phase 00 : `chore/00-bootstrap`.
- Conventional Commits en anglais, petits et cohérents.
- Avant chaque push : lint, typecheck, test et build passent en local.
- Depuis la phase 05, `next build` et `npm run build` ne vérifient plus les types.
  Exécuter obligatoirement `npm run typecheck` avant tout push ; cette commande
  reste inchangée et bloquante en local comme en CI. Un build réussi seul ne suffit pas.
- PR créée avec `gh pr create`, vers main. Description : résumé, changements du schéma,
  variables ajoutées, comment tester, captures de l'interface.
- Ne jamais merger une PR : le propriétaire merge.
- Même si ton compte GitHub a des droits d'administration, tu ne merges pas,
  tu ne modifies ni les règles de protection, ni les paramètres du dépôt, ni `.github/workflows/`.
- `git push --force-with-lease` uniquement sur sa propre branche ; jamais `--force`.
- Si la CI doit évoluer, l'expliquer dans la PR, sans modifier les workflows.

## CI et production

- Runner auto-hébergé, Node.js 24. Ordre non interactif : npm ci, npx prisma generate,
  npx prisma migrate deploy, npm run lint, npm run typecheck, npm run test, npm run build.
- Seules variables applicatives fournies : DATABASE_URL, BETTER_AUTH_SECRET,
  BETTER_AUTH_URL, ENCRYPTION_KEY, avec des valeurs de test.
- `npm run test` et le build fonctionnent avec ces seules variables ; aucun service externe requis.
- Suivre `gh pr checks --watch`. En cas d'échec : `gh run view <id> --log-failed`, corriger et repousser.
- Déploiement par le job du propriétaire après merge, avec compose.prod.yml et un env-file serveur.
- Exploitation : déploiement, sauvegarde et restauration prennent le même verrou
  d'hôte `flock`. Ne jamais déclarer un snapshot restic complet avant capture
  cohérente et redémarrage vérifié. Restaurer sur des volumes vierges, comparer
  base/objets/secrets puis mettre les anciens envois en quarantaine avant réouverture.
  Pendant l'arrêt, inventorier S3 par clé/taille et reprendre les SHA-256 en base,
  sans relire les contenus ni hacher les fichiers physiques. Contrôles restic par
  sept portions après redémarrage ; contrôle mensuel des objets en service, par
  lots avec curseur et rapport privé. La restauration conserve la relecture complète.
  Les source maps serveur restent privées dans l'image ; jamais dans public/static.
- Journaux app/worker : utiliser le schéma fermé de `src/server/operations/log.ts` ;
  jamais d'exception brute, de contenu HTTP, d'identifiant métier ou de donnée personnelle.
  Toute erreur journalisée passe par le diagnostic borné (nom, code, appels et
  causes, sans message ni propriétés libres). Exception de diagnostic autorisée :
  `LOG_LEVEL=debug` inclut les messages filtrés, avec avertissement au démarrage ;
  ce mode peut encore exposer des données personnelles et doit rester temporaire.
- Seule la vivacité minimale `/api/health` est publique ; la disponibilité détaillée
  exige ADMIN. Le healthcheck worker vérifie son propre battement et sa progression.

## Méthode et définition de terminé

1. Relire AGENTS.md et docs/PROGRESS.md au début de chaque phase, proposer un plan,
   attendre sa validation avant de coder.
2. Poser une question si une information manque ; ne pas deviner.
3. Respecter le périmètre ; consigner les idées hors périmètre dans « Plus tard ».
4. Mettre à jour PROGRESS.md en fin de phase : Fait, Décisions, Points ouverts, Plus tard.
5. Couvrir les critères d'acceptation, les services et les refus d'accès par rôle avec
   des tests verts dès que ces fonctionnalités existent (authentification hors phase 00).
6. Vérifier l'interface à 375 px et 1280 px, ouvrir la PR et obtenir une CI verte.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
