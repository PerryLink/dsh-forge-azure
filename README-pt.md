<div align="center">

# dsh-forge-azure

**Provedor Forge do Azure DevOps Repos (dev.azure.com) para DSH 0.4.x**

DSH 0.4.x · v0.1.7 · Forge Provider · Zero dependências em runtime

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · **Português** · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

`dsh-forge-azure` (Cordis ID: `perrylink-forge-azure`) implementa o contrato `ForgeProvider` do DSH 0.4.x para o Azure DevOps Repos (`dev.azure.com`), mapeando `<organization>/<project>/<repository>` no `ctx.forge` para inspecionar PRs, políticas, diffs, arquivos, `markReady` e `merge`.

## Recursos principais

- **Mapeamento em três níveis**: Normaliza remotos e links de `dev.azure.com` e `.visualstudio.com` em `owner: '<organization>/<project>'` e `name: '<repository>'`.
- **Contrato `ForgeProvider` completo**: Implementa leitura de PRs, diffs, arquivos, `markReady` e `merge`.
- **Extensões opcionais**: Oferece `fetchChecks`, `readDescription` e `snapshotBatchSize`.
- **Autenticação PAT reforçada**: Envia `Authorization: Basic` via `AZURE_DEVOPS_TOKEN`, bloqueia redirecionamentos (`redirect: 'manual'`) e oculta tokens nos logs.

## Superfície de integração

| Camada | Métodos suportados | Finalidade |
| --- | --- | --- |
| Análise de URL | `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl` | Mapeia remotos e links `dev.azure.com` para `ForgeRepository`. |
| Leitura e arquivos | `fetch`, `findByHead`, `readiness`, `diff`, `fileText`, `fileUrl` | Consulta estado do PR, prontidão, diffs e arquivos. |
| Escrita | `markReady`, `merge` | Ativa PRs rascunho e executa `merge` / `squash` / `rebase`. |
| Extensões | `fetchChecks`, `readDescription`, `snapshotBatchSize` | Expõe checagens de política, descrições e tamanho de lote. |

## Instalação

Requisitos: DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1` (ESM puro, zero dependências em runtime).

```bash
dsh plugin --profile <name> add dsh-forge-azure
```

Exporte seu PAT em `AZURE_DEVOPS_TOKEN` com escopo mínimo de Code; se `ctx.forge` ainda não estiver ativo, habilite também `cordis.forge-registry.patch.yml`.

## Configuração

| Chave | Padrão | Descrição |
| --- | --- | --- |
| `hosts` | `["dev.azure.com"]` | Hosts permitidos do Azure DevOps. |
| `tokenEnv` | `"AZURE_DEVOPS_TOKEN"` | Variável de ambiente contendo o PAT. |
| `organization` | `undefined` | Organização padrão opcional. |
| `apiBaseUrl` | `undefined` | URL base REST personalizada para testes ou gateways. |
| `timeoutMs` | `15000` | Tempo limite HTTP por requisição (ms). |

Veja opções adicionais de paginação e concorrência em [docs/configuration.md](docs/configuration.md).

## Segurança e privacidade

- **Higiene de credenciais**: Tokens vão apenas em `Authorization: Basic`, são ocultados em erros/logs e nunca atravessam redirecionamentos HTTP.
- **Fronteira de verificação**: Testes locais com mock HTTP e integração real com `ForgeService` passam; escritas ao vivo em organização Azure DevOps ainda não foram verificadas—teste antes em repositório não produtivo.
- **Escopo**: Voltado à nuvem `dev.azure.com`.

## Documentação e licença

- Resumo de mercado (chinês): [docs/MARKET-zh.md](docs/MARKET-zh.md)
- Resumo de mercado (inglês): [docs/MARKET-en.md](docs/MARKET-en.md)
- Roteiro de capturas: [docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- Configuração e ecossistema: [docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- Licença: Apache-2.0, consulte [LICENSE](LICENSE)
