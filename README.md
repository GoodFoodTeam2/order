# GoodFood — Microservice Commande

Microservice **Commande** du projet de refonte e-commerce **GoodFood**.
Il gère le panier, la validation des commandes et le paiement en ligne, et les expose
aux autres briques du SI via l'API Gateway (Kong).

> Contexte, périmètre fonctionnel et choix d'architecture : voir [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
> Intégration à l'API Gateway (Kong), règles d'écriture des routes : voir [docs/API-GATEWAY.md](docs/API-GATEWAY.md).
> Conventions de branches, commits et PR : voir [CONTRIBUTING.md](CONTRIBUTING.md).

## Stack

| Élément          | Choix                                      |
| ---------------- | ------------------------------------------ |
| Runtime          | Node.js 22                                 |
| Framework        | NestJS 11 (TypeScript)                     |
| Base de données  | MongoDB 8 (base dédiée au service, Mongoose) |
| Conteneurisation | Docker / Docker Compose                    |
| Tests            | Jest (unitaires) + Supertest (e2e)         |
| Qualité          | ESLint + Prettier                          |
| CI               | GitHub Actions                             |

## Prérequis

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) avec Docker Compose **≥ 2.22** (nécessaire pour `docker compose watch`)
- Node.js 22 et npm (seulement pour lancer les commandes en dehors de Docker : lint, tests, IDE)

## Démarrage rapide (Docker)

```bash
# 1. Copier la configuration locale (à faire une seule fois)
cp .env.example .env

# 2. Lancer l'API et la base en mode développement, avec rechargement automatique
docker compose watch
```

L'API répond sur <http://localhost:3001>, MongoDB sur `localhost:27018` et RabbitMQ sur
`localhost:5672` (console : <http://localhost:15672>).

```bash
# 3. Promotions de test (facultatif)
docker compose exec api npm run seed
```

> Les ports **3001** et **27018** évitent les conflits avec le Catalogue (3000) et avec un
> MongoDB installé sur la machine (27017). Ils se changent avec `APP_EXPOSED_PORT` et `MONGO_EXPOSED_PORT`.

MongoDB tourne en **replica set à un nœud** (`rs0`), initialisé automatiquement au premier
démarrage : c'est nécessaire pour les transactions multi-documents.

### Consulter la base avec Mongo Express

Mongo Express (interface web) démarre avec les autres services sur <http://localhost:8082>.
Le port se change avec `MONGO_EXPRESS_EXPOSED_PORT`.

### Commandes utiles

```bash
docker compose up -d mongo rabbitmq   # lancer uniquement la base et RabbitMQ (si l'API tourne en local)
docker compose logs -f api         # suivre les logs de l'API
docker compose exec mongo mongosh order   # console MongoDB
docker compose down                # arrêter (les données sont conservées)
docker compose down -v             # arrêter ET supprimer les données de la base
```

### Accès par Kong (API Gateway)

Les clients (fronts, mobile) appellent la Commande **par Kong**, sous le préfixe `/order/` :
`http://localhost:8000/order/v1/...` → `http://order:3000/v1/...` (Kong retire le préfixe).
L'accès direct sur le port 3001 ne sert qu'au développement (Swagger, tests, débogage).

```bash
docker compose up -d                       # dans ce repo : l'API rejoint le réseau goodfood (alias order)
docker compose up -d                       # dans le repo gateway
curl http://localhost:8000/order/v1/health # {"status":"up","database":"up"}
```

- **Réseau `goodfood`** : partagé par Kong et les microservices, créé par le premier projet
  démarré. Un autre service appelle la Commande **directement** sur `http://order:3000/v1/...`,
  pas par Kong (limite de débit, vérification des jetons).
- **Santé** : `GET /v1/health`, sans authentification : 200 si le service et MongoDB répondent,
  503 sinon.
- **Traçabilité** : chaque requête est journalisée avec l'identifiant posé par Kong
  (`request_id=` dans les lignes `[HTTP]`, `-` hors Kong), pour la retrouver dans le journal de Kong.
- **CORS** : géré par Kong uniquement, jamais dans le service.
- **Limite de débit** : Kong limite les écritures sous `/order/` à 30 par minute et par adresse IP
  (`429` + `Retry-After`), sauf le webhook de paiement.
- Règles de routage, en-têtes reçus, ports : [docs/API-GATEWAY.md](docs/API-GATEWAY.md).

## API

Documentation interactive (Swagger) : <http://localhost:3001/docs>, ou par Kong
<http://localhost:8000/order/docs> (spécification OpenAPI brute : <http://localhost:3001/docs-json>).

Toutes les routes sont versionnées (`/v1`). Montants en **centimes**.

### Authentification

Jetons du microservice Auth (dépôt `auth`, `TokenService`), comme la Livraison, le Reporting et
Kong : `Authorization: Bearer <JWT>` signé en **HS256** avec la clé partagée `JWT_SIGNING_KEY`
(même valeur que dans l'Auth et Kong). Vérifiés : signature (tout autre algorithme est refusé),
`exp` et `nbf` (60 s de tolérance), `iss` (`GoodFood.Auth`) et `aud` (`GoodFood.Services`).
Kong vérifie déjà le jeton ; la Commande le vérifie aussi et applique les droits fins.

| Rôle dans le jeton (`role`) | Rôle dans la Commande | Accès |
| --------------------------- | --------------------- | ----- |
| `Client` | `client` | son panier et ses commandes (claim `sub`) |
| `Franchise` | `franchisee` | les commandes de son restaurant (claim `restaurant_id`, obligatoire : jeton refusé sans lui) |
| `Admin` | `admin` | tous les restaurants |

Les autres rôles de l'Auth (`Courier`, `InternalService`) n'ont aucune route ici : jeton refusé
(`401`).

Pour tester sans lancer l'Auth, générer un jeton au même format (clé lue dans `.env`) :

```bash
npm run auth:dev-token                         # jeton d'un nouveau client
npm run auth:dev-token -- --user <uuid>        # jeton d'un client existant (retrouver son panier)
npm run auth:dev-token -- --role franchisee --restaurant <uuid>   # franchisé de ce restaurant
```

Le même jeton fonctionne sur tous les services qui partagent `JWT_SIGNING_KEY`.

### Panier

Un panier par client, **conservé entre deux connexions** (stocké en base), qui ne contient que
des produits d'**un seul restaurant**. Les prix, les options et la disponibilité sont lus dans le
**Catalogue** à chaque ajout : le client n'envoie jamais de prix. Le total est **recalculé à chaque
modification**.

| Route | Rôle |
| ----- | ---- |
| `GET /v1/cart` | Panier du client (vide s'il n'a jamais rien ajouté) |
| `POST /v1/cart/items` | Ajouter un article (`restaurantId`, `productId`, `quantity`, `choiceIds`) |
| `PATCH /v1/cart/items/:itemId` | Modifier la quantité d'une ligne (`quantity`, 1 à 99) |
| `DELETE /v1/cart/items/:itemId` | Supprimer une ligne |
| `DELETE /v1/cart` | Vider le panier |

Exemple d'ajout (IDs du seed du Catalogue) :

```json
{
  "restaurantId": "01a181e3-dd36-735f-8c45-f1c0669670fe",
  "productId": "01a181f2-…",
  "quantity": 2,
  "choiceIds": ["01a181f2-…", "01a181f2-…"]
}
```

- `choiceIds` : identifiants des choix retenus pour les options du produit (fiche détaillée du
  Catalogue). Chaque option doit recevoir entre `minSelections` et `maxSelections` choix disponibles.
- Un même produit avec les mêmes choix est **cumulé** sur une seule ligne ; des choix différents
  donnent une nouvelle ligne.
- Réponse : le panier complet, avec `unitPriceCents` (produit + suppléments) et `lineTotalCents`
  par ligne, `itemsCount` et `itemsTotalCents` (hors frais de livraison et promotions).

### Commandes

Le client valide son panier : la commande est créée **au statut `created`** (en attente de
paiement), avec le **total calculé côté serveur**.

| Route | Rôle |
| ----- | ---- |
| `POST /v1/orders` | Valider le panier et créer la commande |
| `GET /v1/orders` | Historique paginé des commandes du client (voir [Listes de commandes](#listes-de-commandes)) |
| `GET /v1/orders/:orderId` | Détail d'une commande du client |
| `POST /v1/orders/:orderId/cancel` | Annuler sa commande (uniquement avant paiement) |
| `PATCH /v1/back-office/orders/:orderId/status` | **Administrateur** : `preparing`, `completed` ou `cancelled` |

```json
{
  "customer": { "firstName": "Camille", "lastName": "Martin", "email": "camille@example.com", "phone": "+33612345678" },
  "shippingAddress": { "line1": "12 rue du Taur", "postalCode": "31000", "city": "Toulouse", "countryIsoCode": "FR", "instructions": "Digicode 1234" },
  "billingAddress": null,
  "promotionCode": "BIENVENUE10",
  "requestedDeliveryAt": "2026-11-18T12:15:00+01:00",
  "note": "Sans oignons svp"
}
```

`requestedDeliveryAt` (facultatif) : heure de livraison choisie, à prendre parmi les créneaux
de la Livraison (`GET /delivery/v1/restaurants/{restaurantId}/delivery-slots`, champ
`startsAt`). ISO 8601 avec fuseau ; début de créneau (toutes les 15 minutes), dans le futur et
dans les 7 jours (`400` si mal formée, `422` sinon). Absente : livraison dès que possible. La
Livraison vérifie le créneau complet (horaires, temps de préparation) à réception de
`order.created`.

À la validation :

1. les prix, options et disponibilités sont **revérifiés dans le Catalogue** (409 si un article
   n'est plus disponible) ; le montant minimal du restaurant est contrôlé ;
2. les **promotions** sont appliquées : promotions automatiques éligibles + code saisi
   (422 si le code est inconnu ou non applicable) ;
3. le total est calculé : `grandTotalCents = itemsTotalCents + shippingTotalCents − discountTotalCents`
   (frais de livraison du restaurant) ;
4. la commande, l'événement `order.created` et l'audit sont enregistrés **dans une transaction**,
   qui vide aussi le panier.

> `customer` : coordonnées copiées dans la commande, fournies par le client **en attendant**
> qu'elles soient lues dans le service Auth.

L’adresse accepte une paire facultative `latitude` / `longitude` en degrés décimaux.
Les deux champs doivent être fournis ensemble. Une adresse sans coordonnées reste valide.

#### Cycle de vie

```
created ──► paid ──► preparing ──► completed ──► delivered
   │          │          │
   └──────────┴──────────┴──► cancelled
```

| Statut | Signification | Déclenché par |
| ------ | ------------- | ------------- |
| `created` | Créée, en attente de paiement | Validation du panier |
| `paid` | Payée, transmise au restaurant | Paiement accepté |
| `preparing` | En préparation | Franchisé du restaurant / administrateur |
| `completed` | Terminée | Franchisé du restaurant / administrateur |
| `delivered` | Remise au client | Événement `delivery.status_changed` publié par Livraison |
| `cancelled` | Annulée | Client (avant paiement), administrateur |

Toute autre transition est refusée (422) ; en particulier, une commande n'est jamais préparée
sans paiement.

#### Suivi des commandes d'un restaurant (franchisé)

Routes réservées au **franchisé du restaurant** et à l'**administrateur** (403 sinon). Une commande
d'un autre restaurant renvoie 404.

| Route | Rôle |
| ----- | ---- |
| `GET /v1/back-office/restaurants/:restaurantId/orders` | Commandes du restaurant, paginées et filtrables par statut |
| `GET /v1/back-office/restaurants/:restaurantId/orders/:orderId` | Détail d'une commande du restaurant |
| `PATCH /v1/back-office/restaurants/:restaurantId/orders/:orderId/status` | Faire avancer la préparation : `preparing` (commande payée), puis `completed` |

Exemple, commandes à préparer et en cours : `GET …/orders?status=paid&status=preparing`.
Chaque changement est daté (`preparingAt`, `completedAt`), publié (`order.status_changed`) et
audité au nom du franchisé. L'annulation d'une commande payée reste du ressort de l'administrateur
(remboursement).

#### Listes de commandes

`GET /v1/orders` et `GET /v1/back-office/restaurants/:restaurantId/orders` renvoient les commandes
des plus récentes aux plus anciennes :

| Paramètre | Défaut | Rôle |
| --------- | ------ | ---- |
| `page` | 1 | Numéro de page, à partir de 1 |
| `limit` | 20 | Commandes par page (100 au maximum) |
| `status` | (tous) | Statut à garder, répétable : `?status=paid&status=preparing` |

```json
{ "items": [{ "id": "…", "orderNumber": "GF-20261123-…", "status": "paid", "…": "…" }], "page": 1, "limit": 20, "total": 42, "totalPages": 3 }
```

#### Promotions

Collection `promotions` : pourcentage (`percentage`), montant fixe (`fixed_amount`) ou livraison
offerte (`free_delivery`), pour tout le réseau ou un restaurant, avec montant minimal et dates de
validité. Sans `code`, une promotion s'applique automatiquement. Leur gestion par les franchisés
n'est pas encore exposée : en développement, `npm run seed` crée des promotions de test
(`BIENVENUE10`, `CINQEUROS`, livraison offerte dès 25 € chez Smash Capitole...).

### Paiement en ligne

Prestataire retenu : **Stripe** (PaymentIntents). **Aucune donnée de carte ne transite par
Good Food** (ENF-05) : la carte est saisie chez Stripe, dans Stripe Elements (web) ou PaymentSheet
(mobile).

| Route | Rôle |
| ----- | ---- |
| `POST /v1/orders/:orderId/payments` | Créer (ou reprendre) le paiement : renvoie le `clientSecret` pour le SDK Stripe |
| `GET /v1/orders/:orderId/payments` | Suivi des paiements de la commande |
| `POST /v1/payments/webhook` | Webhook du prestataire (public, **signé**) |
| `POST /v1/back-office/orders/:orderId/refund` | **Administrateur** : rembourser une commande payée (et l'annuler si non terminée) |

```
Front                     Commande                         Stripe
  │ POST …/payments          │                                │
  │─────────────────────────►│ PaymentIntent (montant serveur)│
  │                          │───────────────────────────────►│
  │◄──── clientSecret ───────│                                │
  │ carte saisie dans Stripe Elements / PaymentSheet          │
  │──────────────────────────────────────────────────────────►│
  │                          │◄──── webhook signé ────────────│
  │                          │ paiement accepted → commande paid
```

| Statut du paiement | Signification |
| ------------------ | ------------- |
| `pending` | En attente : le client n'a pas encore payé |
| `accepted` | Accepté : la commande passe à `paid` |
| `refused` | Refusé (`failureReason`) : la commande reste `created`, le client peut réessayer |
| `refunded` | Remboursé |

- La commande est validée (`paid`) **uniquement** à la réception du webhook signé de paiement
  accepté, jamais sur la seule confirmation du navigateur.
- Le montant est celui calculé à la validation (`grandTotalCents`) ; une commande à 0 € est
  validée sans paiement.
- Webhooks idempotents ; un paiement accepté sur une commande annulée entre-temps est
  remboursé automatiquement. Une commande payée s'annule uniquement par le remboursement.
- **Kong** expose `POST /v1/payments/webhook` sur une route dédiée, **sans authentification ni
  limite de débit** : l'authenticité est vérifiée par la signature du prestataire. URL à déclarer
  chez Stripe : `https://<domaine de Kong>/order/v1/payments/webhook`. Changer ce chemin impose
  de prévenir l'équipe gateway.

#### Tester le paiement

En développement, `PAYMENT_PROVIDER=fake` (par défaut dans `docker-compose.yml`) simule le
prestataire :

```bash
# 1. POST /v1/orders/:orderId/payments → noter l'authorizationId (fake_pi_…) dans la collection order_payments
# 2. Simuler la réponse du prestataire
npm run payment:simulate -- --payment fake_pi_… --result accepted   # ou refused, refunded
```

Avec Stripe en mode test : renseigner `PAYMENT_PROVIDER=stripe`, `STRIPE_SECRET_KEY=sk_test_…`,
puis lancer `stripe listen --forward-to localhost:8000/order/v1/payments/webhook` (Stripe CLI, par
Kong ; ou directement `localhost:3001/v1/payments/webhook`) et copier
le secret `whsec_…` affiché dans `STRIPE_WEBHOOK_SECRET`. Carte de test : `4242 4242 4242 4242`.

### Événements (Event Bus)

Publiés sur RabbitMQ, exchange `topic` `goodfood.events`, clé de routage = type. Contrat
commun (enveloppe, champs de chaque événement, règles de version, consommateurs) : catalogue
des événements du dépôt `gateway`, `docs/EVENTS.md` (SCRUM-110). Toute évolution d'un
événement y est décrite avant d'être codée ici.

| Type | Quand | Usage |
| ---- | ----- | ----- |
| `order.created` | Commande validée | Livraison (création de la livraison, créneau `delivery.requestedAt`), Reporting |
| `order.status_changed` | Chaque changement de statut (`from`, `to`) | Livraison (planification à `paid`, préparation, annulation), Reporting |
| `payment.accepted` / `payment.refused` / `payment.refunded` | Suivi des paiements | Reporting |

```json
{
  "id": "01a1ca4a-…",
  "type": "order.created",
  "version": 1,
  "occurredAt": "2026-11-11T10:00:00.000Z",
  "source": "order-service",
  "data": { "orderId": "…", "orderNumber": "GF-20261111-SUXMS6", "restaurantId": "…", "totals": { "grandTotalCents": 3292 }, "items": [], "delivery": { "requestedAt": "2026-11-18T11:15:00.000Z", "address": {}, "contact": {} } }
}
```

- Les événements sont d'abord enregistrés dans `order_events` **dans la transaction de la
  commande** (outbox), puis publiés par un relais : aucun événement n'est perdu si RabbitMQ est
  indisponible, il est publié à son retour.
- Livraison **au moins une fois** : dédoublonner sur `id` (aussi dans `messageId` AMQP).
Console RabbitMQ en développement : <http://localhost:15672> (`goodfood` / `goodfood`).

Pour échanger les événements avec la Livraison et le Reporting lancés sur la même machine,
brancher l'API sur le bus commun du dépôt `gateway` (lancé avec Kong) dans `.env` :
`EVENT_BUS_URL_FROM_DOCKER=amqp://goodfood:goodfood@event-bus:5672/%2f` (API dans Docker) ou
`EVENT_BUS_URL=amqp://goodfood:goodfood@localhost:5670/%2f` (API lancée sur la machine).

### Résilience (SCRUM-126)

Kong attend la Commande 15 s au plus, puis répond `504`. Chaque dépendance échoue avant :

| Dépendance | Délai | En cas d'échec |
| ---------- | ----- | -------------- |
| MongoDB | 5 s pour trouver le serveur (`serverSelectionTimeoutMS`, 30 s par défaut) | erreur de la requête ; `GET /v1/health` répond `503` en 2 s et Kong écarte la Commande |
| Catalogue | 3 s (`CATALOGUE_TIMEOUT_MS`) | `503 Catalogue indisponible` |
| Stripe | 3 s par appel, 2 nouvelles tentatives avec clé d'idempotence (80 s par défaut) | erreur du paiement, sans paiement en double |
| RabbitMQ | hors requête : événements gardés dans l'outbox | publiés plus tard |

Arrêt propre sur `SIGTERM` (`enableShutdownHooks`) : relais de l'outbox arrêté, connexions à
RabbitMQ et MongoDB fermées. Aucun état en mémoire entre deux requêtes (panier en base) :
plusieurs instances peuvent tourner derrière Kong.

### Erreurs

| Code | Cas |
| ---- | --- |
| 400 | Corps invalide ou champ inconnu, choix incompatibles avec les options du produit |
| 401 | Jeton absent, invalide ou expiré |
| 400 | Webhook de paiement à la signature invalide |
| 403 | Rôle non autorisé ; restaurant dont le franchisé n'a pas la charge ; annulation d'une commande déjà payée par le client |
| 404 | Produit ou restaurant introuvable dans le Catalogue, article absent du panier, commande inexistante, d'un autre client ou d'un autre restaurant |
| 409 | Panier contenant des articles d'un autre restaurant ; panier ou commande modifiés entre-temps ; articles plus disponibles à la validation ; commande déjà payée ; annulation d'une commande payée sans remboursement |
| 422 | Produit en rupture, quantité maximale (99) dépassée ; panier vide, montant minimal non atteint, code promo invalide ; transition de statut interdite |
| 503 | Catalogue ou prestataire de paiement injoignable |

## Développement sans Docker pour l'API

```bash
npm install
docker compose up -d mongo   # la base reste dans Docker
# dans .env, garder MONGO_URI=mongodb://localhost:27018/order?replicaSet=rs0&directConnection=true
npm run start:dev
```

Le replica set `rs0` est déclaré sous le nom `mongo:27017` : l'API dans Docker le joint
directement, et depuis l'hôte, `directConnection=true` évite de suivre ce nom. Une base créée
avant ce changement est encore déclarée sous `localhost:27017` (l'API dans Docker n'y accède
pas : `ECONNREFUSED 127.0.0.1:27017`). La corriger une fois :

```bash
docker compose exec mongo mongosh --quiet --eval \
  "c = rs.conf(); c.members[0].host = 'mongo:27017'; rs.reconfig(c, { force: true }).ok"
```

## Variables d'environnement

Définies dans `.env` (copie de [.env.example](.env.example), jamais commité).

| Variable                     | Défaut      | Rôle                                                       |
| ---------------------------- | ----------- | ---------------------------------------------------------- |
| `NODE_ENV`                   | development | Environnement d'exécution                                  |
| `PORT`                       | 3000        | Port d'écoute de l'API dans le conteneur                   |
| `APP_EXPOSED_PORT`           | 3001        | Port de l'API exposé sur la machine hôte                   |
| `TRUST_PROXY`                | (vide ; `1` dans Docker) | Proxys de confiance pour lire l'IP du client dans `X-Forwarded-For` (journal d'audit) : vide = aucun, `1` = Kong seul |
| `MONGO_URI`                  | `mongodb://localhost:27018/order?replicaSet=rs0&directConnection=true` | Chaîne de connexion MongoDB (dans Docker : `mongo:27017`) |
| `MONGO_DB`                   | order       | Nom de la base                                             |
| `MONGO_EXPOSED_PORT`         | 27018       | Port MongoDB exposé sur la machine hôte                    |
| `MONGO_EXPRESS_EXPOSED_PORT` | 8082        | Port de Mongo Express sur la machine hôte                  |
| `CATALOGUE_URL`              | http://localhost:3000 | URL du Catalogue (dans Docker : `CATALOGUE_DOCKER_URL`, par défaut `http://host.docker.internal:3000`) |
| `CATALOGUE_TIMEOUT_MS`       | 3000        | Délai maximal d'une requête au Catalogue                   |
| `JWT_SIGNING_KEY`            | (vide)      | Clé partagée des jetons de l'Auth (HS256), même valeur que `JWT_SIGNING_KEY` du dépôt auth et de Kong ; vide = toutes les routes authentifiées refusées (401) |
| `JWT_ISSUER`                 | GoodFood.Auth | Émetteur attendu (`iss`)                                 |
| `JWT_AUDIENCE`               | GoodFood.Services | Audience attendue (`aud`)                            |
| `EVENT_BUS_URL`              | (vide)      | URL AMQP de RabbitMQ (dans Docker : service `rabbitmq`) ; vide = événements conservés en attente |
| `EVENT_BUS_URL_FROM_DOCKER`  | (vide)      | URL AMQP utilisée par l'API dans Docker à la place du RabbitMQ du dépôt (bus commun : `amqp://goodfood:goodfood@event-bus:5672/%2f`) |
| `EVENT_BUS_EXCHANGE`         | goodfood.events | Exchange `topic` des événements                        |
| `OUTBOX_RELAY_ENABLED`       | true        | Publier les événements en attente                          |
| `OUTBOX_RELAY_INTERVAL_MS`   | 1000        | Intervalle de publication des événements en attente        |
| `PAYMENT_PROVIDER`           | stripe (`fake` dans Docker) | `stripe` ou `fake` (développement, interdit en production) |
| `STRIPE_SECRET_KEY`          | (vide)      | Clé secrète Stripe (`sk_test_…` / `sk_live_…`), obligatoire avec `stripe` |
| `STRIPE_WEBHOOK_SECRET`      | (vide)      | Secret de signature des webhooks Stripe (`whsec_…`), obligatoire avec `stripe` |
| `PAYMENT_WEBHOOK_SECRET`     | dev-webhook-secret | Secret de signature des webhooks du prestataire simulé |
| `RABBITMQ_USER` / `RABBITMQ_PASSWORD` | goodfood | Identifiants RabbitMQ de développement            |
| `RABBITMQ_EXPOSED_PORT` / `RABBITMQ_MANAGEMENT_EXPOSED_PORT` | 5672 / 15672 | Ports RabbitMQ exposés sur la machine hôte |

## Scripts npm

| Commande             | Rôle                                            |
| -------------------- | ----------------------------------------------- |
| `npm run start:dev`  | Lancer l'API en mode watch                      |
| `npm run build`      | Compiler dans `dist/`                           |
| `npm run start:prod` | Lancer la version compilée                      |
| `npm run lint`       | ESLint (avec correction automatique)            |
| `npm run typecheck`  | Vérifier les types TypeScript de tout le projet |
| `npm run format`     | Formater le code avec Prettier                  |
| `npm run test`       | Tests unitaires                                 |
| `npm run test:e2e`   | Tests end-to-end (base Docker lancée ; depuis l'hôte : `MONGO_URI=mongodb://localhost:27018/order?replicaSet=rs0&directConnection=true`) |
| `npm run test:cov`   | Couverture de tests                             |
| `npm run test:integration` | Tests d'intégration avec couverture (comme la CI ; même prérequis que `test:e2e`) |
| `npm run seed`       | Promotions de développement                     |
| `npm run payment:simulate -- <options>` | Simuler le webhook du prestataire (`--payment fake_pi_…`, `--result accepted\|refused\|refunded`) |
| `npm run auth:dev-token -- <options>` | Générer un jeton de dev au format de l'Auth (`--user <uuid>`, `--role <rôle>`, `--restaurant <uuid>` pour un franchisé) |

## Image de production

Le `Dockerfile` contient une cible `production` (image légère, dépendances de prod
uniquement, utilisateur non root) :

```bash
docker build --target production -t goodfood/order .
```

## Organisation du dépôt

```
src/            code source NestJS
test/           tests end-to-end
docs/           documentation projet (architecture, décisions)
.github/        pipeline CI
Dockerfile      images development / production
docker-compose.yml  environnement de dev (API + MongoDB + RabbitMQ)
```
