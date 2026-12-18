/**
 * Unified patch construction for Azure Repos.
 *
 * Azure DevOps exposes no unified diff endpoint for a pull request, so the provider lists
 * the changed files with `diffs/commits`, reads both versions of each text file with
 * `items`, and builds a Git-style patch locally. Line diffs use Myers' algorithm with a
 * bounded amount of work; a pathologically large change falls back to replacing the whole
 * file in the hunk, which is still a valid unified diff.
 */

/** Lines of context around each change. */
const CONTEXT = 3

/** Most Myers loop iterations before falling back to a whole-file replacement. */
const DIFF_BUDGET = 2_000_000

/**
 * Split text into lines, keeping each line's terminator. The last line has no terminator
 * when the text does not end with a newline, which lets a newline-only change appear as a
 * deletion and an insertion.
 * @param {unknown} text
 * @returns {string[]}
 */
export function splitLines(text) {
  if (typeof text !== 'string' || text.length === 0) return []
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? []
}

/** Backtrack through Myers' trace, returning operations oldest first. */
function backtrack(trace, a, b) {
  let x = a.length
  let y = b.length
  const ops = []
  for (let d = trace.length - 1; d > 0; d -= 1) {
    const v = trace[d]
    const k = x - y
    const down = k === -d || (k !== d && (v.get(k - 1) ?? -Infinity) < (v.get(k + 1) ?? -Infinity))
    const prevK = down ? k + 1 : k - 1
    const prevX = v.get(prevK) ?? 0
    const prevY = prevX - prevK
    while (x > prevX && y > prevY) {
      ops.push({ type: 'equal', line: a[x - 1] })
      x -= 1
      y -= 1
    }
    if (x === prevX) {
      ops.push({ type: 'insert', line: b[y - 1] })
      y -= 1
    } else {
      ops.push({ type: 'delete', line: a[x - 1] })
      x -= 1
    }
  }
  while (x > 0 && y > 0) {
    ops.push({ type: 'equal', line: a[x - 1] })
    x -= 1
    y -= 1
  }
  while (x > 0) {
    ops.push({ type: 'delete', line: a[x - 1] })
    x -= 1
  }
  while (y > 0) {
    ops.push({ type: 'insert', line: b[y - 1] })
    y -= 1
  }
  return ops.reverse()
}

/** Myers' shortest edit script, or null when the work budget is exhausted. */
function myersCore(a, b) {
  const n = a.length
  const m = b.length
  const max = n + m
  const v = new Map([[1, 0]])
  const trace = []
  let work = 0
  for (let d = 0; d <= max; d += 1) {
    trace.push(new Map(v))
    for (let k = -d; k <= d; k += 2) {
      work += 1
      if (work > DIFF_BUDGET) return null
      const down = k === -d || (k !== d && (v.get(k - 1) ?? -Infinity) < (v.get(k + 1) ?? -Infinity))
      let x = down ? (v.get(k + 1) ?? 0) : ((v.get(k - 1) ?? 0) + 1)
      let y = x - k
      while (x < n && y < m && a[x] === b[y]) {
        x += 1
        y += 1
      }
      v.set(k, x)
      if (x >= n && y >= m) return backtrack(trace, a, b)
    }
  }
  return null
}

/**
 * Compute line operations between two line arrays. Common prefix and suffix lines are
 * emitted directly; a bounded Myers diff handles the middle.
 * @param {readonly string[]} a
 * @param {readonly string[]} b
 * @returns {Array<{ type: 'equal' | 'delete' | 'insert', line: string }>}
 */
export function diffOps(a, b) {
  const n = a.length
  const m = b.length
  let prefix = 0
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix += 1
  let suffix = 0
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix += 1
  const aMid = a.slice(prefix, n - suffix)
  const bMid = b.slice(prefix, m - suffix)
  const ops = []
  for (let i = 0; i < prefix; i += 1) ops.push({ type: 'equal', line: a[i] })
  if (aMid.length === 0) {
    for (const line of bMid) ops.push({ type: 'insert', line })
  } else if (bMid.length === 0) {
    for (const line of aMid) ops.push({ type: 'delete', line })
  } else {
    const middle = myersCore(aMid, bMid)
    if (middle === null) {
      for (const line of aMid) ops.push({ type: 'delete', line })
      for (const line of bMid) ops.push({ type: 'insert', line })
    } else {
      ops.push(...middle)
    }
  }
  for (let i = n - suffix; i < n; i += 1) ops.push({ type: 'equal', line: a[i] })
  return ops
}

/**
 * Turn line operations into unified-diff hunks with three lines of context.
 * @param {ReadonlyArray<{ type: string, line: string }>} ops
 * @returns {string[]} hunks, each ending with a newline.
 */
export function buildHunks(ops) {
  const marked = new Array(ops.length).fill(false)
  let changed = false
  for (let i = 0; i < ops.length; i += 1) {
    if (ops[i].type === 'equal') continue
    changed = true
    for (let j = Math.max(0, i - CONTEXT); j <= Math.min(ops.length - 1, i + CONTEXT); j += 1) marked[j] = true
  }
  if (!changed) return []
  const oldAt = new Array(ops.length + 1).fill(0)
  const newAt = new Array(ops.length + 1).fill(0)
  for (let i = 0; i < ops.length; i += 1) {
    oldAt[i + 1] = oldAt[i] + (ops[i].type === 'insert' ? 0 : 1)
    newAt[i + 1] = newAt[i] + (ops[i].type === 'delete' ? 0 : 1)
  }
  const hunks = []
  let i = 0
  while (i < ops.length) {
    if (!marked[i]) {
      i += 1
      continue
    }
    let j = i
    while (j < ops.length && marked[j]) j += 1
    const oldBefore = oldAt[i]
    const newBefore = newAt[i]
    const oldCount = oldAt[j] - oldAt[i]
    const newCount = newAt[j] - newAt[i]
    const oldStart = oldCount === 0 ? oldBefore : oldBefore + 1
    const newStart = newCount === 0 ? newBefore : newBefore + 1
    let out = `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@\n`
    for (let k = i; k < j; k += 1) {
      const op = ops[k]
      const prefix = op.type === 'equal' ? ' ' : op.type === 'delete' ? '-' : '+'
      const hasNewline = op.line.endsWith('\n')
      out += `${prefix}${hasNewline ? op.line.slice(0, -1) : op.line}\n`
      if (!hasNewline) out += '\\ No newline at end of file\n'
    }
    hunks.push(out)
    i = j
  }
  return hunks
}

/**
 * A text patch with `---`/`+++` headers and unified hunks, or an empty string when the
 * texts are equal.
 * @param {string} oldName - old side's name, such as `a/<path>` or `/dev/null`.
 * @param {string} newName - new side's name.
 * @param {string} before - old text.
 * @param {string} after - new text.
 * @returns {string}
 */
export function textPatch(oldName, newName, before, after) {
  const ops = diffOps(splitLines(before), splitLines(after))
  const hunks = buildHunks(ops)
  if (hunks.length === 0) return ''
  return `--- ${oldName}\n+++ ${newName}\n${hunks.join('')}`
}

/**
 * One file's section of a Git patch.
 * @param {{ path: string, oldPath: string, kind: 'add' | 'delete' | 'edit' | 'rename' }} file
 * @param {{ text: string } | { binary: true } | null} before - old side, or null for an added file.
 * @param {{ text: string } | { binary: true } | null} after - new side, or null for a deleted file.
 * @returns {string}
 */
export function filePatch(file, before, after) {
  const header = [`diff --git a/${file.oldPath} b/${file.path}`]
  if (file.kind === 'add') header.push('new file mode 100644')
  else if (file.kind === 'delete') header.push('deleted file mode 100644')
  else if (file.kind === 'rename') header.push(`rename from ${file.oldPath}`, `rename to ${file.path}`)
  const oldName = file.kind === 'add' ? '/dev/null' : `a/${file.oldPath}`
  const newName = file.kind === 'delete' ? '/dev/null' : `b/${file.path}`
  const binary = before?.binary === true || after?.binary === true
  if (binary) return `${header.join('\n')}\nBinary files ${oldName} and ${newName} differ\n`
  const beforeText = typeof before?.text === 'string' ? before.text : ''
  const afterText = typeof after?.text === 'string' ? after.text : ''
  const patch = textPatch(oldName, newName, beforeText, afterText)
  return patch.length === 0 ? `${header.join('\n')}\n` : `${header.join('\n')}\n${patch}`
}
