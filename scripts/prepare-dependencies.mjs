import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const apiProxyPath = path.join(
  root,
  'node_modules',
  '@deepseek-ai',
  'dsh-host-apiproxy',
  'lib',
  'index.js',
)
const dshManifestPath = path.join(root, 'node_modules', '@deepseek-ai', 'dsh', 'package.json')
const windowsNodePath = path.join(root, 'assets', 'dsh-node.exe')
const nodeLicensePath = path.join(root, 'third-party-licenses', 'nodejs-LICENSE')
const DSH_MARKET_VERSION = '1.73.11'

const ORIGINAL_WINDOWS_OPENER = `async function openWindowsPath(path, signal, run) {
\tawait run("powershell.exe", [
\t\t"-NoProfile",
\t\t"-Command",
\t\t\`Invoke-Item -LiteralPath \${powershellLiteral(path)}\`
\t], signal);
}`

const PATCHED_WINDOWS_OPENER = `async function openWindowsPath(path, signal, run) {
\tconst command = \`Invoke-Item -LiteralPath \${powershellLiteral(path)}\`;
\tconst encodedCommand = Buffer.from(command, "utf16le").toString("base64");
\tawait run("powershell.exe", [
\t\t"-NoLogo",
\t\t"-NoProfile",
\t\t"-NonInteractive",
\t\t"-EncodedCommand",
\t\tencodedCommand
\t], signal);
}`

export function encodeWindowsOpenCommand(targetPath) {
  const literal = `'${targetPath.replaceAll("'", "''")}'`
  const command = `Invoke-Item -LiteralPath ${literal}`
  return Buffer.from(command, 'utf16le').toString('base64')
}

export function patchWindowsPathOpener(source) {
  if (source.includes(PATCHED_WINDOWS_OPENER)) return source
  const matches = source.split(ORIGINAL_WINDOWS_OPENER).length - 1
  if (matches !== 1) {
    throw new Error(`Expected exactly one DeepSeek Harness Windows path opener, found ${matches}`)
  }
  return source.replace(ORIGINAL_WINDOWS_OPENER, PATCHED_WINDOWS_OPENER)
}

export function prepareApiProxy(target = apiProxyPath) {
  const source = readFileSync(target, 'utf8')
  const patched = patchWindowsPathOpener(source)
  if (patched !== source) writeFileSync(target, patched)
}

export function patchDshManifest(source) {
  const manifest = JSON.parse(source)
  if (manifest.name !== '@deepseek-ai/dsh' || typeof manifest.dependencies !== 'object') {
    throw new Error('Expected the @deepseek-ai/dsh package manifest')
  }
  if (manifest.dependencies.dshmarket === DSH_MARKET_VERSION) return source
  manifest.dependencies.dshmarket = DSH_MARKET_VERSION
  return `${JSON.stringify(manifest, null, 2)}\n`
}

export function prepareDshManifest(target = dshManifestPath) {
  const source = readFileSync(target, 'utf8')
  const patched = patchDshManifest(source)
  if (patched !== source) writeFileSync(target, patched)
}

export function findNodeLicense(executablePath = process.execPath) {
  const executableDirectory = path.dirname(executablePath)
  const candidates = [
    path.join(executableDirectory, 'LICENSE'),
    path.join(executableDirectory, 'LICENSE.md'),
    path.join(executableDirectory, '..', 'LICENSE'),
  ]
  return candidates.find(existsSync)
}

const APP_BOOT_ROOT_INCLUDE_OLD = `\t\tconst entry = bootstrapIncludes.get(ctx);
\t\tif (entry === void 0) throw new Error(\`\${binName}: profile reload requires the root Include entry\`);`

const APP_BOOT_ROOT_INCLUDE_NEW = `\t\tlet entry = bootstrapIncludes.get(ctx);
\t\tif (entry === void 0) {
\t\t\tfor (const row of ctx.loader?.entries?.() ?? []) {
\t\t\t\tif (row.options?.id === "include" && row.options?.name === "cordis:include") {
\t\t\t\t\tentry = row;
\t\t\t\t\tbreak;
\t\t\t\t}
\t\t\t}
\t\t}
\t\tif (entry === void 0) throw new Error(\`\${binName}: profile reload requires the root Include entry\`);`

export function appBootPaths(base = root) {
  return [
    path.join(base, 'node_modules', '@deepseek-ai', 'dsh-app-boot', 'lib', 'index.js'),
    path.join(
      base,
      'node_modules',
      '@deepseek-ai',
      'dsh',
      'node_modules',
      '@deepseek-ai',
      'dsh-app-boot',
      'lib',
      'index.js',
    ),
  ]
}

/**
 * dsh 0.2.1 在 CLI 启动的上下文里取不到 profile 根 Include 条目，
 * 导致保存需要重载的配置时报 "profile reload requires the root Include entry"。
 * 这里补一个按 id 查找的回退。
 */
export function prepareAppBootRootInclude(target) {
  const source = readFileSync(target, 'utf8')
  if (!source.includes(APP_BOOT_ROOT_INCLUDE_OLD)) return
  writeFileSync(target, source.replace(APP_BOOT_ROOT_INCLUDE_OLD, APP_BOOT_ROOT_INCLUDE_NEW))
}

export function prepareWindowsNode({
  platform = process.platform,
  executablePath = process.execPath,
  outputPath = windowsNodePath,
  licenseOutputPath = nodeLicensePath,
} = {}) {
  if (platform !== 'win32') return
  const licensePath = findNodeLicense(executablePath)
  if (!licensePath) {
    throw new Error(`Could not find the Node.js license next to ${executablePath}`)
  }

  mkdirSync(path.dirname(outputPath), { recursive: true })
  mkdirSync(path.dirname(licenseOutputPath), { recursive: true })
  copyFileSync(executablePath, outputPath)
  copyFileSync(licensePath, licenseOutputPath)
}

const bundledToolScriptNames = ['pnpm', 'npm']

export function normalizePosixLauncher(source) {
  return source.replaceAll('\r\n', '\n')
}

export function prepareBundledToolScripts({ base = root } = {}) {
  for (const name of bundledToolScriptNames) {
    const target = path.join(base, 'assets', 'bin', name)
    if (!existsSync(target)) continue
    const source = readFileSync(target, 'utf8')
    const normalized = normalizePosixLauncher(source)
    if (normalized !== source) writeFileSync(target, normalized)
    chmodSync(target, 0o755)
  }
}

function isMainModule() {
  return process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
}

if (isMainModule()) {
  if (existsSync(apiProxyPath)) prepareApiProxy()
  for (const appBootPath of appBootPaths()) {
    if (existsSync(appBootPath)) prepareAppBootRootInclude(appBootPath)
  }
  prepareDshManifest()
  prepareBundledToolScripts()
  prepareWindowsNode()
}
