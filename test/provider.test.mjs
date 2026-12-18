/** Azure DevOps provider reads against the loopback REST mock. */

import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { AzureProvider, changeRequestKey } from '../src/index.js'
import { MockAzureServer } from './mock-azure.mjs'
import { SHAS, TOKEN, ref, repo, signal } from './fixtures.mjs'

const basic = `Basic ${Buffer.from(`:${TOKEN}`, 'utf8').toString('base64')}`
let server

beforeEach(async () => {
  server = await new MockAzureServer().start()
})

afterEach(async () => {
  await server?.close()
  server = undefined
})

function makeProvider(overrides = {}) {
  return new AzureProvider({
    apiBaseUrl: server.apiBaseUrl,
    token: TOKEN,
    organization: 'acme',
    timeoutMs: 2000,
    ...overrides,
  })
}

const keyOf = number => changeRequestKey(ref(number))

describe('authentication', () => {
  it('sends the PAT only as HTTP Basic credentials and never in a URL', async () => {
    const provider = makeProvider()
    const results = await provider.fetch([ref(8)], signal())
    const snapshot = results.get(keyOf(8))
    assert.equal(snapshot.title, 'Add inventory test')
    assert.ok(server.requests.length >= 4)
    for (const request of server.requests) {
      assert.equal(request.authorization, basic)
      assert.equal(request.rawUrl.includes(TOKEN), false)
    }
    assert.equal(server.requestsFor('GET', /\/pullrequests\/8$/)[0].query['api-version'], '7.1')
    const policy = server.requestsFor('GET', '/acme/Web Shop/_apis/policy/evaluations')[0]
    assert.equal(policy.query['api-version'], '7.1-preview.1')
    assert.equal(policy.query.artifactId, 'vstfs:///CodeReview/CodeReviewId/11111111-2222-3333-4444-555555555555/8')
  })

  it('requires a configured token and sends no unauthenticated request', async () => {
    const provider = makeProvider({ token: '', tokenEnv: 'DSH_FORGE_AZURE_TEST_UNSET_TOKEN' })
    const results = await provider.fetch([ref(8)], signal())
    assert.equal(results.get(keyOf(8)).code, 'unauthenticated')
    const readiness = await provider.readiness('dev.azure.com', signal())
    assert.equal(readiness.state, 'unauthenticated')
    assert.match(readiness.message, /DSH_FORGE_AZURE_TEST_UNSET_TOKEN/)
    assert.equal(readiness.signIn, null)
    assert.equal(server.requests.length, 0)
  })

  it('rejects a refused token as unauthenticated', async () => {
    for (const authStatus of [401, 203, 302]) {
      server.authStatus = authStatus
      const provider = makeProvider({ token: 'wrong-token' })
      const results = await provider.fetch([ref(8)], signal())
      assert.equal(results.get(keyOf(8)).code, 'unauthenticated', String(authStatus))
    }
  })
})

describe('snapshots', () => {
  it('maps pull request details, checks, reviewers, and threads', async () => {
    const provider = makeProvider()
    const results = await provider.fetch([ref(8)], signal())
    const snapshot = results.get(keyOf(8))
    assert.equal(snapshot.state, 'open')
    assert.equal(snapshot.draft, false)
    assert.equal(snapshot.headBranch, 'feature/inventory')
    assert.equal(snapshot.headSha, SHAS.pr8)
    assert.equal(snapshot.baseBranch, 'main')
    assert.equal(snapshot.baseSha, SHAS.target)
    assert.equal(snapshot.mergeReady, true)
    assert.equal(snapshot.checks.length, 4)
    assert.equal(snapshot.checksRollup, 'pending')
    assert.equal(snapshot.unresolvedThreads, 1)
    assert.equal(snapshot.reviewers.length, 3)
    assert.equal(snapshot.reviewDecision, 'approved')
    assert.equal(snapshot.additions, 0)
    assert.equal(snapshot.updatedAt, '2026-12-02T11:30:00.000Z')
    assert.equal(server.requestsFor('GET', /\/pullrequests\/8$/).length, 1)
    assert.equal(server.requestsFor('GET', /\/pullrequests\/8\/statuses$/).length, 1)
    assert.equal(server.requestsFor('GET', /\/pullrequests\/8\/threads$/).length, 1)
    assert.equal(server.requestsFor('GET', '/acme/Web Shop/_apis/policy/evaluations').length, 1)
  })

  it('keeps one failing pull request from failing the rest of the batch', async () => {
    const provider = makeProvider()
    const results = await provider.fetch([
      ref(8),
      ref(7),
      ref(999),
      { repository: { ...repo, host: 'github.com' }, number: 1 },
    ], signal())
    assert.equal(results.size, 4)
    assert.equal(results.get(keyOf(8)).state, 'open')
    assert.equal(results.get(keyOf(7)).draft, true)
    assert.equal(results.get(keyOf(7)).mergeReady, false)
    assert.equal(results.get(changeRequestKey({ repository: { ...repo, host: 'github.com' }, number: 1 })).code, 'unavailable')
    assert.equal(results.get(keyOf(999)).code, 'not-found')
  })

  it('maps failed pull request reads to ForgeFailure codes', async () => {
    const provider = makeProvider()
    server.fail({ method: 'GET', path: /\/pullrequests\/8$/, status: 500, body: { message: 'boom' } })
    assert.deepEqual(await provider.fetch([ref(8)], signal()).then(results => results.get(keyOf(8))), {
      code: 'unavailable', message: 'boom',
    })
    server.fail({ method: 'GET', path: /\/pullrequests\/8$/, status: 429, body: { message: 'Too many requests' } })
    assert.equal((await provider.fetch([ref(8)], signal())).get(keyOf(8)).code, 'rate-limited')
    server.fail({ method: 'GET', path: /\/pullrequests\/8$/, status: 404, body: { message: 'gone' } })
    assert.equal((await provider.fetch([ref(8)], signal())).get(keyOf(8)).code, 'not-found')
    server.fail({ method: 'GET', path: /\/pullrequests\/8$/, status: 400, body: '<html>bad</html>' })
    const badRequest = (await provider.fetch([ref(8)], signal())).get(keyOf(8))
    assert.equal(badRequest.code, 'unavailable')
    assert.equal(badRequest.message, 'Azure DevOps answered HTTP 400')
  })

  it('maps an oversized response to too-large', async () => {
    const provider = makeProvider({ maxOutputBytes: 200 })
    const results = await provider.fetch([ref(8)], signal())
    assert.equal(results.get(keyOf(8)).code, 'too-large')
  })

  it('maps a timed-out read to unavailable', async () => {
    server.delay({ method: 'GET', path: /\/pullrequests\/8$/, ms: 300 })
    const provider = makeProvider({ timeoutMs: 40 })
    const results = await provider.fetch([ref(8)], signal())
    const failure = results.get(keyOf(8))
    assert.equal(failure.code, 'unavailable')
    assert.match(failure.message, /timed out/)
  })

  it('reports invalid repository references as failures', async () => {
    const provider = makeProvider()
    const invalid = { repository: { ...repo, owner: 'acme' }, number: 1 }
    const results = await provider.fetch([invalid], signal())
    assert.equal(results.get(changeRequestKey(invalid)).code, 'unavailable')
  })

  it('degrades incomplete supplemental reads and flags them', async () => {
    const provider = makeProvider()
    server.fail({ method: 'GET', path: /\/pullrequests\/8\/statuses$/, status: 500 })
    let snapshot = (await provider.fetch([ref(8)], signal())).get(keyOf(8))
    assert.equal(snapshot.checksTruncated, true)
    assert.deepEqual(snapshot.checks.map(check => check.name), ['CI build', 'Minimum reviewers'])
    assert.equal(snapshot.mergeReady, true)

    server.fail({ method: 'GET', path: /\/pullrequests\/8\/threads$/, status: 500 })
    snapshot = (await provider.fetch([ref(8)], signal())).get(keyOf(8))
    assert.equal(snapshot.unresolvedThreads, 0)
    assert.equal(snapshot.threadsTruncated, true)

    server.fail({ method: 'GET', path: '/acme/Web Shop/_apis/policy/evaluations', status: 500 })
    snapshot = (await provider.fetch([ref(8)], signal())).get(keyOf(8))
    assert.equal(snapshot.mergeReady, false)
    assert.equal(snapshot.checksTruncated, true)
    assert.deepEqual(snapshot.checks.map(check => check.name), ['unit-tests', 'build'])
  })

  it('fails the snapshot when a supplemental read is unauthenticated or throttled', async () => {
    const provider = makeProvider()
    server.fail({ method: 'GET', path: /\/pullrequests\/8\/statuses$/, status: 401, body: { message: 'denied' } })
    assert.equal((await provider.fetch([ref(8)], signal())).get(keyOf(8)).code, 'unauthenticated')

    server.fail({ method: 'GET', path: /\/pullrequests\/8\/threads$/, status: 429, body: { message: 'Too many requests' } })
    assert.equal((await provider.fetch([ref(8)], signal())).get(keyOf(8)).code, 'rate-limited')
  })

  it('returns the same snapshot from fetchChecks', async () => {
    const provider = makeProvider()
    const snapshot = await provider.fetchChecks(ref(8), signal())
    assert.equal(snapshot.checks.length, 4)
    assert.equal(snapshot.checksRollup, 'pending')
    assert.equal((await provider.fetchChecks({ repository: { ...repo, host: 'github.com' }, number: 1 }, signal())).code, 'unavailable')
  })

  it('honours an already aborted signal', async () => {
    const provider = makeProvider()
    const controller = new AbortController()
    controller.abort(new Error('stop now'))
    await assert.rejects(provider.fetch([ref(8)], controller.signal), /stop now/)
    await assert.rejects(provider.diff(ref(8), SHAS.pr8, controller.signal), /stop now/)
    await assert.rejects(provider.fileText(ref(8), SHAS.pr8, 'README.md', controller.signal), /stop now/)
    await assert.rejects(provider.fetchChecks(ref(8), controller.signal), /stop now/)
  })
})

describe('readDescription', () => {
  it('maps the body, labels, and fixed fields', async () => {
    const provider = makeProvider()
    const description = await provider.readDescription(ref(8), signal())
    assert.equal(description.body, 'Adds the inventory **test** suite.')
    assert.deepEqual(description.labels, [{ name: 'enhancement', color: null }, { name: 'needs-review', color: null }])
    assert.equal(description.labelsTruncated, false)
    assert.deepEqual(description.images, {})
    assert.equal(description.imagesExpireAt, null)
    assert.equal(description.createdAt, '2026-12-01T10:00:00.000Z')
    assert.equal(server.requestsFor('GET', /\/pullrequests\/8\/labels$/).length, 1)
  })

  it('falls back to the pull request labels or flags an incomplete read', async () => {
    const provider = makeProvider()
    server.fail({ method: 'GET', path: /\/pullrequests\/8\/labels$/, status: 500 })
    let description = await provider.readDescription(ref(8), signal())
    assert.deepEqual(description.labels, [{ name: 'enhancement', color: null }, { name: 'needs-review', color: null }])
    assert.equal(description.labelsTruncated, false)

    server.fail({ method: 'GET', path: /\/pullrequests\/8\/labels$/, status: 404 })
    delete server.pr(8).labels
    description = await provider.readDescription(ref(8), signal())
    assert.deepEqual(description.labels, [])
    assert.equal(description.labelsTruncated, true)
  })

  it('fails on unauthenticated or throttled reads', async () => {
    const provider = makeProvider()
    server.fail({ method: 'GET', path: /\/pullrequests\/8\/labels$/, status: 401 })
    assert.equal((await provider.readDescription(ref(8), signal())).code, 'unauthenticated')
    server.fail({ method: 'GET', path: /\/pullrequests\/8$/, status: 404, body: { message: 'gone' } })
    assert.equal((await provider.readDescription(ref(8), signal())).code, 'not-found')
  })
})

describe('fileText', () => {
  it('reads text at a commit through the items API', async () => {
    const provider = makeProvider()
    assert.equal(await provider.fileText(ref(8), SHAS.pr8, 'README.md', signal()), '# Store\n\nCheckout demo.\n')
    assert.equal(await provider.fileText(ref(8), SHAS.pr8, '/README.md', signal()), '# Store\n\nCheckout demo.\n')
    assert.equal(await provider.fileText(ref(8), SHAS.pr8, 'docs/new file.md', signal()), '# New file\n')
    const request = server.requestsFor('GET', /\/items$/).at(-1)
    assert.equal(request.query['versionDescriptor.version'], SHAS.pr8)
    assert.equal(request.query['versionDescriptor.versionType'], 'commit')
    assert.equal(request.query.includeContent, 'true')
    assert.equal(request.query.path, '/docs/new file.md')
  })

  it('maps binary, missing, invalid, and oversized files', async () => {
    const provider = makeProvider()
    assert.equal((await provider.fileText(ref(8), SHAS.pr8, 'assets/logo.png', signal())).code, 'unavailable')
    assert.equal((await provider.fileText(ref(8), SHAS.pr8, 'missing.txt', signal())).code, 'not-found')
    assert.equal((await provider.fileText(ref(8), SHAS.pr8, '../secret', signal())).code, 'not-found')
    assert.equal((await provider.fileText(ref(8), SHAS.pr8, '', signal())).code, 'not-found')
    const small = makeProvider({ maxFileBytes: 5 })
    assert.equal((await small.fileText(ref(8), SHAS.pr8, 'README.md', signal())).code, 'too-large')
  })
})

describe('diff', () => {
  it('builds a unified patch from diffs/commits and items', async () => {
    const provider = makeProvider()
    const patch = await provider.diff(ref(8), SHAS.pr8, signal())
    assert.equal(typeof patch, 'string')
    assert.match(patch, /^diff --git a\/assets\/logo\.png b\/assets\/logo\.png\nBinary files a\/assets\/logo\.png and b\/assets\/logo\.png differ\n/)
    assert.match(patch, /diff --git a\/docs\/new file\.md b\/docs\/new file\.md\nnew file mode 100644\n--- \/dev\/null\n\+\+\+ b\/docs\/new file\.md\n@@ -0,0 \+1,1 @@\n\+# New file\n/)
    assert.match(patch, /diff --git a\/old\.txt b\/old\.txt\ndeleted file mode 100644\n--- a\/old\.txt\n\+\+\+ \/dev\/null\n@@ -1,1 \+0,0 @@\n-goodbye\n/)
    assert.match(patch, /diff --git a\/src\/old-name\.js b\/src\/new-name\.js\nrename from src\/old-name\.js\nrename to src\/new-name\.js\n/)
    assert.match(patch, /-line two\n\+line TWO\n/)
    assert.match(patch, /\+line four\n/)
    assert.equal(server.requestsFor('GET', /\/diffs\/commits$/)[0].query.diffCommonCommit, 'true')
    assert.equal(server.requestsFor('GET', /\/diffs\/commits$/)[0].query.baseVersion, SHAS.target)
    const appBefore = server.requestsFor('GET', /\/items$/).find(request => request.query.path === '/src/app.js'
      && request.query['versionDescriptor.version'] === SHAS.mergeBase)
    assert.ok(appBefore)
    assert.ok(server.requestsFor('GET', /\/items$/).some(request => request.query.path === '/docs/new file.md'
      && request.query['versionDescriptor.version'] === SHAS.pr8))
  })

  it('returns stale when the head commit moved', async () => {
    const provider = makeProvider()
    assert.deepEqual(await provider.diff(ref(8), SHAS.wrong, signal()), {
      code: 'stale',
      message: `the pull request head moved from ${SHAS.wrong} to ${SHAS.pr8}`,
    })
    assert.equal(server.requestsFor('GET', /\/diffs\/commits$/).length, 0)
    server.pr(8).lastMergeSourceCommit = { commitId: SHAS.other }
    assert.equal((await provider.diff(ref(8), SHAS.pr8, signal())).code, 'stale')
  })

  it('falls back to the base argument when the pull request names no target commit', async () => {
    const provider = makeProvider()
    delete server.pr(8).lastMergeTargetCommit
    const patch = await provider.diff(ref(8), SHAS.pr8, signal(), SHAS.target)
    assert.match(patch, /diff --git a\/src\/app\.js b\/src\/app\.js/)
    assert.equal(server.requestsFor('GET', /\/diffs\/commits$/)[0].query.baseVersion, SHAS.target)
    delete server.pr(8).lastMergeTargetCommit
  })

  it('bounds files and maps failures', async () => {
    const limited = makeProvider({ maxDiffFiles: 2 })
    assert.equal((await limited.diff(ref(8), SHAS.pr8, signal())).code, 'too-large')
    const provider = makeProvider()
    server.fail({ method: 'GET', path: /\/diffs\/commits$/, status: 500, body: { message: 'diff failed' } })
    assert.deepEqual(await provider.diff(ref(8), SHAS.pr8, signal()), { code: 'unavailable', message: 'diff failed' })
  })
})

describe('findByHead', () => {
  it('filters by active source ref and excludes forks and the default branch', async () => {
    const provider = makeProvider()
    assert.deepEqual(await provider.findByHead(repo, 'feature/checkout', signal()), [ref(7)])
    assert.deepEqual(await provider.findByHead(repo, 'feature/inventory', signal()), [ref(8)])
    assert.deepEqual(await provider.findByHead(repo, 'main', signal()), [])
    const query = server.requestsFor('GET', /\/pullrequests$/)[0].query
    assert.equal(query['searchCriteria.status'], 'active')
    assert.equal(query['searchCriteria.sourceRefName'], 'refs/heads/feature/checkout')
    assert.equal(query.$top, '20')
  })

  it('rejects unserved hosts, bad branches, and failed reads', async () => {
    const provider = makeProvider()
    await assert.rejects(provider.findByHead({ ...repo, host: 'github.com' }, 'feature/x', signal()), /host/)
    await assert.rejects(provider.findByHead(repo, '', signal()), /branch must be/)
    server.fail({ method: 'GET', path: /\/git\/repositories\/store$/, status: 500, body: { message: 'repo failed' } })
    await assert.rejects(provider.findByHead(repo, 'feature/checkout', signal()), /repo failed/)
  })
})

describe('readiness', () => {
  it('probes connectionData for the configured organization', async () => {
    const provider = makeProvider()
    assert.deepEqual(await provider.readiness('dev.azure.com', signal()), { state: 'ready', message: null, signIn: null })
    const request = server.requestsFor('GET', '/acme/_apis/connectionData')[0]
    assert.equal(request.query['api-version'], '7.1-preview.1')
    assert.equal(request.authorization, basic)
  })

  it('maps rejected credentials and an anonymous identity to unauthenticated', async () => {
    server.authStatus = 401
    assert.equal((await makeProvider({ token: 'wrong' }).readiness('dev.azure.com', signal())).state, 'unauthenticated')
    server.connectionData = {
      authenticatedUser: { id: '00000000-0000-0000-0000-000000000000', properties: {} },
    }
    assert.equal((await makeProvider().readiness('dev.azure.com', signal())).state, 'unauthenticated')
  })

  it('reports an unserved host as unavailable', async () => {
    assert.equal((await makeProvider().readiness('github.com', signal())).state, 'unavailable')
  })
})
