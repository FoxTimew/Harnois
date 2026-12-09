# Auto-héberger Harnois

Harnois accepte votre domaine, votre DNS et votre reverse proxy. Nginx est un
exemple, pas une dépendance. Utiliser un fichier d'environnement hors Git et
`docker compose --env-file /chemin/installation.env -f compose.prod.yml`.
Choisir le nom de projet avec `-p`. Voir le README pour build, migration et démarrage.

`BETTER_AUTH_URL` définit l'origine publique HTTPS (HTTP permis uniquement sur
localhost). Déclarer chez les fournisseurs OAuth cette origine suivie de
`/api/auth/callback/google` ou `/api/auth/callback/microsoft`. Changer de domaine
change le rpID WebAuthn : prévoir le réenrôlement décrit dans AUTHENTICATION.md.
Les noms d'organisations se configurent dans les référentiels, pas dans le code.

## Confiance proxy

`TRUSTED_PROXY_IP_HEADER=none` est le défaut sûr : tout en-tête d'adresse fourni par
un navigateur est ignoré. Un avertissement sans donnée personnelle est écrit au
démarrage et un bandeau est visible des ADMIN sur le tableau de bord et les pages
d'administration. Les compteurs anonymes sont alors partagés par endpoint.

Valeurs possibles :

- `x-real-ip` : une seule adresse IPv4/IPv6 valide, remplacée par votre proxy ;
- `x-forwarded-for` : dernier élément uniquement, **un seul proxy** devant l'app.
  Une valeur finale vide/invalide ne provoque jamais de repli vers la gauche ;
- `none` : aucun en-tête fiable.

L'application doit être joignable **uniquement par le proxy**. Garder la liaison
loopback par défaut lorsque le proxy tourne sur le même hôte ; sinon utiliser
un réseau privé et un filtrage qui n'autorise que ce proxy. Ne jamais activer
la confiance dans un en-tête sur un port publiquement accessible.

Avec un CDN ou un équilibreur devant le proxy local, ne pas utiliser notre mode
X-Forwarded-For : il n'explore pas plusieurs sauts. Le proxy local doit rétablir
l'adresse client à partir d'une liste précise d'amonts fiables, puis remplacer
X-Real-IP. Maintenir à jour les plages officielles du CDN ; ne jamais faire
confiance à toutes les adresses. Aucun nombre de sauts n'est configurable.

## Limites anonymes

Les compteurs sont persistés en PostgreSQL. La limite par email utilise une
fenêtre fixe depuis sa première tentative ; le limiteur HTTP natif de Better Auth
réinitialise son compteur après une fenêtre sans requête comptée.
Une adresse absente/invalide utilise aussi le plafond partagé, même si un mode
proxy est configuré. Les en-têtes non choisis n'offrent aucun contournement.

| Endpoint                                      | IP fiable, par adresse | Sans IP fiable, partagé |
| --------------------------------------------- | ---------------------- | ----------------------- |
| Connexion email / OAuth                       | 10 / minute            | 300 / minute            |
| Inscription sur invitation                    | 5 / 10 minutes         | 100 / 10 minutes        |
| Préparation d'invitation                      | 5 / 10 minutes         | 100 / 10 minutes        |
| Envoi vérification / demande réinitialisation | 3 / 15 minutes         | 100 / 15 minutes        |
| Vérification email / réinitialisation         | 10 / 10 minutes        | 300 / 10 minutes        |
| Callback OAuth                                | 20 / minute            | 600 / minute            |
| Autres endpoints Better Auth                  | 120 / minute           | 1 200 / minute          |

Dans les deux modes : connexion limitée à 10 tentatives par email normalisé en
15 minutes (succès : compteur remis à zéro), envois de vérification et demandes
de réinitialisation à 3 par email et par endpoint en 15 minutes. MFA : cinq échecs
en 15 minutes, blocage 15 minutes. Ne pas utiliser `disableIpTracking`, qui
désactive également le limiteur HTTP de Better Auth.

Sources : [Better Auth](https://better-auth.com/docs/concepts/rate-limit).
En développement/test, Better Auth utilise son adresse loopback de remplacement ;
le plafond partagé reste identique. Ce n'est pas une adresse réelle du visiteur.

## Exemples de proxies

Remplacer domaine, amont et certificats. Ces extraits décrivent la confiance IP ;
compléter TLS, limites d'envoi et politique de journaux selon FILES.md et
AUTHENTICATION.md. Aucun journal ne doit contenir corps, jetons ou URL sensibles.
Les accès S3 restent privés et ne sont jamais publiés par le proxy.

### Nginx

Utiliser le générateur du dépôt avec vos paramètres, et
`TRUSTED_PROXY_IP_HEADER=x-real-ip`. Dans le bloc qui relaie la requête :

```nginx
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $remote_addr;
proxy_pass http://127.0.0.1:3000;
```

Avec un équilibreur fiable en amont, ajouter au serveur Nginx, en remplaçant
l'adresse de documentation par la véritable adresse du seul amont autorisé :

```nginx
set_real_ip_from 192.0.2.10;
real_ip_header X-Forwarded-For;
real_ip_recursive on;
```

Le module real_ip doit être disponible. Les en-têtes relayés restent ceux du
premier extrait. [Documentation Nginx](https://nginx.org/en/docs/http/ngx_http_realip_module.html).

### Caddy

Pour un proxy direct, avec `TRUSTED_PROXY_IP_HEADER=x-real-ip` :

```caddyfile
harnois.example.com {
    reverse_proxy 127.0.0.1:3000 {
        header_up X-Real-IP {client_ip}
    }
}
```

Avec un amont fiable, ajouter le bloc global suivant en remplaçant son adresse :

```caddyfile
{
    servers {
        trusted_proxies static 192.0.2.10/32
        trusted_proxies_strict
        client_ip_headers X-Forwarded-For
    }
}
```

[Documentation Caddy](https://caddyserver.com/docs/caddyfile/options).

### Traefik

Pour un proxy direct, choisir `TRUSTED_PROXY_IP_HEADER=x-forwarded-for`.
Configuration statique (certificats à configurer séparément) :

```yaml
entryPoints:
  websecure:
    address: ":443"
    forwardedHeaders:
      insecure: false
      trustedIPs: []
providers:
  file:
    filename: /chemin/harnois-routing.yml
```

Configuration dynamique :

```yaml
http:
  routers:
    harnois:
      rule: "Host(`harnois.example.com`)"
      entryPoints: [websecure]
      service: harnois
      tls: {}
  services:
    harnois:
      loadBalancer:
        servers:
          - url: "http://127.0.0.1:3000"
```

L'adresse amont doit être joignable depuis Traefik ; adapter le réseau si les
services sont conteneurisés. Avec un CDN, préférer le rétablissement explicite
de l'adresse client et X-Real-IP décrit ci-dessus ; ne pas activer
`forwardedHeaders.insecure`.
[Documentation Traefik](https://doc.traefik.io/traefik/reference/install-configuration/entrypoints/).

## Vérification de l'installation

Tester une requête qui forge X-Real-IP et X-Forwarded-For : elle doit rester
attribuée à l'adresse observée par votre proxy. Vérifier aussi qu'un poste client
ne peut pas accéder directement au port applicatif. Pour un déploiement utilisant
le modèle Nginx du dépôt, ajouter `TRUSTED_PROXY_IP_HEADER=x-real-ip` au fichier
d'environnement puis recréer le service app. Aucun changement de serveur n'est
effectué par les scripts applicatifs.

## Préfixe du matériel

`ASSET_TAG_PREFIX` vaut `HRN` par défaut. Il accepte 1 à 12 lettres ASCII ou chiffres,
normalisés en majuscules. Le tiret est ajouté par le générateur. Une modification
ne renomme aucun équipement existant et ne réinitialise pas la séquence.
L'aperçu d'import montre le préfixe et réserve le numéro à la confirmation ; si
le préfixe change entre ces étapes, un nouvel aperçu est nécessaire.

Les chemins des modèles Nginx/logrotate sont des exemples : adapter ensemble les
journaux, le chemin du binaire Nginx et son PID avant installation. Garder le
répertoire des erreurs `root:root 0700`, la rotation quotidienne (7 fichiers),
USR1 puis test de configuration et recharge gracieuse.

## Email et worker

Depuis la phase 11, `docker compose … up -d` démarre app **et** worker, sans profil.
Ne pas limiter cette commande au service app. Le worker n'expose aucun port et ne
nécessite aucune règle Nginx supplémentaire. Voir [NOTIFICATIONS.md](NOTIFICATIONS.md)
pour la file, les horaires, le diagnostic et les commandes manuelles.

Configuration SMTP minimale dans le fichier d'environnement hors Git : SMTP_HOST,
SMTP_PORT, SMTP_FROM, SMTP_SECURE et SMTP_REQUIRE_TLS. SMTP_USER/SMTP_PASSWORD sont
soit tous deux absents (Mailpit local), soit tous deux renseignés. Exemple de relais
Brevo, à remplacer par vos propres expéditeur vérifié et identifiants SMTP :

```dotenv
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_REQUIRE_TLS=true
SMTP_FROM=notifications@votre-domaine.example
SMTP_FROM_NAME=Harnois
SMTP_USER=<identifiant SMTP du relais>
SMTP_PASSWORD=<clé SMTP du relais>
SMS_PROVIDER=none
NOTIFICATION_RETENTION_DAYS=90
WORKER_CONCURRENCY=2
```

La clé SMTP n'est pas la clé API Brevo. Pour un autre relais, utiliser ses paramètres
TLS et d'authentification. Après modification, recréer app et worker avec le même
`--env-file`. Sans SMTP, les emails restent FAILED/SMTP_NOT_CONFIGURED avec zéro
tentative. Après configuration, un ADMIN récemment vérifié peut relancer ces échecs
par lots de 100 ; une invitation expirée est annulée, pas envoyée.

SMS facultatif : SMS_PROVIDER=brevo, BREVO_API_KEY, BREVO_SMS_SENDER. Le téléphone
E.164 vient de l'employé lié ; aucun numéro de remplacement. Plage silencieuse
20 h–08 h Europe/Paris par défaut, personnalisable. Sans fournisseur : aucun SMS ni
contrôle SMS dans l'interface.

Paramètres du relais : [documentation officielle Brevo](https://help.brevo.com/hc/en-us/articles/7924908994450-Send-transactional-emails-using-Brevo-SMTP).
