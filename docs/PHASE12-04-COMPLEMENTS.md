# PR #18 — diagnostics et durée d'interruption

Compléments demandés le 10 décembre 2026, sur `feat/12-operations`, sans merge,
sans modification de workflow ni du serveur. Aucune migration ni dépendance ajoutée.

Les mesures et l'estimation de ce premier complément sont historiques. Le retrait
des relectures pendant l'arrêt, les essais de 5 Go et les piles sources privées
sont détaillés dans [PHASE12-04-VOLUME.md](PHASE12-04-VOLUME.md), qui les remplace
pour le dimensionnement de la sauvegarde.

## Erreurs diagnostiquables

Le diagnostic commun conserve le nom/classe, le code éventuel, les appels structurés
(fichier, ligne, colonne, fonction) et les causes. Les traductions SMTP/S3 conservent
désormais leur cause. Les erreurs des Route Handlers, du hook Next `onRequestError`,
du worker, des tâches, nettoyages et commandes migrate utilisent ce diagnostic.
Les erreurs métier attendues 4xx restent des réponses normales, sans log d'exception.

En `info`, aucun message ni propriété libre n'est sérialisé. En `debug`, les messages
sont filtrés et un avertissement est émis au démarrage. Il n'existait pas de filtre
général de messages : l'ancien logger supprimait l'erreur entière. Le nouveau filtre
partagé couvre emails, téléphones, IP, URL, jetons et secrets de configuration connus.
Il ne garantit pas de reconnaître toutes les données personnelles (notamment noms
propres) : debug reste temporaire, avec accès restreint aux journaux.

Treize tests ajoutés : sept cas de sérialisation/filtrage (classes Prisma, codes
PostgreSQL/SMTP/Node/S3, causes, cycles, AggregateError, limites, piles et getters
hostiles), plus six injections : Route Handler, worker et commande, en info/debug.
Le Route Handler `/api/health/ready` est appelé directement avec sa vraie fonction
GET ; un chargeur **réservé aux tests** fait échouer sa garde. Le worker échoue lors
de la création du battement ; `operations.ts prepare-backup` lors de la lecture des
nettoyages. Ce ne sont pas trois fonctions de journalisation isolées : les vrais
points d'entrée attrapent et journalisent les exceptions. Aucun endpoint ni option
d'injection n'est ajouté au produit. Les dépendances DB sont substituées dans ces
six essais ; il ne s'agit pas de six requêtes HTTP de bout en bout.

Ces six scénarios ont aussi été exécutés dans l'image migrate de production avec
les fichiers de test montés en lecture seule. Lignes réellement produites :

- Route Handler : [info](examples/phase12-04/complements/route-info.jsonl),
  [debug](examples/phase12-04/complements/route-debug.jsonl).
- Worker : [info](examples/phase12-04/complements/worker-info.jsonl),
  [debug](examples/phase12-04/complements/worker-debug.jsonl).
- Commande migrate : [info](examples/phase12-04/complements/command-info.jsonl),
  [debug](examples/phase12-04/complements/command-debug.jsonl).

Chaque erreur porte `DiagnosticProbeError`, `E_DIAGNOSTIC_PROBE`, une pile non vide
et une cause `ECONNRESET` avec sa propre pile. Les messages sont absents en info.
En debug : `Échec volontaire [EMAIL] [PHONE] [IP] [IP] [SECRET]` et
`Cause volontaire [EMAIL] [IP] [SECRET]`. L'avertissement de démarrage figure aussi
dans les fichiers debug. Les lignes sont conservées entières, sans reconstruction.

Limites : une bibliothèque qui a déjà écrit une chaîne sur stderr a perdu son
objet Error ; on journalise alors une erreur synthétique avec la pile du point
d'interception, pas une classe d'origine inventée. Les erreurs natives fatales de
Node et les journaux Docker/PostgreSQL/SeaweedFS restent des sources distinctes.

## Décomposition des 76 secondes

L'essai initial mesurait **76,256 s**. Il regroupait les deux arrêts et les trois
redémarrages/attentes ; on ne peut pas retrouver rétrospectivement leurs sous-durées.
Une nouvelle référence a donc été exécutée avec seulement le chronométrage détaillé,
puis trois essais avec les optimisations. Même fixture, mêmes images applicatives
initiales et même backend SFTP local ; les services réels sont arrêtés/restaurés.

| Étape (secondes)                |    Initial | Nouvelle référence | Optimisé, essai médian |
| ------------------------------- | ---------: | -----------------: | ---------------------: |
| Arrêt app                       | non séparé |              0,672 |                  0,619 |
| Arrêt worker                    | non séparé |              0,685 |                  0,660 |
| Enveloppe des arrêts parallèles |      0,837 |              0,710 |                  0,687 |
| Nettoyages S3                   |      2,065 |              1,998 |                  2,000 |
| Inventaire logique DB et objets |      2,238 |              2,094 |                  1,837 |
| pg_dump                         |      0,249 |              0,257 |                  0,257 |
| Arrêt SeaweedFS                 |     25,440 |             25,375 |                 16,043 |
| Manifeste et SHA-256 du volume  |      0,034 |              0,035 |                  0,031 |
| restic backup                   |      0,817 |              0,893 |                  0,857 |
| Démarrage SeaweedFS             | non séparé |              1,017 |                  0,426 |
| Attente santé SeaweedFS         | non séparé |             14,896 |                 18,692 |
| Démarrage worker                | non séparé |              2,348 |                  2,081 |
| Attente santé worker            | non séparé |              6,487 |                  1,346 |
| Démarrage app                   | non séparé |              2,329 |                  2,414 |
| Attente santé app               | non séparé |              6,460 |                  1,963 |
| Enveloppe redémarrages + santés |     43,304 |             33,710 |                 27,103 |
| **Interruption totale**         | **76,256** |         **66,263** |             **50,136** |

Les enveloppes ne s'ajoutent pas à leurs sous-étapes. L'écart entre leur somme et
le total comprend inspections Docker, copie du registre et écriture des preuves.
Publication du snapshot, rétention et contrôle restic se déroulent après réouverture.

Les trois interruptions optimisées sont **50,136 / 54,943 / 49,434 s** : médiane
50,136 s, maximum 54,943 s. Gain médian par rapport à la nouvelle référence :
**16,127 s (24,3 %)**. L'écart avec l'ancien chiffre est 26,120 s, mais les quelque
10 s de différence entre les deux références ne sont pas attribuables au correctif.
Docker Desktop et l'activité de la machine font varier notamment le démarrage S3.

Preuves horodatées : [référence](examples/phase12-04/complements/c2ef6024-de64-472e-81f6-d453d64e533b.jsonl),
[essai 1](examples/phase12-04/complements/95a9eb47-a1a2-4a42-928b-b2a684e27bc9.jsonl),
[essai 2](examples/phase12-04/complements/83f4147b-fe00-422f-8b45-b802cd5f9ff9.jsonl),
[essai 3](examples/phase12-04/complements/37c10b32-c21c-445d-b8bf-4c7da517b071.jsonl).

## Attentes réduites et cohérence

- SeaweedFS : les logs de l'arrêt de référence montrent 15 s d'attente gRPC du
  filer, puis 10 s de pré-arrêt du volume. Seul le second délai passe à zéro
  (`-volume.preStopSeconds=0`), dans notre serveur unique master/volume intégré,
  après drainage des écrivains. Le délai gRPC du filer reste intact, de même que
  la fermeture HTTP/gRPC et le flush du volume. Pas de SIGKILL Docker accepté.
- Sondes app/worker : `start_interval: 1s`, puis intervalle normal de 30 s. Même
  test de santé, mêmes délais et critères ; aucune attente aveugle ajoutée.
- Scrutation de l'état Docker : 0,5 s au lieu de 2 s, même plafond de 180 s.
- Redémarrage de l'identifiant de conteneur existant via `docker start`, après
  vérification de sa dépendance, sans réconciliation Compose superflue.
- Arrêts app/worker toujours parallèles, avec attente des deux et vérification
  des codes avant capture ; en cas de signal pendant ces arrêts, la récupération
  les attend aussi avant de redémarrer.

Sources du réglage : [serveur SeaweedFS 4.48](https://github.com/seaweedfs/seaweedfs/blob/4.48/weed/command/server.go),
[fermeture du volume](https://github.com/seaweedfs/seaweedfs/blob/4.48/weed/command/volume.go),
[healthcheck Compose](https://docs.docker.com/reference/compose-file/services/#healthcheck).

Le snapshot optimisé a été **restauré sur des volumes vierges** : 30,624 s jusqu'à
comparaison et quarantaine, sans rouvrir cette installation de test. Comparaison
positive des 47 tables, six sommes Decimal, deux séquences, 13 migrations, six
index partiels, deux CHECK, trois objets et trois catégories de secrets.
[Résultat](examples/phase12-04/complements/restore-comparison.json),
[durées](examples/phase12-04/complements/2f222be3-ef55-404f-942d-ddc00353deab.jsonl).
Le dépôt restic a été relu intégralement : aucune erreur ; un pack supplémentaire
issu du transfert interrompu est récupérable par prune, sans snapshot incomplet publié.

Deux pannes rejouées après optimisation : SIGTERM pendant un transfert SFTP réel
(objet aléatoire 32 Mio), puis code 3 après création d'un candidat réel. Dans les
deux cas : app/worker/stockage sains, précédent snapshot complet conservé ; candidat
du second cas supprimé. [Sorties](examples/phase12-04/complements/backup-failures.jsonl).

## Estimation pour 500 Mo de base et 20 Go de fichiers

**Estimation de capacité, pas un benchmark de ce volume ni une garantie serveur.**
Mo/Go sont décimaux. Le laboratoire ne mesure pas un WAN. Hypothèses explicites :

- SSD, lecture/vérification effective de chaque passe à 100 Mo/s, CPU suffisant
  pour SHA-256 et chiffrement à ce débit ; pas de concurrence disque significative.
- Volume physique SeaweedFS d'environ 20 Go, proche des objets vivants (pas de
  volumes historiques largement plus gros), peu de petits fichiers, nettoyages vides.
- Inventaire DB à 50 Mo/s : 10 s ; pg_dump à 25 Mo/s : 20 s, donc 30 s DB.
  Dump conservateur de 500 Mo ; sa compression/déduplication peut réduire le transfert.
- Enveloppe fixe 45 s (arrêts, redémarrages et santé, inspirée de la mesure locale).
  Débit distant **effectif** de 10 ou 80 Mo/s, toutes surcharges déjà déduites.
- Quotidienne : 200 Mo nouveaux, total vivant/physique 20,2 Go ; budget d'envoi
  conservateur 700 Mo, incluant jusqu'à 500 Mo de dump changé. Les métadonnées et
  le remaniement de blocs peuvent l'augmenter ; ce n'est pas seulement 200 Mo.

La durée est estimée par addition des phases séquentielles :

```text
fixe + inventaire DB + pg_dump
     + lecture S3 de TOUS les objets / débit local
     + SHA-256 du volume physique ET du dump / débit local
     + temps restic

restic : entre max(lecture/découpage local, envoi distant)
         et leur somme, selon le recouvrement réel du pipeline
```

Première : 200 s de lecture S3, 205 s de manifeste, 205 s de lecture/découpage
restic ; envoi de 20,5 Go en 2 050 s à 10 Mo/s ou 256 s à 80 Mo/s.
Quotidienne : 202 s S3, 207 s de manifeste ; hypothèse prudente de relecture restic
de 20,7 Go (207 s), car une écriture dans un gros fichier `.dat` SeaweedFS modifie
ce fichier. La déduplication réduit les octets transmis, pas nécessairement les
octets relus. Envoi de 700 Mo en 70 s ou 8,75 s.

| Débit distant effectif      | Première sauvegarde | Quotidienne, +200 Mo |
| --------------------------- | ------------------: | -------------------: |
| 10 Mo/s (80 Mbit/s utiles)  |           42–46 min |          11,5–13 min |
| 80 Mo/s (640 Mbit/s utiles) |           12–16 min |          11,5–12 min |

Les plages encadrent seulement le recouvrement lecture/envoi ; ce ne sont pas
des intervalles statistiques. Si restic évite de relire une grande partie des
fichiers inchangés, la quotidienne pourrait descendre vers 9 min dans ces hypothèses.
Mais les deux lectures de contrôle complètes (S3 puis SHA-256 physique) restent
obligatoires. Un disque à 50 Mo/s, beaucoup de petits objets, des volumes physiques
plus grands ou un upload inférieur allongent ces valeurs. Mesurer les débits réels
et le volume physique avant de choisir la fenêtre ; prévoir une marge d'exploitation
d'au moins 50 % sur l'estimation, à réviser après le premier essai serveur.

## Validation et limites

Lint, typecheck, **1 093 tests Vitest dans 49 fichiers** (110,99 s) et build passent
dans Linux isolé, avec les quatre variables applicatives de CI. Treize tests sont
ajoutés par ces compléments. Résultat de CI consigné dans la PR. ShellCheck et les neuf tests Python
des manifestes passent. Les images runtime et migrate ont été reconstruites ; les
tests d'injection ne contactent ni Brevo ni un stockage distant réel. Aucun essai
à 20 Go, sur WAN ou sur le serveur de production n'est revendiqué. Aucun changement
de schéma, de garde d'accès, d'interface ou de politique de sauvegarde cohérente.

Les nouvelles images app/worker démarrent et passent leurs
[healthchecks réels](examples/phase12-04/complements/runtime-health.jsonl).
L'inventaire dans la nouvelle image migrate interroge PostgreSQL et SeaweedFS
en debug : [stdout reste un JSON valide, avertissement sur stderr](examples/phase12-04/complements/inventory-debug.jsonl).
