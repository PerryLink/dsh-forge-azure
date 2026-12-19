# Publishing

Version `0.1.2` is being first-published to npm by the **2026-12-18-rc4 release flow**.
- **First release (token bootstrap):** the release operator publishes `dsh-forge-azure@0.1.2` with a valid `NPM_TOKEN` (or the npmjs.com web UI as an equivalent fallback). The token is never stored in this repository.
- **Later releases (OIDC Trusted Publishing):** after the package exists on npm, configure the trusted publisher on npmjs.com: repository `PerryLink/dsh-forge-azure`, workflow `release.yml`, environment empty, permission publish. Subsequent versions then publish with provenance via OIDC (`id-token: write`) without an `NPM_TOKEN` secret.

1. Bootstrap: publish `dsh-forge-azure@0.1.2` with a valid npm token or the npmjs.com web UI.
2. Open https://www.npmjs.com/package/dsh-forge-azure/access → Trusted Publishing → GitHub Actions.
3. Repository: `PerryLink/dsh-forge-azure`; Workflow: `release.yml`; Environment: empty; Permission: publish.
4. Later versions: push a `v*` tag; `release.yml` runs tests and publishes with provenance.

> **Gap (2026-12-18):** this repository currently has no `.github/workflows/release.yml` (and no CI workflow). Add a tag-triggered `release.yml` (with an existence guard like `dsh-forge-gitee` / `dsh-mcp-extras`) before relying on step 4.

Status (2026-12-18): GitHub repository `PerryLink/dsh-forge-azure` exists; before this release round the package had not been published (2026-12-19 pre-release npm view returned 404). Version `0.1.2` is first-published by the 2026-12-18-rc4 release flow via token bootstrap; subsequent versions use OIDC Trusted Publishing as described above. No npm token value is stored in this repository.
