# Intégration à l'API Gateway (Kong) — Commande

> À copier dans le repo `order` sous `docs/API-GATEWAY.md`. Fiche maintenue dans le repo
> `GoodFoodTeam2/gateway` (`docs/integration/`), avec `kong.yml`. Dernière mise à jour : 20/11/2026.

Le microservice Commande est exposé par Kong sous **`/order/`** : `http://localhost:8000/order/v1/...` → `http://order:3000/v1/...`.

## Ce qu'il faut faire dans ce repo

- [x] Ajouter le réseau `goodfood` (alias `order`) dans `docker-compose.yml` (bloc ci-dessous).
- [x] Vérifier que `enableCors` n'est pas activé (aujourd'hui : non activé, à garder ainsi).
  Rappel dans `src/app.setup.ts`, vérifié par les tests.
- [x] Écrire `X-Kong-Request-Id` dans les logs de chaque requête
  (`src/common/request-logger.middleware.ts`, `request_id=` dans chaque ligne `[HTTP]`).
- [ ] Répondre à l'équipe gateway sur la limite de débit du panier (section suivante).
- [x] README : section « Accès par Kong » (URL `http://localhost:8000/order/v1/...`).

Fait en plus pour respecter les règles ci-dessous :

- `GET /v1/health` (règle 2) : 200 si le service et MongoDB répondent, 503 sinon. La route
  `GET /` du gabarit Nest, hors `/v1` (règle 1), est supprimée.
- `TRUST_PROXY` (en-têtes `X-Forwarded-*`) : `1` dans `docker-compose.yml`, l'adresse IP
  conservée dans le journal d'audit des commandes est celle du client et non celle de Kong.

## Points propres à la Commande

**Webhook Stripe — `POST /v1/payments/webhook`**

- URL publique à déclarer chez Stripe : `https://<domaine de Kong>/order/v1/payments/webhook`.
  En local avec la CLI Stripe : `stripe listen --forward-to localhost:8000/order/v1/payments/webhook`
  (ou directement `localhost:3001/v1/payments/webhook`).
- Kong ne modifie pas le corps de la requête : la vérification de `Stripe-Signature` sur le
  corps brut continue de fonctionner.
- Kong l'expose sur une **route dédiée, sans limite de débit** (service `order-payment-webhook`,
  chemin exact) : Stripe envoie depuis quelques adresses seulement, un `429` retarderait la
  confirmation des paiements. Elle n'aura pas non plus la future vérification des jetons.
- Seul ce chemin exact est concerné : un sous-chemin, ou une autre route de paiement (comme
  `POST /v1/orders/:orderId/payments`, appelée par le front), reste dans la limite des écritures.
- Changement du chemin du webhook : prévenir l'équipe gateway (la route Kong porte le chemin exact).

**Panier — `POST /v1/cart/items`, `PATCH` / `DELETE /v1/cart/items/:itemId`, `DELETE /v1/cart`**

Ces écritures comptent dans la limite de 30 par minute et par IP. Un client qui remplit vite
son panier, ou plusieurs clients derrière une même IP, peuvent l'atteindre. À décider avec
l'équipe gateway : exclure `/v1/cart` de la limite, ou relever le seuil.

**Routes d'administration** : `/v1/back-office/orders/...` — déjà conformes à la règle 3.

## Comment Kong route les requêtes

```
Client ──► http://localhost:8000/<préfixe>/v1/...  ──►  Kong  ──►  http://<alias>:<port interne>/v1/...
```

| Microservice | Repo | Préfixe public | Alias réseau | Port interne |
| --- | --- | --- | --- | --- |
| Auth | `auth` | `/auth/` | `auth` | 8080 *(proposé)* |
| Catalogue | `catalogue` | `/catalogue/` | `catalogue` | 3000 |
| Commande | `order` | `/order/` | `order` | 3000 |
| Livraison | `delivery` | `/delivery/` | `delivery` | 3002 |
| Reporting | `reporting` | `/reporting/` | `reporting` | 8080 *(proposé)* |

Kong **retire le préfixe** avant de transmettre : `GET /catalogue/v1/restaurants/42` arrive
au Catalogue en `GET /v1/restaurants/42`. Le service ne connaît jamais son préfixe, et une
nouvelle route ajoutée dans le service est accessible par Kong sans rien changer dans
`kong.yml`.

## Rattacher l'API au réseau `goodfood`

Dans `docker-compose.yml`, ajouter le réseau au service `api` (en gardant `default`, sinon
l'API ne joint plus sa base) et le déclarer en bas du fichier :

```yaml
services:
  api:
    # ... (inchangé)
    networks:
      default:
      # Réseau partagé avec l'API Gateway (repo gateway) : Kong joint l'API sous ce nom,
      # sur le port interne du conteneur.
      goodfood:
        aliases:
          - order

# Réseau partagé par les microservices et Kong, déclaré sous le même nom dans chaque repo :
# créé par le premier projet démarré, quel qu'il soit (pas de « docker network create »).
networks:
  goodfood:
    name: goodfood
```

Vérifier :

```bash
docker compose up -d                      # dans ce repo
docker compose up -d                      # dans le repo gateway
curl http://localhost:8000/order/v1/health
```

## Règles pour écrire les routes

1. **Routes versionnées** : `/v1/<ressource>`, en minuscules et en kebab-case
   (`/v1/delivery-slots`, `/v1/cart/items`). Jamais de route hors `/v1/...`, sauf la doc (`/docs`).
2. **Santé** : `GET /v1/health`, sans authentification, `200` si le service et sa base
   répondent, `503` sinon. Kong et l'orchestrateur s'en servent.
3. **Administration** (franchisé, administrateur) : toutes ces routes sous
   **`/v1/back-office/...`** (déjà le cas dans le Catalogue et la Commande). Kong s'appuiera
   sur ce chemin pour réserver ces routes aux rôles autorisés (SCRUM-109, seconde partie) :
   une route d'administration ailleurs ne serait pas protégée par Kong.
4. **Webhooks** (appelés par un prestataire externe, sans jeton) : `/v1/<sujet>/webhook`, et
   **prévenir l'équipe gateway**. Kong leur donne une route dédiée sur le chemin exact, sans
   limite de débit ni vérification des jetons (modèle : webhook Stripe de la Commande).
5. **Pas de CORS dans le service** (`enableCors`, `UseCors`...) : Kong le gère. Le faire
   deux fois envoie les en-têtes en double et le navigateur rejette la réponse.
6. **URL absolues** (en-tête `Location`, liens) : elles doivent inclure le préfixe public.
   Le lire dans l'en-tête `X-Forwarded-Prefix` (ex. `/order/`) plutôt que de l'écrire en dur.
7. **Format d'erreur** des services : `{"statusCode", "message", "error"}`. Les erreurs
   produites par Kong lui-même ont un autre format : `{"message", "request_id"}`
   (`404` route inconnue, `429` limite de débit, `502` / `503` service injoignable).

## En-têtes reçus de Kong

| En-tête | Contenu | À faire dans le service |
| --- | --- | --- |
| `Authorization` | transmis tel quel | continuer à vérifier le jeton (Kong ne remplace pas ce contrôle) |
| `X-Kong-Request-Id` | identifiant unique de la requête, aussi dans le journal de Kong et renvoyé au client | **l'écrire dans les logs** de la requête (traçabilité, ENF-11) |
| `X-Forwarded-For`, `X-Real-IP` | adresse IP du client | faire confiance à ces en-têtes uniquement derrière Kong (trust proxy) |
| `X-Forwarded-Proto`, `X-Forwarded-Host`, `X-Forwarded-Port` | URL d'origine | construction d'URL absolues |
| `X-Forwarded-Prefix` | préfixe retiré (ex. `/catalogue/`) | construction d'URL absolues |
| `X-Forwarded-Path` | chemin d'origine complet | — |

Kong retire du journal `Authorization`, `Cookie`, `X-Api-Key` et `Set-Cookie`. Un nouvel
en-tête sensible (clé, jeton) doit être signalé à l'équipe gateway pour être retiré aussi.

## Limite de débit (SCRUM-109)

| Requêtes | Limite | Au-delà |
| --- | --- | --- |
| écritures (`POST`, `PUT`, `PATCH`, `DELETE`) sous `/auth/` | 10 / minute / adresse IP | `429` de Kong, sans appel au service |
| écritures sous `/order/` | 30 / minute / adresse IP | idem |
| `POST /order/v1/payments/webhook` (Stripe) | non limité (route dédiée) | |
| tout le reste | non limité | |

Le `429` porte `Retry-After` (secondes à attendre). Seuils provisoires : une route d'écriture
appelée souvent par un même utilisateur doit être signalée à l'équipe gateway.

## Appels entre services

Un service qui appelle un autre service le fait **directement sur le réseau `goodfood`**,
pas par Kong : `http://catalogue:3000/v1/...`, `http://order:3000/v1/...`. Passer par Kong
appliquerait la limite de débit et, plus tard, la vérification des jetons utilisateur.

## Ports (développement)

| Brique | Port interne (conteneur) | Port sur la machine | Autres ports sur la machine |
| --- | --- | --- | --- |
| Kong (proxy) | 8000 | **8000** | 18000 (tests du repo `gateway`) |
| Catalogue | 3000 | 3000 | PostgreSQL 5433, Adminer 8081 |
| Commande | 3000 | 3001 | MongoDB 27018, Mongo Express 8082, RabbitMQ 5672 / 15672 |
| Livraison | 3002 | 3002 | MongoDB 27019, Mongo Express 8083, RabbitMQ 5673 / 15673 |
| Auth | 8080 *(proposé)* | 3003 *(proposé)* | à choisir hors des ports ci-dessus |
| Reporting | 8080 *(proposé)* | 3004 *(proposé)* | à choisir hors des ports ci-dessus |
| front-admin (Vite) | — | 5173 | |
| front-web | — | 5174 *(proposé)* | |

- **Kong appelle le port interne** du conteneur, via le réseau `goodfood`. Le port sur la
  machine ne sert qu'aux accès directs en développement (Swagger, tests, débogage).
- Deux services peuvent avoir le même port interne (Catalogue et Commande : 3000) ; seuls les
  ports sur la machine doivent être uniques.
- Tout nouveau port sur la machine : vérifier ce tableau et le mettre à jour (repo `gateway`).

## Quand faut-il modifier Kong ?

Rien à faire dans `kong.yml` pour une nouvelle route classique : le préfixe la couvre déjà.
Ouvrir une issue ou une PR dans le repo `gateway` (avec les tests de `tests/smoke.sh`) pour :

- un nouveau microservice, un changement d'alias ou de port interne ;
- un webhook ou une route d'écriture appelée souvent (exclusion de la limite de débit) ;
- une route sensible à protéger davantage ;
- un nouvel en-tête sensible à retirer du journal ;
- une nouvelle origine pour le CORS (fronts).
