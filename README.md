# GoodFood — Microservice Commande

Microservice **Commande** du projet de refonte e-commerce **GoodFood**.
Il gère le panier, la validation des commandes et le paiement en ligne, et les expose
aux autres briques du SI via l'API Gateway (Kong).

> Contexte, périmètre fonctionnel et choix d'architecture : voir [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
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

L'API répond sur <http://localhost:3001> et MongoDB sur `localhost:27018`.

> Les ports **3001** et **27018** évitent les conflits avec le Catalogue (3000) et avec un
> MongoDB installé sur la machine (27017). Ils se changent avec `APP_EXPOSED_PORT` et `MONGO_EXPOSED_PORT`.

MongoDB tourne en **replica set à un nœud** (`rs0`), initialisé automatiquement au premier
démarrage : c'est nécessaire pour les transactions multi-documents.

### Consulter la base avec Mongo Express

Mongo Express (interface web) démarre avec les autres services sur <http://localhost:8082>.
Le port se change avec `MONGO_EXPRESS_EXPOSED_PORT`.

### Commandes utiles

```bash
docker compose up -d mongo         # lancer uniquement la base (si l'API tourne en local)
docker compose logs -f api         # suivre les logs de l'API
docker compose exec mongo mongosh order   # console MongoDB
docker compose down                # arrêter (les données sont conservées)
docker compose down -v             # arrêter ET supprimer les données de la base
```

## API

Documentation interactive (Swagger) : <http://localhost:3001/docs>
(spécification OpenAPI brute : <http://localhost:3001/docs-json>).

Toutes les routes sont versionnées (`/v1`).

## Développement sans Docker pour l'API

```bash
npm install
docker compose up -d mongo   # la base reste dans Docker
# dans .env, garder MONGO_URI=mongodb://localhost:27018/order?replicaSet=rs0&directConnection=true
npm run start:dev
```

## Variables d'environnement

Définies dans `.env` (copie de [.env.example](.env.example), jamais commité).

| Variable                     | Défaut      | Rôle                                                       |
| ---------------------------- | ----------- | ---------------------------------------------------------- |
| `NODE_ENV`                   | development | Environnement d'exécution                                  |
| `PORT`                       | 3000        | Port d'écoute de l'API dans le conteneur                   |
| `APP_EXPOSED_PORT`           | 3001        | Port de l'API exposé sur la machine hôte                   |
| `MONGO_URI`                  | `mongodb://localhost:27018/order?replicaSet=rs0&directConnection=true` | Chaîne de connexion MongoDB (dans Docker : `mongo:27017`) |
| `MONGO_DB`                   | order       | Nom de la base                                             |
| `MONGO_EXPOSED_PORT`         | 27018       | Port MongoDB exposé sur la machine hôte                    |
| `MONGO_EXPRESS_EXPOSED_PORT` | 8082        | Port de Mongo Express sur la machine hôte                  |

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
| `npm run test:e2e`   | Tests end-to-end (base Docker lancée)           |
| `npm run test:cov`   | Couverture de tests                             |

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
docker-compose.yml  environnement de dev (API + MongoDB)
```
