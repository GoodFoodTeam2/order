# Architecture — Microservice Commande

Synthèse du dossier d'architecture GoodFood appliquée au microservice Commande.

## Contexte du projet

GoodFood est une franchise de restauration (150 restaurants en France, Belgique,
Luxembourg ; plus de 80 % du CA en ligne ; environ 1 million de repas livrés par an).
L'application de commande actuelle (ASP.NET/C#, 2005) est remplacée par une
**architecture microservices**, avec une application web, une application d'administration
web et une application mobile React Native.

## Place de la Commande dans le SI

```
 Web / Admin web / Mobile (React Native)
                │ HTTP
                ▼
        API Gateway (Kong)
                │
   ┌────────────┼──────────────┬──────────────┬───────────────┐
   ▼            ▼              ▼              ▼               ▼
 Auth /      Catalogue      COMMANDE       Livraison      Reporting
 Users (C#)  (NestJS)       (NestJS)       (Rust)         Data (C#)
 SQL         SQL            NoSQL          NoSQL          NoSQL
   └────────────┴──────── Event Bus (RabbitMQ / AMQP) ────────┘
```

Principes qui s'appliquent à la Commande :

- **Base de données dédiée** (MongoDB) : aucun autre service n'y accède directement.
- **Exposition via Kong uniquement** : l'API n'est pas appelée directement par les clients.
  Préfixe public `/order/`, réseau Docker partagé `goodfood` (alias `order`), santé sur
  `GET /v1/health`, requêtes journalisées avec `X-Kong-Request-Id` : voir [API-GATEWAY.md](API-GATEWAY.md).
- **REST** pour les échanges synchrones (panier, validation, paiement).
- **Événements RabbitMQ** pour informer la Livraison et le Reporting du cycle de vie des commandes.
- **Authentification déléguée** : les comptes et rôles sont gérés par le service Auth/Utilisateurs.

## Périmètre fonctionnel

Epic JIRA **SCRUM-82 — Microservice Commande**. Stories traitées dans ce dépôt :

| Story    | Sujet                                             |
| -------- | ------------------------------------------------- |
| SCRUM-98 | Gestion du panier                                 |
| SCRUM-99 | Validation de la commande et calcul du total      |
| SCRUM-100 | Paiement en ligne et suivi des paiements         |
| SCRUM-101 | Historique et suivi des commandes (client et franchisé) |

## Modèle de données

Approche orientée document (dossier d'architecture, schéma « Commande ») : la commande
embarque ses lignes, adresses et promotions pour éviter les jointures et figer l'historique.

| Collection         | Rôle                                                    |
| ------------------ | ------------------------------------------------------- |
| `carts`            | Panier d'un client (un par client) : restaurant, lignes avec choix et prix, total |
| `promotions`       | Promotions : pourcentage, montant fixe ou livraison offerte, automatiques ou par code |
| `orders`           | Commande : statut, totaux, `customerSnapshot`, adresses, `items`, `promotions`, `notes` |
| `order_payments`   | Paiements d'une commande : prestataire, statut (`pending`, `accepted`, `refused`, `refunded`), montant, devise, `authorizationId` (identifiant chez le prestataire). Aucune donnée de carte |
| `order_events`     | Événements du cycle de vie d'une commande               |
| `order_audit_logs` | Traçabilité : action, acteur, état avant / après        |

Conventions :

- Identifiants en **UUID v7**, générés par l'application (triés par date, uniques entre services).
- Montants **en centimes** (entiers), comme dans le Catalogue.
- Horodatages `createdAt` / `updatedAt` sur toutes les collections.

## Panier (SCRUM-98)

- **Un panier par client**, identifié par le claim `sub` du jeton, stocké en base : il est
  conservé entre deux connexions et d'un appareil à l'autre (web, mobile).
- **Un seul restaurant par panier** : ajouter un produit d'un autre restaurant est refusé (409)
  tant que le panier n'est pas vidé.
- **Prix lus dans le Catalogue** à chaque ajout (`GET /v1/restaurants/:id/products/:productId`) :
  prix du produit, options, choix et disponibilité. Le client n'envoie jamais de prix.
  Les prix seront de nouveau vérifiés à la validation de la commande.
- **Total recalculé à chaque modification** : `lineTotalCents = unitPriceCents × quantity`,
  `itemsTotalCents = Σ lineTotalCents` (hors frais de livraison et promotions, appliqués à la validation).
- **Concurrence** : contrôle optimiste (`optimisticConcurrency` Mongoose). Deux modifications
  simultanées du même panier (deux onglets, deux instances du service) ne s'écrasent pas :
  la seconde reçoit 409 et le client réessaie.
- **Résilience** : le Catalogue est appelé avec un délai maximal (`CATALOGUE_TIMEOUT_MS`) ; s'il est
  injoignable, l'ajout est refusé (503) sans modifier le panier, et la consultation reste possible.

## Validation de la commande (SCRUM-99)

- **Total calculé côté serveur**, jamais par le client : prix revérifiés dans le Catalogue au
  moment de la validation (le prix en vigueur s'applique), frais de livraison et montant minimal
  du restaurant, puis promotions. `grandTotalCents = itemsTotalCents + shippingTotalCents − discountTotalCents`.
- **TVA** : les prix du Catalogue sont TTC ; `taxTotalCents` vaut 0 en attendant la définition
  des taux (par pays et type de produit). Champ prévu par le modèle, sans effet sur le total.
- **Promotions** : promotions automatiques éligibles cumulées avec un code saisi ; les réductions
  sur les articles sont plafonnées au montant des articles, la livraison offerte aux frais de
  livraison. La gestion des promotions par les franchisés reste à exposer (le Catalogue indique
  ce point « encore à arbitrer ») ; `npm run seed` fournit des promotions de test.
- **Historique figé** : client, adresses, restaurant, lignes et promotions sont copiés dans la commande.
- **Atomicité** : commande, événement, audit et vidage du panier dans une **transaction MongoDB**
  (replica set). Le vidage n'aboutit que si le panier n'a pas changé depuis sa lecture (version) :
  sinon 409, rien n'est créé.

### Cycle de vie

`created → paid → preparing → completed`, annulation possible avant `completed`. Transitions
définies dans `src/orders/order-status.ts` ; chaque changement est conditionné au statut lu
(protection contre les mises à jour concurrentes), publié (`order.status_changed`) et audité.
Le client ne peut annuler qu'avant paiement. Le passage à `paid` est réservé au paiement
(SCRUM-100). La préparation (`preparing`, `completed`) est pilotée par le franchisé du
restaurant (SCRUM-101) ou par un administrateur.

Chaque étape est datée sur la commande : `submittedAt` (commande passée, non payée), puis
`paidAt`, `preparingAt`, `completedAt`, `cancelledAt` (`null` tant que l'étape n'est pas atteinte).
La date est celle du `changedAt` de l'événement `order.status_changed` correspondant.

### Événements et ENF-01

- **Outbox transactionnel** : l'événement est écrit dans `order_events` (collection ORDER_EVENTS
  du dossier d'architecture) dans la même transaction que la commande, puis publié sur RabbitMQ
  par un relais (`OrderEventsRelay`). Une panne de RabbitMQ ne bloque ni ne fait échouer les
  commandes : les événements sont publiés à son retour (nouvelles tentatives à délai croissant).
- **Plusieurs instances** : chaque événement est réservé (`lockedUntil`) avant publication.
- **Garanties** : publisher confirms et messages persistants ; livraison « au moins une fois »,
  dédoublonnage par `id` côté consommateurs. L'ordre de publication suit `occurredAt`.
- Exchange `topic` `goodfood.events`, clé de routage = type d'événement : chaque service consommateur
  (Livraison, Reporting) déclare ses propres files. Format d'enveloppe **provisoire** en attendant
  le catalogue d'événements commun (SCRUM-110).

## Historique et suivi des commandes (SCRUM-101)

- **Historique du client** (`GET /v1/orders`) : uniquement les commandes du `sub` du jeton,
  paginées. Le détail reste servi par `GET /v1/orders/:orderId` (404 pour une commande d'un autre client).
- **Suivi par le franchisé** (`/v1/back-office/restaurants/:restaurantId/orders`) : liste paginée
  filtrable par statut, détail, et avancement de la préparation (`preparing`, `completed`), audité
  avec l'acteur `franchisee`. Préfixe `back-office` : `/v1/restaurants` est routé vers le Catalogue par Kong.
- **Accès limité au restaurant (ENF-06)** : le jeton de l'Auth porte le restaurant du franchisé
  (claim `restaurant_id`, un seul restaurant par franchisé). `RestaurantAccessGuard`
  refuse (403) un autre restaurant ; l'administrateur accède à tous les restaurants.
  La commande est en plus cherchée avec son `restaurantId` (404 sinon) : un franchisé ne peut pas
  atteindre la commande d'un autre restaurant en changeant seulement l'identifiant de commande.
- **Pagination** : tri par `createdAt` décroissant puis `_id` (UUID v7) pour un ordre stable entre
  les pages ; index `{ customerId, createdAt, _id }` et `{ restaurantId, createdAt, _id }` (ENF-03).
  Pagination par numéro de page (`page`, `limit` ≤ 100), suffisante pour les volumes d'un client
  ou d'un restaurant.

## Paiement en ligne (SCRUM-100)

- **Prestataire : Stripe** (PaymentIntents), derrière l'interface `PaymentProvider`
  (`src/payments/providers/`) : changer de prestataire (Adyen, PayPlug…) revient à écrire une
  nouvelle implémentation. Un prestataire simulé (`fake`) sert au développement et aux tests ;
  il est refusé en production.
- **Aucune donnée de carte chez Good Food (ENF-05)** : le service crée le paiement, Stripe renvoie
  un `clientSecret` (transmis au front, jamais stocké) et la carte est saisie dans Stripe Elements
  / PaymentSheet, 3-D Secure compris. Le service ne reçoit et ne stocke que l'identifiant du
  paiement chez Stripe, le montant, la devise et le statut (`order_payments`).
- **Commande validée uniquement après paiement accepté** : le passage `created → paid` n'a lieu
  qu'à la réception du webhook `payment_intent.succeeded`, dont la **signature est vérifiée** sur le
  corps brut de la requête (`STRIPE_WEBHOOK_SECRET`). Paiement et commande sont mis à jour dans
  une même transaction, avec les événements (`payment.accepted`, `order.status_changed`).
- **Suivi** : `pending → accepted | refused`, `refused → accepted` (nouvel essai avec une autre carte),
  `accepted → refunded`. Plusieurs paiements par commande (un nouvel essai crée un nouveau
  paiement si le précédent est refusé ; un paiement en attente est repris).
- **Robustesse** : clés d'idempotence Stripe (`payment-<id>`, `refund-<id>`) ; webhooks idempotents
  (transition conditionnée au statut courant) ; paiement accepté sur une commande annulée
  entre-temps → remboursement automatique ; une commande payée ne s'annule qu'en la remboursant.
- **Remboursement** : total uniquement, déclenché par un administrateur ; confirmé immédiatement
  ou par webhook (`charge.refunded`, `refund.updated`) selon le traitement de Stripe.

## Exigences non fonctionnelles qui concernent la Commande

| ENF    | Exigence                          | Impact pour ce service                                        |
| ------ | --------------------------------- | ------------------------------------------------------------- |
| ENF-01 | Haute disponibilité               | Service sans état, réplicable ; publication d'événements fiable |
| ENF-03 | Temps de réponse maîtrisé         | Index MongoDB, traitements non critiques asynchrones           |
| ENF-04 | Scalabilité horizontale           | Aucun état en mémoire, configuration par variables d'environnement |
| ENF-05 | Sécurisation des données          | Aucune donnée de carte stockée, validation des entrées, secrets hors du code |
| ENF-06 | Authentifications / autorisations | Un client n'accède qu'à son panier et ses commandes ; un franchisé qu'aux commandes de ses restaurants |
| ENF-07 | Maintenabilité du code            | Code lisible, documenté, testé ; lint et format en CI          |
| ENF-11 | Supervision et traçabilité        | Logs structurés, journal d'audit des commandes                 |

## Décisions techniques

| Sujet               | Décision                         | Raison                                                   |
| ------------------- | -------------------------------- | -------------------------------------------------------- |
| SGBD                | MongoDB 8                        | Base NoSQL retenue par le dossier d'architecture (flexibilité des structures de commande) |
| ODM                 | Mongoose (`@nestjs/mongoose`)    | Intégration officielle NestJS, schémas en classes        |
| Replica set         | Un nœud en dev                   | Transactions multi-documents disponibles                 |
| Environnement dev   | Docker Compose + `watch`         | Même fonctionnement que le Catalogue                     |
| Image de prod       | Dockerfile multi-stage           | Image légère, utilisateur non root                       |
| API                 | REST versionnée (`/v1`)          | Contrats stables pour le front et Kong (ENF-08)          |
| Documentation d'API | OpenAPI / Swagger (`/docs`)      | Générée depuis les DTO                                   |
| Authentification    | Jetons de l'Auth : JWT HS256, clé partagée `JWT_SIGNING_KEY` (`sub`, `role`, `restaurant_id`, `iss`, `aud`) | Même vérification que la Livraison, le Reporting et Kong ; limitée au module `src/auth/` |
| Event Bus           | RabbitMQ, `amqp-connection-manager` + outbox | Reconnexion automatique ; aucun événement perdu (ENF-01) |
| Paiement            | Stripe PaymentIntents + webhooks signés | Carte saisie chez Stripe (ENF-05), 3-D Secure, SDK web et mobile |
| Appels au Catalogue | `fetch` natif + délai maximal    | Pas de dépendance supplémentaire ; erreurs traduites en 404 / 503 |
