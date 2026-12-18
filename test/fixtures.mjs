/** Fixtures for the loopback Azure DevOps mock; all field names follow the 7.1 REST reference. */

export const TOKEN = 'azure-test-pat'
export const ORG = 'acme'
export const PROJECT = 'Web Shop'
export const REPO_NAME = 'store'
export const PROJECT_ID = '11111111-2222-3333-4444-555555555555'
export const AUTHOR_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
export const REVIEWER_ID = 'bbbbbbbb-cccc-dddd-eeee-ffffffffffff'
export const TEAM_ID = 'cccccccc-dddd-eeee-ffff-000000000000'
export const DECLINED_ID = 'dddddddd-eeee-ffff-0000-111111111111'
export const ME_ID = 'eeeeeeee-ffff-0000-1111-222222222222'

export const repo = Object.freeze({ forge: 'azure', host: 'dev.azure.com', owner: `${ORG}/${PROJECT}`, name: REPO_NAME })

export const SHAS = Object.freeze({
  pr7: 'a'.repeat(40),
  pr8: 'b'.repeat(40),
  target: 'c'.repeat(40),
  mergeBase: 'd'.repeat(40),
  other: 'e'.repeat(40),
  wrong: 'f'.repeat(40),
})

export const ref = (number, repository = repo) => ({ repository, number })
export const signal = () => new AbortController().signal

/** One Azure DevOps pull request payload. */
export function pullRequest(overrides = {}) {
  return {
    pullRequestId: 7,
    title: 'Add checkout page',
    description: 'Adds the **checkout** page.',
    status: 'active',
    isDraft: true,
    mergeStatus: 'succeeded',
    creationDate: '2026-12-01T10:00:00.000Z',
    sourceRefName: 'refs/heads/feature/checkout',
    targetRefName: 'refs/heads/main',
    lastMergeSourceCommit: { commitId: SHAS.pr7 },
    lastMergeTargetCommit: { commitId: SHAS.target },
    createdBy: { id: AUTHOR_ID, displayName: 'Dana Author', uniqueName: 'dana@acme.test' },
    reviewers: [
      { id: REVIEWER_ID, displayName: 'Me Reviewer', uniqueName: 'me@acme.test', vote: 10, isRequired: true, hasDeclined: false },
      { id: TEAM_ID, displayName: 'Web Leads', uniqueName: 'vstfs:///Classification/TeamProject/x\\Web Leads', isContainer: true, vote: 5 },
      { id: AUTHOR_ID, displayName: 'Dana Author', uniqueName: 'dana@acme.test', vote: 10, isRequired: false },
      { id: DECLINED_ID, displayName: 'Declined Dan', uniqueName: 'dan@acme.test', vote: 0, hasDeclined: true },
    ],
    repository: {
      id: 'repo-id',
      name: REPO_NAME,
      url: `https://dev.azure.com/${ORG}/Web%20Shop/_apis/git/repositories/${REPO_NAME}`,
      project: { id: PROJECT_ID, name: PROJECT },
      defaultBranch: 'refs/heads/main',
    },
    url: `https://dev.azure.com/${ORG}/Web%20Shop/_apis/git/repositories/${REPO_NAME}/pullRequests/7`,
    labels: [
      { name: 'enhancement', active: true },
      { name: 'needs-review', active: true },
      { name: 'archived', active: false },
    ],
    artifactId: `vstfs:///Git/PullRequestId/${PROJECT_ID}/repo-id/7`,
    ...overrides,
  }
}

/** The PRs the mock holds by default. */
export function pullRequests() {
  return [
    pullRequest(),
    pullRequest({
      pullRequestId: 8,
      title: 'Add inventory test',
      description: 'Adds the inventory **test** suite.',
      isDraft: false,
      sourceRefName: 'refs/heads/feature/inventory',
      lastMergeSourceCommit: { commitId: SHAS.pr8 },
      url: `https://dev.azure.com/${ORG}/Web%20Shop/_apis/git/repositories/${REPO_NAME}/pullRequests/8`,
      artifactId: `vstfs:///Git/PullRequestId/${PROJECT_ID}/repo-id/8`,
    }),
    pullRequest({
      pullRequestId: 9,
      title: 'Conflicting refactor',
      mergeStatus: 'conflicts',
      isDraft: false,
      sourceRefName: 'refs/heads/feature/refactor',
      lastMergeSourceCommit: { commitId: SHAS.other },
      url: `https://dev.azure.com/${ORG}/Web%20Shop/_apis/git/repositories/${REPO_NAME}/pullRequests/9`,
      artifactId: `vstfs:///Git/PullRequestId/${PROJECT_ID}/repo-id/9`,
    }),
    pullRequest({
      pullRequestId: 10,
      title: 'Fork change',
      isDraft: false,
      sourceRefName: 'refs/heads/feature/checkout',
      forkSource: { name: 'refs/heads/feature/checkout', repository: { id: 'fork-id', name: 'store-fork', project: { id: PROJECT_ID, name: PROJECT } } },
      lastMergeSourceCommit: { commitId: SHAS.wrong },
      url: `https://dev.azure.com/${ORG}/Web%20Shop/_apis/git/repositories/${REPO_NAME}/pullRequests/10`,
      artifactId: `vstfs:///Git/PullRequestId/${PROJECT_ID}/repo-id/10`,
    }),
  ]
}

/** PR statuses; the newest status of each context is the one DSH should see. */
export function statuses() {
  return [
    {
      id: 1, state: 'succeeded', description: 'Unit tests passed', context: { name: 'unit-tests', genre: 'ci' },
      creationDate: '2026-12-02T10:00:00.000Z', updatedDate: '2026-12-02T10:01:00.000Z',
      targetUrl: 'https://ci.example.test/unit/1',
    },
    {
      id: 2, state: 'pending', description: 'Build running', context: { name: 'build', genre: 'pipelines' },
      creationDate: '2026-12-02T10:00:05.000Z', updatedDate: '2026-12-02T10:00:06.000Z',
      targetUrl: 'https://ci.example.test/build/2',
    },
    {
      id: 3, state: 'failed', description: 'Unit tests failed', context: { name: 'unit-tests', genre: 'ci' },
      creationDate: '2026-12-02T10:05:00.000Z', updatedDate: '2026-12-02T10:06:00.000Z',
      targetUrl: 'https://ci.example.test/unit/3',
    },
  ]
}

/** Branch policy evaluations for the pull request. */
export function evaluations() {
  return [
    {
      evaluationId: 'ev-build',
      status: 'approved',
      startedDate: '2026-12-02T10:00:10.000Z',
      completedDate: '2026-12-02T10:02:00.000Z',
      configuration: {
        isEnabled: true, isBlocking: true, isDeleted: false,
        type: { id: 'fa4e907d-c16b-4a4c-9dfa-4906e5d171dd', displayName: 'Build validation' },
        settings: { displayName: 'CI build' },
      },
    },
    {
      evaluationId: 'ev-review',
      status: 'approved',
      startedDate: '2026-12-02T10:00:11.000Z',
      completedDate: '2026-12-02T10:03:00.000Z',
      configuration: {
        isEnabled: true, isBlocking: true, isDeleted: false,
        type: { id: 'fa4e907d-c16b-4a4c-9dfa-4906e5d171de', displayName: 'Required reviewers' },
        settings: { displayName: 'Minimum reviewers' },
      },
    },
  ]
}

/** Pull request threads: one unresolved discussion, plus threads that must not be counted. */
export function threads() {
  return [
    {
      id: 101, status: 'active', lastUpdatedDate: '2026-12-02T11:00:00.000Z',
      comments: [{ id: 1, commentType: 'text', content: 'Please add a test.', publishedDate: '2026-12-02T11:00:00.000Z', isDeleted: false }],
    },
    {
      id: 102, status: 'fixed', lastUpdatedDate: '2026-12-02T11:10:00.000Z',
      comments: [{ id: 2, commentType: 'text', content: 'Done.', publishedDate: '2026-12-02T11:10:00.000Z', isDeleted: false }],
    },
    {
      id: 103, status: 'active', lastUpdatedDate: '2026-12-02T11:20:00.000Z',
      comments: [{ id: 3, commentType: 'system', content: 'Voted 10', publishedDate: '2026-12-02T11:20:00.000Z', isDeleted: false }],
    },
    {
      id: 104, status: 'active', isDeleted: true, lastUpdatedDate: '2026-12-02T11:30:00.000Z',
      comments: [{ id: 4, commentType: 'text', content: 'Deleted thread', publishedDate: '2026-12-02T11:30:00.000Z', isDeleted: false }],
    },
  ]
}

/** Labels returned by the pull request labels endpoint. */
export function labels() {
  return [
    { name: 'enhancement', active: true },
    { name: 'needs-review', active: true },
    { name: 'archived', active: false },
  ]
}

/** The `diffs/commits` payload for the merge base of the target branch and PR 8's head. */
export function changes() {
  return {
    commonCommit: SHAS.mergeBase,
    allChangesIncluded: true,
    changes: [
      { changeType: 'edit', item: { path: '/src/app.js', gitObjectType: 'blob' }, sourceServerItem: '/src/app.js' },
      { changeType: 'add', item: { path: '/docs/new file.md', gitObjectType: 'blob' } },
      { changeType: 'delete', item: { path: '/old.txt', gitObjectType: 'blob' } },
      { changeType: 'rename, edit', item: { path: '/src/new-name.js', gitObjectType: 'blob' }, sourceServerItem: '/src/old-name.js' },
      { changeType: 'edit', item: { path: '/assets/logo.png', gitObjectType: 'blob' } },
      { changeType: 'add', item: { path: '/docs', gitObjectType: 'tree', isFolder: true } },
    ],
  }
}

/** File text keyed by `<commit>:<path>`; `null` marks a binary file. */
export function files() {
  return {
    [`${SHAS.mergeBase}:src/app.js`]: 'line one\nline two\nline three\n',
    [`${SHAS.pr8}:src/app.js`]: 'line one\nline TWO\nline three\nline four\n',
    [`${SHAS.pr8}:docs/new file.md`]: '# New file\n',
    [`${SHAS.mergeBase}:old.txt`]: 'goodbye\n',
    [`${SHAS.mergeBase}:src/old-name.js`]: 'export const value = 1\n',
    [`${SHAS.pr8}:src/new-name.js`]: 'export const value = 2\n',
    [`${SHAS.pr8}:README.md`]: '# Store\n\nCheckout demo.\n',
    [`${SHAS.pr7}:README.md`]: '# Store\n\nCheckout demo.\n',
    [`${SHAS.mergeBase}:assets/logo.png`]: null,
    [`${SHAS.pr8}:assets/logo.png`]: null,
  }
}

export const connectionData = {
  authenticatedUser: {
    id: ME_ID,
    providerDisplayName: 'Me Reviewer',
    properties: { Account: { $type: 'System.String', $value: 'me@acme.test' } },
  },
}
