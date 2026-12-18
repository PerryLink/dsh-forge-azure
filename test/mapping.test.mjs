/** Pure mapping from Azure DevOps payloads to DSH snapshot values. */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  checksOf, descriptionFromAzure, listOf, mergeReadyOf, reviewDecisionOf, rollupOf, snapshotOf, stateOf,
} from '../src/mapping.js'
import { SHAS, evaluations, labels, pullRequest, pullRequests, ref, statuses, threads } from './fixtures.mjs'

const options = { mergeMethods: ['merge', 'squash', 'rebase'], maxReviewers: 50 }
const byId = id => pullRequests().find(pullRequest => pullRequest.pullRequestId === id)
const complete = (extra = {}) => ({
  ref: ref(8), pullRequest: byId(8), statuses: statuses(), evaluations: evaluations(), threads: threads(),
  policiesRead: true, checksTruncated: false, options, ...extra,
})

describe('snapshot mapping', () => {
  it('maps a ready pull request', () => {
    const snapshot = snapshotOf(complete())
    assert.deepEqual(snapshot.ref, ref(8))
    assert.equal(snapshot.url, 'https://dev.azure.com/acme/Web%20Shop/_git/store/pullrequest/8')
    assert.equal(snapshot.title, 'Add inventory test')
    assert.equal(snapshot.state, 'open')
    assert.equal(snapshot.draft, false)
    assert.equal(snapshot.author, 'dana@acme.test')
    assert.equal(snapshot.headBranch, 'feature/inventory')
    assert.equal(snapshot.headSha, SHAS.pr8)
    assert.equal(snapshot.baseBranch, 'main')
    assert.equal(snapshot.baseSha, SHAS.target)
    assert.equal(snapshot.additions, 0)
    assert.equal(snapshot.deletions, 0)
    assert.equal(snapshot.mergeability, 'mergeable')
    assert.equal(snapshot.mergeReady, true)
    assert.deepEqual(snapshot.mergeMethods, ['merge', 'squash', 'rebase'])
    assert.deepEqual(snapshot.branchUpdates, [])
    assert.equal(snapshot.reviewDecision, 'approved')
    assert.deepEqual(snapshot.reviewers, [
      { kind: 'user', login: 'me@acme.test', avatarUrl: null, requested: false, codeOwner: false, verdict: 'approved', reviewedSha: null },
      { kind: 'team', login: 'Web Leads', avatarUrl: null, requested: false, codeOwner: false, verdict: 'approved', reviewedSha: null },
      { kind: 'user', login: 'dan@acme.test', avatarUrl: null, requested: false, codeOwner: false, verdict: null, reviewedSha: null },
    ])
    assert.equal(snapshot.reviewersTruncated, false)
    assert.equal(snapshot.canRequestReviews, false)
    assert.deepEqual(snapshot.checks.map(check => [check.name, check.state, check.workflow]), [
      ['unit-tests', 'failure', 'ci'],
      ['build', 'pending', 'pipelines'],
      ['CI build', 'success', 'Build validation'],
      ['Minimum reviewers', 'success', 'Required reviewers'],
    ])
    assert.equal(snapshot.checks[0].url, 'https://ci.example.test/unit/3')
    assert.equal(snapshot.checks[0].startedAt, '2026-12-02T10:05:00.000Z')
    assert.equal(snapshot.checks[0].completedAt, '2026-12-02T10:06:00.000Z')
    assert.equal(snapshot.checks[1].completedAt, null)
    assert.equal(snapshot.checks[0].rerun, null)
    // The build check is still pending, and the DSH rollup lets a pending check win over a
    // failed one (as GitHub's combined commit status does).
    assert.equal(snapshot.checksRollup, 'pending')
    assert.equal(snapshot.checksTruncated, false)
    assert.equal(snapshot.canRerunChecks, false)
    assert.equal(snapshot.unresolvedThreads, 1)
    assert.equal(snapshot.threadsTruncated, false)
    assert.deepEqual(snapshot.closingIssues, [])
    assert.equal(snapshot.closingIssuesTruncated, false)
    assert.equal(snapshot.updatedAt, '2026-12-02T11:30:00.000Z')
    assert.equal(snapshot.closedAt, null)
    assert.equal('stateChanges' in snapshot, false)
    assert.equal('autoMerge' in snapshot, false)
  })

  it('maps draft, conflicting, and completed states', () => {
    const draft = snapshotOf(complete({ ref: ref(7), pullRequest: byId(7) }))
    assert.equal(draft.draft, true)
    assert.equal(draft.mergeReady, false)
    assert.equal(draft.headBranch, 'feature/checkout')
    assert.equal(draft.headSha, SHAS.pr7)

    const conflicting = snapshotOf(complete({ ref: ref(9), pullRequest: byId(9) }))
    assert.equal(conflicting.mergeability, 'conflicting')
    assert.equal(conflicting.mergeReady, false)

    const completed = snapshotOf(complete({
      pullRequest: { ...byId(8), status: 'completed', closedDate: '2026-12-10T08:00:00.000Z' },
    }))
    assert.equal(completed.state, 'merged')
    assert.equal(completed.closedAt, '2026-12-10T08:00:00.000Z')
    assert.equal(completed.mergeability, 'unknown')
    assert.equal(completed.mergeReady, false)

    const abandoned = snapshotOf(complete({
      pullRequest: { ...byId(8), status: 'abandoned', closedDate: '2026-12-11T08:00:00.000Z' },
    }))
    assert.equal(abandoned.state, 'closed')
    assert.equal(abandoned.closedAt, '2026-12-11T08:00:00.000Z')
  })

  it('requires a full head commit, known state, and ISO creation time', () => {
    assert.throws(() => snapshotOf(complete({ pullRequest: { ...byId(8), lastMergeSourceCommit: {} } })), /head commit/)
    assert.throws(() => snapshotOf(complete({ pullRequest: { ...byId(8), status: 'notSet' } })), /unknown pull request status/)
    assert.throws(() => snapshotOf(complete({ pullRequest: { ...byId(8), creationDate: 'yesterday' } })), /creationDate/)
  })
})

describe('merge readiness and reviews', () => {
  it('requires open, not draft, a succeeded merge, and approved blocking policies', () => {
    const base = { state: 'open', draft: false, mergeStatus: 'succeeded', evaluations: evaluations(), policiesRead: true, evaluationsTruncated: false }
    assert.equal(mergeReadyOf(base), true)
    assert.equal(mergeReadyOf({ ...base, draft: true }), false)
    assert.equal(mergeReadyOf({ ...base, state: 'merged' }), false)
    assert.equal(mergeReadyOf({ ...base, mergeStatus: 'conflicts' }), false)
    assert.equal(mergeReadyOf({ ...base, mergeStatus: 'rejectedByPolicy' }), false)
    assert.equal(mergeReadyOf({ ...base, policiesRead: false }), false)
    assert.equal(mergeReadyOf({ ...base, evaluationsTruncated: true }), false)
    assert.equal(mergeReadyOf({ ...base, evaluations: [] }), true)
    const rejected = evaluations()
    rejected[0] = { ...rejected[0], status: 'rejected' }
    assert.equal(mergeReadyOf({ ...base, evaluations: rejected }), false)
    const optional = evaluations()
    optional[0] = { ...optional[0], status: 'rejected', configuration: { ...optional[0].configuration, isBlocking: false } }
    assert.equal(mergeReadyOf({ ...base, evaluations: optional }), true)
    const pending = evaluations()
    pending[1] = { ...pending[1], status: 'running' }
    assert.equal(mergeReadyOf({ ...base, evaluations: pending }), false)
    assert.equal(
      mergeReadyOf({ ...base, evaluations: [{ ...evaluations()[0], status: 'notApplicable' }] }),
      true,
    )
  })

  it('derives the review decision from reviewer votes', () => {
    const withReviewers = reviewers => ({ reviewers })
    assert.equal(reviewDecisionOf(withReviewers([])), 'none')
    assert.equal(reviewDecisionOf(withReviewers([{ vote: 0, isRequired: false }])), 'none')
    assert.equal(reviewDecisionOf(withReviewers([{ vote: 0, isRequired: true }])), 'review-required')
    assert.equal(reviewDecisionOf(withReviewers([{ vote: 10, isRequired: true }, { vote: 0, isRequired: false }])), 'approved')
    assert.equal(reviewDecisionOf(withReviewers([{ vote: 10, isRequired: false }, { vote: -10, isRequired: false }])), 'changes-requested')
    assert.equal(reviewDecisionOf(withReviewers([{ vote: -5, isRequired: true }])), 'changes-requested')
  })

  it('truncates reviewers and excludes the author', () => {
    const snapshot = snapshotOf(complete({ options: { ...options, maxReviewers: 1 } }))
    assert.equal(snapshot.reviewers.length, 1)
    assert.equal(snapshot.reviewersTruncated, true)
    assert.equal(snapshot.reviewers[0].login, 'me@acme.test')
  })
})

describe('checks', () => {
  it('keeps the newest status per context and maps policy states', () => {
    const customStatuses = [
      { id: 1, state: 'succeeded', description: 'old', context: { name: 'tests', genre: 'ci' }, creationDate: '2026-12-01T00:00:00.000Z', updatedDate: '2026-12-01T00:00:01.000Z' },
      { id: 5, state: 'notApplicable', description: 'new', context: { name: 'tests', genre: 'ci' }, creationDate: '2026-12-01T00:00:02.000Z' },
      { id: 2, state: 'notSet', description: 'waiting', context: { name: 'deploy', genre: 'cd' } },
      { id: 3, state: 'mystery', description: 'unknown state', context: { name: 'other', genre: 'ci' } },
    ]
    const customEvaluations = [
      { evaluationId: 'e1', status: 'notApplicable', configuration: { isBlocking: true, type: { displayName: 'Policy' }, settings: { displayName: 'Skipped policy' } } },
      { evaluationId: 'e2', status: 'broken', configuration: { isBlocking: true, type: { displayName: 'Policy' }, settings: { displayName: 'Broken policy' } } },
      { evaluationId: 'e3', status: 'approved', configuration: { isEnabled: false, type: { displayName: 'Policy' }, settings: { displayName: 'Disabled policy' } } },
      { evaluationId: 'e4', status: 'approved', configuration: { isDeleted: true, type: { displayName: 'Policy' }, settings: { displayName: 'Deleted policy' } } },
    ]
    const checks = checksOf(customStatuses, customEvaluations)
    assert.deepEqual(checks.map(check => [check.name, check.state, check.completedAt === null]), [
      ['tests', 'skipped', false],
      ['deploy', 'pending', true],
      ['other', 'neutral', true],
      ['Skipped policy', 'skipped', true],
      ['Broken policy', 'failure', true],
    ])
    assert.equal(rollupOf([]), 'none')
    assert.equal(rollupOf([{ state: 'neutral' }, { state: 'skipped' }]), 'success')
    assert.equal(rollupOf([{ state: 'success' }, { state: 'pending' }]), 'pending')
    assert.equal(rollupOf([{ state: 'success' }, { state: 'failure' }]), 'failure')
    assert.equal(rollupOf([{ state: 'cancelled' }]), 'failure')
  })

  it('flags truncated checks and a failed policy read in the snapshot', () => {
    const truncated = snapshotOf(complete({ checksTruncated: true }))
    assert.equal(truncated.checksTruncated, true)
    const withoutPolicies = snapshotOf(complete({ evaluations: [], policiesRead: false, checksTruncated: true }))
    assert.equal(withoutPolicies.mergeReady, false)
    assert.equal(withoutPolicies.checksTruncated, true)
    assert.deepEqual(withoutPolicies.checks.map(check => check.name), ['unit-tests', 'build'])
  })

  it('leaves the unresolved thread count as a lower bound when threads could not be read', () => {
    const snapshot = snapshotOf(complete({ threads: null }))
    assert.equal(snapshot.unresolvedThreads, 0)
    assert.equal(snapshot.threadsTruncated, true)
  })
})

describe('descriptions and response lists', () => {
  it('maps description, labels, and fixed fields', () => {
    const description = descriptionFromAzure(byId(8), labels(), { maxLabels: 100 })
    assert.equal(description.body, 'Adds the inventory **test** suite.')
    assert.deepEqual(description.labels, [{ name: 'enhancement', color: null }, { name: 'needs-review', color: null }])
    assert.equal(description.labelsTruncated, false)
    assert.deepEqual(description.images, {})
    assert.equal(description.imagesExpireAt, null)
    assert.equal(description.createdAt, '2026-12-01T10:00:00.000Z')
    const truncated = descriptionFromAzure(byId(8), labels(), { maxLabels: 1 })
    assert.equal(truncated.labels.length, 1)
    assert.equal(truncated.labelsTruncated, true)
    const missing = descriptionFromAzure(byId(8), [], { labelsTruncated: true })
    assert.equal(missing.labelsTruncated, true)
    assert.equal(descriptionFromAzure({ ...byId(8), description: undefined }, []).body, '')
  })

  it('reads both bare arrays and value envelopes', () => {
    assert.deepEqual(listOf([{ a: 1 }]), [{ a: 1 }])
    assert.deepEqual(listOf({ value: [{ a: 1 }] }), [{ a: 1 }])
    assert.equal(listOf({ nope: true }), undefined)
    assert.equal(listOf(null), undefined)
  })

  it('maps lifecycle states strictly', () => {
    assert.equal(stateOf({ status: 'active' }), 'open')
    assert.equal(stateOf({ status: 'completed' }), 'merged')
    assert.equal(stateOf({ status: 'abandoned' }), 'closed')
    assert.throws(() => stateOf({}), /status/)
  })
})
