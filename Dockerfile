# syntax=docker/dockerfile:1

FROM node:22-alpine AS base
WORKDIR /app

# Dépendances (couche mise en cache tant que package*.json ne change pas)
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

# Développement : NestJS en mode watch, les sources sont synchronisées par `docker compose watch`
FROM deps AS development
ENV NODE_ENV=development
COPY . .
EXPOSE 3000
CMD ["npm", "run", "start:dev"]

# Build de production
FROM deps AS build
COPY . .
RUN npm run build && npm prune --omit=dev

# Production : image légère, dépendances de prod uniquement, utilisateur non root
FROM base AS production
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "dist/main"]
