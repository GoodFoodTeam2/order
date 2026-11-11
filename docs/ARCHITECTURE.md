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

## Modèle de données

Approche orientée document (dossier d'architecture, schéma « Commande ») : la commande
embarque ses lignes, adresses et promotions pour éviter les jointures et figer l'historique.

| Collection         | Rôle                                                    |
| ------------------ | ------------------------------------------------------- |
| `carts`            | Panier d'un client (un par client) : restaurant, lignes avec choix et prix, total |
| `orders`           | Commande : statut, totaux, `customerSnapshot`, adresses, `items`, `promotions`, `notes` |
| `order_payments`   | Paiements d'une commande : prestataire, statut, montant, devise, identifiant de transaction |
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

## Exigences non fonctionnelles qui concernent la Commande

| ENF    | Exigence                          | Impact pour ce service                                        |
| ------ | --------------------------------- | ------------------------------------------------------------- |
| ENF-01 | Haute disponibilité               | Service sans état, réplicable ; publication d'événements fiable |
| ENF-03 | Temps de réponse maîtrisé         | Index MongoDB, traitements non critiques asynchrones           |
| ENF-04 | Scalabilité horizontale           | Aucun état en mémoire, configuration par variables d'environnement |
| ENF-05 | Sécurisation des données          | Aucune donnée de carte stockée, validation des entrées, secrets hors du code |
| ENF-06 | Authentifications / autorisations | Un client n'accède qu'à son panier et ses commandes            |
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
| Authentification    | JWT RS256 (`sub`, `role`), **provisoire** | Même méthode que le Catalogue, en attente du service Auth ; limitée au module `src/auth/` |
| Appels au Catalogue | `fetch` natif + délai maximal    | Pas de dépendance supplémentaire ; erreurs traduites en 404 / 503 |
