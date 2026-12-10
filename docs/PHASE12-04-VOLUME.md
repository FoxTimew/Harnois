# PR #18 — sauvegardes volumineuses et piles sources

Complément du 10 décembre 2026 sur `feat/12-operations`, sans merge ni changement
de serveur ou de workflow. Aucune migration, dépendance ou variable applicative
ajoutée. Ce rapport remplace l'estimation des relectures complètes de
[PHASE12-04-COMPLEMENTS.md](PHASE12-04-COMPLEMENTS.md).

## Fenêtre d'interruption

L'inventaire hors ligne compare désormais les clés et tailles de `ListObjectsV2`
aux pièces jointes. Le manifeste v2 reprend `Attachment.sha256` ; ni GET d'objet,
ni calcul SHA-256 des fichiers physiques SeaweedFS pendant l'arrêt. Les empreintes
des tables et des secrets restent comparées. restic effectue son propre découpage
et son authentification cryptographique, une seule fois.

Après redémarrage sain : publication du snapshot complet, rétention, puis
`restic check --read-data-subset=4/7` le jeudi de cet essai (portions 1 à 7 selon
le jour). Le parcours mensuel séparé relit les objets en service, par lots de
100 objets / 256 Mo au plus, avec curseur, rapport privé et reprise quotidienne.
Il signale les écarts sans réparer ni supprimer. Une suppression légitime
concurrente est distinguée d'une corruption. Installation du timer et procédure
opérateur dans [EXPLOITATION.md](EXPLOITATION.md).

Contrôle mensuel réellement exécuté en service : **543 objets / 5 403 094 671
octets**, zéro écart, zéro suppression concurrente, **73,179 s** du premier lot à
la fin. App et worker sont restés `healthy`, contrôlés pendant et en fin de parcours.
Le délai comprend le lancement des conteneurs d'outillage entre les lots ; il
n'ajoute aucune interruption. [Résultat agrégé](examples/phase12-04/volume/online-integrity.json).

## Jeu de données et protocole

Docker Desktop Linux, volumes locaux, SFTP dans un autre conteneur sur le même
hôte ; ce n'est pas une mesure de réseau distant. PostgreSQL 17, SeaweedFS 4.48,
restic 0.20.0. Les pièces synthétiques sont des PDF valides de **10 000 000 octets**,
avec données aléatoires peu compressibles intégrées, références Attachment,
SHA-256 et parent Invoice ; dix pièces par facture. Le script
`tests/operations/seed-volume.ts` exige `harnois_test` et les identités fictives du
laboratoire. Il ne fait pas partie du seed de démonstration.

Premier essai : 500 PDF = **5 000 000 000 octets**, puis 20 nouveaux = **200 000 000**,
en plus des trois petites pièces de la fixture initiale. Interruption : 227,452 s
puis 236,394 s. Des exports d'images et tests concurrents ont perturbé le disque
(pression I/O Linux mesurée jusqu'à 69 %). Ces chiffres sont conservés comme
contre-exemple de contention, pas comme référence de dimensionnement.

Essai de référence repris en série, sans compilation/test/restauration concurrents,
vers un **nouveau dépôt SFTP vide** : les 520 PDF existants (5,2 Go), puis 20 autres
(200 Mo, total 5,4 Go). Les autres applications du PC restent en service. Les
fichiers viennent d'être écrits : le cache de données est chaud ; un passage
supplémentaire à froid est distingué ci-dessous. Les Go/Mo de données sont décimaux.

### Durées de la référence, en secondes

| Étape                                  | Première, 5,2 Go | Quotidienne, +200 Mo |
| -------------------------------------- | ---------------: | -------------------: |
| Arrêt app                              |            1,637 |                0,850 |
| Arrêt worker, en parallèle             |            1,858 |                0,967 |
| Enveloppe arrêt des écrivains          |            1,886 |                0,997 |
| Nettoyages S3                          |            6,009 |                2,781 |
| Inventaire logique et liste clé/taille |            4,482 |                2,646 |
| pg_dump                                |            0,631 |                0,350 |
| Arrêt SeaweedFS                        |           15,815 |               15,466 |
| Manifeste sans lecture des contenus    |            0,042 |                0,035 |
| restic backup, enveloppe script        |          111,329 |                7,139 |
| Redémarrage stockage                   |            0,992 |                0,390 |
| Attente santé stockage                 |           27,072 |               14,513 |
| Redémarrage worker                     |            7,083 |                0,583 |
| Attente santé worker                   |            1,560 |                1,417 |
| Redémarrage app                        |            0,887 |                0,684 |
| Attente santé app                      |            2,096 |                2,131 |
| **Interruption réelle totale**         |      **181,469** |           **50,947** |
| Publication, hors interruption         |            0,786 |                0,761 |
| Rétention, hors interruption           |            0,776 |                0,724 |
| Contrôle restic 4/7, hors interruption |            3,669 |                2,653 |

Les enveloppes et sous-étapes ne s'additionnent pas toutes : les arrêts sont
concurrents et les appels Docker intermédiaires sont inclus dans le total réel.
Aucune attente de santé n'est remplacée par un délai fixe supposé suffisant.

### Statistiques restic réelles

| Compteur                                           |      Première |   Quotidienne |
| -------------------------------------------------- | ------------: | ------------: |
| Fichiers nouveaux                                  |           106 |            16 |
| Modifiés                                           |             0 |            46 |
| Inchangés                                          |             0 |            44 |
| Octets logiques traités (`total_bytes_processed`)  | 5 202 955 676 | 5 402 991 361 |
| Octets nouveaux avant empaquetage (`data_added`)   | 5 203 216 607 |   208 299 530 |
| Octets ajoutés empaquetés (`data_added_packed`)    | 5 202 999 728 |   207 877 965 |
| Durée propre restic                                |     111,310 s |       7,110 s |
| Taille réelle dépôt SFTP, `du -sb` après entretien | 5 203 182 686 | 5 411 070 668 |

Les compteurs portent sur les **fichiers physiques**, pas sur les PDF S3.
`total_bytes_processed` inclut les fichiers inchangés : il ne mesure ni les
lectures physiques du disque, ni les octets transmis. Le champ `data_size` des
événements détaillés restic mesure les nouveaux blocs, pas la taille du fichier.
Le rapport croise donc ces événements avec `stat` des fichiers SeaweedFS.

Les **sept fichiers `harnois-files_1.dat` à `_7.dat` ont tous changé** :
682 879 976 ; 811 088 256 ; 752 595 520 ; 760 652 760 ; 819 705 280 ;
836 484 096 ; 738 732 560 octets. Ils sont relus en entier par restic pour
recalculer ses frontières de blocs, même si leurs nouveaux blocs n'occupent
qu'environ 208 Mo. Les `.idx`, LevelDB et autres fichiers physiques nouveaux ou
modifiés portent le total relu depuis le volume à **5 402 200 552 octets** pour
59 fichiers. Les fichiers physiques inchangés sont reconnus par leurs métadonnées
et ne sont pas relus ; dump, inventaire et manifeste sont également sauvegardés.
Liste vérifiable : [daily-physical-files.json](examples/phase12-04/volume/daily-physical-files.json).
Le nombre d'objets ajoutés ne permet donc pas, seul, de prédire le coût quotidien.

### Passage supplémentaire avec cache Linux écarté

Après 20 PDF supplémentaires (+200 Mo, total 5,6 Go), un wrapper de test appelle
`posix_fadvise(POSIX_FADV_DONTNEED)` sur les seuls fichiers du volume fictif, après
l'arrêt SeaweedFS et avant restic. Aucun `drop_caches` global, aucune lecture de
contenu ni empreinte supplémentaire. Le compteur Linux `ru_inblock × 512` du
processus restic et de ses enfants confirme **5 603 553 280 octets lus au niveau
bloc**, et non un simple parcours de métadonnées. Le cache éventuel de l'hôte
Windows/SSD n'a pas été purgé : il ne s'agit pas d'une garantie de disque physique
entièrement froid. [Preuve I/O](examples/phase12-04/volume/cold-io.json).

- Interruption : **56,754 s** ; arrêts app/worker en parallèle 1,077 s, nettoyage
  2,429 s, inventaire 2,214 s, dump 0,257 s, arrêt stockage 15,575 s, manifeste
  0,031 s, enveloppe restic 8,768 s, redémarrages et santé 25,090 s.
- Restic : **18 nouveaux / 46 modifiés / 44 inchangés**, 108 fichiers,
  **5 603 024 681 octets traités**, **209 426 351 octets ajoutés** avant empaquetage,
  **208 871 789 après**, durée propre **8,316 s**.
- Le wrapper n'entre pas dans les scripts de production. Il sert uniquement à
  qualifier la mesure et à ne pas confondre cache Linux chaud et absence de relecture.

### Extrapolation à 20 Go

La première sauvegarde transfère tout : 5,203 Go empaquetés en 111,310 s, soit
environ **46,7 Mo/s** dans ce laboratoire SFTP. À 20 Go : environ **428 s de capture**

- 45 à 70 s de coûts fixes observés, soit **8 à 9 min** avec une base comparable.
  Prévoir **9 à 10 min** si l'on réserve 30 à 60 s au traitement d'une base de 500 Mo.
  Cette réserve PostgreSQL est une hypothèse de dimensionnement, pas une mesure :
  le test volumineux porte sur les fichiers, pas sur une base de 500 Mo.

Pour une quotidienne, tous les `.dat` peuvent être modifiés. Le passage à froid
donne 5,603 Go en 8,316 s (lecture, découpage et transfert de 209 Mo compris).
En majorant par une règle de trois sur **tout** ce travail :
`8,316 × 20 / 5,603 = 29,7 s`, plus **45 à 70 s** fixes, soit environ **1 min 15 à
1 min 40** avec la petite base du test. Cette majoration inclut même une hausse
fictive du transfert, alors que le scénario quotidien conserve 200 Mo nouveaux.
Avec la réserve de 30 à 60 s pour la base de 500 Mo, retenir **2 à 3 min**, puis
une fenêtre d'exploitation prudente de **2 à 4 min**, à confirmer sur le serveur.

Ce n'est pas un SLA : sur un disque à 100 Mo/s, les seules relectures de 20 Go
prennent environ 200 s ; sur un lien à 10 Mbit/s, envoyer 209 Mo prend au moins
167 s. Les tâches concurrentes peuvent encore dégrader ces chiffres, comme le
premier essai l'a démontré. Seuil de réévaluation retenu : interruption > 5 min
sur trois passages, ou dépassement de la fenêtre métier. L'alternative en ligne,
avec suspension de **toutes** les suppressions puis copie des objets immuables
liés au dump, est documentée dans EXPLOITATION.md **sans implémentation**.

## Restauration réelle sur volumes vierges

Le snapshot quotidien de **5,4 Go / 543 objets** a été restauré depuis SFTP.
Le premier essai avait détecté une course du healthcheck PostgreSQL : le serveur
temporaire d'initdb acceptait une connexion par socket avant son arrêt interne.
Le contrôle utilise maintenant TCP en développement et en production. L'essai
a été repris depuis des volumes vides, sans contourner les contrôles de restauration.

| Étape                                               | Second essai réussi |
| --------------------------------------------------- | ------------------: |
| restic restore avec `--verify`                      |           154,736 s |
| Vérification du manifeste et tailles physiques      |             0,092 s |
| Création des conteneurs/volumes                     |            15,992 s |
| Copie du stockage restauré                          |           105,395 s |
| Premier démarrage PostgreSQL définitif              |            23,313 s |
| pg_restore                                          |            14,152 s |
| Démarrage du stockage S3                            |            24,651 s |
| Inventaire intégral, GET et SHA-256 de chaque objet |            22,369 s |
| Comparaison                                         |             0,043 s |
| Quarantaine des envois et révocation des sessions   |             2,868 s |
| **Total jusqu'à la validation opérateur**           |       **369,488 s** |

Les **47 tables**, sommes exactes, séquences, migrations, six index partiels,
deux CHECK, 543 objets avec taille/SHA-256 et trois catégories de secrets chiffrés
sont identiques. La comparaison précède les changements intentionnels de reprise.
Après réouverture du laboratoire : zéro session ancienne, zéro envoi en attente,
deux envois incertains en quarantaine, aucun ancien email envoyé. Preuves :
[restore-comparison.json](examples/phase12-04/volume/restore-comparison.json) et
[restore-stages.jsonl](examples/phase12-04/volume/restore-stages.jsonl).
La durée de restauration ne fait pas partie de la fenêtre d'arrêt d'une sauvegarde.

Les deux pannes ont été rejouées après ce changement, sur le jeu volumineux :
SIGTERM pendant un vrai transfert SFTP limité pour l'essai, puis code restic 3
injecté **après création effective d'un candidat**. Dans les deux cas, application,
worker et stockage sont redevenus sains ; aucun `pending` n'a été publié, le
candidat du second essai a été supprimé et le précédent snapshot complet conservé.
[Résultats réels](examples/phase12-04/volume/failure-results.jsonl). Une coupure
électrique/SIGKILL reste distincte : aucun trap ne peut alors garantir le redémarrage.

## Piles sources de production

Next produit les maps serveur ; esbuild produit celles du worker et des commandes
bundlées. `NODE_OPTIONS=--enable-source-maps` est dans l'image runtime. Le diagnostic
consulte explicitement l'API native `module.findSourceMap`, nécessaire parce que
Next remplace `Error.prepareStackTrace` par un formateur non remappé. Un test
reproduit ce remplacement et exige le fichier TypeScript et sa ligne d'origine.

Erreur volontaire réelle : clé de chiffrement invalide, dans des conteneurs
isolés sans réseau, sans route de test ni commutateur ajouté en production.
Les deux lignes complètes sont dans
[app-source-error.jsonl](examples/phase12-04/volume/app-source-error.jsonl) et
[worker-source-error.jsonl](examples/phase12-04/volume/worker-source-error.jsonl).
Le mode info ne contient pas le message ; le code est absent car cette exception
Error n'en fournit pas. Les cadres Harnois sont `src/server/env.ts:194`,
`src/instrumentation.ts:11` et `src/server/worker/index.ts:18`.

Contrôle HTTP réel : `/login` = 200 ; une map serveur existante sous
`/_next/server/instrumentation.js.map`, `/.next/server/instrumentation.js.map`,
`/_next/worker/worker.mjs.map` et `/src/server/env.ts` = **404**. Aucun en-tête
SourceMap/X-SourceMap. **910 maps serveur et quatre maps worker privées**, zéro
map dans public/static ; 52 653 624 octets de maps privées. Preuve :
[maps-private.json](examples/phase12-04/volume/maps-private.json).
`productionBrowserSourceMaps=false` et le build refuse un `.map` public.

Image avant : **352 393 338 octets** ; après : **419 027 553**, soit **+66 634 215**
(+63,55 Mio, +18,9 %). Taille Docker non compressée, même base et mêmes dépendances ;
la différence comprend les maps et les artefacts serveur régénérés. Npm, npx et
corepack restent absents.

Cinq démarrages froids par combinaison dans la **même nouvelle image**, avec
`--no-enable-source-maps` puis `--enable-source-maps`, jusqu'à l'erreur volontaire.
Pic RSS de `process.resourceUsage().maxRSS`, en Mio :

| Processus | Sans, min / médiane / max | Avec, min / médiane / max | Écart médian |
| --------- | ------------------------: | ------------------------: | -----------: |
| App       |     89,95 / 90,63 / 90,82 |  101,66 / 101,73 / 102,06 |       +11,10 |
| Worker    |  102,21 / 102,38 / 102,82 |  107,98 / 108,32 / 108,77 |        +5,95 |

[Mesures brutes](examples/phase12-04/volume/source-map-memory.json). Ce sont des
pics de démarrage/diagnostic, **pas** une mesure de charge métier ou des traitements
simultanés de photos. Les maps peuvent être chargées progressivement selon les
chemins d'erreur ; conserver la marge mémoire documentée.

## Validation et limites

- **1 104 tests Vitest / 51 fichiers**, tous verts sur PostgreSQL vierge en
  conteneur Linux, avec les seules quatre variables applicatives de CI ; durée
  101,26 s. Lint, typecheck et build réussis. Aucun délai de test ni configuration
  Vitest modifié. Un premier passage avec I/O concurrentes avait dépassé des
  délais et utilisé une base de test résiduelle ; la validation finale a été
  reprise sur une base neuve, sans cette contention.
- **11 nouveaux tests Vitest** : six cas d'inventaire (aucune lecture de contenu,
  surplus/manque/taille/doublon et restauration avec hash), quatre cas PostgreSQL
  du contrôle en ligne (écarts, suppression concurrente, reprise/plafond d'objets,
  plafond d'octets), un cas de remappage malgré un formateur Error personnalisé.
  Ces dix tests d'inventaire utilisent un lecteur S3 simulé ; les essais de volume,
  restauration et contrôle mensuel ci-dessus utilisent **le vrai SeaweedFS**.
- **14 tests Python**, dont cinq nouveaux : absence de hash physique, manifeste
  issu des empreintes en base, cohérence du manifeste v2, fichier physique inattendu,
  compatibilité et contrôle complet des archives v1. ShellCheck vert.
- Images runtime et migrate finales reconstruites ; app/worker `healthy` sur la
  même image `sha256:82184c3bc45c63f1353d30cff51ce4f18e79eff6ca4693f70e4c2ee314e8d027`.
  Inventaire migrate réel après les essais : 47 tables, 564 objets (le jeu à 5,6 Go
  et un objet technique de 32 Mio réservé à l'injection de panne). Sortie JSON
  intacte et avertissement debug séparé sur stderr.
- Les envois restaurés sont restés en quarantaine ; aucun email ancien envoyé.
  L'application source est restée en service pendant le contrôle mensuel.

Pas de mesure physique de **20 Go**, de **base PostgreSQL 500 Mo**, de réseau WAN,
ni d'installation des timers sur le serveur. Le cache de l'hôte/SSD n'a pas été
purgé. La mémoire mesurée concerne le démarrage/diagnostic, pas une charge métier
maximale. Aucune sauvegarde en ligne mise en œuvre ; elle reste une proposition
documentée pour une future évolution. Aucun écran modifié.
