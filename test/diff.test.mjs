/** Local unified diff construction and Git-compatibility checks. */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { diffOps, filePatch, splitLines, textPatch } from '../src/diff.js'

let gitAvailable = true
try {
  execFileSync('git', ['--version'], { stdio: 'ignore' })
} catch {
  gitAvailable = false
}

/** Length of the longest common subsequence of two line arrays. */
function lcsLength(a, b) {
  const table = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0))
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      table[i][j] = a[i - 1] === b[j - 1]
        ? table[i - 1][j - 1] + 1
        : Math.max(table[i - 1][j], table[i][j - 1])
    }
  }
  return table[a.length][b.length]
}

describe('line diff', () => {
  it('splits lines while preserving terminators and a missing final newline', () => {
    assert.deepEqual(splitLines('a\nb\n'), ['a\n', 'b\n'])
    assert.deepEqual(splitLines('a\nb'), ['a\n', 'b'])
    assert.deepEqual(splitLines(''), [])
    assert.deepEqual(splitLines('\n'), ['\n'])
  })

  it('reconstructs both sides and keeps the same number of equal lines as the LCS', () => {
    let seed = 7
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed / 2147483648
    }
    const alphabet = ['a\n', 'b\n', 'c\n', 'd\n', 'e\n']
    for (let round = 0; round < 80; round += 1) {
      const a = Array.from({ length: Math.floor(random() * 9) }, () => alphabet[Math.floor(random() * alphabet.length)])
      const b = Array.from({ length: Math.floor(random() * 9) }, () => alphabet[Math.floor(random() * alphabet.length)])
      const ops = diffOps(a, b)
      assert.deepEqual(ops.filter(op => op.type !== 'insert').map(op => op.line), a)
      assert.deepEqual(ops.filter(op => op.type !== 'delete').map(op => op.line), b)
      assert.equal(ops.filter(op => op.type === 'equal').length, lcsLength(a, b), JSON.stringify({ a, b }))
    }
  })

  it('builds a three-line-context hunk for a simple edit', () => {
    assert.equal(
      textPatch('a/x.txt', 'b/x.txt', 'a\nb\nc\n', 'a\nB\nc\nd\n'),
      '--- a/x.txt\n+++ b/x.txt\n@@ -1,3 +1,4 @@\n a\n-b\n+B\n c\n+d\n',
    )
  })

  it('shows a newline-only change as a deletion and an insertion', () => {
    assert.equal(textPatch('a/x', 'b/x', 'a', 'a\n'), '--- a/x\n+++ b/x\n@@ -1,1 +1,1 @@\n-a\n\\ No newline at end of file\n+a\n')
  })

  it('returns an empty patch for equal text', () => {
    assert.equal(textPatch('a/x', 'b/x', 'same\n', 'same\n'), '')
  })
})

describe('file patches', () => {
  it('marks added, deleted, and renamed files', () => {
    const added = filePatch({ path: 'new.txt', oldPath: 'new.txt', kind: 'add' }, null, { text: 'hello\n' })
    assert.match(added, /^diff --git a\/new\.txt b\/new\.txt\nnew file mode 100644\n--- \/dev\/null\n\+\+\+ b\/new\.txt\n@@ -0,0 \+1,1 @@\n\+hello\n$/)
    const deleted = filePatch({ path: 'old.txt', oldPath: 'old.txt', kind: 'delete' }, { text: 'bye\n' }, null)
    assert.match(deleted, /^diff --git a\/old\.txt b\/old\.txt\ndeleted file mode 100644\n--- a\/old\.txt\n\+\+\+ \/dev\/null\n@@ -1,1 \+0,0 @@\n-bye\n$/)
    const renamed = filePatch(
      { path: 'src/new.js', oldPath: 'src/old.js', kind: 'rename' },
      { text: 'value = 1\n' },
      { text: 'value = 2\n' },
    )
    assert.match(renamed, /^diff --git a\/src\/old\.js b\/src\/new\.js\nrename from src\/old\.js\nrename to src\/new\.js\n--- a\/src\/old\.js\n\+\+\+ b\/src\/new\.js\n/)
  })

  it('marks binary files without hunks', () => {
    assert.equal(
      filePatch({ path: 'logo.png', oldPath: 'logo.png', kind: 'edit' }, { binary: true }, { binary: true }),
      'diff --git a/logo.png b/logo.png\nBinary files a/logo.png and b/logo.png differ\n',
    )
  })

  it('produces a patch git apply accepts', { skip: gitAvailable ? false : 'git is not installed' }, () => {
    const directory = mkdtempSync(join(tmpdir(), 'dsh-forge-azure-diff-'))
    try {
      execFileSync('git', ['init', '-q', '.'], { cwd: directory })
      execFileSync('git', ['config', 'user.email', 'test@example.test'], { cwd: directory })
      execFileSync('git', ['config', 'user.name', 'Test'], { cwd: directory })
      mkdirSync(join(directory, 'src'), { recursive: true })
      mkdirSync(join(directory, 'docs'), { recursive: true })
      writeFileSync(join(directory, 'src/app.js'), 'line one\nline two\nline three\n')
      writeFileSync(join(directory, 'old.txt'), 'goodbye\n')
      writeFileSync(join(directory, 'src/old-name.js'), 'export const value = 1\n')
      const patch = [
        filePatch(
          { path: 'src/app.js', oldPath: 'src/app.js', kind: 'edit' },
          { text: 'line one\nline two\nline three\n' },
          { text: 'line one\nline TWO\nline three\nline four\n' },
        ),
        filePatch({ path: 'docs/new file.md', oldPath: 'docs/new file.md', kind: 'add' }, null, { text: '# New file\n' }),
        filePatch({ path: 'old.txt', oldPath: 'old.txt', kind: 'delete' }, { text: 'goodbye\n' }, null),
        filePatch(
          { path: 'src/new-name.js', oldPath: 'src/old-name.js', kind: 'rename' },
          { text: 'export const value = 1\n' },
          { text: 'export const value = 2\n' },
        ),
      ].join('')
      writeFileSync(join(directory, 'change.patch'), patch)
      execFileSync('git', ['apply', '--check', 'change.patch'], { cwd: directory })
      execFileSync('git', ['apply', 'change.patch'], { cwd: directory })
      assert.equal(readFileSync(join(directory, 'src/app.js'), 'utf8'), 'line one\nline TWO\nline three\nline four\n')
      assert.equal(readFileSync(join(directory, 'docs/new file.md'), 'utf8'), '# New file\n')
      assert.equal(readFileSync(join(directory, 'src/new-name.js'), 'utf8'), 'export const value = 2\n')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
