/**
 * Azure DevOps Repos implementation of the DeepSeek Harness 0.3.x `ForgeProvider` contract.
 *
 * Required contract methods are implemented. The optional `fetchChecks`, `readDescription`,
 * and `snapshotBatchSize` are implemented as well. Optional methods this MVP does not
 * support are intentionally absent from the class, so the forge registry reports them as
 * unsupported. See README for the exact implemented / omitted matrix and approximations.
 */

import { changeRequestKey, FORGE } from './keys.js'
import { MERGE_STRATEGIES, resolveOptions, tokenSource } from './config.js'
import { AzureClient, AzureHttpError } from './http.js'
import { preWriteFailure, readFailure, writeFailure } from './failures.js'
import { descriptionFromAzure, listOf, snapshotOf } from './mapping.js'
import { filePatch } from './diff.js'
import {
  branchName, branchRef, checkedRepository, checkedRepositoryParts, encodePath, fileWebUrl, isCommit, organizationApiPath,
  parseChangeRequestUrl, parseRemoteUrl, projectApiPath, pullRequestApiPath, pullRequestWebUrl, relativePath,
  repositoryApiPath, repositoryOf,
} from './urls.js'

/** REST API version for Git and related endpoints. */
const API_VERSION = '7.1'
/** REST API version for policy evaluations (preview only). */
const POLICY_API_VERSION = '7.1-preview.1'
/** REST API version for `connectionData` (preview only). */
const CONNECTION_API_VERSION = '7.1-preview.1'
/** Accounts API used by readiness when no organization is configured. */
const ACCOUNTS_URL = 'https://app.vssps.visualstudio.com/_apis/accounts?api-version=7.1'
/** Policy evaluation pages one snapshot reads. */
const POLICY_PAGE_SIZE = 100
/** Changed-file pages one patch reads. */
const DIFF_PAGE_SIZE = 100
/** Azure DevOps's all-zero identity, returned to anonymous callers instead of a refusal. */
const ALL_ZERO_IDENTITY = /^0{8}-0{4}-0{4}-0{4}-0{12}$/

/**
 * Run `fn` over `items` with at most `limit` calls in flight, waiting for every started call
 * to settle before rejecting with the first failure.
 */
async function mapLimit(items, limit, fn) {
  if (items.length === 0) return
  let next = 0
  let stopped = false
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (!stopped) {
      const index = next
      next += 1
      if (index >= items.length) return
      try {
        await fn(items[index])
      } catch (error) {
        stopped = true
        throw error
      }
    }
  })
  const settled = await Promise.allSettled(workers)
  const failed = settled.find(result => result.status === 'rejected')
  if (failed !== undefined) throw failed.reason
}

/** Return the abort reason when a signal or an error says the caller cancelled; otherwise undefined. */
function abortReason(signal, error) {
  if (error instanceof AzureHttpError && error.kind === 'aborted') return signal?.reason ?? error
  if (signal?.aborted) return signal.reason ?? error
  return undefined
}

/** Whether a supplemental read failure must fail the whole snapshot instead of degrading it. */
function fatalSupplemental(failure) {
  return failure.code === 'unauthenticated' || failure.code === 'rate-limited' || failure.code === 'too-large'
}

/** Azure DevOps provider for `ctx.forge`. */
export class AzureProvider {
  forge = FORGE
  label = 'Azure DevOps'
  changeRequestNoun = 'pull-request'
  /** Configured canonical hosts in lowercase, as the registry compares them without case. */
  hosts
  /**
   * Most pull requests one registry polling call reads. Each snapshot reads the pull
   * request, its statuses, its policy evaluations, and its threads, so the default batch is
   * modest and tunable.
   */
  snapshotBatchSize

  #options
  #served
  #client
  #tokenSource

  /**
   * @param {Record<string, any>} [config] - provider options; see `DEFAULT_CONFIG` and the README.
   *   `token` and `tokenEnv` (default `AZURE_DEVOPS_TOKEN`) supply credentials and are never logged.
   */
  constructor(config = {}) {
    const options = resolveOptions(config)
    this.#options = options
    this.hosts = Object.freeze([...options.hosts])
    this.#served = new Set(options.hosts)
    this.#tokenSource = tokenSource(config, options.tokenEnv)
    this.#client = new AzureClient({
      tokenSource: this.#tokenSource,
      timeoutMs: options.timeoutMs,
      maxOutputBytes: options.maxOutputBytes,
      apiBaseUrl: options.apiBaseUrl,
    })
    this.snapshotBatchSize = options.snapshotBatchSize
  }

  /** Map a Git remote URL to its Azure Repos repository, or undefined when this provider does not serve it. */
  repositoryFromRemote(url) {
    const parsed = parseRemoteUrl(url)
    if (parsed === undefined || !this.#served.has(parsed.host)) return undefined
    return repositoryOf(parsed)
  }

  /** Map an Azure DevOps pull request URL to its reference, or undefined when this provider does not serve it. */
  changeRequestFromUrl(url) {
    const parsed = parseChangeRequestUrl(url)
    if (parsed === undefined || !this.#served.has(parsed.host)) return undefined
    return { repository: repositoryOf(parsed), number: parsed.number }
  }

  /** Build the canonical Azure DevOps web URL of a pull request. */
  changeRequestUrl(ref) {
    const location = checkedRepository(ref)
    return pullRequestWebUrl(location, ref.number)
  }

  /** Build the Azure DevOps web page of a file at a commit. */
  fileUrl(ref, commit, path) {
    const location = checkedRepository(ref)
    if (!isCommit(commit)) throw new Error(`forge-azure: invalid commit ${JSON.stringify(commit)}`)
    const normalized = relativePath(path)
    encodePath(normalized)
    return fileWebUrl(location, commit, normalized)
  }

  /**
   * Read polling snapshots for several pull requests. Each pull request is read independently,
   * so one missing or failing pull request does not fail the others of the same batch.
   *
   * @param {readonly { repository: { host: string, owner: string, name: string }, number: number }[]} refs
   * @param {AbortSignal} signal
   * @returns {Promise<Map<string, object>>} results keyed by DSH's canonical change request key.
   */
  async fetch(refs, signal) {
    if (!Array.isArray(refs)) throw new Error('forge-azure: refs must be an array')
    if (signal?.aborted) throw signal.reason ?? new Error('aborted')
    const results = new Map()
    const work = []
    for (const ref of refs) {
      const key = changeRequestKey(ref)
      const failure = this.#hostFailure(ref?.repository?.host)
      if (failure !== undefined) {
        results.set(key, failure)
        continue
      }
      work.push(ref)
    }
    await mapLimit(work, this.#options.maxConcurrentRequests, async (ref) => {
      const key = changeRequestKey(ref)
      signal?.throwIfAborted()
      results.set(key, await this.#readSnapshot(ref, signal))
    })
    return results
  }

  /**
   * Read one pull request's snapshot with every reachable check. The polling snapshot reads
   * the same data, so this method simply repeats it; policy pagination and the other read
   * bounds still apply and are reported through `checksTruncated`.
   */
  async fetchChecks(ref, signal) {
    const failure = this.#hostFailure(ref?.repository?.host)
    if (failure !== undefined) return failure
    return await this.#readSnapshot(ref, signal)
  }

  /**
   * Read the description and labels of a pull request. Azure DevOps does not rewrite image
   * addresses, so `images` is empty and `imagesExpireAt` is null. A labels read failure that
   * is not an authentication, throttle, or size failure falls back to the labels on the pull
   * request itself, and otherwise reports `labelsTruncated` instead of hiding the failure.
   */
  async readDescription(ref, signal) {
    const hostFailure = this.#hostFailure(ref?.repository?.host)
    if (hostFailure !== undefined) return hostFailure
    try {
      const location = checkedRepository(ref)
      signal?.throwIfAborted()
      const pr = await this.#readPr(location, ref.number, signal)
      let labels = Array.isArray(pr.labels) ? pr.labels : undefined
      let labelsTruncated = false
      try {
        const { data } = await this.#request(location.host, 'GET', `${pullRequestApiPath(location, ref.number)}/labels`, { signal })
        const list = listOf(data)
        if (list === undefined) throw new Error('unexpected Azure DevOps response: labels are not a list')
        labels = list
      } catch (error) {
        const reason = abortReason(signal, error)
        if (reason !== undefined) throw reason
        const failure = readFailure(error)
        if (fatalSupplemental(failure)) return failure
        if (labels === undefined) {
          labels = []
          labelsTruncated = true
        }
      }
      return descriptionFromAzure(pr, labels, { maxLabels: this.#options.maxLabels, labelsTruncated })
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      return readFailure(error)
    }
  }

  /**
   * Read the pull request's unified patch at `headSha`, built from the merge base of the
   * target branch and the head, as an Azure DevOps pull request page shows it. Returns
   * `stale` when the current head is another commit. `base` is used only when the pull
   * request does not name its target commit.
   */
  async diff(ref, headSha, signal, base) {
    const failure = this.#hostFailure(ref?.repository?.host)
    if (failure !== undefined) return failure
    try {
      const location = checkedRepository(ref)
      if (!isCommit(headSha)) throw new Error(`forge-azure: invalid head commit ${JSON.stringify(headSha)}`)
      if (base !== undefined && !isCommit(base)) throw new Error(`forge-azure: invalid base commit ${JSON.stringify(base)}`)
      signal?.throwIfAborted()
      const pr = await this.#readPr(location, ref.number, signal)
      const actual = typeof pr.lastMergeSourceCommit?.commitId === 'string' ? pr.lastMergeSourceCommit.commitId : undefined
      if (actual === undefined) throw new Error('unexpected Azure DevOps response: pull request head commit is missing')
      if (actual.toLowerCase() !== headSha.toLowerCase()) {
        return { code: 'stale', message: `the pull request head moved from ${headSha} to ${actual}` }
      }
      const targetRaw = typeof pr.lastMergeTargetCommit?.commitId === 'string' ? pr.lastMergeTargetCommit.commitId : undefined
      const target = targetRaw !== undefined && isCommit(targetRaw) ? targetRaw : base
      if (target === undefined) return { code: 'unavailable', message: 'Azure DevOps named no target commit for the pull request' }
      return await this.#buildPatch(location, target, headSha, true, signal)
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      return readFailure(error)
    }
  }

  /**
   * Read one file at a commit through the items API. A directory or missing path resolves to
   * `not-found`; a binary file resolves to `unavailable`; content over `maxFileBytes`
   * resolves to `too-large`.
   */
  async fileText(ref, commit, path, signal) {
    const failure = this.#hostFailure(ref?.repository?.host)
    if (failure !== undefined) return failure
    try {
      const location = checkedRepository(ref)
      if (!isCommit(commit)) throw new Error(`forge-azure: invalid commit ${JSON.stringify(commit)}`)
      signal?.throwIfAborted()
      const normalized = relativePath(path)
      try {
        encodePath(normalized)
      } catch (error) {
        return { code: 'not-found', message: error instanceof Error ? error.message : String(error) }
      }
      const read = await this.#readFileContent(location, commit, normalized, signal)
      if (read.failure !== undefined) return read.failure
      if (read.binary === true) return { code: 'unavailable', message: `Azure DevOps reports ${JSON.stringify(path)} as a binary file` }
      return read.text
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      return readFailure(error)
    }
  }

  /**
   * Find active pull requests whose source branch is `branch` in `repository`, excluding the
   * default branch and pull requests from forks. Azure DevOps filters by source ref name;
   * results are checked against `sourceRefName` and `forkSource` as well.
   */
  async findByHead(repository, branch, signal) {
    const hostFailure = this.#hostFailure(repository?.host)
    if (hostFailure !== undefined) throw new Error(hostFailure.message)
    if (typeof branch !== 'string' || branch.trim().length === 0) {
      throw new Error('forge-azure: branch must be a non-empty string')
    }
    const wanted = branchName(branch.trim())
    if (wanted === undefined || wanted.length === 0) {
      throw new Error('forge-azure: branch must be a non-empty string')
    }
    try {
      const location = checkedRepositoryParts(repository)
      const [repositoryRead, listRead] = await Promise.all([
        this.#request(location.host, 'GET', repositoryApiPath(location), { signal }),
        this.#request(location.host, 'GET', `${repositoryApiPath(location)}/pullrequests`, {
          query: {
            'searchCriteria.status': 'active',
            'searchCriteria.sourceRefName': branchRef(wanted),
            '$top': this.#options.maxHeadResults,
          },
          signal,
        }),
      ])
      const repositoryData = repositoryRead.data
      if (repositoryData === null || typeof repositoryData !== 'object' || Array.isArray(repositoryData)) {
        throw new Error('unexpected Azure DevOps response: repository is not an object')
      }
      if (branchName(typeof repositoryData.defaultBranch === 'string' ? repositoryData.defaultBranch : '') === wanted) {
        return []
      }
      const list = listOf(listRead.data)
      if (list === undefined) throw new Error('unexpected Azure DevOps response: pull request list is not a list')
      const refs = []
      for (const pullRequest of list) {
        const number = pullRequest.pullRequestId
        if (!Number.isSafeInteger(number) || number <= 0) continue
        if (pullRequest.forkSource !== undefined && pullRequest.forkSource !== null) continue
        if (typeof pullRequest.status === 'string' && pullRequest.status !== 'active') continue
        const source = typeof pullRequest.sourceRefName === 'string' ? branchName(pullRequest.sourceRefName) : undefined
        if (source !== undefined && source !== wanted) continue
        refs.push({
          repository: {
            forge: FORGE,
            host: location.host.toLowerCase(),
            owner: `${location.organization}/${location.project}`,
            name: location.name,
          },
          number,
        })
        if (refs.length >= this.#options.maxHeadResults) break
      }
      return refs
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      throw new Error(readFailure(error).message)
    }
  }

  /**
   * Report whether Azure DevOps is reachable with the configured token. Without a token the
   * provider is `unauthenticated`. With an `organization` configured, the provider probes
   * that organization's `connectionData`; otherwise it probes the accounts API, which needs
   * no organization. The accounts probe requires network access to
   * `app.vssps.visualstudio.com` and is not exercised by the loopback mock tests.
   */
  async readiness(host, signal) {
    const hostFailure = this.#hostFailure(host)
    if (hostFailure !== undefined) return { state: 'unavailable', message: hostFailure.message, signIn: null }
    if (this.#tokenSource().length === 0) {
      return { state: 'unauthenticated', message: this.#unauthenticatedMessage(), signIn: null }
    }
    try {
      const organization = this.#options.organization
      if (organization !== undefined) {
        const { data } = await this.#request(host, 'GET', `${organizationApiPath(organization)}/connectionData`, {
          version: CONNECTION_API_VERSION, signal,
        })
        const user = data !== null && typeof data === 'object' && !Array.isArray(data) ? data.authenticatedUser : undefined
        const id = user !== null && typeof user === 'object' && !Array.isArray(user) ? user.id : undefined
        if (typeof id === 'string' && !ALL_ZERO_IDENTITY.test(id)) return { state: 'ready', message: null, signIn: null }
        if (typeof id === 'string') {
          return {
            state: 'unauthenticated',
            message: `Azure DevOps did not say who the token belongs to in ${organization}`,
            signIn: null,
          }
        }
        return { state: 'unavailable', message: 'unexpected Azure DevOps response to the readiness probe', signIn: null }
      }
      await this.#client.requestAbsolute(ACCOUNTS_URL, { method: 'GET', signal })
      return { state: 'ready', message: null, signIn: null }
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      const mapped = readFailure(error)
      return {
        state: mapped.code === 'unauthenticated' ? 'unauthenticated' : 'unavailable',
        message: mapped.message,
        signIn: null,
      }
    }
  }

  /**
   * Mark a draft pull request ready for review by clearing Azure DevOps's `isDraft` flag
   * (`PATCH .../pullrequests/{id}` with `isDraft: false`). A pull request that is already
   * not a draft resolves to undefined without a write.
   */
  async markReady(ref, signal) {
    const failure = this.#hostFailure(ref?.repository?.host)
    if (failure !== undefined) return { code: 'failed', message: failure.message }
    let location
    try {
      location = checkedRepository(ref)
    } catch (error) {
      return { code: 'failed', message: error instanceof Error ? error.message : String(error) }
    }
    if (this.#tokenSource().length === 0) return { code: 'unauthenticated', message: this.#unauthenticatedMessage() }
    let pr
    try {
      pr = await this.#readPr(location, ref.number, signal)
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      return preWriteFailure(error)
    }
    if (pr.isDraft !== true) return undefined
    if (pr.status !== 'active') {
      return {
        code: 'failed',
        message: `The pull request is ${typeof pr.status === 'string' ? pr.status : 'in an unknown state'}, not active`,
      }
    }
    try {
      const { data } = await this.#request(location.host, 'PATCH', pullRequestApiPath(location, ref.number), {
        body: { isDraft: false }, signal,
      })
      if (data !== null && typeof data === 'object' && !Array.isArray(data) && data.isDraft === true) {
        return { code: 'failed', message: 'Azure DevOps answered the draft update but still reports the pull request as a draft' }
      }
      return undefined
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      // Reconcile: a refused or ambiguous write may have raced with another update.
      let after
      try {
        after = await this.#readPr(location, ref.number, signal)
      } catch (readError) {
        const readReason = abortReason(signal, readError)
        if (readReason !== undefined) throw readReason
        after = undefined
      }
      if (after !== null && typeof after === 'object' && after.isDraft === false) return undefined
      return writeFailure(error)
    }
  }

  /**
   * Merge a pull request while its head is still `request.headSha`.
   *
   * Azure DevOps's completion request carries `lastMergeSourceCommit.commitId`, which acts
   * as the expected-head guard, so a head that moved after the pre-check makes Azure DevOps
   * refuse the completion. This provider also re-reads the pull request after a refusal or
   * an ambiguous write and reports `stale` when the head moved.
   */
  async merge(ref, request, signal) {
    const failure = this.#hostFailure(ref?.repository?.host)
    if (failure !== undefined) return { code: 'failed', message: failure.message }
    let location
    try {
      location = checkedRepository(ref)
    } catch (error) {
      return { code: 'failed', message: error instanceof Error ? error.message : String(error) }
    }
    const method = request?.method
    if (!this.#options.mergeMethods.includes(method)) {
      return { code: 'failed', message: `Azure DevOps does not support merge method ${JSON.stringify(method)}` }
    }
    const headSha = request?.headSha
    if (!isCommit(headSha)) throw new Error(`forge-azure: invalid head commit ${JSON.stringify(headSha)}`)
    if (this.#tokenSource().length === 0) return { code: 'unauthenticated', message: this.#unauthenticatedMessage() }

    let pr
    try {
      pr = await this.#readPr(location, ref.number, signal)
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      return preWriteFailure(error)
    }
    const status = typeof pr.status === 'string' ? pr.status : ''
    const currentHead = typeof pr.lastMergeSourceCommit?.commitId === 'string' ? pr.lastMergeSourceCommit.commitId : undefined
    if (status === 'completed') {
      if (currentHead !== undefined && currentHead.toLowerCase() === headSha.toLowerCase()) return undefined
      return {
        code: 'stale',
        message: `The pull request is already merged at ${currentHead ?? 'an unknown head'}, not ${headSha}`,
      }
    }
    if (status !== 'active') {
      return { code: 'failed', message: `The pull request is ${status || 'in an unknown state'}, not active` }
    }
    if (currentHead === undefined) {
      return { code: 'failed', message: 'unexpected Azure DevOps response: pull request head commit is missing' }
    }
    if (currentHead.toLowerCase() !== headSha.toLowerCase()) {
      return { code: 'stale', message: `The pull request head moved from ${headSha} to ${currentHead}` }
    }

    let writeError
    try {
      const { data } = await this.#request(location.host, 'PATCH', pullRequestApiPath(location, ref.number), {
        body: {
          status: 'completed',
          lastMergeSourceCommit: { commitId: headSha },
          completionOptions: { mergeStrategy: MERGE_STRATEGIES[method], deleteSourceBranch: false },
        },
        signal,
      })
      if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
        const writtenHead = typeof data.lastMergeSourceCommit?.commitId === 'string'
          ? data.lastMergeSourceCommit.commitId
          : undefined
        if (data.status === 'completed') {
          if (writtenHead === undefined || writtenHead.toLowerCase() === headSha.toLowerCase()) return undefined
          return { code: 'stale', message: `Azure DevOps merged the pull request at ${writtenHead}, not ${headSha}` }
        }
      }
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      writeError = error
    }

    // Reconcile: a refused or ambiguous write may have raced with a push or another merge.
    let after
    try {
      after = await this.#readPr(location, ref.number, signal)
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      after = undefined
    }
    if (after !== null && typeof after === 'object') {
      const afterHead = typeof after.lastMergeSourceCommit?.commitId === 'string' ? after.lastMergeSourceCommit.commitId : undefined
      if (after.status === 'completed') {
        if (afterHead !== undefined && afterHead.toLowerCase() === headSha.toLowerCase()) return undefined
        return { code: 'stale', message: `The pull request completed at ${afterHead ?? 'an unknown head'}, not ${headSha}` }
      }
      if (after.status === 'active' && afterHead !== undefined && afterHead.toLowerCase() !== headSha.toLowerCase()) {
        return { code: 'stale', message: `The pull request head moved from ${headSha} to ${afterHead}` }
      }
      if (after.status === 'abandoned') return { code: 'failed', message: 'The pull request was abandoned, not merged' }
    }
    if (writeError !== undefined) return writeFailure(writeError)
    return { code: 'unknown', message: 'Azure DevOps accepted the completion request but did not confirm that the pull request merged' }
  }

  // ---------------------------------------------------------------------------------------------
  // Internal reads
  // ---------------------------------------------------------------------------------------------

  /** Read one pull request's snapshot, mapping failures except aborts. */
  async #readSnapshot(ref, signal) {
    try {
      const hostFailure = this.#hostFailure(ref?.repository?.host)
      if (hostFailure !== undefined) return hostFailure
      const location = checkedRepository(ref)
      signal?.throwIfAborted()
      const pr = await this.#readPr(location, ref.number, signal)
      const projectId = this.#projectIdOf(pr)
      const [statusRead, threadRead, policyRead] = await Promise.all([
        this.#tryRead(signal, () => this.#readStatuses(location, ref.number, signal)),
        this.#tryRead(signal, () => this.#readThreads(location, ref.number, signal)),
        projectId === undefined
          ? Promise.resolve({
              ok: false,
              failure: { code: 'unavailable', message: 'Azure DevOps named no project id for the policy evaluation read' },
            })
          : this.#tryRead(signal, () => this.#readEvaluations(location, projectId, ref.number, signal)),
      ])
      for (const result of [statusRead, threadRead, policyRead]) {
        if (!result.ok && fatalSupplemental(result.failure)) return result.failure
      }
      const statuses = statusRead.ok ? statusRead.value : []
      const threads = threadRead.ok ? threadRead.value : null
      const evaluations = policyRead.ok ? policyRead.value.evaluations : []
      const evaluationsTruncated = policyRead.ok && policyRead.value.truncated
      // A failed or truncated supplemental read can leave checks (or the unresolved-thread
      // count) incomplete; the snapshot flags that through checksTruncated / threadsTruncated.
      const checksTruncated = !statusRead.ok || !policyRead.ok || evaluationsTruncated
      return snapshotOf({
        ref,
        pullRequest: pr,
        statuses,
        evaluations,
        threads,
        policiesRead: policyRead.ok,
        evaluationsTruncated,
        checksTruncated,
        options: {
          mergeMethods: this.#options.mergeMethods,
          maxReviewers: this.#options.maxReviewers,
        },
      })
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      return readFailure(error)
    }
  }

  /** Run one supplemental read, turning a failure into a result object but never swallowing aborts. */
  async #tryRead(signal, read) {
    try {
      return { ok: true, value: await read() }
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      return { ok: false, failure: readFailure(error) }
    }
  }

  /** Run one API request with the API version query parameter added. */
  async #request(host, method, path, { version = API_VERSION, query = {}, body, signal, maxBytes, expectJson = true } = {}) {
    return await this.#client.request(host, method, path, {
      query: { ...query, 'api-version': version },
      body,
      signal,
      maxBytes,
      expectJson,
    })
  }

  /** Read one pull request's detail payload. */
  async #readPr(location, number, signal) {
    const { data } = await this.#request(location.host, 'GET', pullRequestApiPath(location, number), { signal })
    if (data === null || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('unexpected Azure DevOps response: pull request is not an object')
    }
    return data
  }

  /** The project id the policy evaluation artifact id needs. */
  #projectIdOf(pullRequest) {
    const repository = pullRequest?.repository
    const project = repository !== null && typeof repository === 'object' ? repository.project : undefined
    const id = project !== null && typeof project === 'object' ? project.id : undefined
    if (typeof id === 'string' && id.length > 0) return id
    const artifact = typeof pullRequest?.artifactId === 'string' ? pullRequest.artifactId : ''
    const match = /^vstfs:\/\/\/Git\/PullRequestId\/([^/]+)\/[^/]+\/\d+$/.exec(artifact)
    return match?.[1]
  }

  /** Read pull request statuses. */
  async #readStatuses(location, number, signal) {
    const { data } = await this.#request(location.host, 'GET', `${pullRequestApiPath(location, number)}/statuses`, { signal })
    const list = listOf(data)
    if (list === undefined) throw new Error('unexpected Azure DevOps response: pull request statuses are not a list')
    return list
  }

  /** Read pull request threads. */
  async #readThreads(location, number, signal) {
    const { data } = await this.#request(location.host, 'GET', `${pullRequestApiPath(location, number)}/threads`, { signal })
    const list = listOf(data)
    if (list === undefined) throw new Error('unexpected Azure DevOps response: pull request threads are not a list')
    return list
  }

  /**
   * Read a pull request's policy evaluations, following `$skip` pages up to `maxPolicyPages`.
   * The endpoint is preview-only at 7.1 (`7.1-preview.1`).
   */
  async #readEvaluations(location, projectId, number, signal) {
    const artifact = `vstfs:///CodeReview/CodeReviewId/${projectId}/${number}`
    const path = `${projectApiPath(location)}/policy/evaluations`
    const evaluations = []
    const seen = new Set()
    for (let page = 0; page < this.#options.maxPolicyPages; page += 1) {
      const { data } = await this.#request(location.host, 'GET', path, {
        version: POLICY_API_VERSION,
        query: {
          artifactId: artifact,
          includeNotApplicable: 'true',
          $top: POLICY_PAGE_SIZE,
          $skip: page * POLICY_PAGE_SIZE,
        },
        signal,
      })
      const list = listOf(data)
      if (list === undefined) throw new Error('unexpected Azure DevOps response: policy evaluations are not a list')
      let added = 0
      for (const evaluation of list) {
        const id = typeof evaluation.evaluationId === 'string' ? evaluation.evaluationId : undefined
        if (id !== undefined && seen.has(id)) continue
        if (id !== undefined) seen.add(id)
        evaluations.push(evaluation)
        added += 1
      }
      if (list.length < POLICY_PAGE_SIZE || added === 0) return { evaluations, truncated: false }
      if (page === this.#options.maxPolicyPages - 1) return { evaluations, truncated: true }
    }
    return { evaluations, truncated: true }
  }

  /** Read one file at a commit, returning its text, a binary marker, or a failure. */
  async #readFileContent(location, commit, path, signal) {
    try {
      const maxBytes = Math.max(this.#options.maxOutputBytes, Math.ceil((this.#options.maxFileBytes * 2)) + 4096)
      const { data } = await this.#request(location.host, 'GET', `${repositoryApiPath(location)}/items`, {
        query: {
          path: `/${relativePath(path)}`,
          'versionDescriptor.version': commit,
          'versionDescriptor.versionType': 'commit',
          includeContent: 'true',
          includeContentMetadata: 'true',
          '$format': 'json',
        },
        signal,
        maxBytes,
      })
      if (data === null || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('unexpected Azure DevOps response: item is not an object')
      }
      if (data.isFolder === true || data.gitObjectType === 'tree') {
        return { failure: { code: 'not-found', message: `Azure DevOps path ${JSON.stringify(path)} is a directory, not a file` } }
      }
      if (data.contentMetadata?.isBinary === true) return { binary: true }
      const size = typeof data.size === 'number' && Number.isFinite(data.size) ? data.size : undefined
      if (size !== undefined && size > this.#options.maxFileBytes) {
        return { failure: { code: 'too-large', message: `file ${JSON.stringify(path)} exceeds the ${this.#options.maxFileBytes}-byte limit` } }
      }
      if (typeof data.content !== 'string') {
        if (size === 0) return { text: '' }
        return { failure: { code: 'unavailable', message: `Azure DevOps returned no content for ${JSON.stringify(path)}` } }
      }
      if (data.content.includes('\u0000')) return { binary: true }
      if (Buffer.byteLength(data.content, 'utf8') > this.#options.maxFileBytes) {
        return { failure: { code: 'too-large', message: `file ${JSON.stringify(path)} exceeds the ${this.#options.maxFileBytes}-byte limit` } }
      }
      return { text: data.content }
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      return { failure: readFailure(error) }
    }
  }

  /**
   * List changed files between two commits, optionally from their merge base.
   * @returns {Promise<{ base: string, files: Array<{ path: string, oldPath: string, kind: string }> } | object>}
   */
  async #listChanges(location, base, head, common, signal) {
    const files = new Map()
    let oldCommit = base
    for (let page = 0; page < this.#options.maxDiffPages; page += 1) {
      const { data } = await this.#request(location.host, 'GET', `${repositoryApiPath(location)}/diffs/commits`, {
        query: {
          diffCommonCommit: common ? 'true' : 'false',
          $top: DIFF_PAGE_SIZE,
          $skip: page * DIFF_PAGE_SIZE,
          baseVersion: base,
          baseVersionType: 'commit',
          targetVersion: head,
          targetVersionType: 'commit',
        },
        signal,
      })
      if (data === null || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('unexpected Azure DevOps response: diff is not an object')
      }
      if (common) {
        const merged = typeof data.commonCommit === 'string' ? data.commonCommit : undefined
        if (merged === undefined || !isCommit(merged)) {
          return { code: 'unavailable', message: 'Azure DevOps named no merge base commit' }
        }
        oldCommit = merged
      }
      const changes = Array.isArray(data.changes) ? data.changes : []
      for (const change of changes) {
        if (change === null || typeof change !== 'object' || Array.isArray(change)) continue
        const item = change.item
        if (item === null || typeof item !== 'object' || Array.isArray(item)) continue
        if (item.isFolder === true) continue
        if (typeof item.gitObjectType === 'string' && item.gitObjectType !== 'blob') continue
        const rawPath = typeof item.path === 'string' ? item.path : undefined
        if (rawPath === undefined) continue
        const path = relativePath(rawPath)
        if (path.length === 0) continue
        const type = (typeof change.changeType === 'string' ? change.changeType : 'edit').toLowerCase()
        const original = typeof change.sourceServerItem === 'string'
          ? change.sourceServerItem
          : (typeof change.originalPath === 'string' ? change.originalPath : undefined)
        let kind = type.includes('delete') ? 'delete' : type.includes('add') ? 'add' : type.includes('rename') ? 'rename' : 'edit'
        const oldPath = relativePath(kind === 'rename' && original !== undefined ? original : rawPath)
        if (kind === 'rename' && oldPath === path) kind = 'edit'
        files.set(path, { path, oldPath: kind === 'rename' ? oldPath : path, kind })
        if (files.size > this.#options.maxDiffFiles) {
          return { code: 'too-large', message: `the change touches more than ${this.#options.maxDiffFiles} files` }
        }
      }
      if (data.allChangesIncluded !== false || changes.length === 0) {
        const sorted = [...files.values()].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
        return { base: oldCommit, files: sorted }
      }
    }
    return { code: 'too-large', message: `the change needs more than ${this.#options.maxDiffPages} diff pages` }
  }

  /** Build one unified patch for the commits, or a failure. */
  async #buildPatch(location, base, head, common, signal) {
    const listed = await this.#listChanges(location, base, head, common, signal)
    if (!('files' in listed)) return listed
    if (listed.files.length === 0) return ''
    const sections = new Map()
    let textBytes = 0
    let failure
    await mapLimit(listed.files, this.#options.maxConcurrentRequests, async (file) => {
      if (failure !== undefined) return
      const before = file.kind === 'add' ? null : await this.#readFileContent(location, listed.base, file.oldPath, signal)
      if (before?.failure !== undefined) {
        failure = before.failure.code === 'not-found'
          ? { code: 'unavailable', message: before.failure.message }
          : before.failure
        return
      }
      const after = file.kind === 'delete' ? null : await this.#readFileContent(location, head, file.path, signal)
      if (after?.failure !== undefined) {
        failure = after.failure.code === 'not-found'
          ? { code: 'unavailable', message: after.failure.message }
          : after.failure
        return
      }
      for (const side of [before, after]) {
        if (side?.text !== undefined) textBytes += Buffer.byteLength(side.text, 'utf8')
      }
      if (textBytes > this.#options.maxDiffBytes) {
        failure = { code: 'too-large', message: `the changed files exceed maxDiffBytes (${this.#options.maxDiffBytes})` }
        return
      }
      sections.set(file, filePatch(file, before, after))
    })
    if (failure !== undefined) return failure
    if (signal?.aborted) throw signal.reason ?? new Error('aborted')
    const patch = listed.files.map(file => sections.get(file) ?? '').join('')
    if (Buffer.byteLength(patch, 'utf8') > this.#options.maxDiffBytes) {
      return { code: 'too-large', message: `the patch exceeds maxDiffBytes (${this.#options.maxDiffBytes})` }
    }
    return patch
  }

  /** Failure for a host the provider does not serve. */
  #hostFailure(host) {
    if (typeof host !== 'string' || !this.#served.has(host.toLowerCase())) {
      return { code: 'unavailable', message: `forge-azure: host ${JSON.stringify(host)} is not configured` }
    }
    return undefined
  }

  #unauthenticatedMessage() {
    return `No Azure DevOps personal access token is configured; set config.token or the ${this.#options.tokenEnv} environment variable.`
  }
}
