/**
 * Cordis plugin entry and library exports for `dsh-forge-azure`.
 *
 * As a library:
 *   import { AzureProvider } from 'dsh-forge-azure'
 *   ctx.forge.register(new AzureProvider({ hosts: ['dev.azure.com'], tokenEnv: 'AZURE_DEVOPS_TOKEN' }))
 *
 * As a DSH plugin (Cordis row `name: dsh-forge-azure`), this module registers an Azure
 * DevOps provider with the `forge` service and unregisters it when its fiber is disposed.
 */

import { AzureProvider } from './provider.js'

export { AzureProvider }
export {
  DEFAULT_CONFIG, MERGE_STRATEGIES, SUPPORTED_MERGE_METHODS, resolveOptions, resolveToken, tokenSource,
} from './config.js'
export { changeRequestKey, FORGE } from './keys.js'
export {
  CANONICAL_HOST, branchName, checkedRepository, checkedRepositoryParts, encodePath, encodeSegment, isCommit, isHost,
  parseChangeRequestUrl, parseRemoteUrl, pullRequestWebUrl, repositoryOf,
} from './urls.js'

/** Cordis plugin name. */
export const name = 'forge-azure'

/** Cordis service dependency: the forge registry must be present. */
export const inject = ['forge']

/**
 * Register the Azure DevOps provider with `ctx.forge` as an effect on this plugin's fiber.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx - Cordis context with the `forge` service.
 * @param {Record<string, any>} [config] - provider options; see README for the full list.
 * @returns {void}
 */
export function apply(ctx, config = {}) {
  const fiber = ctx?.fiber
  if (fiber?.isDisposed || fiber?.signal?.aborted) return
  const provider = new AzureProvider(config)
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => {
      const dispose = ctx.forge.register(provider)
      return () => {
        if (typeof dispose === 'function') dispose()
      }
    }, 'forge-azure: provider')
  } else {
    ctx.forge.register(provider)
  }
}
