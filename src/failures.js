/** Map Azure client errors onto DSH forge read and action failures. */

import { AzureHttpError } from './http.js'

/** Wrap an unknown error as an ordinary `Error` for diagnostics. */
function asError(error) {
  return error instanceof Error ? error : new Error(String(error))
}

/** Whether an error says the credentials were missing or refused. */
function isUnauthenticated(error) {
  return error.kind === 'unauthenticated'
    || error.status === 401
    || error.status === 203
    || (Number.isFinite(error.status) && error.status >= 300 && error.status < 400)
}

/**
 * Map a failed read onto a `ForgeFailure`. Aborts are rethrown so the caller can rethrow
 * `signal.reason`.
 *
 * @param {unknown} error
 * @returns {{ code: 'not-found' | 'unauthenticated' | 'too-large' | 'stale' | 'rate-limited' | 'unsupported' | 'tool-missing' | 'unavailable', message: string }}
 */
export function readFailure(error) {
  if (error instanceof AzureHttpError) {
    if (error.kind === 'aborted') throw error
    if (error.kind === 'too-large') return { code: 'too-large', message: error.message }
    if (error.rateLimited || error.status === 429) return { code: 'rate-limited', message: error.message }
    if (isUnauthenticated(error)) return { code: 'unauthenticated', message: error.message }
    if (error.status === 404) return { code: 'not-found', message: error.message }
    if (error.status === 413) return { code: 'too-large', message: error.message }
    return { code: 'unavailable', message: error.message }
  }
  return { code: 'unavailable', message: asError(error).message }
}

/**
 * Map a failed read that precedes a write onto a `ForgeActionFailure`: nothing was changed
 * on the host yet, so the outcome is never `unknown`.
 *
 * @param {unknown} error
 * @returns {{ code: 'unauthenticated' | 'stale' | 'failed' | 'unknown', message: string }}
 */
export function preWriteFailure(error) {
  if (error instanceof AzureHttpError) {
    if (error.kind === 'aborted') throw error
    if (isUnauthenticated(error)) return { code: 'unauthenticated', message: error.message }
    return { code: 'failed', message: error.message }
  }
  return { code: 'failed', message: asError(error).message }
}

/**
 * Map a failed write onto a `ForgeActionFailure`. A refusal is `failed`; a timeout, network
 * failure, 5xx answer, or unparseable answer leaves the outcome unknown, since the request
 * may have reached Azure DevOps and applied. Callers reconcile such outcomes with a read
 * where they can.
 *
 * @param {unknown} error
 * @returns {{ code: 'unauthenticated' | 'stale' | 'failed' | 'unknown', message: string }}
 */
export function writeFailure(error) {
  if (error instanceof AzureHttpError) {
    if (error.kind === 'aborted') throw error
    if (isUnauthenticated(error)) return { code: 'unauthenticated', message: error.message }
    if (error.rateLimited || error.status === 429) return { code: 'failed', message: error.message }
    if (error.kind === 'timeout' || error.kind === 'network' || error.kind === 'parse'
      || error.kind === 'too-large' || error.ambiguous) {
      return { code: 'unknown', message: error.message }
    }
    return { code: 'failed', message: error.message }
  }
  return { code: 'unknown', message: asError(error).message }
}
