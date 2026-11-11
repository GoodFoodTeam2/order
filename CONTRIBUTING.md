# Contribuer au microservice Commande

## Gitflow

Le dépôt suit le modèle **Gitflow**.

| Branche       | Créée depuis | Fusionnée dans      | Rôle                                         |
| ------------- | ------------ | ------------------- | -------------------------------------------- |
| `main`        | —            | —                   | Code en production. Chaque merge = une version taguée |
| `develop`     | `main`       | —                   | Intégration continue du développement        |
| `feature/*`   | `develop`    | `develop`           | Nouvelle fonctionnalité ou chantier technique |
| `release/*`   | `develop`    | `main` et `develop` | Préparation d'une version (stabilisation)    |
| `hotfix/*`    | `main`       | `main` et `develop` | Correctif urgent en production               |

Règles :

- On ne pousse **jamais** directement sur `main` ni sur `develop` : tout passe par une Pull Request.
- Une branche `feature/*` traite un seul sujet et reste courte.
- Nommage : `feature/<sujet-court>`, `release/<x.y.z>`, `hotfix/<sujet-court>`
  (ex. `feature/gestion-panier`, `release/0.1.0`, `hotfix/prix-negatif`).
- Les versions suivent [SemVer](https://semver.org/lang/fr/) et sont taguées sur `main` (`v0.1.0`).

### Exemple : nouvelle fonctionnalité

```bash
git switch develop
git pull
git switch -c feature/gestion-panier
# ... commits ...
git push -u origin feature/gestion-panier
# puis ouvrir une PR feature/gestion-panier -> develop
```

## Messages de commit

Format [Conventional Commits](https://www.conventionalcommits.org/fr/) :

```
<type>(<portée optionnelle>): <description courte à l'impératif>
```

Types : `feat`, `fix`, `docs`, `chore`, `refactor`, `test`, `ci`, `build`, `perf`.

Exemples : `feat(panier): ajouter un article au panier`, `fix: corriger le calcul du total du panier`.

## Vérifications avant commit

Un hook git (`.husky/pre-commit`, installé automatiquement par `npm install`) bloque le commit
s'il reste des erreurs :

1. **ESLint** sur les fichiers `.ts` indexés (`lint-staged`) : les problèmes corrigeables
   automatiquement sont corrigés et ré-indexés ; une erreur restante bloque le commit
   (les warnings sont affichés sans bloquer).
2. **TypeScript** sur tout le projet (`npm run typecheck`) : une erreur de typage bloque le commit.

Pour lancer les mêmes vérifications à la main : `npx lint-staged` et `npm run typecheck`.
En cas d'urgence uniquement, `git commit --no-verify` contourne le hook.

## Pull Requests

Avant d'ouvrir une PR :

```bash
npm run lint
npm run typecheck
npm run format:check
npm run test
npm run build
```

La CI GitHub Actions rejoue ces étapes sur chaque PR vers `develop` ou `main`.
Une PR doit décrire **quoi** et **pourquoi**, et indiquer comment la tester.
