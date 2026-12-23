'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const zlib = require('node:zlib')

const ROOT = path.resolve(__dirname, '..')
const SCRIPT = path.join(ROOT, 'scripts', 'pack-release.mjs')
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))

/** Minimal USTAR reader for pnpm-pack output; enough to verify every member without external tools. */
function readTarball(tarball) {
  const archive = zlib.gunzipSync(fs.readFileSync(tarball))
  const members = new Map()
  let offset = 0
  while (offset + 512 <= archive.length) {
    const header = archive.subarray(offset, offset + 512)
    if (header.every(byte => byte === 0)) break
    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '')
    const type = String.fromCharCode(header[156] || 0x30)
    assert.ok(type === '0', `ordinary file member expected, got type ${JSON.stringify(type)} for ${name}`)
    const size = parseInt(header.subarray(124, 136).toString('ascii').replace(/\0/g, '').trim() || '0', 8)
    const contentStart = offset + 512
    const contentEnd = contentStart + size
    assert.ok(contentEnd <= archive.length, `truncated tar member: ${name}`)
    members.set(name, Buffer.from(archive.subarray(contentStart, contentEnd)))
    offset = contentStart + Math.ceil(size / 512) * 512
  }
  return members
}

test('release tarball is DSH-installable and contains exactly the runtime allowlist', async () => {
  const packer = await import(pathToFileURL(SCRIPT).href)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-chat-sidebar-pack-'))
  try {
    const run = spawnSync(process.execPath, [SCRIPT, '--out-dir', tmp], {
      cwd: ROOT,
      stdio: 'inherit',
    })
    assert.equal(run.status, 0, 'pack-release.mjs exits successfully')

    const filename = `dsh-chat-sidebar-${manifest.version}.tgz`
    const tarball = path.join(tmp, filename)
    assert.ok(fs.existsSync(tarball), 'versioned .tgz was created')
    assert.ok(fs.statSync(tarball).size > 0, 'tarball is not empty')

    const expected = packer.releaseFilesFromManifest(manifest).slice().sort()
    assert.deepEqual(expected, [...manifest.files, 'package.json'].sort())
    const members = readTarball(tarball)
    assert.deepEqual([...members.keys()].sort(), expected.map(file => `package/${file}`).sort())
    assert.ok([...members.keys()].every(name => name.startsWith('package/') && !name.split('/').includes('..')))

    for (const file of expected) {
      if (file === 'package.json') continue
      assert.deepEqual(members.get(`package/${file}`), fs.readFileSync(path.join(ROOT, file)), `${file} is byte-identical`)
    }
    const packedManifest = JSON.parse(members.get('package/package.json').toString('utf8'))
    for (const field of ['name', 'version', 'description', 'license', 'type', 'exports', 'files', 'dsh']) {
      assert.deepEqual(packedManifest[field], manifest[field], `packed manifest keeps ${field}`)
    }

    const digest = createHash('sha256').update(fs.readFileSync(tarball)).digest('hex')
    assert.equal(fs.readFileSync(`${tarball}.sha256`, 'utf8'), `${digest}  ${filename}\n`)
    for (const developmentFile of ['CHANGELOG.md', 'COMPATIBILITY.md', 'tests/plugin.test.cjs', 'scripts/pack-release.mjs']) {
      assert.ok(!members.has(`package/${developmentFile}`), `${developmentFile} is not shipped`)
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test('release allowlist validation rejects omitted entrypoints and unsafe paths', async () => {
  const { releaseFilesFromManifest, parseArgs } = await import(pathToFileURL(SCRIPT).href)
  assert.deepEqual(releaseFilesFromManifest(manifest), [...manifest.files, 'package.json'])

  const omitted = structuredClone(manifest)
  omitted.files = omitted.files.filter(file => file !== 'client.js')
  assert.throws(() => releaseFilesFromManifest(omitted), /omits runtime entries.*client\.js/)

  const unsafe = structuredClone(manifest)
  unsafe.files = [...unsafe.files, '../outside.js']
  assert.throws(() => releaseFilesFromManifest(unsafe), /must stay inside the package directory/)

  assert.equal(parseArgs([]).outDir, path.join(ROOT, 'dist'))
  assert.equal(parseArgs(['--out-dir', 'build']).outDir, path.resolve('build'))
  assert.throws(() => parseArgs(['--unknown']), /unknown argument/)
})
