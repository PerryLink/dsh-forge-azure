/** Pure mapping from Azure DevOps REST payloads onto DSH 0.3.x forge values. */

import { branchName, checkedRepository, isCommit, pullRequestWebUrl } from './urls.js'

/** A JSON object, for reading response fields without trusting their types. */
function object(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {}
}

/** A non-empty string field, or undefined. */
function nonEmpty(value) {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

/** Require a string field. */
function requireString(value, field) {
  if (typeof value !== 'string') throw new Error(`unexpected Azure DevOps response: ${field} is missing or not a string`)
  return value
}

/** Require a non-empty string field. */
function requireNonEmpty(value, field) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`unexpected Azure DevOps response: ${field} is missing or empty`)
  }
  return value
}

/** Require an ISO 8601 timestamp. */
function requireIso(value, field) {
  if (typeof value !== 'string' || value.length === 0 || Number.isNaN(Date.parse(value))) {
    throw new Error(`unexpected Azure DevOps response: ${field} is not an ISO 8601 time`)
  }
  return value
}

/** An ISO 8601 timestamp or null. */
function isoOrNull(value) {
  return typeof value === 'string' && value.length > 0 && !Number.isNaN(Date.parse(value)) ? value : null
}

/** A finite number, or undefined. */
function numeric(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/**
 * Read a list body from either a bare array or the `{ value: [...] }` envelope Azure DevOps
 * uses for many list endpoints.
 * @param {unknown} data
 * @returns {readonly object[] | undefined} array entries (objects only) or undefined for an unexpected body.
 */
export function listOf(data) {
  let list
  if (Array.isArray(data)) list = data
  else if (data !== null && typeof data === 'object' && Array.isArray(data.value)) list = data.value
  else return undefined
  return list.filter(entry => entry !== null && typeof entry === 'object' && !Array.isArray(entry))
}

/** Lifecycle state from the pull request's `status`. */
export function stateOf(pullRequest) {
  const status = requireString(pullRequest?.status, 'status').toLowerCase()
  if (status === 'active') return 'open'
  if (status === 'completed') return 'merged'
  if (status === 'abandoned') return 'closed'
  throw new Error(`unexpected Azure DevOps response: unknown pull request status ${JSON.stringify(pullRequest?.status)}`)
}

/** The login a DSH reader shows for one Azure DevOps identity. */
function loginOf(identity, kind = 'user') {
  const value = object(identity)
  return kind === 'team'
    ? nonEmpty(value.displayName) ?? nonEmpty(value.uniqueName) ?? null
    : nonEmpty(value.uniqueName) ?? nonEmpty(value.displayName) ?? null
}

/** Author login, or null when the host names none. */
export function authorOf(pullRequest) {
  return loginOf(pullRequest?.createdBy)
}

/**
 * A reviewer's verdict from their vote: 10 approves, 5 approves with suggestions, -5 waits
 * for the author, -10 rejects. Both negative votes read as changes requested; no vote is null.
 */
export function verdictOf(vote) {
  const value = numeric(vote) ?? 0
  return value > 0 ? 'approved' : value < 0 ? 'changes-requested' : null
}

/**
 * Reviewers of a pull request without its author, in host order. A reviewer that declined
 * counts as not requested; Azure DevOps does not report a reviewed commit, so `reviewedSha`
 * is null.
 *
 * @returns {{ reviewers: Array<object>, truncated: boolean }}
 */
export function reviewersOf(pullRequest, maxReviewers) {
  const authorId = nonEmpty(object(pullRequest?.createdBy).id)
  const authorLogin = authorOf(pullRequest)
  const reviewers = []
  const seen = new Set()
  let truncated = false
  for (const reviewer of Array.isArray(pullRequest?.reviewers) ? pullRequest.reviewers : []) {
    if (reviewer === null || typeof reviewer !== 'object' || Array.isArray(reviewer)) continue
    const kind = reviewer.isContainer === true ? 'team' : 'user'
    const login = loginOf(reviewer, kind)
    if (login === null) continue
    if (authorId !== undefined && nonEmpty(reviewer.id) === authorId) continue
    if (authorLogin !== null && reviewer.isContainer !== true && login === authorLogin) continue
    const key = `${kind}:${login}`
    if (seen.has(key)) continue
    seen.add(key)
    if (reviewers.length >= maxReviewers) {
      truncated = true
      continue
    }
    const verdict = verdictOf(reviewer.vote)
    reviewers.push({
      kind,
      login,
      // Azure DevOps avatar addresses need the user's session, so a browser cannot load them.
      avatarUrl: null,
      requested: verdict === null && reviewer.hasDeclined !== true,
      codeOwner: false,
      verdict,
      reviewedSha: null,
    })
  }
  return { reviewers, truncated }
}

/**
 * Aggregate review outcome: changes requested once any reviewer waits or rejects; else
 * review required while a required reviewer has not voted; else approved once anyone
 * approved.
 */
export function reviewDecisionOf(pullRequest) {
  const reviewers = Array.isArray(pullRequest?.reviewers) ? pullRequest.reviewers : []
  const votes = reviewers.map(reviewer => numeric(reviewer?.vote) ?? 0)
  if (votes.some(vote => vote < 0)) return 'changes-requested'
  if (reviewers.some((reviewer, index) => reviewer?.isRequired === true && votes[index] === 0)) return 'review-required'
  return votes.some(vote => vote > 0) ? 'approved' : 'none'
}

/**
 * Conflict status from `mergeStatus`. `succeeded` means the merge was computed successfully,
 * `conflicts` means it failed with conflicts; every other state is unknown. A merged or
 * abandoned request reports `unknown`.
 */
export function mergeabilityOf(pullRequest, state) {
  if (state !== 'open') return 'unknown'
  const status = typeof pullRequest?.mergeStatus === 'string' ? pullRequest.mergeStatus.toLowerCase() : ''
  if (status === 'succeeded') return 'mergeable'
  if (status === 'conflicts') return 'conflicting'
  return 'unknown'
}

/** Whether a policy evaluation is one of the blocking branch policies. */
function policyIsBlocking(evaluation) {
  const configuration = object(evaluation?.configuration)
  if (configuration.isEnabled === false || configuration.isDeleted === true) return false
  return configuration.isBlocking !== false
}

/**
 * Whether Azure DevOps would complete the pull request now for the signed-in user, as far
 * as the REST data says: open, not a draft, merge computed without conflicts (`succeeded`),
 * and every blocking branch policy approved or not applicable. The signed-in user's merge
 * permissions are not known here; Azure DevOps enforces those when `merge` is called.
 *
 * @param {{ state: string, draft: boolean, mergeStatus: unknown, evaluations: readonly object[], policiesRead: boolean, evaluationsTruncated: boolean }} parts
 */
export function mergeReadyOf({ state, draft, mergeStatus, evaluations, policiesRead, evaluationsTruncated }) {
  if (state !== 'open' || draft) return false
  if (String(mergeStatus ?? '').toLowerCase() !== 'succeeded') return false
  if (!policiesRead || evaluationsTruncated) return false
  for (const evaluation of evaluations) {
    if (!policyIsBlocking(evaluation)) continue
    const status = typeof evaluation?.status === 'string' ? evaluation.status.toLowerCase() : ''
    if (status !== 'approved' && status !== 'notapplicable') return false
  }
  return true
}

const STATUS_STATES = Object.freeze({
  succeeded: 'success',
  failed: 'failure',
  error: 'failure',
  pending: 'pending',
  notapplicable: 'skipped',
  notset: 'pending',
})

const POLICY_STATES = Object.freeze({
  approved: 'success',
  rejected: 'failure',
  broken: 'failure',
  running: 'pending',
  queued: 'pending',
  notapplicable: 'skipped',
})

/** Normalize one GitStatus state. */
export function statusCheckState(state) {
  const key = typeof state === 'string' ? state.toLowerCase() : ''
  return Object.hasOwn(STATUS_STATES, key) ? STATUS_STATES[key] : 'neutral'
}

/** Normalize one policy evaluation status. @param {unknown} state */
export function policyCheckState(state) {
  const key = typeof state === 'string' ? state.toLowerCase() : ''
  return Object.hasOwn(POLICY_STATES, key) ? POLICY_STATES[key] : 'neutral'
}

/**
 * Checks from pull request statuses (the newest of each context) and policy evaluations
 * (build validation, required reviewers, status policies, and other branch policies).
 *
 * @param {readonly object[]} statuses - `pullrequests/{id}/statuses` values.
 * @param {readonly object[]} evaluations - `policy/evaluations` values.
 * @returns {Array<object>} DSH checks in host order (statuses first, then policies).
 */
export function checksOf(statuses, evaluations) {
  const newest = new Map()
  for (const status of statuses) {
    const context = object(status.context)
    const name = nonEmpty(context.name) ?? nonEmpty(status.description)
    if (name === undefined) continue
    const key = `${typeof context.genre === 'string' ? context.genre : ''}\u0000${name}`
    const kept = newest.get(key)
    if (kept === undefined || (numeric(status.id) ?? -Infinity) >= (numeric(kept.id) ?? -Infinity)) newest.set(key, status)
  }
  const checks = []
  for (const status of newest.values()) {
    const context = object(status.context)
    const name = nonEmpty(context.name) ?? nonEmpty(status.description)
    if (name === undefined) continue
    const state = statusCheckState(status.state)
    const created = isoOrNull(status.creationDate)
    checks.push({
      name,
      state,
      url: nonEmpty(status.targetUrl) ?? null,
      workflow: nonEmpty(context.genre) ?? null,
      startedAt: created,
      completedAt: state === 'pending' ? null : isoOrNull(status.updatedDate) ?? created,
      rerun: null,
    })
  }
  for (const evaluation of evaluations) {
    const configuration = object(evaluation.configuration)
    if (configuration.isEnabled === false || configuration.isDeleted === true) continue
    const type = object(configuration.type)
    const settings = object(configuration.settings)
    const typeName = nonEmpty(type.displayName)
    const name = nonEmpty(settings.displayName) ?? typeName
    if (name === undefined) continue
    const state = policyCheckState(evaluation.status)
    checks.push({
      name,
      state,
      url: null,
      workflow: typeName ?? null,
      startedAt: isoOrNull(evaluation.startedDate),
      completedAt: state === 'pending' ? null : isoOrNull(evaluation.completedDate),
      rerun: null,
    })
  }
  return checks
}

/**
 * Combined check outcome. Cancelled checks keep the rollup non-passing. Neutral and skipped
 * checks count as passing when nothing failed or is pending, matching DSH's normalized checks.
 */
export function rollupOf(checks) {
  if (checks.length === 0) return 'none'
  if (checks.some(check => check.state === 'pending')) return 'pending'
  if (checks.some(check => check.state === 'failure' || check.state === 'cancelled')) return 'failure'
  return 'success'
}

/** Whether a thread is a discussion people wrote, not a deleted thread or a system message. */
export function isDiscussion(thread) {
  if (thread?.isDeleted === true) return false
  const comments = Array.isArray(thread?.comments) ? thread.comments : []
  return comments.some(comment => comment?.isDeleted !== true && (typeof comment?.commentType !== 'string' || comment.commentType === 'text'))
}

const RESOLVED = new Set(['fixed', 'wontfix', 'closed', 'bydesign'])

/** Whether a discussion thread is resolved. A thread without a status counts as resolved. */
export function isResolved(thread) {
  const status = typeof thread?.status === 'string' ? thread.status.toLowerCase() : undefined
  return status === undefined || RESOLVED.has(status)
}

/** Number of unresolved discussion threads. */
export function countUnresolvedThreads(threads) {
  return threads.filter(thread => isDiscussion(thread) && !isResolved(thread)).length
}

/** Latest of a collection of ISO timestamps, falling back to the first. */
function latestIso(times) {
  let latest
  let latestMs = -Infinity
  for (const time of times) {
    if (typeof time !== 'string') continue
    const ms = Date.parse(time)
    if (Number.isNaN(ms)) continue
    if (ms > latestMs) {
      latestMs = ms
      latest = time
    }
  }
  return latest
}

/** Times Azure DevOps records around a pull request, used to approximate its update time. */
function updateTimes(pullRequest, statuses, evaluations, threads) {
  const times = [
    pullRequest.creationDate,
    pullRequest.closedDate,
    pullRequest.completionQueueTime,
  ]
  for (const thread of threads ?? []) {
    times.push(thread?.lastUpdatedDate)
    for (const comment of Array.isArray(thread?.comments) ? thread.comments : []) times.push(comment?.publishedDate)
  }
  for (const status of statuses) times.push(status?.updatedDate, status?.creationDate)
  for (const evaluation of evaluations) times.push(evaluation?.completedDate, evaluation?.startedDate)
  return times
}

/**
 * Build the snapshot of a pull request.
 *
 * Azure DevOps reports neither changed line counts nor an update time: `additions` and
 * `deletions` are 0, and `updatedAt` is the newest time recorded on the request, its
 * threads, statuses, and policy evaluations. `threads` is null when the thread read failed,
 * so `unresolvedThreads` is only a lower bound; `checksTruncated` is set by the caller when
 * a status, policy, or pagination read was incomplete.
 *
 * @param {{
 *   ref: object, pullRequest: object, statuses: readonly object[], evaluations: readonly object[],
 *   threads: readonly object[] | null, policiesRead: boolean, checksTruncated: boolean,
 *   options: { mergeMethods: readonly string[], maxReviewers: number },
 * }} parts
 */
export function snapshotOf(parts) {
  const { ref, pullRequest, statuses = [], evaluations = [], threads, policiesRead, checksTruncated, options } = parts
  const location = checkedRepository(ref)
  const state = stateOf(pullRequest)
  const draft = pullRequest?.isDraft === true
  const title = requireString(pullRequest?.title, 'title')
  const headRaw = object(pullRequest?.lastMergeSourceCommit).commitId
  if (!isCommit(headRaw)) throw new Error('unexpected Azure DevOps response: pull request head commit is not a full object name')
  const headBranch = branchName(requireNonEmpty(pullRequest?.sourceRefName, 'sourceRefName'))
  const baseBranch = branchName(requireNonEmpty(pullRequest?.targetRefName, 'targetRefName'))
  if (headBranch === undefined || baseBranch === undefined) {
    throw new Error('unexpected Azure DevOps response: pull request branch names are missing')
  }
  const baseRaw = object(pullRequest?.lastMergeTargetCommit).commitId
  const baseSha = isCommit(baseRaw) ? baseRaw : undefined
  const createdAt = requireIso(pullRequest?.creationDate || undefined, 'creationDate')
  const closedRaw = isoOrNull(pullRequest?.closedDate)
  const closedAt = state === 'open' ? null : closedRaw ?? isoOrNull(pullRequest?.completionQueueTime) ?? null
  const { reviewers, truncated: reviewersTruncated } = reviewersOf(pullRequest, options.maxReviewers)
  const checks = checksOf(statuses, evaluations)
  const updatedAt = latestIso(updateTimes(pullRequest, statuses, evaluations, threads)) ?? createdAt
  return {
    ref,
    url: pullRequestWebUrl(location, ref.number),
    title,
    state,
    draft,
    author: authorOf(pullRequest),
    headBranch,
    headSha: headRaw,
    baseBranch,
    ...baseSha === undefined ? {} : { baseSha },
    additions: 0,
    deletions: 0,
    mergeability: mergeabilityOf(pullRequest, state),
    mergeReady: mergeReadyOf({
      state, draft, mergeStatus: pullRequest?.mergeStatus, evaluations,
      policiesRead: policiesRead === true, evaluationsTruncated: parts.evaluationsTruncated === true,
    }),
    mergeMethods: [...options.mergeMethods],
    branchUpdates: [],
    reviewDecision: reviewDecisionOf(pullRequest),
    reviewers,
    reviewersTruncated,
    canRequestReviews: false,
    checks,
    checksRollup: rollupOf(checks),
    checksTruncated: checksTruncated === true,
    canRerunChecks: false,
    unresolvedThreads: threads === null ? 0 : countUnresolvedThreads(threads),
    threadsTruncated: threads === null,
    closingIssues: [],
    closingIssuesTruncated: false,
    updatedAt,
    closedAt,
  }
}

/**
 * Build the description of a pull request from its detail payload and labels.
 * Azure DevOps does not rewrite image addresses, so `images` is empty and `imagesExpireAt`
 * is null. Labels carry no color in Azure DevOps, so `color` is null.
 */
export function descriptionFromAzure(pullRequest, labels, { maxLabels = 100, labelsTruncated = false } = {}) {
  const body = typeof pullRequest?.description === 'string' ? pullRequest.description : ''
  const createdAt = requireIso(pullRequest?.creationDate || undefined, 'creationDate')
  const names = []
  const seen = new Set()
  for (const label of Array.isArray(labels) ? labels : []) {
    if (label === null || typeof label !== 'object' || Array.isArray(label)) continue
    if (label.active === false) continue
    const name = nonEmpty(label.name)
    if (name === undefined || seen.has(name)) continue
    seen.add(name)
    names.push(name)
  }
  return {
    body,
    labels: names.slice(0, maxLabels).map(name => ({ name, color: null })),
    labelsTruncated: labelsTruncated === true || names.length > maxLabels,
    images: {},
    imagesExpireAt: null,
    createdAt,
  }
}
