/** Minimal Azure DevOps REST HTTP client with PAT Basic auth, token redaction, and error classification. */

/** User-Agent sent with every request. */
const USER_AGENT = 'dsh-forge-azure/0.1.1'

/** Wording Azure DevOps uses for throttling refusals. */
const RATE_LIMIT = /rate[\s_-]*limit|too many requests|throttl/i

/**
 * Remove credentials and HTML from diagnostics, and bound their length.
 * @param {unknown} text
 * @param {string} [token]
 * @returns {string}
 */
export function sanitizeDiagnostic(text, token) {
  let out = String(text ?? '').replace(/^\uFEFF/, '')
  if (token) {
    out = out.split(token).join('[redacted]')
    const basic = Buffer.from(`:${token}`, 'utf8').toString('base64')
    out = out.split(basic).join('[redacted]')
  }
  out = out.replace(/Basic\s+[A-Za-z0-9+/=]+/gi, 'Basic [redacted]')
  if (out.trimStart().startsWith('<')) return ''
  out = out.replace(/\s+/g, ' ').trim()
  return out.length > 400 ? `${out.slice(0, 397)}...` : out
}

/** Extract a human-readable message from an Azure error body or plain-text response. */
function errorMessage(data, text, token) {
  if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
    if (typeof data.message === 'string') {
      const message = sanitizeDiagnostic(data.message, token)
      if (message.length > 0) return message
    }
    if (typeof data.error === 'string') {
      const message = sanitizeDiagnostic(data.error, token)
      if (message.length > 0) return message
    }
    if (data.value !== null && typeof data.value === 'object' && !Array.isArray(data.value)
      && typeof data.value.message === 'string') {
      const message = sanitizeDiagnostic(data.value.message, token)
      if (message.length > 0) return message
    }
  }
  const firstLine = String(text ?? '').split('\n').map(line => line.trim()).find(line => line.length > 0) ?? ''
  const sanitized = sanitizeDiagnostic(firstLine, token)
  return sanitized.length > 0 ? sanitized : undefined
}

/**
 * One failed Azure DevOps request or response.
 *
 * `kind` says what failed: `http` (non-2xx status), `parse` (a JSON response could not be
 * parsed), `network` (the request could not be completed), `timeout` (the configured
 * per-request deadline elapsed), `too-large` (the answer exceeded the byte budget),
 * `unauthenticated` (no token is configured), or `aborted` (the caller's signal aborted).
 */
export class AzureHttpError extends Error {
  /**
   * @param {string} message - sanitized diagnostic; never contains the personal access token.
   * @param {{ status?: number, kind?: string, rateLimited?: boolean, ambiguous?: boolean }} [details]
   */
  constructor(message, { status = undefined, kind = 'http', rateLimited = false, ambiguous = false } = {}) {
    super(message)
    this.name = 'AzureHttpError'
    this.status = status
    this.kind = kind
    this.rateLimited = rateLimited
    this.ambiguous = ambiguous
  }
}

/**
 * HTTP client for one provider instance. The token is looked up for every request and sent
 * only as HTTP Basic credentials (`Authorization: Basic base64(":" + PAT)`), never in a URL.
 * Redirects are not followed: an Azure sign-in redirect means the token was not accepted.
 */
export class AzureClient {
  #tokenSource
  #timeoutMs
  #maxOutputBytes
  #apiBaseUrl

  /**
   * @param {{ tokenSource: () => string, timeoutMs: number, maxOutputBytes: number, apiBaseUrl?: string }} options
   */
  constructor({ tokenSource, timeoutMs, maxOutputBytes, apiBaseUrl = undefined }) {
    this.#tokenSource = tokenSource
    this.#timeoutMs = timeoutMs
    this.#maxOutputBytes = maxOutputBytes
    this.#apiBaseUrl = apiBaseUrl
  }

  /**
   * Send a request to one host. With `apiBaseUrl` configured (tests or a proxy), the base URL
   * replaces the `https://<host>` origin while the API path keeps the organization and project.
   *
   * @param {string} host - canonical host.
   * @param {string} method - HTTP method.
   * @param {string} path - API path starting with `/`, with every dynamic segment encoded.
   * @param {{ query?: Record<string, unknown>, body?: unknown, signal?: AbortSignal, maxBytes?: number, expectJson?: boolean }} [options]
   * @returns {Promise<{ status: number, headers: Headers, text: string, data: unknown }>}
   * @throws {AzureHttpError}
   */
  async request(host, method, path, { query = {}, body, signal, maxBytes = this.#maxOutputBytes, expectJson = true } = {}) {
    const origin = this.#apiBaseUrl ?? `https://${host}`
    return await this.#send(this.#buildUrl(origin, path, query), method, { body, signal, maxBytes, expectJson })
  }

  /**
   * Send a request to an absolute URL, used only for the accounts probe that names no
   * organization. The URL must use HTTPS and must not carry credentials.
   */
  async requestAbsolute(url, { method = 'GET', body, signal, maxBytes = this.#maxOutputBytes, expectJson = true } = {}) {
    let parsed
    try {
      parsed = new URL(url)
    } catch {
      throw new Error(`forge-azure: invalid request URL ${JSON.stringify(url)}`)
    }
    if (parsed.protocol !== 'https:') throw new Error('forge-azure: refusing a non-HTTPS request URL')
    if (parsed.username !== '' || parsed.password !== '') throw new Error('forge-azure: refusing a request URL with credentials')
    return await this.#send(parsed, method, { body, signal, maxBytes, expectJson })
  }

  #buildUrl(origin, path, query) {
    const url = new URL(`${origin}${path.startsWith('/') ? path : `/${path}`}`)
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
    }
    return url
  }

  async #send(url, method, { body, signal, maxBytes, expectJson }) {
    const token = this.#tokenSource()
    if (typeof token !== 'string' || token.length === 0) {
      throw new AzureHttpError('No Azure DevOps personal access token is configured', { kind: 'unauthenticated' })
    }

    const headers = {
      Accept: 'application/json',
      Authorization: `Basic ${Buffer.from(`:${token}`, 'utf8').toString('base64')}`,
      'User-Agent': USER_AGENT,
      'X-TFS-FedAuthRedirect': 'Suppress',
    }
    let payload
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json'
      payload = JSON.stringify(body)
    }

    const timeoutSignal = AbortSignal.timeout(this.#timeoutMs)
    const scoped = signal === undefined ? undefined : new AbortController()
    const onCallerAbort = scoped ? () => scoped.abort(signal.reason) : undefined
    const onTimeoutAbort = scoped ? () => scoped.abort(timeoutSignal.reason) : undefined
    if (scoped && onCallerAbort && onTimeoutAbort) {
      if (signal.aborted) scoped.abort(signal.reason)
      else if (timeoutSignal.aborted) scoped.abort(timeoutSignal.reason)
      else {
        signal.addEventListener('abort', onCallerAbort, { once: true })
        timeoutSignal.addEventListener('abort', onTimeoutAbort, { once: true })
      }
    }
    const combined = scoped ? scoped.signal : timeoutSignal
    let response
    let text
    try {
      response = await fetch(url, { method, headers, body: payload, signal: combined, redirect: 'manual' })
      // Azure DevOps answers a rejected or missing token with 203, a redirect to its sign-in
      // page, or 401. Reading an HTML sign-in page would waste the response budget.
      if (response.status === 203 || (response.status >= 300 && response.status < 400)) {
        try { await response.body?.cancel?.() } catch { /* the body is already gone */ }
        throw new AzureHttpError('Azure DevOps asked for sign-in; the personal access token was not accepted', {
          status: response.status, kind: 'http',
        })
      }
      const declared = Number(response.headers.get('content-length') ?? '0')
      if (Number.isFinite(declared) && declared > maxBytes) {
        try { await response.body?.cancel?.() } catch { /* the body is already gone */ }
        throw new AzureHttpError(`Azure DevOps response exceeded the ${maxBytes}-byte limit`, {
          status: response.status, kind: 'too-large', ambiguous: response.ok,
        })
      }
      text = await response.text()
    } catch (error) {
      if (error instanceof AzureHttpError) throw error
      if (signal?.aborted) throw new AzureHttpError('Azure DevOps request aborted', { kind: 'aborted' })
      if (timeoutSignal.aborted) {
        throw new AzureHttpError(`Azure DevOps request timed out after ${this.#timeoutMs}ms`, { kind: 'timeout', ambiguous: true })
      }
      const cause = sanitizeDiagnostic(error?.cause?.message ?? error?.message ?? String(error), token)
      throw new AzureHttpError(`Azure DevOps request failed: ${cause || 'network error'}`, { kind: 'network', ambiguous: true })
    } finally {
      if (onCallerAbort) signal.removeEventListener('abort', onCallerAbort)
      if (onTimeoutAbort) timeoutSignal.removeEventListener('abort', onTimeoutAbort)
    }

    const bytes = Buffer.byteLength(text, 'utf8')
    if (bytes > maxBytes) {
      throw new AzureHttpError(`Azure DevOps response exceeded the ${maxBytes}-byte limit`, {
        status: response.status, kind: 'too-large', ambiguous: response.ok,
      })
    }

    let data
    let parsed = false
    if (text.trim().length > 0) {
      try {
        data = JSON.parse(text)
        parsed = true
      } catch {
        data = undefined
      }
    }

    if (!response.ok) {
      const message = errorMessage(data, text, token) ?? `Azure DevOps answered HTTP ${response.status}`
      const rateLimited = response.status === 429 || RATE_LIMIT.test(message) || RATE_LIMIT.test(text.slice(0, 500))
      throw new AzureHttpError(message, {
        status: response.status,
        kind: 'http',
        rateLimited,
        ambiguous: response.status >= 500 || response.status === 408,
      })
    }

    if (expectJson && text.trim().length > 0 && !parsed) {
      throw new AzureHttpError('Azure DevOps returned a response that is not valid JSON', {
        status: response.status, kind: 'parse', ambiguous: true,
      })
    }

    return { status: response.status, headers: response.headers, text, data: parsed ? data : undefined }
  }
}
