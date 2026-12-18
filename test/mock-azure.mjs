/**
 * Loopback mock of the subset of the Azure DevOps REST API this provider uses.
 *
 * No test reaches dev.azure.com: every request goes to 127.0.0.1 on an ephemeral port. The
 * mock records requests (never printing them), validates the PAT as HTTP Basic credentials,
 * and can inject failures, delays, and pull request head races.
 */

import { createServer } from 'node:http'
import {
  PROJECT, PROJECT_ID, REPO_NAME, TOKEN, changes, connectionData, evaluations, files, labels, pullRequests,
  statuses, threads,
} from './fixtures.mjs'

/** Sleep without keeping the process alive beyond the requested duration. */
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/** Decode one URL path segment, tolerating malformed input. */
function decodeSegment(value) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** Normalize a URL pathname so project names with spaces compare naturally. */
function normalizePath(pathname) {
  return pathname.split('/').map(decodeSegment).join('/')
}

/** Write one HTTP response. */
function send(res, status, body, headers = {}) {
  if (res.writableEnded || res.destroyed) return
  let payload
  const responseHeaders = { ...headers }
  if (typeof body === 'string') {
    payload = body
    if (!('Content-Type' in responseHeaders)) responseHeaders['Content-Type'] = 'text/html; charset=utf-8'
  } else {
    payload = JSON.stringify(body ?? null)
    if (!('Content-Type' in responseHeaders)) responseHeaders['Content-Type'] = 'application/json; charset=utf-8'
  }
  try {
    res.writeHead(status, responseHeaders)
    res.end(payload)
  } catch {
    // The client may have aborted while a delayed response was pending.
  }
}

/** Whether a method/path matcher matches one request. */
function matches(method, pattern, requestMethod, path) {
  if (method !== undefined && method !== requestMethod) return false
  return pattern instanceof RegExp ? pattern.test(path) : path === pattern
}

const PROJECT_BASE = `/acme/${PROJECT}/_apis`
const REPO_BASE = `${PROJECT_BASE}/git/repositories/${REPO_NAME}`
const PR_BASE = `${REPO_BASE}/pullrequests`
const PR_ROUTE = /^\/acme\/Web Shop\/_apis\/git\/repositories\/store\/pullrequests\/(\d+)(?:\/(statuses|threads|labels))?$/

export class MockAzureServer {
  /**
   * @param {{ token?: string, host?: string }} [options]
   */
  constructor({ token = TOKEN, host = '127.0.0.1' } = {}) {
    this.token = token
    this.host = host
    this.prs = new Map(pullRequests().map(pullRequest => [pullRequest.pullRequestId, pullRequest]))
    this.statuses = statuses()
    this.evaluations = evaluations()
    this.threads = threads()
    this.labels = labels()
    this.changes = changes()
    this.files = files()
    this.connectionData = connectionData
    /** Request log: method, normalized path, raw URL, query, body, Authorization header. */
    this.requests = []
    /** Failure injections: { method?, path, status, body?, headers?, remaining? }. */
    this.failures = []
    /** Delay injections: { method?, path, ms, remaining? }. */
    this.delays = []
    /** Answer for an invalid or missing Authorization header. */
    this.authStatus = 401
    /** Runs before a pull request PATCH is applied, for head-race tests. */
    this.beforePatch = undefined
    /** When true, a successful completion applies but answers HTTP 500, for reconcile tests. */
    this.failCompletionResponse = false
    this.server = undefined
    this.port = undefined
    this.apiBaseUrl = undefined
  }

  /** Start the server on an ephemeral loopback port. */
  async start() {
    this.server = createServer((req, res) => {
      this.#handle(req, res).catch((error) => {
        send(res, 500, { message: `mock failure: ${error instanceof Error ? error.message : String(error)}` })
      })
    })
    await new Promise((resolve, reject) => {
      this.server.once('error', reject)
      this.server.listen(0, this.host, () => resolve())
    })
    this.port = this.server.address().port
    this.apiBaseUrl = `http://${this.host}:${this.port}`
    return this
  }

  /** Stop the server and any connections it still holds. */
  async close() {
    if (this.server === undefined) return
    await new Promise((resolve) => {
      this.server.close(() => resolve())
      this.server.closeAllConnections?.()
    })
    this.server = undefined
  }

  /** The mutable pull request with this id. */
  pr(number) {
    return this.prs.get(number)
  }

  /** Inject one failure; `remaining` defaults to one response. */
  fail({ method, path, status = 500, body = { message: 'injected failure' }, headers = {}, remaining = 1 }) {
    this.failures.push({ method, path, status, body, headers, remaining })
    return this
  }

  /** Inject one delayed response; `remaining` defaults to one response. */
  delay({ method, path, ms = 100, remaining = 1 }) {
    this.delays.push({ method, path, ms, remaining })
    return this
  }

  /** Requests whose method and path match. */
  requestsFor(method, pattern) {
    return this.requests.filter(request => matches(method, pattern, request.method, request.path))
  }

  #takeInjection(list, method, path) {
    for (const entry of list) {
      if (!matches(entry.method, entry.path, method, path)) continue
      if (entry.remaining !== undefined && entry.remaining <= 0) continue
      if (typeof entry.remaining === 'number' && Number.isFinite(entry.remaining)) entry.remaining -= 1
      return entry
    }
    return undefined
  }

  async #handle(req, res) {
    const url = new URL(req.url ?? '/', `http://${this.host}`)
    const path = normalizePath(url.pathname)
    const method = req.method ?? 'GET'
    const query = Object.fromEntries(url.searchParams.entries())
    let text = ''
    for await (const chunk of req) text += chunk
    let body
    if (text.length > 0) {
      try {
        body = JSON.parse(text)
      } catch {
        body = text
      }
    }
    const authorization = req.headers.authorization
    this.requests.push({ method, path, rawUrl: req.url, query, body, authorization })

    const delay = this.#takeInjection(this.delays, method, path)
    if (delay !== undefined) await sleep(delay.ms)

    const expected = `Basic ${Buffer.from(`:${this.token}`, 'utf8').toString('base64')}`
    if (authorization !== expected) {
      const headers = this.authStatus === 302 ? { Location: 'https://spsprodeus.vssps.visualstudio.com/_signin' } : {}
      send(res, this.authStatus, this.authStatus === 203 || this.authStatus === 302
        ? '<!DOCTYPE html><html><body>Sign in</body></html>'
        : { message: 'TF400813: The user is not authorized to access this resource.' }, headers)
      return
    }

    const failure = this.#takeInjection(this.failures, method, path)
    if (failure !== undefined) {
      send(res, failure.status, failure.body, failure.headers)
      return
    }

    this.#route(req, res, method, path, query, body)
  }

  #route(req, res, method, path, query, body) {
    if (method === 'GET' && path === REPO_BASE) {
      send(res, 200, {
        id: 'repo-id', name: REPO_NAME, defaultBranch: 'refs/heads/main',
        project: { id: PROJECT_ID, name: PROJECT },
        remoteUrl: `https://dev.azure.com/acme/Web%20Shop/_git/${REPO_NAME}`,
        webUrl: `https://dev.azure.com/acme/Web%20Shop/_git/${REPO_NAME}`,
      })
      return
    }

    if (method === 'GET' && path === `${REPO_BASE}/pullrequests`) {
      const statusFilter = query['searchCriteria.status']
      const sourceFilter = query['searchCriteria.sourceRefName']
      const list = [...this.prs.values()].filter(pullRequest => (
        (statusFilter === undefined || statusFilter === 'all' || pullRequest.status === statusFilter)
        && (sourceFilter === undefined || pullRequest.sourceRefName === sourceFilter)
      ))
      send(res, 200, { count: list.length, value: list })
      return
    }

    if (method === 'GET' && path === `${REPO_BASE}/diffs/commits`) {
      send(res, 200, this.changes)
      return
    }

    if (method === 'GET' && path === `${REPO_BASE}/items`) {
      const requested = typeof query.path === 'string' ? query.path.replace(/^\/+/, '') : ''
      const commit = query['versionDescriptor.version']
      const key = `${commit}:${requested}`
      if (!(key in this.files)) {
        send(res, 404, { message: `TF401174: The item '${query.path ?? ''}' could not be found in the repository at version ${commit}.` })
        return
      }
      const content = this.files[key]
      if (content === null) {
        send(res, 200, {
          path: `/${requested}`, gitObjectType: 'blob', commitId: commit, size: 1024,
          contentMetadata: { isBinary: true },
        })
        return
      }
      send(res, 200, {
        path: `/${requested}`, gitObjectType: 'blob', commitId: commit,
        content, size: Buffer.byteLength(content, 'utf8'), contentMetadata: { isBinary: false },
      })
      return
    }

    if (method === 'GET' && path === '/acme/Web Shop/_apis/policy/evaluations') {
      const top = Number(query.$top ?? this.evaluations.length)
      const skip = Number(query.$skip ?? 0)
      send(res, 200, this.evaluations.slice(skip, skip + top))
      return
    }

    if (method === 'GET' && path === '/acme/_apis/connectionData') {
      send(res, 200, this.connectionData)
      return
    }

    const prMatch = PR_ROUTE.exec(path)
    if (prMatch !== null) {
      const number = Number(prMatch[1])
      const suffix = prMatch[2]
      const pullRequest = this.prs.get(number)
      if (method === 'GET' && suffix === undefined) {
        if (pullRequest === undefined) {
          send(res, 404, { message: `TF401175: The pull request ${number} does not exist.` })
          return
        }
        send(res, 200, pullRequest)
        return
      }
      if (method === 'GET' && suffix === 'statuses') {
        send(res, 200, { count: this.statuses.length, value: this.statuses })
        return
      }
      if (method === 'GET' && suffix === 'threads') {
        send(res, 200, { count: this.threads.length, value: this.threads })
        return
      }
      if (method === 'GET' && suffix === 'labels') {
        send(res, 200, { count: this.labels.length, value: this.labels })
        return
      }
      if (method === 'PATCH' && suffix === undefined) {
        if (pullRequest === undefined) {
          send(res, 404, { message: `TF401175: The pull request ${number} does not exist.` })
          return
        }
        if (typeof this.beforePatch === 'function') this.beforePatch(pullRequest, body, this)
        this.#patchPullRequest(res, pullRequest, body)
        return
      }
    }

    send(res, 404, { message: `no mock route for ${method} ${path}` })
  }

  #patchPullRequest(res, pullRequest, body) {
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      send(res, 400, { message: 'Invalid request body.' })
      return
    }
    if (typeof body.isDraft === 'boolean') {
      pullRequest.isDraft = body.isDraft
      send(res, 200, pullRequest)
      return
    }
    if (body.status === 'completed') {
      if (pullRequest.status !== 'active') {
        send(res, 409, { message: 'The pull request is not active and cannot be completed.' })
        return
      }
      const expected = body.lastMergeSourceCommit?.commitId
      const current = pullRequest.lastMergeSourceCommit?.commitId
      if (expected !== current) {
        send(res, 409, { message: 'The pull request cannot be completed because the source branch has changed.' })
        return
      }
      pullRequest.status = 'completed'
      pullRequest.closedDate = '2026-12-18T12:00:00.000Z'
      if (body.completionOptions !== undefined) pullRequest.completionOptions = body.completionOptions
      if (this.failCompletionResponse) {
        this.failCompletionResponse = false
        send(res, 500, { message: 'completion applied but the response failed' })
        return
      }
      send(res, 200, pullRequest)
      return
    }
    if (body.status === 'abandoned') {
      pullRequest.status = 'abandoned'
      pullRequest.closedDate = '2026-12-18T12:00:00.000Z'
      send(res, 200, pullRequest)
      return
    }
    send(res, 400, { message: 'Unsupported mock pull request update.' })
  }
}
