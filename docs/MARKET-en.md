# dsh-forge-azure Market Brief (English)

## One-Line Positioning

A zero-dependency Azure DevOps Repos (`dev.azure.com`) provider for DSH 0.4.x `ctx.forge`, bringing PR inspection, policy checks, diffs, and merge actions to Azure DevOps teams.

## Problems Solved

- **Three-Level Coordinate Mapping**: Normalizes `dev.azure.com` (and legacy `.visualstudio.com`) remotes and PR links into `owner: '<organization>/<project>'` and `name: '<repository>'`.
- **Full `ForgeProvider` Surface**: Implements all required methods plus `fetchChecks`, `readDescription`, and `snapshotBatchSize`, supporting `markReady` and `merge` / `squash` / `rebase`.
- **Hardened PAT Hygiene**: Reads PATs from `AZURE_DEVOPS_TOKEN` (or `tokenEnv`), sends `Authorization: Basic` headers with `redirect: 'manual'`, and redacts tokens from errors and logs.

## Security & Verification Boundaries

- **Verification Scope**: Local loopback mock HTTP tests and real DSH `ForgeService` integration tests pass; live authenticated writes against a production Azure DevOps organization have not yet been run—validate in a test repo first.
- **Zero Runtime Dependencies**: Pure ESM using Node.js built-ins only.
