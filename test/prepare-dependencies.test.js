import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  encodeWindowsOpenCommand,
  normalizePosixLauncher,
  patchDshManifest,
  patchWindowsPathOpener,
} from '../scripts/prepare-dependencies.mjs'

const ORIGINAL = `async function openWindowsPath(path, signal, run) {
\tawait run("powershell.exe", [
\t\t"-NoProfile",
\t\t"-Command",
\t\t\`Invoke-Item -LiteralPath \${powershellLiteral(path)}\`
\t], signal);
}`

test('Windows path opener uses a UTF-16LE encoded PowerShell command', () => {
  const encoded = encodeWindowsOpenCommand("C:\\项目\\Steven's file.txt")
  assert.equal(
    Buffer.from(encoded, 'base64').toString('utf16le'),
    "Invoke-Item -LiteralPath 'C:\\项目\\Steven''s file.txt'",
  )
})

test('dependency patch replaces exactly the pinned Windows path opener', () => {
  const patched = patchWindowsPathOpener(`before\n${ORIGINAL}\nafter`)
  assert.match(patched, /Buffer\.from\(command, "utf16le"\)/)
  assert.match(patched, /"-EncodedCommand"/)
  assert.doesNotMatch(patched, /"-Command",/)
  assert.equal(patchWindowsPathOpener(patched), patched)
})

test('dependency patch fails loudly when upstream implementation drifts', () => {
  assert.throws(
    () => patchWindowsPathOpener('async function openWindowsPath() {}'),
    /Expected exactly one/,
  )
})

test('bundled POSIX launchers are shipped with LF endings and no DSH_ variables', () => {
  for (const name of ['pnpm', 'npm']) {
    const source = readFileSync(new URL(`../assets/bin/${name}`, import.meta.url), 'utf8')
    assert.equal(source.includes('\r'), false)
    assert.match(source, /HARNESS_DESKTOP_NODE_EXECUTABLE/)
    assert.doesNotMatch(source, /DSH_DESKTOP_/)
  }
})

test('POSIX launcher normalization removes CRLF endings', () => {
  assert.equal(normalizePosixLauncher('#!/bin/sh\r\nexec node\r\n'), '#!/bin/sh\nexec node\n')
})

test('DSH dependency fallback includes the bundled plugin market', () => {
  const source = JSON.stringify({
    name: '@deepseek-ai/dsh',
    dependencies: {
      commander: '^15.0.0',
    },
  }, null, 2)
  const patched = patchDshManifest(source)
  assert.deepEqual(JSON.parse(patched).dependencies, {
    commander: '^15.0.0',
    dshmarket: '1.73.11',
  })
  assert.equal(patchDshManifest(patched), patched)
})
