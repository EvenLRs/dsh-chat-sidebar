'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const ROOT = path.resolve(__dirname, '..')
const clientSource = fs.readFileSync(path.join(ROOT, 'client.js'), 'utf8')
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))

/**
 * Load the real client bundle in a VM with a tiny React element factory.
 * By default hooks are synchronous/no-state so pure helpers and element trees
 * can be inspected directly. `{ stateful: true }` opts into a tiny stateful
 * useState for exercising the header search's expand/type/close flow.
 */
function loadClient(globals = {}, options = {}) {
  const Fragment = Symbol('Fragment')
  const hookState = options.stateful === true ? { index: 0, values: [] } : null
  const React = {
    Fragment,
    createElement(type, props, ...children) {
      const flat = []
      const visit = (value) => {
        if (Array.isArray(value)) {
          for (const item of value) visit(item)
        } else if (value !== null && value !== undefined && value !== false && value !== true) {
          flat.push(value)
        }
      }
      visit(children)
      return { type, props: props ?? {}, children: flat }
    },
    useMemo(factory) { return factory() },
    useCallback(fn) { return fn },
    useRef(initial) { return { current: initial } },
    useState(initial) {
      const value = typeof initial === 'function' ? initial() : initial
      if (hookState === null) return [value, () => {}]
      const index = hookState.index++
      if (!(index in hookState.values)) hookState.values[index] = value
      return [hookState.values[index], (next) => {
        hookState.values[index] = typeof next === 'function' ? next(hookState.values[index]) : next
      }]
    },
    useEffect() {},
  }

  let loaded
  const window = {
    __ModuleLoader__: {
      load(definition) { loaded = definition },
    },
  }
  if (options.storage !== undefined) window.localStorage = options.storage
  const context = vm.createContext({ window, console, ...globals })
  vm.runInContext(clientSource, context, { filename: 'client.js' })
  assert.ok(loaded, 'client bundle registered itself')
  assert.equal(loaded.id, '@local/dsh-chat-sidebar')
  const plugin = loaded.factory((specifier) => {
    if (specifier === 'react') return React
    throw new Error('unexpected require: ' + specifier)
  })
  const internals = plugin.__dshChatSidebarInternals
  assert.ok(internals, 'test-only internals are available')
  const render = (element) => {
    if (hookState !== null) hookState.index = 0
    return hostNodes(element, React)
  }
  return { plugin, React, Fragment, internals, window, context, render }
}

/** Turn a React element tree (function components included) into host nodes. */
function expand(element, React) {
  if (element === null || element === undefined || typeof element === 'boolean') return []
  if (typeof element === 'string' || typeof element === 'number') return [element]
  if (Array.isArray(element)) return element.flatMap(child => expand(child, React))
  if (element.type === React.Fragment) {
    return element.children.flatMap(child => expand(child, React))
  }
  if (typeof element.type === 'function') {
    const props = { ...element.props }
    if (!Object.prototype.hasOwnProperty.call(props, 'children') && element.children.length > 0) {
      props.children = element.children.length === 1 ? element.children[0] : element.children
    }
    return expand(element.type(props), React)
  }
  return [{
    type: element.type,
    props: element.props,
    children: element.children.flatMap(child => expand(child, React)),
  }]
}

function textOf(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (node && Array.isArray(node.children)) return node.children.map(textOf).join('')
  return ''
}

function hostNodes(element, React) {
  const flattened = []
  const visit = (node) => {
    if (node === null || typeof node !== 'object') return
    flattened.push(node)
    for (const child of node.children) visit(child)
  }
  for (const node of expand(element, React)) visit(node)
  return flattened
}

function iconElement({ React, internals }, name, size = 16) {
  return internals.iconElement(React.createElement, name, size)
}

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial))
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null },
    setItem(key, value) { values.set(key, String(value)) },
    removeItem(key) { values.delete(key) },
  }
}

function makeFixture() {
  const sessions = {
    phase: 'ready',
    ids: [
      'chat-1', 'chat-2', 'work-1', 'work-2', 'sub-1', 'grand-sub', 'side-1',
      'arch-1', 'blank-chat', 'blank-work', 'unpinned-chat', 'fallback-chat',
    ],
    byId: {
      'chat-1': {
        id: 'chat-1', title: 'Chat alpha', updatedAt: 30, origin: 'user',
        projectionValues: { agentPreset: 'chat' }, running: true, formatStatus: 'ready',
      },
      'chat-2': {
        id: 'chat-2', title: 'Chat beta', updatedAt: 40,
        projectionValues: { agentPreset: 'chat' }, formatStatus: 'ready',
      },
      'work-1': {
        id: 'work-1', title: 'Coding', updatedAt: 50,
        projectionValues: { agentPreset: 'standard' }, formatStatus: 'ready',
      },
      'work-2': {
        id: 'work-2', title: 'Cordis', updatedAt: 60,
        projectionValues: { agentPreset: 'cordis' }, formatStatus: 'ready',
      },
      'sub-1': {
        id: 'sub-1', title: 'Subagent under chat', parentId: 'chat-1',
        origin: 'subagent', updatedAt: 70,
      },
      'grand-sub': {
        id: 'grand-sub', title: 'Nested child', parentId: 'sub-1',
        origin: 'subagent', updatedAt: 75,
      },
      'side-1': {
        id: 'side-1', title: 'Side conversation', parentId: 'work-1',
        origin: 'side', updatedAt: 65,
      },
      'arch-1': {
        id: 'arch-1', title: 'Archived chat', updatedAt: 80,
        projectionValues: { agentPreset: 'chat' },
      },
      'blank-chat': {
        id: 'blank-chat', title: '', blank: true, updatedAt: 20,
        projectionValues: { agentPreset: 'chat' },
      },
      'blank-work': {
        id: 'blank-work', title: '', blank: true, updatedAt: 25,
        projectionValues: { agentPreset: 'standard' },
      },
      'unpinned-chat': {
        id: 'unpinned-chat', title: 'Chat gamma', updatedAt: 90,
        projectionValues: { agentPreset: 'chat' },
      },
      'fallback-chat': {
        id: 'fallback-chat', title: 'Projection map chat', updatedAt: 10,
      },
    },
    projectionsBySession: {
      'fallback-chat': { values: { agentPreset: 'chat' } },
    },
  }
  const workspaces = {
    phase: 'ready',
    items: [
      {
        workspaceId: 'w-test',
        title: 'Test',
        sessionIds: [
          'chat-1', 'chat-2', 'work-1', 'sub-1', 'grand-sub', 'side-1',
          'arch-1', 'blank-chat', 'blank-work', 'fallback-chat',
        ],
      },
      { workspaceId: 'w-docs', title: 'Docs', sessionIds: ['work-2', 'unpinned-chat'] },
    ],
    archivedSessionIds: ['arch-1'],
    pinnedSessionIds: ['chat-2', 'work-2'],
  }
  return { sessions, workspaces }
}

test('package manifest is the 0.2.6 client bundle with the same host extension points', () => {
  assert.equal(manifest.version, '0.2.6')
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(manifest.dsh.client.platform, 'web')
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-workspace'))
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-sidebar'))
  assert.ok(manifest.files.includes('client.js'))
  assert.ok(manifest.files.includes('README.md'))
  assert.equal(manifest.license, 'AGPL-3.0-only AND LicenseRef-MITNC-1.0')
  assert.ok(manifest.files.includes('LICENSE'))
  assert.ok(manifest.files.includes('LICENSE-MITNC-1.0'))
  assert.ok(!manifest.files.includes('CHANGELOG.md'))
  assert.ok(!manifest.files.includes('COMPATIBILITY.md'))
  assert.ok(!manifest.files.includes('tests'))
  assert.ok(!manifest.files.includes('docs'))
  assert.equal(fs.existsSync(path.join(ROOT, 'docs')), false)
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8')
  assert.match(readme, /License-AGPL--3\.0--only-blue\.svg/)
  assert.match(readme, /License-MITNC--1\.0-red\.svg/)
  assert.match(readme, /AGPL-3\.0-only AND LicenseRef-MITNC-1\.0/)
  assert.doesNotMatch(readme, /AGPL-3\.0-only OR LicenseRef-MITNC-1\.0/)
  const agpl = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8')
  assert.match(agpl, /GNU AFFERO GENERAL PUBLIC LICENSE/)
  const mitnc = fs.readFileSync(path.join(ROOT, 'LICENSE-MITNC-1.0'), 'utf8')
  assert.match(mitnc, /MIT \+ NO CLAUDE License \(MITNC-1\.0\)/)
  assert.match(mitnc, /SPDX-License-Identifier: LicenseRef-MITNC-1\.0/)
  assert.match(mitnc, /Copyright \(c\) 2026 dsh-chat-sidebar contributors/)
  assert.match(mitnc, /NO CLAUDE EXCLUSION/)
  for (const doc of ['README.md', 'CHANGELOG.md', 'COMPATIBILITY.md']) {
    const text = fs.readFileSync(path.join(ROOT, doc), 'utf8')
    assert.ok(!text.includes('docs/'), `${doc} must not reference screenshot docs`)
  }
  assert.match(clientSource, /entriesOfSlot/)
  assert.doesNotMatch(clientSource, /ctx\.slots\.register\s*\(/)
  const hostSource = fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8')
  assert.match(hostSource, /export const inject = \[\]/)
  assert.match(hostSource, /export function apply\(\) \{\}/)
})

test('icons use official product artwork geometry, carry an explicit size, and cannot be collapsed by shell svg rules', () => {
  const loaded = loadClient()
  for (const name of ['plus', 'search', 'close', 'pin', 'chevron']) {
    const element = iconElement(loaded, name, 16)
    assert.equal(element.type, 'svg')
    assert.equal(element.props.style['--dcs-icon-size'], '16px')
    assert.equal(element.props.style.width, 16)
    assert.equal(element.props.style.height, 16)
    assert.equal(element.props.style.minWidth, 16)
    assert.equal(element.props.style.minHeight, 16)
    assert.equal(element.props.style.flex, 'none')
  }
  assert.match(loaded.internals.CSS, /\.dcs-panel \.dcs-svg\{[^}]*width:var\(--dcs-icon-size,16px\)!important/)
  assert.match(loaded.internals.CSS, /height:var\(--dcs-icon-size,16px\)!important/)
  assert.equal(loaded.internals.CSS.includes('.dcs-header-icon'), false)

  // Regular glyphs are the product's one-unit 16-grid artwork, without the
  // old 24-unit / round-cap artwork. Their inner paths carry the stroke weight
  // and non-scaling-strength hints directly, exactly like the product SVG.
  const plus = iconElement(loaded, 'plus', 16)
  assert.equal(plus.props.viewBox, '0 0 16 16')
  assert.equal(plus.props.strokeWidth, 1)
  assert.equal(plus.props.strokeLinecap, undefined)
  assert.deepEqual(plus.children.map(child => child.props.d), ['M8 2V14', 'M2 8H14'])
  for (const child of plus.children) {
    assert.equal(child.props.stroke, 'currentColor')
    assert.equal(child.props.strokeWidth, 1)
    assert.equal(child.props.vectorEffect, 'non-scaling-stroke')
  }
  const search = iconElement(loaded, 'search', 14)
  assert.equal(search.props.viewBox, '0 0 16 16')
  assert.equal(search.props.width, 14)
  assert.equal(search.children[0].props.d, 'M6.58727 11.8586C9.55061 11.8586 11.9529 9.45637 11.9529 6.49304C11.9529 3.5297 9.55061 1.12744 6.58727 1.12744C3.62394 1.12744 1.22168 3.5297 1.22168 6.49304C1.22168 9.45637 3.62394 11.8586 6.58727 11.8586Z')
  assert.equal(search.children[1].props.d, 'M10.2991 10.3933L14.7783 14.8725')
  assert.equal(search.children[0].props.vectorEffect, 'non-scaling-stroke')
  assert.equal(search.children[1].props.strokeWidth, 1)
  const close = iconElement(loaded, 'close', 14)
  assert.equal(close.props.viewBox, '1 1 14 14')
  assert.deepEqual(close.children.map(child => child.props.d), ['M3.5 3.5L12.5 12.5', 'M12.5 3.5L3.5 12.5'])
  assert.equal(close.children[0].props.vectorEffect, 'non-scaling-stroke')
  const chevron = iconElement(loaded, 'chevron', 14)
  assert.equal(chevron.props.viewBox, '1 1 14 14')
  assert.equal(chevron.props.width, 14)
  assert.equal(chevron.props.strokeWidth, 1)
  assert.equal(chevron.children.length, 1)
  assert.equal(chevron.children[0].props.d, 'M4 6L7.29289 9.29289C7.68342 9.68342 8.31658 9.68342 8.70711 9.29289L12 6')
  assert.equal(chevron.children[0].props.stroke, 'currentColor')
  assert.equal(chevron.children[0].props.strokeWidth, 1)
  assert.equal(chevron.children[0].props.vectorEffect, 'non-scaling-stroke')
  assert.equal(loaded.internals.CSS.includes('[data-sidebar-workspace-header]>div:first-of-type button[aria-expanded]{display:none!important}'), true)
})

test('null summary projections fall back to the full projection map and still inherit the parent preset', () => {
  const { internals } = loadClient()
  const sessions = {
    phase: 'ready',
    ids: ['chat-root', 'chat-child', 'work-root'],
    byId: {
      'chat-root': {
        id: 'chat-root', origin: 'user', projectionValues: { agentPreset: null },
      },
      'chat-child': {
        id: 'chat-child', origin: 'subagent', parentId: 'chat-root',
        projectionValues: { agentPreset: null },
      },
      'work-root': {
        id: 'work-root', origin: 'user', projectionValues: { agentPreset: null },
      },
    },
    projectionsBySession: {
      'chat-root': { values: { agentPreset: 'chat' } },
    },
  }
  assert.equal(internals.projectedPreset(sessions.byId['chat-root'], sessions.projectionsBySession), 'chat')
  assert.equal(internals.projectedPreset(sessions.byId['work-root'], sessions.projectionsBySession), undefined)
  const filtered = internals.withoutChatSessions(sessions)
  assert.deepEqual([...filtered.ids], ['work-root'])
  assert.deepEqual(Object.keys(filtered.byId), ['work-root'])
})

test('withoutChatSessions hides chat rows, projection-only chat rows and nested derived rows but keeps native work rows', () => {
  const { internals } = loadClient()
  const { sessions, workspaces } = makeFixture()
  const filtered = internals.withoutChatSessions(sessions)

  assert.notEqual(filtered, sessions)
  assert.deepEqual([...filtered.ids], ['work-1', 'work-2', 'side-1', 'blank-work'])
  assert.deepEqual(Object.keys(filtered.byId).sort(), ['blank-work', 'side-1', 'work-1', 'work-2'])
  assert.equal(filtered.phase, 'ready')
  // The raw snapshot and workspace membership are never mutated.
  assert.equal(sessions.ids.length, 12)
  assert.equal('chat-1' in sessions.byId, true)
  assert.equal(workspaces.items[0].sessionIds.includes('chat-1'), true)
  // Same raw snapshot -> same filtered snapshot reference for snapshot selectors.
  assert.equal(internals.withoutChatSessions(sessions), filtered)
  // A snapshot with no chat sessions is passed through untouched.
  const otherOnly = {
    phase: 'ready',
    ids: ['work-1'],
    byId: { 'work-1': sessions.byId['work-1'] },
    projectionsBySession: {},
  }
  assert.equal(internals.withoutChatSessions(otherOnly), otherOnly)
})

test('chat model contains only chat roots, skips archived/inactive blanks, and orders current blank, pinned, then recency', () => {
  const { internals } = loadClient()
  const { sessions, workspaces } = makeFixture()

  let model = internals.buildChatModel(sessions, workspaces)
  assert.deepEqual([...model.chat].map(item => item.id), [
    'chat-2', 'unpinned-chat', 'chat-1', 'fallback-chat',
  ])
  assert.equal(model.current, undefined)
  assert.ok(model.chat.every(item => item.summary === sessions.byId[item.id]))
  assert.equal(model.chat[0].summary.running, undefined)

  sessions.byId['blank-chat'].retainedBy = { mainView: 1 }
  model = internals.buildChatModel(sessions, workspaces)
  assert.equal(model.current, 'blank-chat')
  assert.deepEqual([...model.chat].map(item => item.id), [
    'blank-chat', 'chat-2', 'unpinned-chat', 'chat-1', 'fallback-chat',
  ])
})

test('current-row discovery follows a subagent to its parent and tolerates cycles', () => {
  const { internals } = loadClient()
  const { sessions } = makeFixture()
  sessions.byId['sub-1'].retainedBy = { mainView: 2 }
  assert.equal(internals.findCurrentRow(sessions), 'chat-1')
  sessions.byId['a'] = { id: 'a', parentId: 'b', origin: 'subagent' }
  sessions.byId['b'] = { id: 'b', parentId: 'a', origin: 'subagent' }
  sessions.byId['a'].retainedBy = { mainView: 1 }
  assert.doesNotThrow(() => internals.findCurrentRow(sessions))
})

test('local global search covers both modes, workspace labels, session ids, archived rows and limits', () => {
  const { internals } = loadClient()
  const { sessions, workspaces } = makeFixture()
  const search = (query, limit = 10) => internals.searchLocalSessions(sessions, workspaces, query, limit)

  const chat = search('chat')
  assert.equal(chat.total, 5)
  assert.deepEqual([...chat.items].map(item => item.id), [
    'chat-2', 'unpinned-chat', 'chat-1', 'arch-1', 'fallback-chat',
  ])
  assert.ok(chat.items.every(item => item.mode === 'chat'))
  assert.equal(chat.items.find(item => item.id === 'arch-1').archived, true)
  assert.equal(chat.items.some(item => item.id === 'sub-1' || item.id === 'grand-sub'), false)

  const work = search('Coding')
  assert.deepEqual([...work.items].map(item => item.id), ['work-1'])
  assert.equal(work.items[0].mode, 'other')
  assert.equal(work.items[0].workspaceTitle, 'Test')

  const workspace = search('docs')
  assert.deepEqual([...workspace.items].map(item => item.id), ['work-2', 'unpinned-chat'])
  assert.deepEqual([...workspace.items].map(item => item.mode), ['other', 'chat'])

  const tokens = search('chat gamma')
  assert.deepEqual([...tokens.items].map(item => item.id), ['unpinned-chat'])

  const byId = search('unpinned-chat')
  assert.ok([...byId.items].some(item => item.id === 'unpinned-chat'))

  const limited = search('chat', 2)
  assert.equal(limited.total, 5)
  assert.deepEqual([...limited.items].map(item => item.id), ['chat-2', 'unpinned-chat'])

  const empty = search('   ')
  assert.equal(empty.total, 0)
})

test('global search merges host content hits once per session, ignores hidden rows, and reports more results', () => {
  const { internals } = loadClient()
  const { sessions, workspaces } = makeFixture()
  const local = internals.searchLocalSessions(sessions, workspaces, 'chat', 10)
  const remote = {
    items: [
      { sessionId: 'unpinned-chat', snippet: '  matching   chat in transcript ' },
      { sessionId: 'chat-1', snippet: 'chat snippet' },
      { sessionId: 'sub-1', snippet: 'hidden subagent' },
      { sessionId: 'grand-sub', snippet: 'hidden nested subagent' },
      { sessionId: 'unknown', snippet: 'missing row' },
      { sessionId: 'blank-chat', snippet: 'hidden inactive blank' },
      { sessionId: 'side-1', snippet: 'hidden side row' },
      { sessionId: 'work-1', snippet: 'workspace notes about chat' },
      { sessionId: 'unpinned-chat', snippet: 'duplicate should not create a second row' },
    ],
    hasMore: true,
  }
  const merged = internals.mergeGlobalSearch(local, remote, sessions, workspaces, 10)
  assert.deepEqual([...merged.items].map(item => item.id), [
    'chat-2', 'unpinned-chat', 'chat-1', 'arch-1', 'fallback-chat', 'work-1',
  ])
  assert.equal(merged.hasMore, true)
  const chatRow = merged.items.find(item => item.id === 'unpinned-chat')
  assert.equal(chatRow.snippet, 'matching chat in transcript')
  assert.equal(chatRow.mode, 'chat')
  assert.equal(merged.items.filter(item => item.id === 'unpinned-chat').length, 1)
  const otherRow = merged.items.find(item => item.id === 'work-1')
  assert.equal(otherRow.mode, 'other')
  assert.equal(otherRow.workspaceTitle, 'Test')
  assert.equal(otherRow.snippet, 'workspace notes about chat')
  assert.equal(otherRow.source, 'content')

  const limited = internals.mergeGlobalSearch(
    internals.searchLocalSessions(sessions, workspaces, 'chat', 2),
    { items: [], hasMore: false },
    sessions, workspaces, 2,
  )
  assert.deepEqual([...limited.items].map(item => item.id), ['chat-2', 'unpinned-chat'])
  assert.equal(limited.hasMore, true)

  const noMore = internals.mergeGlobalSearch(local, { items: [], hasMore: false }, sessions, workspaces, 10)
  assert.equal(noMore.hasMore, false)

  const secret = internals.searchLocalSessions(sessions, workspaces, 'secret-needle', 10)
  const archivedHit = internals.mergeGlobalSearch(secret, {
    items: [{ sessionId: 'arch-1', snippet: 'secret-needle appears here' }],
    hasMore: false,
  }, sessions, workspaces, 10)
  assert.deepEqual([...archivedHit.items].map(item => item.id), ['arch-1'])
  assert.equal(archivedHit.items[0].archived, true)
  assert.equal(archivedHit.items[0].mode, 'chat')
})

test('host search consumes the 0.4 frame stream, sends archived:include, dedupes hits and reports progress', async () => {
  const { internals } = loadClient()
  const calls = []
  const progress = []
  const signal = new AbortController().signal
  async function* streamSearch(request, gotSignal) {
    calls.push({ request, signal: gotSignal })
    yield {
      type: 'matches',
      items: [
        { sessionId: 'work-1', field: 'content', snippet: '  first needle hit  ', highlights: [] },
        { snippet: 'missing session id is ignored' },
      ],
    }
    // A second batch repeats work-1 and adds a chat session. Deduplication is
    // per session, not per frame.
    yield {
      type: 'matches',
      items: [
        { sessionId: 'work-1', field: 'content', snippet: 'a later duplicate is ignored' },
        { sessionId: 'unpinned-chat', field: 'title', snippet: 'second needle hit' },
      ],
    }
    yield { type: 'done', hasMore: true, available: true, complete: true }
    yield { type: 'future-optional-frame', value: 'ignored' }
  }

  const result = await internals.runHostSearch(streamSearch, 'needle', signal, {
    preferStream: true,
    onProgress: partial => progress.push(JSON.parse(JSON.stringify(partial))),
  })
  assert.equal(calls.length, 1)
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0].request)), { query: 'needle', archived: 'include' })
  assert.equal(calls[0].signal, signal)
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    items: [
      { sessionId: 'work-1', snippet: '  first needle hit  ' },
      { sessionId: 'unpinned-chat', snippet: 'second needle hit' },
    ],
    hasMore: true,
  })
  assert.ok(progress.length >= 3, 'each matches batch and the final frame publish partial state')
  assert.deepEqual(progress.at(-1), JSON.parse(JSON.stringify(result)))

  // The stream adapter feeds the existing merge/render shape unchanged.
  const { sessions, workspaces } = makeFixture()
  const merged = internals.mergeGlobalSearch(
    internals.searchLocalSessions(sessions, workspaces, 'needle', 10),
    result, sessions, workspaces, 10,
  )
  assert.deepEqual([...merged.items].map(item => item.id), ['work-1', 'unpinned-chat'])
  assert.equal(merged.items[0].snippet, 'first needle hit')
  assert.equal(merged.items[1].mode, 'chat')
  assert.equal(merged.items[0].mode, 'other')
})

test('host search remains compatible with old Promise hosts and retries the correct protocol', async () => {
  const { internals } = loadClient()

  // <= 0.3: a Promise result from the query-string call.
  const legacyCalls = []
  async function legacySearch(query, signal) {
    legacyCalls.push({ query, signal })
    return { items: [{ sessionId: 'chat-1', snippet: 'legacy hit' }], hasMore: false }
  }
  const legacy = await internals.runHostSearch(legacySearch, 'old', undefined, {})
  assert.deepEqual(JSON.parse(JSON.stringify(legacy)), {
    items: [{ sessionId: 'chat-1', snippet: 'legacy hit' }],
    hasMore: false,
  })
  assert.deepEqual(legacyCalls.map(call => call.query), ['old'])

  // A host called with the request object may still return the older Promise
  // result shape; that shape is accepted without iterating it.
  async function promiseShapeSearch() {
    return { items: [{ sessionId: 'chat-1', snippet: 'promise hit' }], hasMore: true }
  }
  const hybrid = await internals.runHostSearch(promiseShapeSearch, 'new', undefined, { preferStream: true })
  assert.deepEqual(JSON.parse(JSON.stringify(hybrid)), {
    items: [{ sessionId: 'chat-1', snippet: 'promise hit' }],
    hasMore: true,
  })

  // A 0.4+ host whose marker props are absent: the first legacy-signature
  // call returns an AsyncIterable, so it must be retried with the request
  // object instead of iterating a request that was passed as a string.
  const seen = []
  async function* streamRequestSearch(request) {
    seen.push(typeof request)
    yield { type: 'matches', items: [{ sessionId: 'chat-2', snippet: 'new hit' }] }
    yield { type: 'done', hasMore: false, available: true, complete: true }
  }
  const newHost = await internals.runHostSearch(streamRequestSearch, 'future', undefined, {})
  assert.deepEqual(seen, ['object'])
  assert.deepEqual(JSON.parse(JSON.stringify(newHost)), {
    items: [{ sessionId: 'chat-2', snippet: 'new hit' }],
    hasMore: false,
  })

  // A host selected by marker preference but exposing only the older shape
  // falls back once instead of leaving the user with an empty result set.
  function oldOnly(query) {
    if (typeof query !== 'string') return Promise.reject(new TypeError('query must be a string'))
    return Promise.resolve({ items: [{ sessionId: 'work-2', snippet: 'fallback hit' }], hasMore: false })
  }
  const fallback = await internals.runHostSearch(oldOnly, 'legacy', undefined, { preferStream: true })
  assert.deepEqual(JSON.parse(JSON.stringify(fallback)), {
    items: [{ sessionId: 'work-2', snippet: 'fallback hit' }],
    hasMore: false,
  })
})

test('createEnhancedComponent keeps native props/advanced actions and only shadows useSessions with the filtered view', () => {
  const { internals, React } = loadClient()
  const { sessions, workspaces } = makeFixture()
  const calls = { start: [], open: [], notify: 0 }
  function NativeBrowser() { return null }
  const rawProps = {
    wide: true,
    useSessions: selector => selector(sessions),
    useWorkspaces: selector => selector(workspaces),
    useSectionScroller: () => ({ bindScrollerRef: () => {} }),
    actions: { nativeStoreActions: true },
    startSession: (...args) => calls.start.push(args),
    open: id => calls.open.push(id),
    notifyArchivedNotOpenable: () => { calls.notify += 1 },
    searchSessions: async () => ({ items: [], hasMore: false }),
    searchResultLimit: 10,
    nativeExtra: 'untouched',
  }
  const translate = internals.fallbackTranslator('zh-CN')
  const Enhanced = internals.createEnhancedComponent(NativeBrowser, {}, translate)

  const tree = Enhanced(rawProps)
  assert.equal(tree.type, React.Fragment)
  assert.equal(tree.children.length, 2)
  const [chatEl, nativeEl] = tree.children
  assert.equal(nativeEl.type, NativeBrowser)
  assert.equal(nativeEl.props.useWorkspaces, rawProps.useWorkspaces)
  assert.equal(nativeEl.props.useSectionScroller, rawProps.useSectionScroller)
  assert.equal(nativeEl.props.actions, rawProps.actions)
  assert.equal(nativeEl.props.startSession, rawProps.startSession)
  assert.equal(nativeEl.props.open, rawProps.open)
  assert.equal(nativeEl.props.searchSessions, rawProps.searchSessions)
  assert.equal(nativeEl.props.nativeExtra, 'untouched')
  assert.notEqual(nativeEl.props.useSessions, rawProps.useSessions)
  assert.equal(chatEl.props.preferStreamSearch, false)

  const filtered = nativeEl.props.useSessions(state => state)
  assert.deepEqual([...filtered.ids], ['work-1', 'work-2', 'side-1', 'blank-work'])
  assert.equal(nativeEl.props.useSessions(state => state), filtered)
  assert.equal(nativeEl.props.useSessions(state => state.ids.length), 4)
  assert.equal(rawProps.useSessions(state => state.ids.length), 12)

  // 0.4+ adds retry hooks. Their presence selects the streaming host protocol
  // for our own search, while the native component still receives the exact
  // original props and search function.
  const streamProps = {
    ...rawProps,
    useSearchRetryMs: selector => selector(2000),
    useSearchRetryMaxMs: selector => selector(30000),
  }
  const streamTree = Enhanced(streamProps)
  assert.equal(streamTree.children[0].props.preferStreamSearch, true)
  assert.equal(streamTree.children[1].props.useSearchRetryMs, streamProps.useSearchRetryMs)
  assert.equal(streamTree.children[1].props.useSearchRetryMaxMs, streamProps.useSearchRetryMaxMs)
  assert.equal(streamTree.children[1].props.searchSessions, streamProps.searchSessions)

  // The added section renders above native content (first Fragment child).
  const nodes = hostNodes(chatEl, React)
  const buttons = nodes.filter(node => node.type === 'button')
  const newChat = buttons.find(node => node.props['data-dsh-new-chat'] !== undefined)
  const searchButton = buttons.find(node => node.props['data-dsh-global-search-trigger'] !== undefined)
  assert.ok(newChat, 'new chat button is rendered')
  assert.equal(newChat.props['aria-label'], '新建聊天')
  assert.ok(searchButton, 'the collapsed global search button is rendered in the header')
  assert.equal(searchButton.props['aria-label'], '搜索全部会话')
  assert.equal(searchButton.props['aria-expanded'], false)
  assert.ok(buttons.indexOf(searchButton) < buttons.indexOf(newChat), 'search button sits left of new chat')
  assert.equal(buttons.some(node => node.props.className === 'dcs-search-entry'), false)
  const rows = nodes.filter(node => node.props['data-session-mode'] === 'chat')
  assert.deepEqual(rows.map(node => node.props['data-session-id']), [
    'chat-2', 'unpinned-chat', 'chat-1', 'fallback-chat',
  ])
  rows.find(node => node.props['data-session-id'] === 'unpinned-chat').props.onClick()
  assert.deepEqual(calls.open, ['unpinned-chat'])
  newChat.props.onClick()
  assert.equal(calls.start.length, 1)
  assert.equal(calls.start[0][0], undefined)
  assert.equal(calls.start[0][1].agentPreset, 'chat')

  // Collapsed shell and a shell without the session hook are passed straight through.
  const narrowProps = { ...rawProps, wide: false }
  const collapsed = Enhanced(narrowProps)
  assert.equal(collapsed.type, NativeBrowser)
  assert.equal(collapsed.props, narrowProps)
  assert.equal(collapsed.props.useSessions, rawProps.useSessions)
  const noHookProps = { ...rawProps, useSessions: undefined }
  const noHook = Enhanced(noHookProps)
  assert.equal(noHook.type, NativeBrowser)
  assert.equal(noHook.props, noHookProps)
})

test('header search button expands in place, filters through local search, opens a result, and clears/collapses on Escape or clear', () => {
  const { internals, render } = loadClient({}, { stateful: true })
  const { sessions, workspaces } = makeFixture()
  const calls = { start: [], open: [], notify: 0 }
  function NativeBrowser() { return null }
  const rawProps = {
    wide: true,
    useSessions: selector => selector(sessions),
    useWorkspaces: selector => selector(workspaces),
    useSectionScroller: () => ({ bindScrollerRef: () => {} }),
    actions: { nativeStoreActions: true },
    startSession: (...args) => calls.start.push(args),
    open: id => calls.open.push(id),
    notifyArchivedNotOpenable: () => { calls.notify += 1 },
    searchSessions: async () => ({ items: [], hasMore: false }),
    searchResultLimit: 10,
  }
  const Enhanced = internals.createEnhancedComponent(
    NativeBrowser, {}, internals.fallbackTranslator('zh-CN'),
  )
  const findButton = (nodes, attribute) => nodes.find(node => (
    node.type === 'button' && node.props[attribute] !== undefined
  ))
  const findInput = (nodes) => nodes.find(node => (
    node.type === 'input' && node.props['data-dsh-global-search-input'] !== undefined
  ))
  let nodes = render(Enhanced(rawProps))

  // Closed state: only a header magnifier button, placed left of "+".
  let trigger = findButton(nodes, 'data-dsh-global-search-trigger')
  let newChat = findButton(nodes, 'data-dsh-new-chat')
  assert.ok(trigger)
  assert.ok(newChat)
  assert.ok(nodes.indexOf(trigger) < nodes.indexOf(newChat), 'search trigger comes before new chat in DOM order')
  assert.equal(trigger.props['aria-expanded'], false)
  assert.equal(trigger.props['aria-label'], '搜索全部会话')
  assert.equal(trigger.children[0].props.style['--dcs-icon-size'], '14px')
  assert.equal(trigger.children[0].props.viewBox, '0 0 16 16')
  assert.equal(newChat.children[0].props.viewBox, '0 0 16 16')
  assert.equal(newChat.children[0].props.style['--dcs-icon-size'], '16px')
  let input = findInput(nodes)
  assert.equal(input.props.tabIndex, -1)
  assert.equal(input.props.value, '')
  assert.equal(nodes.some(node => node.props['data-dsh-search-clear'] !== undefined), false)
  assert.equal(nodes.some(node => node.props['data-dsh-chat-list'] !== undefined), true)

  // Clicking the button (not the surrounding shell) opens it, hides the
  // title/actions via the animated classes, and focuses through the input.
  trigger.props.onClick()
  nodes = render(Enhanced(rawProps))
  trigger = findButton(nodes, 'data-dsh-global-search-trigger')
  assert.equal(trigger.props['aria-expanded'], true)
  assert.equal(trigger.children[0].props.style['--dcs-icon-size'], '11px', 'search icon shrinks inside the expanded field')
  const header = nodes.find(node => node.props['data-dsh-chat-header'] !== undefined)
  assert.match(header.props.className, /\bdcs-header-search-open\b|\bdcs-search-open\b/)
  assert.match(header.props.className, /\bdcs-search-motion\b/)
  const title = nodes.find(node => node.props.className?.split(' ').includes('dcs-header-title'))
  assert.match(title.props.className, /\bdcs-header-title-hidden\b/)
  assert.equal(title.children.length, 1)
  assert.equal(title.children[0].props.className, 'dcs-header-toggle')
  assert.equal(title.children[0].children[0].props.className, 'dcs-header-label')
  assert.equal(textOf(title.children[0].children[0]), '聊天')
  const actions = nodes.find(node => node.props.className?.split(' ').includes('dcs-header-actions'))
  assert.match(actions.props.className, /\bdcs-header-actions-hidden\b/)
  const shell = nodes.find(node => node.props['data-dsh-chat-search'] !== undefined)
  assert.match(shell.props.className, /\bdcs-search-shell-expanded\b/)
  input = findInput(nodes)
  assert.equal(input.props.tabIndex, 0)
  assert.equal(input.props.value, '')
  assert.equal(nodes.some(node => node.props['data-dsh-search-clear'] !== undefined), true)
  assert.equal(nodes.some(node => node.props['data-dsh-chat-list'] !== undefined), false)
  assert.equal(nodes.some(node => node.props['data-dsh-global-search'] !== undefined), true)

  // Typing runs local search; the result's click path clears and collapses.
  input.props.onChange({ target: { value: 'Chat alpha' } })
  nodes = render(Enhanced(rawProps))
  let results = nodes.filter(node => (
    node.type === 'button' && node.props['data-dsh-search-result'] !== undefined
  ))
  assert.deepEqual(results.map(node => node.props['data-session-id']), ['chat-1'])
  results[0].props.onClick()
  nodes = render(Enhanced(rawProps))
  assert.deepEqual(calls.open, ['chat-1'])
  trigger = findButton(nodes, 'data-dsh-global-search-trigger')
  assert.equal(trigger.props['aria-expanded'], false)
  input = findInput(nodes)
  assert.equal(input.props.value, '')
  assert.equal(input.props.tabIndex, -1)
  assert.equal(nodes.some(node => node.props['data-dsh-search-clear'] !== undefined), false)

  // Escape inside the input clears the query and collapses.
  trigger.props.onClick()
  nodes = render(Enhanced(rawProps))
  findInput(nodes).props.onChange({ target: { value: 'Chat beta' } })
  nodes = render(Enhanced(rawProps))
  findInput(nodes).props.onKeyDown({ key: 'Escape' })
  nodes = render(Enhanced(rawProps))
  assert.equal(findButton(nodes, 'data-dsh-global-search-trigger').props['aria-expanded'], false)
  assert.equal(findInput(nodes).props.value, '')
  assert.equal(findInput(nodes).props.tabIndex, -1)

  // The header clear button also clears and collapses.
  findButton(nodes, 'data-dsh-global-search-trigger').props.onClick()
  nodes = render(Enhanced(rawProps))
  findInput(nodes).props.onChange({ target: { value: 'Chat beta' } })
  nodes = render(Enhanced(rawProps))
  const clear = findButton(nodes, 'data-dsh-search-clear')
  assert.equal(clear.props['aria-label'], '清除搜索')
  clear.props.onClick({ stopPropagation() {} })
  nodes = render(Enhanced(rawProps))
  assert.equal(findButton(nodes, 'data-dsh-global-search-trigger').props['aria-expanded'], false)
  assert.equal(findInput(nodes).props.value, '')
  assert.equal(findInput(nodes).props.tabIndex, -1)
})

test('chat section collapses and expands independently, hides its body, and remembers the preference', () => {
  const storage = memoryStorage()
  const loaded = loadClient({}, { stateful: true, storage })
  const { internals, render } = loaded
  const { sessions, workspaces } = makeFixture()
  function NativeBrowser() { return null }
  const rawProps = {
    wide: true,
    useSessions: selector => selector(sessions),
    useWorkspaces: selector => selector(workspaces),
    startSession() {},
    open() {},
    searchSessions: async () => ({ items: [], hasMore: false }),
    searchResultLimit: 10,
  }
  const Enhanced = internals.createEnhancedComponent(
    NativeBrowser, {}, internals.fallbackTranslator('zh-CN'),
  )
  const findButton = (nodes, attribute) => nodes.find(node => (
    node.type === 'button' && node.props[attribute] !== undefined
  ))
  const sectionOf = nodes => nodes.find(node => node.props['data-dsh-chat-section'] !== undefined)
  const bodyOf = nodes => nodes.find(node => node.props.id === 'dsh-chat-section-body')

  let nodes = render(Enhanced(rawProps))
  let section = sectionOf(nodes)
  let toggle = findButton(nodes, 'data-dsh-chat-collapse-toggle')
  assert.ok(toggle, 'the chat heading exposes a disclosure button')
  assert.equal(toggle.props['aria-expanded'], true)
  assert.equal(toggle.props['aria-label'], '收起聊天会话')
  assert.equal(toggle.props.title, '收起聊天会话')
  assert.equal(toggle.props['aria-controls'], 'dsh-chat-section-body')
  assert.equal(section.props['data-dsh-chat-collapsed'], undefined)
  assert.equal(bodyOf(nodes).props.hidden, false)
  assert.equal(nodes.some(node => node.props['data-dsh-chat-list'] !== undefined), true)
  assert.equal(storage.getItem(internals.COLLAPSED_STORAGE_KEY), null)
  assert.equal(textOf(toggle.children[0]), '聊天')
  const arrow = toggle.children[1]
  assert.equal(arrow.props.className, 'dcs-collapse-chevron')
  assert.equal(arrow.props['aria-hidden'], 'true')
  assert.equal(arrow.children[0].props.viewBox, '1 1 14 14')

  toggle.props.onClick()
  nodes = render(Enhanced(rawProps))
  section = sectionOf(nodes)
  toggle = findButton(nodes, 'data-dsh-chat-collapse-toggle')
  assert.equal(section.props['data-dsh-chat-collapsed'], 'true')
  assert.equal(toggle.props['aria-expanded'], false)
  assert.equal(toggle.props['aria-label'], '展开聊天会话')
  assert.equal(toggle.props.title, '展开聊天会话')
  assert.equal(bodyOf(nodes).props.hidden, true)
  assert.equal(bodyOf(nodes).children.length, 0)
  assert.equal(nodes.some(node => node.props['data-dsh-chat-list'] !== undefined), false)
  assert.equal(nodes.some(node => node.props['data-session-mode'] === 'chat'), false)
  assert.equal(storage.getItem(internals.COLLAPSED_STORAGE_KEY), '1')

  // A fresh mount (for example after reloading the web view) restores the
  // collapsed state from the optional browser storage.
  const second = loadClient({}, { stateful: true, storage })
  const EnhancedAgain = second.internals.createEnhancedComponent(
    NativeBrowser, {}, second.internals.fallbackTranslator('zh-CN'),
  )
  nodes = second.render(EnhancedAgain(rawProps))
  section = sectionOf(nodes)
  toggle = findButton(nodes, 'data-dsh-chat-collapse-toggle')
  assert.equal(section.props['data-dsh-chat-collapsed'], 'true')
  assert.equal(toggle.props['aria-expanded'], false)
  assert.equal(bodyOf(nodes).props.hidden, true)
  assert.equal(nodes.some(node => node.props['data-dsh-chat-list'] !== undefined), false)

  toggle.props.onClick()
  nodes = second.render(EnhancedAgain(rawProps))
  section = sectionOf(nodes)
  toggle = findButton(nodes, 'data-dsh-chat-collapse-toggle')
  assert.equal(section.props['data-dsh-chat-collapsed'], undefined)
  assert.equal(toggle.props['aria-expanded'], true)
  assert.equal(toggle.props['aria-label'], '收起聊天会话')
  assert.equal(bodyOf(nodes).props.hidden, false)
  assert.equal(nodes.some(node => node.props['data-dsh-chat-list'] !== undefined), true)
  assert.equal(storage.getItem(internals.COLLAPSED_STORAGE_KEY), null)
})

test('search and new chat expand a collapsed chat section and unavailable storage is non-fatal', () => {
  const storage = memoryStorage()
  const loaded = loadClient({}, { stateful: true, storage })
  const { internals, render } = loaded
  const { sessions, workspaces } = makeFixture()
  const calls = { start: [] }
  function NativeBrowser() { return null }
  const rawProps = {
    wide: true,
    useSessions: selector => selector(sessions),
    useWorkspaces: selector => selector(workspaces),
    startSession: (...args) => calls.start.push(args),
    open() {},
    searchSessions: async () => ({ items: [], hasMore: false }),
    searchResultLimit: 10,
  }
  const Enhanced = internals.createEnhancedComponent(
    NativeBrowser, {}, internals.fallbackTranslator('zh-CN'),
  )
  const findButton = (nodes, attribute) => nodes.find(node => (
    node.type === 'button' && node.props[attribute] !== undefined
  ))
  const sectionOf = nodes => nodes.find(node => node.props['data-dsh-chat-section'] !== undefined)
  const bodyOf = nodes => nodes.find(node => node.props.id === 'dsh-chat-section-body')

  let nodes = render(Enhanced(rawProps))
  findButton(nodes, 'data-dsh-chat-collapse-toggle').props.onClick()
  nodes = render(Enhanced(rawProps))
  assert.equal(sectionOf(nodes).props['data-dsh-chat-collapsed'], 'true')
  assert.equal(storage.getItem(internals.COLLAPSED_STORAGE_KEY), '1')

  // Opening the magnifier from the collapsed state reveals the section and
  // clears the remembered collapsed preference.
  findButton(nodes, 'data-dsh-global-search-trigger').props.onClick()
  nodes = render(Enhanced(rawProps))
  assert.equal(sectionOf(nodes).props['data-dsh-chat-collapsed'], undefined)
  assert.equal(bodyOf(nodes).props.hidden, false)
  assert.equal(findButton(nodes, 'data-dsh-global-search-trigger').props['aria-expanded'], true)
  assert.equal(nodes.some(node => node.props['data-dsh-global-search'] !== undefined), true)
  assert.equal(storage.getItem(internals.COLLAPSED_STORAGE_KEY), null)

  findButton(nodes, 'data-dsh-search-clear').props.onClick({ stopPropagation() {} })
  nodes = render(Enhanced(rawProps))
  assert.equal(findButton(nodes, 'data-dsh-global-search-trigger').props['aria-expanded'], false)
  findButton(nodes, 'data-dsh-chat-collapse-toggle').props.onClick()
  nodes = render(Enhanced(rawProps))
  assert.equal(sectionOf(nodes).props['data-dsh-chat-collapsed'], 'true')

  // Starting a new chat while collapsed shows the new draft's section.
  findButton(nodes, 'data-dsh-new-chat').props.onClick()
  nodes = render(Enhanced(rawProps))
  assert.equal(sectionOf(nodes).props['data-dsh-chat-collapsed'], undefined)
  assert.equal(bodyOf(nodes).props.hidden, false)
  assert.equal(calls.start.length, 1)
  assert.equal(calls.start[0][0], undefined)
  assert.equal(calls.start[0][1].agentPreset, 'chat')
  assert.equal(nodes.some(node => node.props['data-dsh-chat-list'] !== undefined), true)
  assert.equal(storage.getItem(internals.COLLAPSED_STORAGE_KEY), null)

  // Browsers with a blocked storage area still get an in-memory collapse.
  const blocked = {
    getItem() { throw new Error('storage disabled') },
    setItem() { throw new Error('storage disabled') },
    removeItem() { throw new Error('storage disabled') },
  }
  const fallback = loadClient({}, { stateful: true, storage: blocked })
  const EnhancedFallback = fallback.internals.createEnhancedComponent(
    NativeBrowser, {}, fallback.internals.fallbackTranslator('en-US'),
  )
  let fallbackNodes = fallback.render(EnhancedFallback(rawProps))
  assert.equal(sectionOf(fallbackNodes).props['data-dsh-chat-collapsed'], undefined)
  let fallbackToggle = findButton(fallbackNodes, 'data-dsh-chat-collapse-toggle')
  assert.equal(fallbackToggle.props['aria-label'], 'Collapse chat sessions')
  assert.doesNotThrow(() => fallbackToggle.props.onClick())
  fallbackNodes = fallback.render(EnhancedFallback(rawProps))
  assert.equal(sectionOf(fallbackNodes).props['data-dsh-chat-collapsed'], 'true')
  fallbackToggle = findButton(fallbackNodes, 'data-dsh-chat-collapse-toggle')
  assert.equal(fallbackToggle.props['aria-label'], 'Expand chat sessions')
  assert.equal(bodyOf(fallbackNodes).props.hidden, true)
  assert.doesNotThrow(() => fallbackToggle.props.onClick())
  fallbackNodes = fallback.render(EnhancedFallback(rawProps))
  assert.equal(sectionOf(fallbackNodes).props['data-dsh-chat-collapsed'], undefined)
  assert.equal(bodyOf(fallbackNodes).props.hidden, false)
})

test('install follows the live winner, restores replaced entries, adopts a hot-reloaded wrapper, and tolerates unwritable entries', () => {
  const { internals } = loadClient()
  const { ENHANCED_MARK, ORIGINAL_MARK, WORKSPACE_SLOT } = internals
  const Native = function NativeA() {}
  const Alt = function NativeB() {}
  const entries = [{ component: Native }]
  let winners = entries.slice()
  const listeners = new Set()
  const ctx = {
    slots: {
      entriesOfSlot(key) { assert.equal(key, WORKSPACE_SLOT); return winners.slice() },
      subscribe(key, listener) { assert.equal(key, WORKSPACE_SLOT); listeners.add(listener); return () => listeners.delete(listener) },
    },
  }
  const translate = internals.fallbackTranslator('zh-CN')
  const dispose = internals.installNativeSidebar(ctx, translate)

  const firstWrapper = entries[0].component
  assert.notEqual(firstWrapper, Native)
  assert.equal(firstWrapper[ENHANCED_MARK], true)
  assert.equal(firstWrapper[ORIGINAL_MARK], Native)

  // Repeated notifications must not stack wrappers.
  for (const listener of listeners) listener()
  assert.equal(entries[0].component, firstWrapper)

  // Native entry replaced by another registration: old one is restored, new one wrapped.
  const second = { component: Alt }
  winners = [second]
  for (const listener of listeners) listener()
  assert.equal(entries[0].component, Native)
  const secondWrapper = second.component
  assert.notEqual(secondWrapper, Alt)
  assert.equal(secondWrapper[ORIGINAL_MARK], Alt)

  // Hot reload: the wrapper left by an older module is unwrapped and our
  // wrapper wraps the underlying native component instead of stacking.
  const oldHotWrapper = function OldHotWrapper() {}
  oldHotWrapper[ENHANCED_MARK] = true
  oldHotWrapper[ORIGINAL_MARK] = Alt
  const hotEntry = { component: oldHotWrapper }
  winners = [hotEntry]
  for (const listener of listeners) listener()
  assert.notEqual(hotEntry.component, oldHotWrapper)
  assert.equal(hotEntry.component[ORIGINAL_MARK], Alt)
  assert.equal(second.component, Alt)

  // Non-writable native entries are left untouched (no throwing into the shell).
  const frozen = {}
  Object.defineProperty(frozen, 'component', { value: Alt, writable: false, configurable: false, enumerable: true })
  winners = [frozen]
  assert.doesNotThrow(() => { for (const listener of listeners) listener() })
  assert.equal(frozen.component, Alt)
  assert.equal(hotEntry.component, Alt)
  assert.equal(shadowedCount(), 0)

  dispose()
  assert.equal(listeners.size, 0)
  assert.equal(frozen.component, Alt)

  function shadowedCount() {
    return [entries[0], second, hotEntry, frozen].filter(entry => entry.component?.[ENHANCED_MARK] === true).length
  }
})

test('apply registers locale and styles, installs the wrapper, and unmount restores native UI and removes its styles', () => {
  const styleNodes = new Set()
  const document = {
    createElement(tag) {
      assert.equal(tag, 'style')
      const node = {
        tagName: 'STYLE', id: '', textContent: '',
        remove() { styleNodes.delete(node) },
      }
      return node
    },
    head: {
      appendChild(node) { styleNodes.add(node); return node },
    },
  }
  const { plugin, internals, React } = loadClient({ document })
  const Native = function NativeSidebar() { return null }
  const entries = [{ component: Native }]
  let winners = entries.slice()
  const listeners = new Set()
  const state = { disposeFns: [], labels: [], registered: undefined, styleCountAtApply: 0 }
  const ctx = {
    effect(factory, label) {
      state.labels.push(label)
      const dispose = factory()
      if (typeof dispose === 'function') state.disposeFns.push(dispose)
    },
    locale: {
      register(ns, dictionaries) {
        state.registered = { ns, dictionaries }
        return () => { state.registered = undefined }
      },
      bind(ns) {
        return (key) => state.registered?.dictionaries?.zh?.[key] ?? key
      },
    },
    slots: {
      entriesOfSlot() { return winners.slice() },
      subscribe(key, listener) { listeners.add(listener); return () => listeners.delete(listener) },
      register() { throw new Error('the plugin must not register a competing sidebar slot') },
      inject() { throw new Error('the plugin must not inject a competing sidebar slot') },
    },
    get() { return undefined },
  }
  plugin.apply(ctx)
  assert.deepEqual([...state.labels], [
    'dsh-chat-sidebar: locale',
    'dsh-chat-sidebar: styles',
    'dsh-chat-sidebar: native workspace browser',
  ])
  assert.equal(state.registered.ns, 'dsh-chat-sidebar')
  assert.equal(state.registered.dictionaries.zh.chat, '聊天')
  assert.equal(state.registered.dictionaries.en.chat, 'Chats')
  assert.equal(styleNodes.size, 1)
  const style = [...styleNodes][0]
  assert.equal(style.id, 'dsh-chat-sidebar-styles')
  assert.doesNotMatch(style.textContent, /\.dcs-search-entry\{/)
  assert.match(style.textContent, /\.dcs-search-shell\{/)
  assert.match(style.textContent, /\.dcs-search-shell\.dcs-search-shell-expanded\{[^}]*height:32px/)
  assert.match(style.textContent, /\.dcs-search-slot\{[^}]*max-width:28px/)
  assert.match(style.textContent, /\.dcs-search-slot\.dcs-search-slot-expanded\{[^}]*max-width:100%/)
  assert.match(style.textContent, /\.dcs-header-title\{[^}]*transition:max-width 180ms/)
  assert.match(style.textContent, /\.dcs-header-actions\{[^}]*transition:max-width 180ms/)
  assert.match(style.textContent, /\.dcs-panel \.dcs-svg\{[^}]*!important/)
  assert.equal(style.textContent.includes('[data-sidebar-workspace-header]>div:first-of-type button[aria-expanded]{display:none!important}'), true)

  const a = entries[0].component
  assert.notEqual(a, Native)
  assert.equal(a[internals.ORIGINAL_MARK], Native)
  // Applying a second plugin instance while the first is alive replaces the
  // wrapper around the original instead of wrapping our own wrapper.
  plugin.apply(ctx)
  assert.equal(styleNodes.size, 2)
  const b = entries[0].component
  assert.notEqual(b, a)
  assert.equal(b[internals.ORIGINAL_MARK], Native)

  while (state.disposeFns.length > 0) state.disposeFns.pop()()
  assert.equal(entries[0].component, Native)
  assert.equal(listeners.size, 0)
  assert.equal(styleNodes.size, 0)
  assert.equal(state.registered, undefined)
})

test('installer is a no-op when the slot registry surface is missing or refuses subscription', () => {
  const { internals } = loadClient()
  const Native = function NativeSidebar() { return null }
  const originalWarn = console.warn
  const warnings = []
  console.warn = (...args) => warnings.push(args.join(' '))
  try {
    const noop = internals.installNativeSidebar({}, internals.fallbackTranslator('en'))
    assert.equal(typeof noop, 'function')
    assert.doesNotThrow(() => noop())

    const entries = [{ component: Native }]
    const ctx = {
      slots: {
        entriesOfSlot() { return entries },
        subscribe() { throw new Error('not supported') },
      },
    }
    const dispose = internals.installNativeSidebar(ctx, internals.fallbackTranslator('en'))
    assert.equal(entries[0].component, Native)
    assert.doesNotThrow(() => dispose())
    assert.ok(warnings.length >= 2)
  } finally {
    console.warn = originalWarn
  }
})

test('translator prefers the live locale binding and falls back to bundled dictionaries', () => {
  const { internals } = loadClient()
  let language = 'zh'
  const translator = internals.makeTranslator({
    locale: {
      bind(ns) {
        assert.equal(ns, 'dsh-chat-sidebar')
        return (key) => (language === 'zh' ? internals.ZH : internals.EN)[key] ?? key
      },
    },
  })
  assert.equal(translator('chat'), '聊天')
  language = 'en'
  assert.equal(translator('chat'), 'Chats')
  assert.equal(internals.fallbackTranslator('zh-CN')('searchMore'), internals.ZH.searchMore)
  assert.equal(internals.fallbackTranslator('en-US')('noChats'), 'No chat sessions yet')
  assert.equal(internals.fallbackTranslator('zh-CN')('missing.key'), 'missing.key')
})

test('chat header and rows use native workspace typography, indentation and compact time labels', () => {
  const { internals } = loadClient()
  const css = internals.CSS
  assert.match(css, /\.dcs-panel\{[^}]*padding:0\}/)
  assert.match(css, /\.dcs-header\{[^}]*padding:0 1px 0 var\(--dsh-sidebar-row-padding,12px\)/)
  assert.match(css, /\.dcs-header\{[^}]*font-size:14px;font-weight:400;line-height:20px/)
  assert.match(css, /\.dcs-row\{[^}]*border-inline:var\(--dsh-sidebar-paint-inset,3px\) solid transparent/)
  assert.match(css, /\.dcs-row\{[^}]*padding:0 8px;padding-inline-start:calc\(var\(--dsh-sidebar-row-padding,12px\) - var\(--dsh-sidebar-paint-inset,3px\) \+ var\(--dsh-workspace-indent,0px\)\)/)
  assert.match(css, /\.dcs-row\{[^}]*color:var\(--dsw-alias-label-primary,inherit\)/)
  assert.match(css, /\.dcs-row\{[^}]*font-size:14px;font-weight:400;line-height:20px/)
  assert.match(css, /\.dcs-row-active\{[^}]*font-weight:400\}/)
  assert.match(css, /\.dcs-row-slot\{[^}]*width:16px;height:20px/)
  assert.match(css, /\.dcs-row-title\{[^}]*margin:0 12px 0 var\(--dsh-sidebar-label-gap,6px\)/)
  assert.match(css, /\.dcs-row-time\{[^}]*font-size:10px;font-weight:400;line-height:16px/)
  assert.match(css, /\.dcs-header-toggle\{display:inline-flex;align-items:center;gap:1px;height:24px/)
  assert.match(css, /\.dcs-collapse-chevron\{[^}]*transition:transform 150ms/)
  assert.match(css, /\.dcs-panel\[data-dsh-chat-collapsed="true"\] \.dcs-collapse-chevron\{transform:rotate\(-90deg\)\}/)
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)\{\.dcs-collapse-chevron\{transition:none\}\}/)
  assert.match(css, /\.dcs-chat-body\[hidden\]\{display:none!important\}/)

  const now = Date.UTC(2026, 11, 22, 10)
  const bucket = (offset) => ({ ...internals.relativeTimeBucket(now - offset, now) })
  assert.deepEqual(bucket(30_000), { unit: 'now', n: 0 })
  assert.deepEqual(bucket(5 * 60_000 + 5_000), { unit: 'minutes', n: 5 })
  assert.deepEqual(bucket(2 * 3_600_000 + 5_000), { unit: 'hours', n: 2 })
  assert.deepEqual(bucket(3 * 86_400_000 + 5_000), { unit: 'days', n: 3 })
  assert.deepEqual(bucket(90 * 86_400_000), { unit: 'months', n: 3 })
  assert.deepEqual(bucket(400 * 86_400_000), { unit: 'years', n: 1 })

  const zh = internals.fallbackTranslator('zh-CN')
  const en = internals.fallbackTranslator('en-US')
  assert.equal(internals.formatRowTime(now - 30_000, now, zh), '刚刚')
  assert.equal(internals.formatRowTime(now - 5 * 60_000 - 10, now, zh), '5分钟')
  assert.equal(internals.formatRowTime(now - 2 * 3_600_000 - 10, now, zh), '2小时')
  assert.equal(internals.formatRowTime(now - 3 * 86_400_000 - 10, now, en), '3d')
  assert.equal(internals.formatRowTime(now - 400 * 86_400_000, now, en), '1y')
  assert.equal(internals.formatRowTime(now - 30_000, now, en), 'now')
})

test('chat rows render native-like leading slot, time, pin and native menu/action slots', () => {
  const { internals, React, render } = loadClient()
  const h = React.createElement
  const now = Date.now()
  const sessions = {
    phase: 'ready',
    ids: ['c1', 'blank', 'mig'],
    byId: {
      c1: {
        id: 'c1', title: 'Chat one', updatedAt: now - (5 * 60_000 + 10_000),
        origin: 'user', projectionValues: { agentPreset: 'chat' }, formatStatus: 'ready',
      },
      blank: {
        id: 'blank', title: '', blank: true, updatedAt: now, origin: 'user',
        projectionValues: { agentPreset: 'chat' }, retainedBy: { mainView: 1 },
      },
      mig: {
        id: 'mig', title: 'Migrating chat', updatedAt: now, origin: 'user',
        projectionValues: { agentPreset: 'chat' }, formatStatus: 'migration-required',
      },
    },
  }
  const workspaces = { phase: 'ready', items: [], archivedSessionIds: [], pinnedSessionIds: ['c1'] }
  const calls = { trigger: [], factory: [], slots: [], open: [], menuOpens: 0, prevented: 0 }
  let openedMenu = 'some-other-row'
  const useContextMenu = () => ({
    getTriggerProps(target, handlers = {}, opener) {
      calls.trigger.push({ target, opener })
      return {
        onContextMenu() { calls.menuOpens += 1 },
        onKeyDown(event) { if (typeof handlers.onKeyDown === 'function') handlers.onKeyDown(event) },
      }
    },
  })
  const useContextMenuOpener = (selector) => selector(openedMenu)
  const renderSlot = (name, slotProps) => {
    calls.slots.push({ name, slotProps })
    if (name === 'sidebar.session.row.trailing') {
      return h('span', { key: 'trailing', 'data-native-trailing': slotProps.sessionId })
    }
    if (name === 'sidebar.workspaces.session.row.action') {
      return h('button', { key: 'quick', type: 'button', 'data-native-quick-action': slotProps.sessionId })
    }
    return null
  }
  const renderFactorySlot = (name, factoryProps) => {
    calls.factory.push({ name, factoryProps })
    return h('button', {
      key: 'native-menu', type: 'button', 'data-native-menu-trigger': factoryProps.target.value.sessionId,
      onClick() { calls.open.push('menu:' + factoryProps.target.value.sessionId) },
    })
  }
  function NativeBrowser() { return null }
  const rawProps = {
    wide: true,
    useSessions: (selector) => selector(sessions),
    useWorkspaces: (selector) => selector(workspaces),
    actions: {},
    startSession() {},
    open(id) { calls.open.push(id) },
    notifyArchivedNotOpenable() {},
    searchSessions: async () => ({ items: [], hasMore: false }),
    searchResultLimit: 10,
    useContextMenu,
    useContextMenuOpener,
    renderSlot,
    renderFactorySlot,
  }
  const t = internals.fallbackTranslator('zh-CN')
  const Enhanced = internals.createEnhancedComponent(NativeBrowser, {}, t)
  const nodes = render(h(Enhanced, rawProps))
  const rows = nodes.filter(node => node.props['data-session-mode'] === 'chat')
  assert.deepEqual(rows.map(row => row.props['data-session-id']), ['blank', 'c1', 'mig'])

  const row = rows.find(item => item.props['data-session-id'] === 'c1')
  assert.equal(row.type, 'div')
  assert.equal(row.props.role, 'treeitem')
  assert.equal(row.props.tabIndex, 0)
  assert.equal(row.props['aria-selected'], false)
  assert.equal(row.props['aria-disabled'], undefined)
  assert.ok(!row.props.className.split(' ').includes('dcs-row-active'))
  assert.equal(typeof row.props.onContextMenu, 'function')
  const rowNodes = hostNodes(row, React)
  assert.ok(rowNodes.some(node => typeof node.props?.className === 'string' && node.props.className.split(' ').includes('dcs-row-slot')))
  assert.equal(textOf(rowNodes.find(node => node.props?.className === 'dcs-row-title')), 'Chat one')
  assert.equal(textOf(rowNodes.find(node => node.props?.className === 'dcs-row-time')), '5分钟')
  assert.ok(rowNodes.some(node => node.props?.className === 'dcs-row-resting'))
  assert.ok(rowNodes.some(node => node.props?.['data-native-trailing'] === 'c1'))
  assert.ok(rowNodes.some(node => node.props?.role === 'img' && node.props['aria-label'] === '已置顶'))
  assert.ok(rowNodes.some(node => node.props?.['data-native-quick-action'] === 'c1'))
  const menuButton = rowNodes.find(node => node.props?.['data-native-menu-trigger'] !== undefined)
  assert.equal(menuButton.props['data-native-menu-trigger'], 'c1')
  assert.equal(calls.trigger[0].target.kind, 'session')
  assert.equal(calls.trigger[0].target.value.sessionId, 'c1')
  assert.equal(calls.trigger[0].opener, 'dcs-chat-row:c1')
  assert.equal(calls.factory[0].name, 'contextMenu.button')
  assert.equal(calls.factory[0].factoryProps.target.value.sessionId, 'c1')
  assert.equal(calls.factory[0].factoryProps.label, '会话“Chat one”的操作')
  assert.equal(calls.factory[0].factoryProps.size, 'row')
  assert.equal(calls.factory[0].factoryProps.opener, 'dcs-chat-row:c1')
  assert.ok(calls.slots.some(call => call.name === 'sidebar.session.row.trailing' && call.slotProps.sessionId === 'c1'))
  assert.ok(calls.slots.some(call => call.name === 'sidebar.workspaces.session.row.action' && call.slotProps.sessionId === 'c1' && call.slotProps.displayTitle === 'Chat one'))

  row.props.onClick()
  assert.equal(calls.open.at(-1), 'c1')
  const enter = { key: 'Enter', target: row, currentTarget: row, preventDefault() { calls.prevented += 1 } }
  row.props.onKeyDown(enter)
  assert.equal(calls.prevented, 1)
  assert.equal(calls.open.at(-1), 'c1')
  const beforeModifier = calls.open.length
  row.props.onKeyDown({ ...enter, ctrlKey: true })
  assert.equal(calls.open.length, beforeModifier)
  row.props.onContextMenu()
  assert.equal(calls.menuOpens, 1)

  const blank = rows.find(item => item.props['data-session-id'] === 'blank')
  assert.equal(blank.props['aria-selected'], true)
  assert.ok(blank.props.className.split(' ').includes('dcs-row-active'))
  const blankNodes = hostNodes(blank, React)
  assert.equal(textOf(blankNodes.find(node => node.props?.className === 'dcs-row-title')), '新会话')
  assert.ok(!blankNodes.some(node => node.props?.className === 'dcs-row-time'))
  assert.ok(!blankNodes.some(node => node.props?.className === 'dcs-row-actions'))
  assert.ok(!calls.trigger.some(call => call.target?.value?.sessionId === 'blank'))

  const beforeDisabled = calls.open.length
  const mig = rows.find(item => item.props['data-session-id'] === 'mig')
  assert.equal(mig.props['aria-disabled'], 'true')
  assert.equal(mig.props.tabIndex, -1)
  assert.equal(typeof mig.props.onContextMenu, 'function')
  assert.ok(calls.trigger.some(call => call.target?.value?.sessionId === 'mig'))
  mig.props.onClick()
  assert.equal(calls.open.length, beforeDisabled)
  assert.ok(hostNodes(mig, React).some(node => node.props?.['data-native-menu-trigger'] !== undefined))
  assert.ok(hostNodes(mig, React).some(node => node.props?.['data-native-quick-action'] === 'mig'))

  openedMenu = 'dcs-chat-row:c1'
  const menuNodes = render(h(Enhanced, rawProps))
  const menuRow = menuNodes.find(node => node.props['data-session-id'] === 'c1' && node.type === 'div')
  assert.ok(menuRow.props.className.split(' ').includes('dcs-row-menu-open'))
  assert.equal(typeof menuRow.props.onContextMenu, 'function')
  assert.equal(menuRow.props.onContextMenu(), undefined)
})
