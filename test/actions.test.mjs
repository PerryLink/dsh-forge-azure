/** Azure DevOps mark-ready and merge actions against the loopback REST mock. */

import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { AzureProvider } from '../src/index.js'
import { MockAzureServer } from './mock-azure.mjs'
import { SHAS, TOKEN, ref, signal } from './fixtures.mjs'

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

describe('markReady', () => {
  it('clears isDraft on a draft pull request', async () => {
    const provider = makeProvider()
    assert.equal(await provider.markReady(ref(7), signal()), undefined)
    const patch = server.requestsFor('PATCH', /\/pullrequests\/7$/)[0]
    assert.deepEqual(patch.body, { isDraft: false })
    assert.equal(patch.query['api-version'], '7.1')
    assert.equal(server.pr(7).isDraft, false)
    assert.equal(server.requestsFor('PATCH', /\/pullrequests\/8$/).length, 0)
  })

  it('does not write when the pull request is already ready', async () => {
    const provider = makeProvider()
    assert.equal(await provider.markReady(ref(8), signal()), undefined)
    assert.equal(server.requestsFor('PATCH', /\/pullrequests\/8$/).length, 0)
  })

  it('refuses an inactive draft', async () => {
    server.pr(7).status = 'completed'
    const provider = makeProvider()
    const failure = await provider.markReady(ref(7), signal())
    assert.equal(failure.code, 'failed')
    assert.match(failure.message, /not active/)
    assert.equal(server.requestsFor('PATCH', /\/pullrequests\/7$/).length, 0)
  })

  it('maps a missing token and failed pre-reads', async () => {
    const missing = makeProvider({ token: '', tokenEnv: 'DSH_FORGE_AZURE_TEST_UNSET_TOKEN' })
    assert.equal((await missing.markReady(ref(7), signal())).code, 'unauthenticated')
    assert.equal(server.requests.length, 0)

    const unauthorized = makeProvider({ token: 'wrong' })
    assert.equal((await unauthorized.markReady(ref(7), signal())).code, 'unauthenticated')
    server.fail({ method: 'GET', path: /\/pullrequests\/7$/, status: 404, body: { message: 'gone' } })
    assert.equal((await makeProvider().markReady(ref(7), signal())).code, 'failed')
  })

  it('maps refused and ambiguous writes, reconciling with a read', async () => {
    const provider = makeProvider()
    server.fail({ method: 'PATCH', path: /\/pullrequests\/7$/, status: 500, body: { message: 'boom' } })
    const unknown = await provider.markReady(ref(7), signal())
    assert.equal(unknown.code, 'unknown')
    assert.equal(unknown.message, 'boom')
    assert.equal(server.pr(7).isDraft, true)

    server.fail({ method: 'PATCH', path: /\/pullrequests\/7$/, status: 403, body: { message: 'denied' } })
    assert.equal((await provider.markReady(ref(7), signal())).code, 'failed')

    server.fail({ method: 'PATCH', path: /\/pullrequests\/7$/, status: 401, body: { message: 'bad token' } })
    assert.equal((await provider.markReady(ref(7), signal())).code, 'unauthenticated')
  })
})

describe('merge', () => {
  it('completes the pull request with the selected strategy and expected head', async () => {
    const provider = makeProvider()
    assert.equal(await provider.merge(ref(8), { method: 'squash', headSha: SHAS.pr8 }, signal()), undefined)
    const patch = server.requestsFor('PATCH', /\/pullrequests\/8$/)[0]
    assert.deepEqual(patch.body, {
      status: 'completed',
      lastMergeSourceCommit: { commitId: SHAS.pr8 },
      completionOptions: { mergeStrategy: 'squash', deleteSourceBranch: false },
    })
    assert.equal(patch.query['api-version'], '7.1')
    assert.equal(server.pr(8).status, 'completed')
  })

  it('maps merge, squash, and rebase onto Azure DevOps strategies', async () => {
    const provider = makeProvider()
    assert.equal(await provider.merge(ref(7), { method: 'merge', headSha: SHAS.pr7 }, signal()), undefined)
    assert.equal(await provider.merge(ref(8), { method: 'squash', headSha: SHAS.pr8 }, signal()), undefined)
    assert.equal(await provider.merge(ref(9), { method: 'rebase', headSha: SHAS.other }, signal()), undefined)
    const strategies = server.requestsFor('PATCH', /\/pullrequests\/\d+$/).map(request => request.body.completionOptions.mergeStrategy)
    assert.deepEqual(strategies, ['noFastForward', 'squash', 'rebase'])
  })

  it('refuses unsupported methods and a moved head without writing', async () => {
    const provider = makeProvider()
    assert.equal((await provider.merge(ref(8), { method: 'rebaseMerge', headSha: SHAS.pr8 }, signal())).code, 'failed')
    const stale = await provider.merge(ref(8), { method: 'squash', headSha: SHAS.wrong }, signal())
    assert.equal(stale.code, 'stale')
    assert.match(stale.message, /head moved/)
    assert.equal(server.requestsFor('PATCH', /\/pullrequests\/8$/).length, 0)
  })

  it('is idempotent for an already merged head and stale for another one', async () => {
    const provider = makeProvider()
    server.pr(8).status = 'completed'
    assert.equal(await provider.merge(ref(8), { method: 'squash', headSha: SHAS.pr8 }, signal()), undefined)
    server.pr(8).lastMergeSourceCommit = { commitId: SHAS.other }
    assert.equal((await provider.merge(ref(8), { method: 'squash', headSha: SHAS.pr8 }, signal())).code, 'stale')
    assert.equal(server.requestsFor('PATCH', /\/pullrequests\/8$/).length, 0)
  })

  it('refuses an abandoned pull request', async () => {
    const provider = makeProvider()
    server.pr(8).status = 'abandoned'
    const failure = await provider.merge(ref(8), { method: 'squash', headSha: SHAS.pr8 }, signal())
    assert.equal(failure.code, 'failed')
    assert.match(failure.message, /not active/)
    assert.equal(server.requestsFor('PATCH', /\/pullrequests\/8$/).length, 0)
  })

  it('maps pre-read failures and invalid input', async () => {
    const missing = makeProvider({ token: '', tokenEnv: 'DSH_FORGE_AZURE_TEST_UNSET_TOKEN' })
    assert.equal((await missing.merge(ref(8), { method: 'squash', headSha: SHAS.pr8 }, signal())).code, 'unauthenticated')
    assert.equal(server.requests.length, 0)

    await assert.rejects(
      makeProvider().merge(ref(8), { method: 'squash', headSha: 'not-a-sha' }, signal()),
      /invalid head commit/,
    )
    server.pr(8).status = 'active'
    server.fail({ method: 'GET', path: /\/pullrequests\/8$/, status: 404, body: { message: 'gone' } })
    assert.equal((await makeProvider().merge(ref(8), { method: 'squash', headSha: SHAS.pr8 }, signal())).code, 'failed')
  })

  it('maps refused and ambiguous writes', async () => {
    const provider = makeProvider()
    server.fail({ method: 'PATCH', path: /\/pullrequests\/8$/, status: 500, body: { message: 'boom' } })
    const unknown = await provider.merge(ref(8), { method: 'squash', headSha: SHAS.pr8 }, signal())
    assert.equal(unknown.code, 'unknown')
    assert.equal(server.pr(8).status, 'active')

    server.fail({ method: 'PATCH', path: /\/pullrequests\/8$/, status: 403, body: { message: 'denied' } })
    assert.equal((await provider.merge(ref(8), { method: 'squash', headSha: SHAS.pr8 }, signal())).code, 'failed')

    server.pr(8).status = 'active'
    server.fail({ method: 'PATCH', path: /\/pullrequests\/8$/, status: 409, body: { message: 'policies' } })
    assert.equal((await provider.merge(ref(8), { method: 'squash', headSha: SHAS.pr8 }, signal())).code, 'failed')
  })

  it('reports stale when a push lands between the pre-read and the completion', async () => {
    const provider = makeProvider()
    server.beforePatch = (pullRequest) => {
      pullRequest.lastMergeSourceCommit = { commitId: SHAS.other }
    }
    const failure = await provider.merge(ref(8), { method: 'squash', headSha: SHAS.pr8 }, signal())
    assert.equal(failure.code, 'stale')
    assert.match(failure.message, /head moved/)
    assert.equal(server.pr(8).status, 'active')
    assert.equal(server.pr(8).lastMergeSourceCommit.commitId, SHAS.other)
    assert.equal(server.requestsFor('PATCH', /\/pullrequests\/8$/).length, 1)
  })

  it('reconciles a write that applied before an ambiguous answer', async () => {
    const provider = makeProvider()
    server.failCompletionResponse = true
    const failure = await provider.merge(ref(8), { method: 'squash', headSha: SHAS.pr8 }, signal())
    assert.equal(failure, undefined)
    assert.equal(server.pr(8).status, 'completed')
    assert.equal(server.requestsFor('PATCH', /\/pullrequests\/8$/).length, 1)
    assert.equal(server.requestsFor('GET', /\/pullrequests\/8$/).length, 2)
  })
})
