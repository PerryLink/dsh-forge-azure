# Configuration — dsh-forge-azure

This document describes the configuration and authentication options for `dsh-forge-azure`, the Azure DevOps Repos (`dev.azure.com`) provider for the DeepSeek Harness 0.3.x forge registry.

## Profile Configuration (`cordis.patch.yml`)

The bundle ships `cordis.patch.yml` (registers the Azure provider into an active `ctx.forge` registry) and an optional `cordis.forge-registry.patch.yml` overlay if the forge registry is not yet mounted.

```yaml
- insert:
    - id: forge-azure
      name: dsh-forge-azure
      config:
        tokenEnv: AZURE_DEVOPS_TOKEN
```

## Authentication & Parameters

| Key | Type | Default | Description |
|---|---|---|---|
| `tokenEnv` | `string` | `AZURE_DEVOPS_TOKEN` | Environment variable name holding the Azure DevOps Personal Access Token (PAT), read dynamically on each request and sent as HTTP Basic `Authorization: Basic base64(":" + PAT)`. |
| `token` | `string` | — | Optional inline PAT override (environment variable is recommended). |
| `hosts` | `string[]` | `['dev.azure.com']` | Hostnames handled by this provider. |

## Repository Mapping

Azure DevOps uses a three-level hierarchy (`organization / project / repository`), mapped to DSH `ForgeRepository` as:

| DSH Field | Azure DevOps Value |
|---|---|
| `forge` | `azure` |
| `host` | `dev.azure.com` |
| `owner` | `<organization>/<project>` (two slash-separated segments) |
| `name` | `<repository>` |
