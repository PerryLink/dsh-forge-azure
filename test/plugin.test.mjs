/**
 * Integration test against the real DeepSeek Harness 0.3.0-rc.3/rc.4 `ForgeService` and
 * Cordis runtime in a local checkout. The provider still talks only to the loopback mock
 * server; nothing is installed into a real profile and no checkout file is modified.
 */

import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as ForgeAzure from '../src/index.js'
import { MockAzureServer } from './mock-azure.mjs'
import { SHAS, TOKEN, ref, repo, signal } from './fixtures.mjs'
import { DSH_ROOT, dshAvailable, dshForgeVersion, loadDshForge } from './dsh-host.mjs'

const dsh = await loadDshForge()
const skipReason = dshAvailable ? false : `DSH checkout not found at ${DSH_ROOT}; set DSH_ROOT to run the real ForgeService integration test`

let server
let ctx

beforeEach(async () => {
  server = await new MockAzureServer().start()
  ctx = undefined
})

afterEach(async () => {
  await ctx?.fiber?.dispose?.()
  ctx = undefined
  await server?.close()
  server = undefined
})

/** Mount the real forge registry and this Cordis plugin against the mock Azure API. */
async function mountPlugin(config = {}) {
  ctx = new dsh.Context()
  await ctx.plugin(dsh.ForgeService, { activeIntervalMs: 60_000, idleIntervalMs: 60_000, fetchTimeoutMs: 5000 })
  await ctx.plugin(ForgeAzure, {
    apiBaseUrl: server.apiBaseUrl,
    token: TOKEN,
    organization: 'acme',
    timeoutMs: 2000,
    ...config,
  })
  return ctx
}

describe('real DSH ForgeService integration (0.3.0-rc.3/rc.4)', { skip: skipReason }, () => {
  it('loads a DSH 0.3.0 release candidate forge registry', () => {
    assert.match(String(dshForgeVersion), /^0\.3\.0-rc\.\d+$/)
  })

  it('registers through Cordis, describes the family, and maps remotes, URLs, and keys', async () => {
    await mountPlugin()
    assert.deepEqual(ctx.forge.describe('azure'), {
      forge: 'azure', label: 'Azure DevOps', changeRequestNoun: 'pull-request',
    })
    assert.deepEqual(ctx.forge.repositoryFromRemote('https://dev.azure.com/acme/Web%20Shop/_git/store.git'), repo)
    assert.deepEqual(ctx.forge.repositoryFromRemote('git@ssh.dev.azure.com:v3/acme/Web%20Shop/store'), repo)
    assert.deepEqual(ctx.forge.repositoryFromRemote('https://acme.visualstudio.com/Web%20Shop/_git/store'), repo)
    assert.deepEqual(ctx.forge.repositoryFromRemote('https://acme.visualstudio.com/DefaultCollection/Web%20Shop/_git/store'), repo)
    assert.equal(ctx.forge.repositoryFromRemote('https://github.com/acme/store.git'), undefined)

    const target = ref(8)
    assert.deepEqual(ctx.forge.changeRequestFromUrl('https://dev.azure.com/acme/Web%20Shop/_git/store/pullrequest/8?_a=files'), target)
    assert.deepEqual(ctx.forge.changeRequestFromUrl('https://acme.visualstudio.com/Web%20Shop/_git/store/pullrequest/8'), target)
    assert.equal(ctx.forge.changeRequestFromUrl('https://github.com/acme/store/pull/8'), undefined)
    assert.equal(ctx.forge.changeRequestUrl(target), 'https://dev.azure.com/acme/Web%20Shop/_git/store/pullrequest/8')
    assert.equal(
      ctx.forge.fileUrl(target, SHAS.pr8, 'docs/my file.md'),
      `https://dev.azure.com/acme/Web%20Shop/_git/store?path=%2Fdocs%2Fmy%20file.md&version=GC${SHAS.pr8}&_a=contents`,
    )
    assert.deepEqual(ctx.forge.viewerSources(), [])

    for (const candidate of [
      target,
      ref(42, { forge: 'azure', host: 'DEV.AZURE.COM', owner: 'Acme/Web Shop', name: 'Store' }),
    ]) {
      assert.equal(ForgeAzure.changeRequestKey(candidate), dsh.changeRequestKey(candidate))
    }
  })

  it('polls through ctx.forge.watch and delivers the mapped snapshot', async () => {
    await mountPlugin()
    const target = ref(8)
    let unwatch
    const delivered = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no snapshot update delivered')), 10_000)
      unwatch = ctx.forge.watch(target, (update) => {
        clearTimeout(timer)
        resolve(update)
      }, { maxAgeMs: 0 })
    })
    try {
      assert.equal(delivered.key, dsh.changeRequestKey(target))
      assert.equal(delivered.key, ForgeAzure.changeRequestKey(target))
      assert.equal(typeof delivered.fetchedAt, 'number')
      assert.equal(delivered.snapshot.title, 'Add inventory test')
      assert.equal(delivered.snapshot.state, 'open')
      assert.equal(delivered.snapshot.draft, false)
      assert.equal(delivered.snapshot.mergeReady, true)
      assert.equal(delivered.snapshot.checks.length, 4)
      assert.equal(delivered.snapshot.checksRollup, 'pending')
      assert.equal(delivered.snapshot.unresolvedThreads, 1)
      assert.equal(delivered.snapshot.baseSha, SHAS.target)
      assert.deepEqual(ctx.forge.latest(target), delivered)
    } finally {
      unwatch?.()
    }
    assert.equal(server.requestsFor('GET', /\/pullrequests\/8$/).length, 1)
    assert.equal(server.requestsFor('GET', /\/pullrequests\/8\/statuses$/).length, 1)
    assert.equal(server.requestsFor('GET', /\/pullrequests\/8\/threads$/).length, 1)
    assert.equal(server.requestsFor('GET', '/acme/Web Shop/_apis/policy/evaluations').length, 1)
  })

  it('delegates implemented reads and actions through ctx.forge', async () => {
    await mountPlugin()
    const signalNow = signal()

    assert.deepEqual(await ctx.forge.readiness({ forge: 'azure', host: 'dev.azure.com' }, signalNow), {
      state: 'ready', message: null, signIn: null,
    })
    assert.deepEqual(await ctx.forge.findByHead(repo, 'feature/checkout', signalNow), [ref(7)])

    const patch = await ctx.forge.diff(ref(8), SHAS.pr8, signalNow)
    assert.equal(typeof patch, 'string')
    assert.match(patch, /^diff --git a\/assets\/logo\.png b\/assets\/logo\.png\nBinary files a\/assets\/logo\.png and b\/assets\/logo\.png differ\n/)
    assert.match(patch, /-line two\n\+line TWO\n/)
    assert.equal(await ctx.forge.fileText(ref(8), SHAS.pr8, 'README.md', signalNow), '# Store\n\nCheckout demo.\n')

    const description = await ctx.forge.readDescription(ref(8), signalNow)
    assert.deepEqual(description.labels, [{ name: 'enhancement', color: null }, { name: 'needs-review', color: null }])
    assert.deepEqual(description.images, {})

    const checks = await ctx.forge.fetchChecks(ref(8), signalNow)
    assert.equal(checks.checks.length, 4)
    assert.equal(checks.checksRollup, 'pending')

    assert.equal(await ctx.forge.markReady(ref(7), signalNow), undefined)
    assert.equal(server.pr(7).isDraft, false)
    assert.equal(await ctx.forge.merge(ref(8), { method: 'squash', headSha: SHAS.pr8 }, signalNow), undefined)
    assert.equal(server.pr(8).status, 'completed')
    assert.equal(JSON.stringify(server.requests.map(request => request.rawUrl)).includes(TOKEN), false)
  })

  it('reports every omitted capability as unsupported or failed, never as implemented', async () => {
    await mountPlugin()
    const signalNow = signal()

    assert.deepEqual(await ctx.forge.readActivity(ref(7), signalNow), {
      code: 'unsupported', message: 'This provider does not read activity',
    })
    assert.deepEqual(await ctx.forge.readReview(ref(7), SHAS.pr7, signalNow), {
      code: 'unsupported', message: 'This provider does not support review reads',
    })
    assert.deepEqual(
      await ctx.forge.writeReview(ref(7), { headSha: SHAS.pr7, kind: 'reply', thread: 't1', body: 'hi', pending: false }, signalNow),
      { ok: false, code: 'unsupported', message: 'This provider does not support review writes' },
    )
    assert.deepEqual(
      await ctx.forge.submitReview(ref(7), {
        headSha: SHAS.pr7, kind: 'comment', comment: { path: 'README.md', side: 'R', startLine: 1, endLine: 1, body: 'hi' },
      }, signalNow),
      { ok: false, code: 'unsupported', message: 'This provider does not support review submission' },
    )
    assert.equal(await ctx.forge.commits(ref(7), signalNow), undefined)
    assert.deepEqual(await ctx.forge.compare(ref(7), SHAS.pr7, SHAS.pr8, signalNow), {
      code: 'unavailable', message: 'This provider does not read commits',
    })
    assert.deepEqual(await ctx.forge.mergeBase(ref(7), SHAS.pr7, SHAS.pr8, signalNow), {
      code: 'unsupported', message: 'This provider does not name merge bases',
    })
    assert.equal(await ctx.forge.viewedFiles(ref(7), SHAS.pr7, signalNow), undefined)
    assert.deepEqual(await ctx.forge.setViewed(ref(7), { path: 'README.md', viewed: true, headSha: SHAS.pr7 }, signalNow), {
      code: 'failed', message: 'This provider keeps no viewed marks',
    })
    assert.deepEqual(await ctx.forge.setAutoMerge(ref(7), { enabled: true, method: 'squash', headSha: SHAS.pr7 }, signalNow), {
      code: 'failed', message: 'This provider sets no automatic merge',
    })
    assert.deepEqual(await ctx.forge.changeState(ref(7), 'close', signalNow), {
      code: 'failed', message: 'This provider changes no state',
    })
    assert.deepEqual(await ctx.forge.addComment(ref(7), 'hello', signalNow), {
      code: 'failed', message: 'This provider adds no comments',
    })
    assert.deepEqual(await ctx.forge.rerunChecks(ref(7), { headSha: SHAS.pr7 }, signalNow), {
      code: 'failed', message: 'This provider reruns no checks',
    })
    assert.deepEqual(await ctx.forge.updateBranch(ref(7), { method: 'merge', headSha: SHAS.pr7 }, signalNow), {
      code: 'failed', message: 'This provider updates no branches',
    })
    assert.deepEqual(await ctx.forge.requestReviews(ref(7), { reviewers: [{ kind: 'user', login: 'reviewer-one' }] }, signalNow), {
      code: 'failed', message: 'This provider requests no reviews',
    })
    assert.deepEqual(await ctx.forge.reviewerCandidates(ref(7), 'review', signalNow), {
      code: 'unsupported', message: 'This provider requests no reviews',
    })
    assert.deepEqual(
      await ctx.forge.listForViewer('azure', {
        host: 'dev.azure.com', filter: 'authored', repository: null, limit: 10, state: 'open', order: 'updated', author: null,
      }, signalNow),
      { code: 'unsupported', message: 'This provider does not read viewer lists' },
    )
    assert.deepEqual(await ctx.forge.countForViewer('azure', 'dev.azure.com', signalNow), {
      code: 'unsupported', message: 'This provider does not read viewer lists',
    })
  })

  it('unregisters the provider when its plugin fiber is disposed', async () => {
    const context = await mountPlugin()
    const forge = context.forge
    assert.ok(forge.repositoryFromRemote('https://dev.azure.com/acme/Web%20Shop/_git/store.git'))
    assert.equal(forge.describe('azure').label, 'Azure DevOps')

    await context.fiber.dispose()
    ctx = undefined

    assert.equal(forge.repositoryFromRemote('https://dev.azure.com/acme/Web%20Shop/_git/store.git'), undefined)
    assert.equal(forge.describe('azure'), undefined)
  })

  it('validates plugin configuration before registering', async () => {
    ctx = new dsh.Context()
    await ctx.plugin(dsh.ForgeService, { activeIntervalMs: 60_000, idleIntervalMs: 60_000 })

    await assert.rejects(async () => { await ctx.plugin(ForgeAzure, { hosts: [] }) }, /hosts must be a non-empty array/)
    await assert.rejects(async () => { await ctx.plugin(ForgeAzure, { timeoutMs: 0 }) }, /timeoutMs must be a positive integer/)
    await assert.rejects(async () => { await ctx.plugin(ForgeAzure, { hosts: ['acme.visualstudio.com'] }) }, /legacy Azure DevOps host/)
    await assert.rejects(async () => { await ctx.plugin(ForgeAzure, { mergeMethods: ['rebaseMerge'] }) }, /mergeMethods/)
    assert.equal(ctx.forge.describe('azure'), undefined)
  })

  it('mounts without a token, reports readiness unauthenticated, and fails reads without a request', async () => {
    await mountPlugin({ token: '', tokenEnv: 'DSH_FORGE_AZURE_TEST_UNSET_TOKEN' })
    const signalNow = signal()
    assert.deepEqual(await ctx.forge.readiness({ forge: 'azure', host: 'dev.azure.com' }, signalNow), {
      state: 'unauthenticated',
      message: 'No Azure DevOps personal access token is configured; set config.token or the DSH_FORGE_AZURE_TEST_UNSET_TOKEN environment variable.',
      signIn: null,
    })
    assert.equal(server.requests.length, 0)
    let unwatch
    const update = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no failure update delivered')), 10_000)
      unwatch = ctx.forge.watch(ref(8), (value) => {
        clearTimeout(timer)
        resolve(value)
      }, { maxAgeMs: 0 })
    })
    try {
      assert.equal(update.failure.code, 'unauthenticated')
      assert.equal(update.snapshot, undefined)
    } finally {
      unwatch?.()
    }
    assert.equal(server.requests.length, 0)
  })
})
