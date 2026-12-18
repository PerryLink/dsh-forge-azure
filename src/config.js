/** Configuration defaults, validation, and token resolution for the Azure DevOps provider. */

import { isHost, isLegacyAzureHost, isSegment } from './urls.js'

/** Largest delay a Node timer accepts. */
const MAX_TIMER_DELAY_MS = 2_147_483_647

/** Merge methods the provider accepts and how they are sent to Azure DevOps. */
export const MERGE_STRATEGIES = Object.freeze({
  merge: 'noFastForward',
  squash: 'squash',
  rebase: 'rebase',
})

/** Merge methods the provider accepts by default. */
export const SUPPORTED_MERGE_METHODS = Object.freeze(['merge', 'squash', 'rebase'])

/** Default options; callers may override every field except the fixed provider identity. */
export const DEFAULT_CONFIG = Object.freeze({
  hosts: Object.freeze(['dev.azure.com']),
  tokenEnv: 'AZURE_DEVOPS_TOKEN',
  organization: undefined,
  apiBaseUrl: undefined,
  timeoutMs: 15_000,
  maxOutputBytes: 8_388_608,
  maxFileBytes: 4_194_304,
  maxDiffFiles: 100,
  maxDiffBytes: 4_194_304,
  maxDiffPages: 20,
  snapshotBatchSize: 4,
  maxConcurrentRequests: 4,
  maxHeadResults: 20,
  maxLabels: 100,
  maxReviewers: 50,
  maxPolicyPages: 5,
  mergeMethods: Object.freeze([...SUPPORTED_MERGE_METHODS]),
})

/**
 * Validate and normalize provider configuration. The token itself is resolved separately by
 * {@link resolveToken} and is never copied into the returned options object.
 *
 * @param {Record<string, unknown>} [input]
 * @returns {Record<string, any>} normalized options, without the token.
 * @throws when a field is invalid; the message is prefixed with `forge-azure:`.
 */
export function resolveOptions(input = {}) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('forge-azure: config must be an object')
  }
  const options = { ...DEFAULT_CONFIG, ...input }

  const rawHosts = Array.isArray(options.hosts) ? options.hosts : undefined
  if (rawHosts === undefined || rawHosts.length === 0) {
    throw new Error('forge-azure: hosts must be a non-empty array of host names')
  }
  const hosts = []
  for (const host of rawHosts) {
    if (typeof host !== 'string' || !isHost(host)) {
      throw new Error(`forge-azure: hosts contains an invalid host name ${JSON.stringify(host)}`)
    }
    const lower = host.toLowerCase()
    if (isLegacyAzureHost(lower) || lower === 'ssh.dev.azure.com') {
      throw new Error(
        `forge-azure: legacy Azure DevOps host ${JSON.stringify(host)} is accepted as input and normalized to dev.azure.com; list dev.azure.com in hosts instead`,
      )
    }
    if (!hosts.includes(lower)) hosts.push(lower)
  }

  if (typeof options.tokenEnv !== 'string' || options.tokenEnv.trim().length === 0) {
    throw new Error('forge-azure: tokenEnv must be a non-empty environment variable name')
  }
  if (options.token !== undefined && options.token !== null && typeof options.token !== 'string') {
    throw new Error('forge-azure: token must be a string')
  }

  let organization
  if (options.organization !== undefined && options.organization !== null && options.organization !== '') {
    if (typeof options.organization !== 'string' || !isSegment(options.organization)) {
      throw new Error(`forge-azure: organization contains an invalid name ${JSON.stringify(options.organization)}`)
    }
    organization = options.organization
  }

  let apiBaseUrl
  if (options.apiBaseUrl !== undefined && options.apiBaseUrl !== null && options.apiBaseUrl !== '') {
    if (typeof options.apiBaseUrl !== 'string') throw new Error('forge-azure: apiBaseUrl must be an HTTP(S) URL')
    let parsed
    try {
      parsed = new URL(options.apiBaseUrl)
    } catch {
      throw new Error(`forge-azure: apiBaseUrl is not a valid URL: ${JSON.stringify(options.apiBaseUrl)}`)
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('forge-azure: apiBaseUrl must use http or https')
    }
    if (parsed.username !== '' || parsed.password !== '') {
      throw new Error('forge-azure: apiBaseUrl must not carry credentials')
    }
    if (parsed.search !== '' || parsed.hash !== '') {
      throw new Error('forge-azure: apiBaseUrl must not carry a query string or fragment')
    }
    const loopback = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'
      || parsed.hostname === '::1' || parsed.hostname === '[::1]'
    if (parsed.protocol === 'http:' && !loopback) {
      throw new Error('forge-azure: apiBaseUrl must use https unless it points at a loopback mock')
    }
    apiBaseUrl = options.apiBaseUrl.replace(/\/+$/, '')
  }

  if (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs <= 0 || options.timeoutMs > MAX_TIMER_DELAY_MS) {
    throw new Error(`forge-azure: timeoutMs must be a positive integer no greater than ${MAX_TIMER_DELAY_MS}`)
  }
  for (const key of [
    'maxOutputBytes', 'maxFileBytes', 'maxDiffFiles', 'maxDiffBytes', 'snapshotBatchSize',
    'maxDiffPages', 'maxConcurrentRequests', 'maxHeadResults', 'maxLabels', 'maxReviewers', 'maxPolicyPages',
  ]) {
    if (!Number.isSafeInteger(options[key]) || options[key] <= 0) {
      throw new Error(`forge-azure: ${key} must be a positive safe integer`)
    }
  }
  if (options.maxHeadResults > 100) throw new Error('forge-azure: maxHeadResults must be no greater than 100')

  const rawMethods = options.mergeMethods
  if (!Array.isArray(rawMethods) || rawMethods.length === 0) {
    throw new Error('forge-azure: mergeMethods must be a non-empty array')
  }
  const mergeMethods = []
  for (const method of rawMethods) {
    if (!SUPPORTED_MERGE_METHODS.includes(method)) {
      throw new Error(`forge-azure: mergeMethods contains unsupported method ${JSON.stringify(method)}`)
    }
    if (!mergeMethods.includes(method)) mergeMethods.push(method)
  }

  return {
    hosts,
    tokenEnv: options.tokenEnv.trim(),
    organization,
    apiBaseUrl,
    timeoutMs: options.timeoutMs,
    maxOutputBytes: options.maxOutputBytes,
    maxFileBytes: options.maxFileBytes,
    maxDiffFiles: options.maxDiffFiles,
    maxDiffBytes: options.maxDiffBytes,
    maxDiffPages: options.maxDiffPages,
    snapshotBatchSize: options.snapshotBatchSize,
    maxConcurrentRequests: options.maxConcurrentRequests,
    maxHeadResults: options.maxHeadResults,
    maxLabels: options.maxLabels,
    maxReviewers: options.maxReviewers,
    maxPolicyPages: options.maxPolicyPages,
    mergeMethods,
  }
}

/** The token configured directly, or the value of one environment variable read now. */
export function resolveToken(input = {}, tokenEnv = DEFAULT_CONFIG.tokenEnv) {
  const direct = typeof input.token === 'string' ? input.token.trim() : ''
  if (direct.length > 0) return direct
  const envName = typeof tokenEnv === 'string' && tokenEnv.trim().length > 0 ? tokenEnv.trim() : DEFAULT_CONFIG.tokenEnv
  const fromEnv = process.env[envName]
  return typeof fromEnv === 'string' ? fromEnv.trim() : ''
}

/**
 * Build a token lookup that reads the environment on every call, so a rotated PAT applies
 * without restarting the provider. A non-empty direct `token` wins over the environment.
 *
 * @param {Record<string, unknown>} [input] - raw provider configuration.
 * @param {string} [tokenEnv] - environment variable name.
 * @returns {() => string}
 */
export function tokenSource(input = {}, tokenEnv = DEFAULT_CONFIG.tokenEnv) {
  const direct = typeof input.token === 'string' ? input.token.trim() : ''
  const envName = typeof tokenEnv === 'string' && tokenEnv.trim().length > 0 ? tokenEnv.trim() : DEFAULT_CONFIG.tokenEnv
  if (direct.length > 0) return () => direct
  return () => {
    const value = process.env[envName]
    return typeof value === 'string' ? value.trim() : ''
  }
}
