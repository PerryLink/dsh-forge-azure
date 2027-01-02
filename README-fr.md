<div align="center">

# dsh-forge-azure

**Fournisseur Forge Azure DevOps Repos (dev.azure.com) pour DSH 0.4.x**

DSH 0.4.x · v0.1.7 · Forge Provider · Zéro dépendance runtime

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · **Français** · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

`dsh-forge-azure` (Cordis ID : `perrylink-forge-azure`) implémente le contrat `ForgeProvider` de DSH 0.4.x pour Azure DevOps Repos (`dev.azure.com`), en mappant `<organization>/<project>/<repository>` dans `ctx.forge` pour consulter PR, contrôles, diffs, fichiers, `markReady` et `merge`.

## Fonctionnalités clés

- **Mappage à trois niveaux** : Normalise les dépôts et liens `dev.azure.com` et `.visualstudio.com` en `owner: '<organization>/<project>'` et `name: '<repository>'`.
- **Contrat `ForgeProvider` complet** : Implémente lecture de PR, diffs, fichiers, `markReady` et `merge`.
- **Extensions optionnelles** : Prend en charge `fetchChecks`, `readDescription` et `snapshotBatchSize`.
- **Authentification PAT renforcée** : Envoie `Authorization: Basic` depuis `AZURE_DEVOPS_TOKEN`, bloque les redirections (`redirect: 'manual'`) et masque les jetons dans les journaux.

## Surface d'intégration

| Couche | Méthodes prises en charge | Rôle |
| --- | --- | --- |
| Analyse d'URL | `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl` | Mappe les distants et liens `dev.azure.com` vers `ForgeRepository`. |
| Lecture & fichiers | `fetch`, `findByHead`, `readiness`, `diff`, `fileText`, `fileUrl` | Consulte l'état des PR, diffs et fichiers du dépôt. |
| Écriture | `markReady`, `merge` | Passe un brouillon en prêt et exécute `merge` / `squash` / `rebase`. |
| Extensions | `fetchChecks`, `readDescription`, `snapshotBatchSize` | Expose les contrôles, descriptions et taille des lots. |

## Installation

Prérequis : DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1` (ESM pur, zéro dépendance runtime).

```bash
dsh plugin --profile <name> add dsh-forge-azure
```

Exportez votre PAT dans `AZURE_DEVOPS_TOKEN` avec les droits Code minimaux ; si `ctx.forge` n'est pas encore actif, activez aussi `cordis.forge-registry.patch.yml`.

## Configuration

| Clé | Valeur par défaut | Description |
| --- | --- | --- |
| `hosts` | `["dev.azure.com"]` | Hôtes Azure DevOps autorisés. |
| `tokenEnv` | `"AZURE_DEVOPS_TOKEN"` | Variable d'environnement contenant le PAT. |
| `organization` | `undefined` | Organisation par défaut optionnelle. |
| `apiBaseUrl` | `undefined` | URL REST personnalisée pour tests ou passerelles. |
| `timeoutMs` | `15000` | Délai d'expiration HTTP par requête (ms). |

Voir [docs/configuration.md](docs/configuration.md) pour la pagination et les limites avancées.

## Sécurité et confidentialité

- **Hygiène des identifiants** : Jetons transmis uniquement via `Authorization: Basic`, masqués dans les logs/erreurs et jamais transférés sur redirection HTTP.
- **Périmètre de vérification** : Les tests locaux mock HTTP et d'intégration `ForgeService` réussissent ; les écritures réelles sur Azure DevOps n'ont pas encore été testées—validez d'abord sur un dépôt de test.
- **Champ d'application** : Cible le cloud `dev.azure.com`.

## Documentation et licence

- Présentation marché (chinois) : [docs/MARKET-zh.md](docs/MARKET-zh.md)
- Présentation marché (anglais) : [docs/MARKET-en.md](docs/MARKET-en.md)
- Scénario de captures : [docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- Configuration et écosystème : [docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- Licence : Apache-2.0, voir [LICENSE](LICENSE)
