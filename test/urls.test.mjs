/** Azure Repos URL parsing, repository identity, and configuration validation. */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  AzureProvider, CANONICAL_HOST, changeRequestKey, checkedRepositoryParts, parseChangeRequestUrl, parseRemoteUrl,
} from '../src/index.js'
import { resolveOptions } from '../src/config.js'

const provider = new AzureProvider({ token: 'test-pat' })
const repo = { forge: 'azure', host: 'dev.azure.com', owner: 'acme/Web Shop', name: 'store' }
const ref = (number = 8, repository = repo) => ({ repository, number })

describe('Azure Repos repository identity', () => {
  it('uses host dev.azure.com and owner "<organization>/<project>"', () => {
    assert.equal(CANONICAL_HOST, 'dev.azure.com')
    assert.deepEqual(provider.repositoryFromRemote('https://dev.azure.com/acme/Web%20Shop/_git/store.git'), repo)
    assert.equal(repo.owner, 'acme/Web Shop')
    assert.equal(repo.name, 'store')
    assert.equal(changeRequestKey(ref()), 'azure:dev.azure.com/acme/web shop/store#8')
  })

  it('parses modern HTTPS, SSH, and legacy visualstudio.com remotes to the same identity', () => {
    const expected = { host: 'dev.azure.com', organization: 'acme', project: 'Web Shop', name: 'store' }
    for (const url of [
      'https://dev.azure.com/acme/Web%20Shop/_git/store',
      'https://dev.azure.com/acme/Web%20Shop/_git/store.git',
      'https://acme@dev.azure.com/acme/Web%20Shop/_git/store/',
      'http://dev.azure.com/acme/Web%20Shop/_git/store',
      'https://acme.visualstudio.com/Web%20Shop/_git/store',
      'https://acme.visualstudio.com/DefaultCollection/Web%20Shop/_git/store',
      'git@ssh.dev.azure.com:v3/acme/Web%20Shop/store',
      'ssh://git@ssh.dev.azure.com:22/v3/acme/Web%20Shop/store.git',
      'acme@vs-ssh.visualstudio.com:v3/acme/Web%20Shop/store',
      'ssh://acme@vs-ssh.visualstudio.com:22/v3/acme/Web%20Shop/store',
    ]) {
      assert.deepEqual(parseRemoteUrl(url), expected, url)
    }
  })

  it('accepts the shorter dev.azure.com form when the project name equals the repository name', () => {
    assert.deepEqual(parseRemoteUrl('https://dev.azure.com/acme/_git/store'), {
      host: 'dev.azure.com', organization: 'acme', project: 'store', name: 'store',
    })
  })

  it('keeps configured custom hosts as canonical hosts', () => {
    const custom = parseRemoteUrl('https://azure.example.test/acme/Web%20Shop/_git/store')
    assert.deepEqual(custom, { host: 'azure.example.test', organization: 'acme', project: 'Web Shop', name: 'store' })
    const customProvider = new AzureProvider({ token: 'x', hosts: ['azure.example.test'] })
    assert.deepEqual(customProvider.repositoryFromRemote('https://azure.example.test/acme/Web%20Shop/_git/store'), {
      forge: 'azure', host: 'azure.example.test', owner: 'acme/Web Shop', name: 'store',
    })
    assert.equal(provider.repositoryFromRemote('https://azure.example.test/acme/Web%20Shop/_git/store'), undefined)
    assert.equal(customProvider.repositoryFromRemote('https://dev.azure.com/acme/Web%20Shop/_git/store'), undefined)
  })

  it('rejects non-Azure or incomplete remotes', () => {
    for (const url of [
      'https://github.com/acme/store.git',
      'https://dev.azure.com/acme/Web%20Shop',
      'https://dev.azure.com/acme/Web%20Shop/_git/store/extra',
      'https://dev.azure.com/acme/Web%20Shop/_git/store/pullrequest/7',
      'git@github.com:acme/store.git',
      'not a url',
      '',
      null,
      undefined,
    ]) {
      assert.equal(parseRemoteUrl(url), undefined, String(url))
      assert.equal(provider.repositoryFromRemote(url), undefined)
    }
  })
})

describe('pull request URLs', () => {
  it('parses modern and legacy pull request pages to a canonical reference', () => {
    const expected = { repository: repo, number: 8 }
    for (const url of [
      'https://dev.azure.com/acme/Web%20Shop/_git/store/pullrequest/8',
      'https://dev.azure.com/acme/Web%20Shop/_git/store/pullrequest/8?_a=files',
      'https://dev.azure.com/acme/Web%20Shop/_git/store/pullrequest/8/',
      'https://acme.visualstudio.com/Web%20Shop/_git/store/pullrequest/8',
      'https://acme.visualstudio.com/DefaultCollection/Web%20Shop/_git/store/pullrequest/8#files',
    ]) {
      assert.deepEqual(provider.changeRequestFromUrl(url), expected, url)
      assert.deepEqual(parseChangeRequestUrl(url), {
        host: 'dev.azure.com', organization: 'acme', project: 'Web Shop', name: 'store', number: 8,
      }, url)
    }
  })

  it('rejects other hosts, insecure pages, zero numbers, and extra path segments', () => {
    for (const url of [
      'https://github.com/acme/store/pull/8',
      'http://dev.azure.com/acme/Web%20Shop/_git/store/pullrequest/8',
      'https://dev.azure.com/acme/Web%20Shop/_git/store/pullrequest/0',
      'https://dev.azure.com/acme/Web%20Shop/_git/store/pullrequest/8/files',
      'https://dev.azure.com/acme/Web%20Shop/_git/store/pullrequest/8abc',
      'https://dev.azure.com/acme/Web%20Shop/_git/store',
      'not a url',
      null,
    ]) {
      assert.equal(provider.changeRequestFromUrl(url), undefined, String(url))
    }
  })

  it('round-trips repository URLs through the canonical pull request and file pages', () => {
    const target = ref(8)
    assert.equal(provider.changeRequestUrl(target), 'https://dev.azure.com/acme/Web%20Shop/_git/store/pullrequest/8')
    assert.deepEqual(provider.changeRequestFromUrl(provider.changeRequestUrl(target)), target)
    const commit = 'b'.repeat(40)
    assert.equal(
      provider.fileUrl(target, commit, 'docs/my file.md'),
      `https://dev.azure.com/acme/Web%20Shop/_git/store?path=%2Fdocs%2Fmy%20file.md&version=GC${commit}&_a=contents`,
    )
    assert.equal(provider.fileUrl(target, commit, '/README.md'), `https://dev.azure.com/acme/Web%20Shop/_git/store?path=%2FREADME.md&version=GC${commit}&_a=contents`)
  })
})

describe('repository validation and configuration', () => {
  it('requires owner to be exactly "<organization>/<project>"', () => {
    assert.deepEqual(checkedRepositoryParts(repo), {
      forge: 'azure', host: 'dev.azure.com', organization: 'acme', project: 'Web Shop', name: 'store',
    })
    for (const owner of ['acme', 'acme/Web Shop/extra', '/acme', 'acme/', '', 'acme//Web Shop']) {
      assert.throws(() => checkedRepositoryParts({ ...repo, owner }), /owner|repository/)
    }
    for (const name of ['', 'a/b', '.', '..']) {
      assert.throws(() => checkedRepositoryParts({ ...repo, name }), /repository name/)
    }
    assert.throws(() => checkedRepositoryParts({ ...repo, host: 'bad host' }), /host/)
  })

  it('rejects invalid configuration with a forge-azure message', () => {
    assert.throws(() => resolveOptions({ hosts: [] }), /hosts must be a non-empty array/)
    assert.throws(() => resolveOptions({ hosts: ['acme.visualstudio.com'] }), /legacy Azure DevOps host/)
    assert.throws(() => resolveOptions({ hosts: ['ssh.dev.azure.com'] }), /legacy Azure DevOps host/)
    assert.throws(() => resolveOptions({ hosts: ['bad host'] }), /invalid host name/)
    assert.throws(() => resolveOptions({ timeoutMs: 0 }), /timeoutMs/)
    assert.throws(() => resolveOptions({ mergeMethods: ['rebaseMerge'] }), /mergeMethods/)
    assert.throws(() => resolveOptions({ apiBaseUrl: 'http://azure.example.test' }), /must use https unless/)
    assert.throws(() => resolveOptions({ apiBaseUrl: 'https://user:pass@azure.example.test' }), /must not carry credentials/)
    assert.throws(() => resolveOptions({ apiBaseUrl: 'https://azure.example.test/?x=1' }), /query string or fragment/)
    assert.throws(() => resolveOptions({ organization: 'acme/extra' }), /organization/)
    const options = resolveOptions({ token: 'should-not-be-copied', apiBaseUrl: 'http://127.0.0.1:1234/' })
    assert.equal(options.apiBaseUrl, 'http://127.0.0.1:1234')
    assert.equal('token' in options, false)
  })
})
