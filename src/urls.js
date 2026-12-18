/**
 * Azure Repos addresses and repository identity.
 *
 * Azure DevOps addresses repositories by three layers: organization, project, and
 * repository. DSH's `ForgeRepository` has two (`owner`, `name`), so this provider uses
 * `owner = "<organization>/<project>"` and `name = "<repository>"` with the canonical host
 * `dev.azure.com`. That convention matches the existing community Azure provider, so
 * change request keys stay interoperable.
 *
 * Legacy `<organization>.visualstudio.com` addresses and SSH remotes are accepted as input
 * and normalized to the same canonical repository identity. They are not returned as hosts.
 */

/** Canonical host every Azure Repos repository is normalized to. */
export const CANONICAL_HOST = 'dev.azure.com'

/** Characters permitted in an organization, project, or repository name. */
const SEGMENT = /^[^/\\?#\0]+$/

/** A host name with an optional port. */
const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d+)?$/i

/** A full SHA-1 (or future SHA-256) object name. */
const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i

/** SSH remotes Azure DevOps serves; both are normalized to {@link CANONICAL_HOST}. */
const AZURE_SSH = /^(?:ssh:\/\/)?(?:[^@/\s]+@)?(ssh\.dev\.azure\.com|vs-ssh\.visualstudio\.com)(?::\d+)?[:/]v3\/([^/\s]+)\/([^/\s]+)\/([^/\s]+?)\/?$/i

/**
 * Check one organization, project, or repository name segment.
 * @param {unknown} value - candidate segment.
 * @returns {boolean}
 */
export function isSegment(value) {
  return typeof value === 'string' && value.length > 0 && SEGMENT.test(value) && value !== '.' && value !== '..'
}

/**
 * Check a host name with an optional port.
 * @param {unknown} value - candidate host.
 * @returns {boolean}
 */
export function isHost(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 255 && HOST.test(value)
}

/**
 * Whether a value is a full commit object name.
 * @param {unknown} value - candidate commit.
 * @returns {boolean}
 */
export function isCommit(value) {
  return typeof value === 'string' && COMMIT.test(value)
}

/**
 * Whether a host is a legacy Azure DevOps host that is accepted as input only.
 * @param {unknown} host
 * @returns {boolean}
 */
export function isLegacyAzureHost(host) {
  return typeof host === 'string'
    && (host.toLowerCase() === 'vs-ssh.visualstudio.com' || host.toLowerCase().endsWith('.visualstudio.com'))
}

/** Decode one URL path segment, or undefined when it is not a permitted segment. */
function decodeSegment(raw) {
  let value
  try {
    value = decodeURIComponent(raw)
  } catch {
    return undefined
  }
  return isSegment(value) ? value : undefined
}

/** Decode a repository name, stripping one trailing `.git` when `stripGit` is set. */
function decodeRepository(raw, stripGit) {
  let value
  try {
    value = decodeURIComponent(raw)
  } catch {
    return undefined
  }
  if (stripGit) value = value.replace(/\.git$/i, '')
  return isSegment(value) ? value : undefined
}

/**
 * Split an Azure DevOps web path into the three address layers and the path after `_git/<repo>`.
 *
 * Accepts:
 * - `dev.azure.com/<org>/<project>/_git/<repo>[/rest]`
 * - `dev.azure.com/<org>/_git/<repo>[/rest]` (the project is the repository name)
 * - `<org>.visualstudio.com[/DefaultCollection]/<project>/_git/<repo>[/rest]`
 * - any configured host with the same `/<org>/<project>/_git/<repo>` shape
 *
 * @param {URL} url
 * @param {boolean} stripGit - strip a trailing `.git` from the repository name.
 * @returns {{ host: string, organization: string, project: string, name: string, rest: string[] } | undefined}
 */
function parseWebPath(url, stripGit) {
  const hostname = url.hostname.toLowerCase()
  const host = url.host.toLowerCase()
  let segments = url.pathname.split('/').filter(segment => segment !== '')
  let organization
  let canonicalHost = host

  if (hostname === CANONICAL_HOST || hostname === 'ssh.dev.azure.com') {
    if (segments.length < 3) return undefined
    organization = decodeSegment(segments[0])
    segments = segments.slice(1)
    canonicalHost = hostname === 'ssh.dev.azure.com' ? CANONICAL_HOST : host
  } else if (hostname.endsWith('.visualstudio.com') && hostname !== 'vs-ssh.visualstudio.com') {
    organization = decodeSegment(hostname.slice(0, -'.visualstudio.com'.length))
    if (segments[0]?.toLowerCase() === 'defaultcollection') segments = segments.slice(1)
    canonicalHost = CANONICAL_HOST
  } else {
    if (segments.length < 4) return undefined
    organization = decodeSegment(segments[0])
    segments = segments.slice(1)
  }
  if (organization === undefined) return undefined

  const git = segments.findIndex(segment => segment.toLowerCase() === '_git')
  if (git < 0 || git > 1) return undefined
  const projectRaw = git === 1 ? segments[0] : segments[git + 1]
  const repositoryRaw = segments[git + 1]
  if (projectRaw === undefined || repositoryRaw === undefined) return undefined
  const repository = decodeRepository(repositoryRaw, stripGit)
  if (repository === undefined) return undefined
  const project = git === 1 ? decodeSegment(projectRaw) : repository
  if (project === undefined) return undefined
  const rest = segments.slice(git + 2).map((segment) => {
    try {
      return decodeURIComponent(segment)
    } catch {
      return segment
    }
  })
  return { host: canonicalHost, organization, project, name: repository, rest }
}

/**
 * Read a Git remote URL as an Azure Repos repository.
 *
 * Accepts HTTPS/HTTP remotes on `dev.azure.com`, legacy `<org>.visualstudio.com` remotes
 * (including the `DefaultCollection` prefix), and Azure SSH remotes on
 * `ssh.dev.azure.com` or `vs-ssh.visualstudio.com`. Legacy and SSH addresses normalize to
 * host `dev.azure.com`.
 *
 * @param {string} url - remote URL as Git reports it.
 * @returns {{ host: string, organization: string, project: string, name: string } | undefined}
 */
export function parseRemoteUrl(url) {
  if (typeof url !== 'string') return undefined
  const trimmed = url.trim()
  const ssh = AZURE_SSH.exec(trimmed)
  if (ssh !== null) {
    const [organization, project, rawName] = [decodeSegment(ssh[2]), decodeSegment(ssh[3]), decodeRepository(ssh[4], true)]
    if (organization === undefined || project === undefined || rawName === undefined) return undefined
    return { host: CANONICAL_HOST, organization, project, name: rawName }
  }
  let parsed
  try {
    parsed = new URL(trimmed)
  } catch {
    return undefined
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined
  const found = parseWebPath(parsed, true)
  if (found === undefined || found.rest.length > 0) return undefined
  return { host: found.host, organization: found.organization, project: found.project, name: found.name }
}

/**
 * Parse an Azure DevOps pull request web URL.
 *
 * Accepts `https://dev.azure.com/<org>/<project>/_git/<repo>/pullrequest/<n>` and the
 * equivalent legacy `<org>.visualstudio.com` address, with optional query string and
 * fragment. The returned host is canonical.
 *
 * @param {string} url
 * @returns {{ host: string, organization: string, project: string, name: string, number: number } | undefined}
 */
export function parseChangeRequestUrl(url) {
  if (typeof url !== 'string') return undefined
  let parsed
  try {
    parsed = new URL(url.trim())
  } catch {
    return undefined
  }
  if (parsed.protocol !== 'https:') return undefined
  const found = parseWebPath(parsed, false)
  if (found === undefined || found.rest.length !== 2) return undefined
  if (found.rest[0].toLowerCase() !== 'pullrequest') return undefined
  if (!/^[1-9]\d{0,14}$/.test(found.rest[1])) return undefined
  const number = Number(found.rest[1])
  if (!Number.isSafeInteger(number) || number <= 0) return undefined
  return { host: found.host, organization: found.organization, project: found.project, name: found.name, number }
}

/**
 * Turn a parsed location into the DSH repository identity.
 * @param {{ host: string, organization: string, project: string, name: string }} location
 * @returns {{ forge: 'azure', host: string, owner: string, name: string }}
 */
export function repositoryOf(location) {
  return { forge: 'azure', host: location.host, owner: `${location.organization}/${location.project}`, name: location.name }
}

/**
 * Validate a repository before its parts are inlined into URLs and API paths.
 *
 * @param {{ host?: string, owner?: string, name?: string }} repository
 * @returns {{ forge: string, host: string, organization: string, project: string, name: string }}
 * @throws when the host, owner, or name is invalid.
 */
export function checkedRepositoryParts(repository) {
  if (repository === null || typeof repository !== 'object') throw new Error('forge-azure: invalid repository')
  const { host, owner, name } = repository
  if (!isHost(host)) throw new Error(`forge-azure: invalid repository host ${JSON.stringify(host)}`)
  if (!isSegment(name)) throw new Error(`forge-azure: invalid repository name ${JSON.stringify(name)}`)
  if (typeof owner !== 'string') throw new Error('forge-azure: invalid repository owner')
  const slash = owner.indexOf('/')
  if (slash <= 0 || slash === owner.length - 1 || owner.includes('/', slash + 1)) {
    throw new Error(`forge-azure: repository owner must be "<organization>/<project>", got ${JSON.stringify(owner)}`)
  }
  const organization = owner.slice(0, slash)
  const project = owner.slice(slash + 1)
  if (!isSegment(organization) || !isSegment(project)) {
    throw new Error(`forge-azure: invalid repository owner ${JSON.stringify(owner)}`)
  }
  return { forge: 'azure', host: host.toLowerCase(), organization, project, name }
}

/**
 * Validate a change request before its parts are inlined into requests.
 * @param {{ repository: { host?: string, owner?: string, name?: string }, number?: number }} ref
 * @returns {{ forge: string, host: string, organization: string, project: string, name: string }}
 * @throws when the repository is invalid or the number is not a positive integer.
 */
export function checkedRepository(ref) {
  if (ref === null || typeof ref !== 'object') throw new Error('forge-azure: invalid change request reference')
  const location = checkedRepositoryParts(ref.repository)
  if (!Number.isSafeInteger(ref.number) || ref.number <= 0) {
    throw new Error(`forge-azure: invalid pull request number ${JSON.stringify(ref.number)}`)
  }
  return location
}

/**
 * Encode one owner, project, repository, or branch segment for a URL path.
 * @param {string} value
 * @returns {string}
 */
export function encodeSegment(value) {
  return encodeURIComponent(String(value))
}

/**
 * Validate and encode a repository-relative file path, keeping `/` separators.
 * @param {string} path
 * @returns {string}
 * @throws when the path is empty, contains a NUL byte, or has an empty, `.`, or `..` segment.
 */
export function encodePath(path) {
  if (typeof path !== 'string' || path.length === 0 || path.includes('\0')) {
    throw new Error('forge-azure: invalid repository path')
  }
  const segments = path.split('/')
  if (segments.some(segment => segment === '' || segment === '.' || segment === '..')) {
    throw new Error(`forge-azure: invalid repository path ${JSON.stringify(path)}`)
  }
  return segments.map(segment => encodeURIComponent(segment)).join('/')
}

/** Strip leading slashes from a repository-relative path. */
export function relativePath(path) {
  return String(path).replace(/^\/+/, '')
}

/** Strip `refs/heads/` from a branch ref name. */
export function branchName(ref) {
  if (typeof ref !== 'string' || ref.length === 0) return undefined
  return ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : ref
}

/** Build `refs/heads/<branch>` for a branch name. */
export function branchRef(branch) {
  const value = String(branch)
  return value.startsWith('refs/heads/') ? value : `refs/heads/${value}`
}

/** Web page of a repository. */
export function repositoryWebUrl(location) {
  return `https://${location.host}/${encodeSegment(location.organization)}/${encodeSegment(location.project)}/_git/${encodeSegment(location.name)}`
}

/** Canonical web page of a pull request. */
export function pullRequestWebUrl(location, number) {
  return `${repositoryWebUrl(location)}/pullrequest/${number}`
}

/** Web page of a file at a commit. */
export function fileWebUrl(location, commit, path) {
  return `${repositoryWebUrl(location)}?path=${encodeURIComponent(`/${relativePath(path)}`)}&version=GC${encodeSegment(commit)}&_a=contents`
}

/** API path of one organization's `_apis` root, relative to the API origin. */
export function organizationApiPath(organization) {
  return `/${encodeSegment(organization)}/_apis`
}

/** API path of one project's `_apis` root, relative to the API origin. */
export function projectApiPath(location) {
  return `/${encodeSegment(location.organization)}/${encodeSegment(location.project)}/_apis`
}

/** API path of one repository's Git resources, relative to the API origin. */
export function repositoryApiPath(location) {
  return `${projectApiPath(location)}/git/repositories/${encodeSegment(location.name)}`
}

/** API path of one pull request, relative to the API origin. */
export function pullRequestApiPath(location, number) {
  return `${repositoryApiPath(location)}/pullrequests/${number}`
}
