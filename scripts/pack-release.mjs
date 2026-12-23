#!/usr/bin/env node
/**
 * Build a tarball that DeepSeek Harness can install directly from its Plugins page.
 *
 * The archive is produced by pnpm pack (the same format the DSH docs recommend),
 * after checking that package.json#files covers the manifest's runtime entries.
 * The versioned filename and its .sha256 companion are written to dist/ by default.
 */

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const USAGE = `Usage: node scripts/pack-release.mjs [--out-dir <directory>]

Build a DeepSeek Harness-installable plugin tarball and its SHA-256 checksum.

Options:
  --out-dir <directory>  Write the .tgz and .tgz.sha256 files here
                         (default: <repo>/dist).
  -h, --help             Show this help.

Requires Node.js and pnpm on PATH. Set PNPM_BIN to override the pnpm executable.`

/** Throw a short, prefixed error for failures caused by this repository's inputs. */
function fail(message) {
  throw new Error(`pack-release: ${message}`)
}

/** Validate a manifest-relative file name and return it in POSIX form. */
function relativeFile(value, field) {
  if (typeof value !== 'string' || value.length === 0) {
    fail(`${field} must be a non-empty relative file path`)
  }
  if (value !== value.trim() || value.includes('\\') || path.posix.isAbsolute(value)) {
    fail(`${field} must be a plain relative path using forward slashes: ${JSON.stringify(value)}`)
  }
  const normalized = path.posix.normalize(value)
  if (normalized === '.' || normalized === '..' || normalized.startsWith('../') || normalized.includes('/../')) {
    fail(`${field} must stay inside the package directory: ${JSON.stringify(value)}`)
  }
  return normalized
}

/**
 * Return the explicit release allowlist after checking that it exists and covers
 * every runtime entrypoint declared by the package manifest.
 */
export function releaseFilesFromManifest(manifest) {
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) {
    fail('package.json must contain a JSON object')
  }
  if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
    fail('package.json#files must be a non-empty array of files')
  }

  const listed = manifest.files.map((entry, index) => relativeFile(entry, `package.json#files[${index}]`))
  if (new Set(listed).size !== listed.length) fail('package.json#files contains duplicate entries')

  const required = []
  const addRuntimeEntry = (value, field) => {
    if (typeof value !== 'string') fail(`${field} must point at a file`)
    required.push(relativeFile(value.replace(/^\.\//, ''), field))
  }

  addRuntimeEntry(manifest.dsh?.bundle?.patch, 'dsh.bundle.patch')
  for (const key of ['.', './client', './icon']) {
    addRuntimeEntry(manifest.exports?.[key], `exports[${JSON.stringify(key)}]`)
  }

  const missing = [...new Set(required)].filter(file => !listed.includes(file))
  if (missing.length > 0) {
    fail(`package.json#files omits runtime entries required by the manifest: ${missing.join(', ')}`)
  }

  // npm always packs package.json itself. Keep it in the expected set explicitly.
  return [...new Set([...listed, 'package.json'])]
}

/** Read and validate the repository manifest and every allowlisted file. */
export function readReleaseInputs(root = REPO_ROOT) {
  let manifest
  try {
    manifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
  } catch (error) {
    fail(`cannot read package.json: ${error.message}`)
  }
  if (typeof manifest.name !== 'string' || !manifest.name) fail('package.json#name is missing')
  if (typeof manifest.version !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(manifest.version)) {
    fail('package.json#version must be a SemVer version without a leading "v"')
  }

  const files = releaseFilesFromManifest(manifest)
  for (const relative of files) {
    const absolute = path.join(root, ...relative.split('/'))
    let stat
    try {
      stat = statSync(absolute)
    } catch {
      fail(`package.json#files lists a missing file: ${relative}`)
    }
    if (!stat.isFile()) fail(`package.json#files must list files, not directories: ${relative}`)
  }
  return { manifest, files }
}

/** The asset name used in Releases and dist/: dsh-chat-sidebar-<version>.tgz. */
export function releaseTarballName(manifest) {
  const unscoped = manifest.name.replace(/^@[^/]+\//, '')
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(unscoped)) fail(`cannot derive a safe tarball name from ${manifest.name}`)
  return `${unscoped}-${manifest.version}.tgz`
}

/** Parse command-line options without adding a dependency on an argument parser. */
export function parseArgs(argv, cwd = process.cwd(), root = REPO_ROOT) {
  let outDir
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--help' || arg === '-h') return { help: true, outDir: undefined }
    if (arg === '--out-dir') {
      const value = argv[index + 1]
      if (value === undefined || value === '' || value.startsWith('-')) fail('--out-dir requires a directory')
      outDir = value
      index += 1
      continue
    }
    if (arg.startsWith('--out-dir=')) {
      outDir = arg.slice('--out-dir='.length)
      if (!outDir) fail('--out-dir requires a directory')
      continue
    }
    fail(`unknown argument: ${arg} (try --help)`)
  }
  return { help: false, outDir: outDir === undefined ? path.join(root, 'dist') : path.resolve(cwd, outDir) }
}

/** Run pnpm pack with inherited stdio so sandboxed callers do not need pipe access. */
function runPnpmPack(tarball, root) {
  const args = ['pack', '--out', tarball]
  const override = process.env.PNPM_BIN
  let result

  if (override) {
    result = spawnSync(override, args, { cwd: root, stdio: 'inherit' })
  } else if (process.env.npm_execpath && /pnpm/i.test(process.env.npm_execpath)) {
    // When invoked through "pnpm run pack", reuse pnpm's own JS entry with this Node binary.
    result = spawnSync(process.execPath, [process.env.npm_execpath, ...args], { cwd: root, stdio: 'inherit' })
  } else if (process.platform === 'win32') {
    // pnpm is a .cmd shim on Windows, so let cmd.exe resolve it. Keep the
    // executable explicit and pass separate argv entries so Node quotes the
    // output path for cmd; shell:true with an args array is deprecated.
    result = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'pnpm', ...args], { cwd: root, stdio: 'inherit' })
  } else {
    result = spawnSync('pnpm', args, { cwd: root, stdio: 'inherit' })
  }

  if (result.error) {
    fail(`could not run pnpm (${result.error.message}). Install pnpm or set PNPM_BIN.`)
  }
  if (result.signal) fail(`pnpm pack was terminated by ${result.signal}`)
  if (result.status !== 0) fail(`pnpm pack exited with status ${result.status}`)
}

/** Build the release tarball and checksum file. Returns their absolute paths and digest. */
export function packRelease({ root = REPO_ROOT, outDir = path.join(root, 'dist') } = {}) {
  const { manifest, files } = readReleaseInputs(root)
  mkdirSync(outDir, { recursive: true })

  const name = releaseTarballName(manifest)
  const tarball = path.join(outDir, name)
  const checksumFile = `${tarball}.sha256`
  rmSync(tarball, { force: true })
  rmSync(checksumFile, { force: true })

  runPnpmPack(tarball, root)
  if (!existsSync(tarball)) fail(`pnpm pack finished without creating ${tarball}`)
  if (!statSync(tarball).isFile() || statSync(tarball).size === 0) fail(`pnpm pack created an empty tarball: ${tarball}`)

  const digest = createHash('sha256').update(readFileSync(tarball)).digest('hex')
  writeFileSync(checksumFile, `${digest}  ${name}\n`, 'utf8')
  return { manifest, files, tarball, checksumFile, digest }
}

function isMainModule() {
  if (process.argv[1] === undefined) return false
  try {
    return realpathSync(path.resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isMainModule()) {
  try {
    const options = parseArgs(process.argv.slice(2))
    if (options.help) {
      console.log(USAGE)
    } else {
      const result = packRelease({ outDir: options.outDir })
      console.log(`\nBuilt DSH-installable release package: ${result.tarball}`)
      console.log(`Files (${result.files.length}): ${result.files.join(', ')}`)
      console.log(`SHA-256: ${result.digest}`)
      console.log(`Checksum file: ${result.checksumFile}`)
      console.log('Install it in DSH via Plugins -> Add plugin using this .tgz path or its GitHub Release URL.')
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
