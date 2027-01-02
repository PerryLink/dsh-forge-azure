<div align="center">

# dsh-forge-azure

**Proveedor Forge de Azure DevOps Repos (dev.azure.com) para DSH 0.4.x**

DSH 0.4.x · v0.1.8 · Forge Provider · Sin dependencias en ejecución

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · **Español** · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

`dsh-forge-azure` (Cordis ID: `perrylink-forge-azure`) implementa el contrato `ForgeProvider` de DSH 0.4.x para Azure DevOps Repos (`dev.azure.com`), mapeando la jerarquía `<organization>/<project>/<repository>` en `ctx.forge` para consultar PRs, comprobaciones de políticas, diffs, archivos, `markReady` y `merge`.

## Capacidades principales

- **Mapeo de tres niveles**: Normaliza remotos y enlaces de `dev.azure.com` y `.visualstudio.com` en `owner: '<organization>/<project>'` y `name: '<repository>'`.
- **Interfaz `ForgeProvider` completa**: Implementa lectura de PR, diffs, archivos, `markReady` y `merge`.
- **Extensiones opcionales**: Incluye `fetchChecks`, `readDescription` y `snapshotBatchSize`.
- **Autenticación PAT reforzada**: Envía `Authorization: Basic` desde `AZURE_DEVOPS_TOKEN`, bloquea redirecciones (`redirect: 'manual'`) y oculta tokens en logs.

## Superficie de integración

| Capa | Métodos soportados | Propósito |
| --- | --- | --- |
| Resolución de URL | `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl` | Convierte remotos y enlaces de `dev.azure.com` a `ForgeRepository`. |
| Lectura y archivos | `fetch`, `findByHead`, `readiness`, `diff`, `fileText`, `fileUrl` | Inspecciona estado del PR, preparación, diffs y archivos. |
| Escritura | `markReady`, `merge` | Activa borradores y ejecuta `merge` / `squash` / `rebase`. |
| Extensiones | `fetchChecks`, `readDescription`, `snapshotBatchSize` | Expone comprobaciones, descripciones y tamaño de lote. |

## Instalación

Requisitos: DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1` (ESM puro, cero dependencias en ejecución).

```bash
dsh plugin --profile <name> add dsh-forge-azure
```

Exporte su PAT en `AZURE_DEVOPS_TOKEN` con los permisos mínimos de Code; si `ctx.forge` aún no está activo, incluya `cordis.forge-registry.patch.yml`.

## Configuración

| Clave | Valor por defecto | Descripción |
| --- | --- | --- |
| `hosts` | `["dev.azure.com"]` | Hosts permitidos de Azure DevOps. |
| `tokenEnv` | `"AZURE_DEVOPS_TOKEN"` | Variable de entorno que contiene el PAT. |
| `organization` | `undefined` | Organización predeterminada opcional. |
| `apiBaseUrl` | `undefined` | URL base REST personalizada para pruebas o pasarelas. |
| `timeoutMs` | `15000` | Tiempo de espera HTTP por solicitud (ms). |

Consulte límites, paginación y métodos de fusión en [docs/configuration.md](docs/configuration.md).

## Seguridad y privacidad

- **Higiene de credenciales**: Los tokens viajan solo en `Authorization: Basic`, se redactan en errores/logs y nunca siguen redirecciones HTTP.
- **Límite de verificación**: Pasan todas las pruebas locales con mock HTTP e integración real con `ForgeService`; las escrituras en vivo contra una organización Azure DevOps aún no se han verificado—valide primero en un repositorio de prueba.
- **Alcance**: Orientado a la nube `dev.azure.com`.

## Documentación y licencia

- Resumen de mercado (chino): [docs/MARKET-zh.md](docs/MARKET-zh.md)
- Resumen de mercado (inglés): [docs/MARKET-en.md](docs/MARKET-en.md)
- Guion de capturas: [docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- Configuración y ecosistema: [docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- Licencia: Apache-2.0, ver [LICENSE](LICENSE)
