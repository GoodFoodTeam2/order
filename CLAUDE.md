# CLAUDE.md

Contexte pour les assistants de code travaillant sur ce dépôt.

## Projet

Microservice **Commande** de GoodFood (NestJS 11, TypeScript, MongoDB).
Périmètre, place dans le SI et exigences : [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
Lancement et variables d'environnement : [README.md](README.md).
Exposition par Kong (règles de routage, en-têtes, ports) : [docs/API-GATEWAY.md](docs/API-GATEWAY.md).

## Règles de travail

- Gitflow strict (voir [CONTRIBUTING.md](CONTRIBUTING.md)) : partir de `develop`,
  créer `feature/<sujet>`, ouvrir une PR vers `develop`. Ne jamais commiter sur `main` ou `develop`.
- Commits au format Conventional Commits, en français.
- Documentation et messages en français ; code (identifiants) en anglais.
- Avant de proposer une PR : `npm run lint`, `npm run format:check`, `npm run test`, `npm run build`.

## Conventions de code

- Un module NestJS par domaine métier (`src/carts/`, `src/orders/`...) :
  `*.module.ts`, `*.controller.ts`, `*.service.ts`, `dto/`, `schemas/`.
- Valider les entrées via des DTO ; ne jamais faire confiance au client.
- Configuration uniquement par variables d'environnement (voir `.env.example`), aucun secret dans le code.
- Le service ne garde aucun état en mémoire (scalabilité horizontale).
- Tests unitaires à côté du fichier testé (`*.spec.ts`), tests e2e dans `test/`.
- Routes : uniquement sous `/v1/...` ; administration (franchisé, admin) sous `/v1/back-office/...` ;
  webhooks sous `/v1/<sujet>/webhook` (prévenir l'équipe gateway) ; jamais de CORS dans le service.

## Base de données

- Mongoose + MongoDB. Schémas dans `src/<domaine>/schemas/`.
- Identifiants en UUID v7 générés par l'application, stockés dans `_id` (chaîne).
- Champs en `camelCase`, horodatages `createdAt` / `updatedAt` (`timestamps: true`).
- Prix et montants en centimes (entiers), comme dans le Catalogue.
- Données d'autres services (restaurants, produits, clients) : références externes par identifiant,
  copiées dans la commande au moment de la validation (historique figé).
- Dépendances `@nestjs/*` : rester sur des versions publiées en CommonJS (Jest ne charge pas l'ESM).

## Environnement

- `docker compose watch` lance l'API (`api`), MongoDB (`mongo`, replica set `rs0`) et Mongo Express.
- Depuis le conteneur, la base est joignable sur `mongo:27017` ; depuis l'hôte, sur `localhost:27018`.
