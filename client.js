/**
 * Client half of the chat sidebar bundle (v0.2.x).
 *
 * The native WorkspaceBrowser owns every advanced workspace affordance:
 * rename, pin, archive, fork, drag ordering, workspace dialogs and its own
 * search. Replacing that component meant reimplementing all of it. This
 * version instead keeps the native component and only:
 *   1. adds a chat-mode section above it;
 *   2. feeds the native component a view of the session snapshot with chat
 *      rows removed, so the native list, counts and search contain only the
 *      workspace / other-mode sessions;
 *   3. adds its own global search entry over the unfiltered snapshots.
 *   4. lets the user collapse and re-expand the chat section independently
 *      of the native workspace area.
 *
 * The integration deliberately uses a single, narrow seam: the live winning
 * entry of `sidebar.workspaces` is wrapped through the slot registry's public
 * `entriesOfSlot` / `subscribe` API. All original props and child slots stay
 * untouched. If that public surface ever disappears, the wrapper leaves the
 * native sidebar alone instead of patching DOM or registering a replacement.
 * The patched component property is restored by the plugin's disposer and
 * whenever the winning slot entry changes.
 *
 * @module @local/dsh-chat-sidebar/client
 */

window.__ModuleLoader__.load({
  id: '@local/dsh-chat-sidebar',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const Fragment = React.Fragment
    const useCallback = React.useCallback
    const useEffect = React.useEffect
    const useMemo = React.useMemo
    const useRef = React.useRef
    const useState = React.useState

    const NAMESPACE = 'dsh-chat-sidebar'
    const STYLE_ID = 'dsh-chat-sidebar-styles'
    const WORKSPACE_SLOT = 'sidebar.workspaces'
    const CHAT_PRESET = 'chat'
    const SEARCH_DEBOUNCE_MS = 250
    const SEARCH_RESULT_LIMIT = 40
    const MAX_QUERY_LENGTH = 500
    const COLLAPSED_STORAGE_KEY = 'dsh-chat-sidebar:chat-collapsed'
    const ENHANCED_MARK = '__dshChatSidebarEnhanced'
    const ORIGINAL_MARK = '__dshChatSidebarOriginal'

    const ZH = {
      chat: '聊天',
      chatAria: '聊天模式会话',
      collapseChat: '收起聊天会话',
      expandChat: '展开聊天会话',
      newChat: '新建聊天',
      noChats: '还没有聊天会话',
      loading: '正在加载会话…',
      running: '运行中',
      untitled: '未命名会话',
      unnamedWorkspace: '未命名工作区',
      globalSearch: '搜索全部会话',
      searchPlaceholder: '搜索全部会话…',
      closeSearch: '关闭搜索',
      clearSearch: '清除搜索',
      searchHint: '输入标题、工作区、会话 ID 或关键词，查找全部模式的会话。',
      searchEmpty: '没有匹配的会话',
      searchLoading: '正在搜索…',
      searchError: '内容搜索暂不可用，已显示本地匹配结果。',
      searchMore: '还有更多结果，请输入更精确的关键词缩小范围。',
      globalResults: '全局搜索结果',
      tagChat: '聊天',
      tagOther: '其他',
      tagArchived: '已归档',
      sessionActions: '会话“{name}”的操作',
      pinned: '已置顶',
      sessionNew: '新会话',
      timeNow: '刚刚',
      timeMinutes: '{n}分钟',
      timeHours: '{n}小时',
      timeDays: '{n}天',
      timeMonths: '{n}个月',
      timeYears: '{n}年',
    }

    const EN = {
      chat: 'Chats',
      chatAria: 'Chat mode sessions',
      collapseChat: 'Collapse chat sessions',
      expandChat: 'Expand chat sessions',
      newChat: 'New chat',
      noChats: 'No chat sessions yet',
      loading: 'Loading sessions…',
      running: 'Running',
      untitled: 'Untitled session',
      unnamedWorkspace: 'Untitled workspace',
      globalSearch: 'Search all sessions',
      searchPlaceholder: 'Search all sessions…',
      closeSearch: 'Close search',
      clearSearch: 'Clear search',
      searchHint: 'Search chat and other-mode sessions by title, workspace, ID, or keyword.',
      searchEmpty: 'No matching sessions',
      searchLoading: 'Searching…',
      searchError: 'Content search is unavailable. Showing local matches.',
      searchMore: 'More results are available. Refine your query to narrow them down.',
      globalResults: 'Global search results',
      tagChat: 'Chat',
      tagOther: 'Other',
      tagArchived: 'Archived',
      sessionActions: 'Session actions for {name}',
      pinned: 'Pinned',
      sessionNew: 'New session',
      timeNow: 'now',
      timeMinutes: '{n}min',
      timeHours: '{n}h',
      timeDays: '{n}d',
      timeMonths: '{n}mo',
      timeYears: '{n}y',
    }

    const CSS = [
      '.dcs-panel{display:flex;flex-direction:column;flex:none;min-width:0;box-sizing:border-box;padding:0}',
      '.dcs-panel *{box-sizing:border-box}',
      '.dcs-panel .dcs-svg{display:block!important;flex:none!important;width:var(--dcs-icon-size,16px)!important;height:var(--dcs-icon-size,16px)!important;min-width:var(--dcs-icon-size,16px)!important;min-height:var(--dcs-icon-size,16px)!important;overflow:visible}',
      '/* The workspace search shortcut still works: only its resting icon trigger is hidden. Its first header div remains, so native layout and Ctrl+K expansion are unchanged. */',
      '[data-sidebar-workspace-header]>div:first-of-type button[aria-expanded]{display:none!important}',
      '.dcs-header{display:flex;align-items:center;justify-content:flex-end;flex:none;gap:4px;height:36px;margin-right:-4px;padding:0 1px 0 var(--dsh-sidebar-row-padding,12px);border-radius:var(--dsw-radius-md,8px);overflow:hidden;color:var(--dsw-alias-label-tertiary,#8a8a8a);font-size:14px;font-weight:400;line-height:20px;user-select:none}',
      '.dcs-header.dcs-search-motion{transition:margin-right 180ms var(--ds-ease-in-out,ease-in-out),padding-left 180ms var(--ds-ease-in-out,ease-in-out),padding-right 180ms var(--ds-ease-in-out,ease-in-out),gap 180ms var(--ds-ease-in-out,ease-in-out)}',
      '.dcs-header-title{position:relative;left:-1px;flex:none;min-width:0;max-width:45%;overflow:hidden;white-space:nowrap;line-height:20px;opacity:1;visibility:visible;transform:translateX(0);transition:max-width 180ms var(--ds-ease-in-out,ease-in-out),margin-right 180ms var(--ds-ease-in-out,ease-in-out),opacity 120ms var(--ds-ease-in-out,ease-in-out),transform 180ms var(--ds-ease-in-out,ease-in-out),visibility 0s linear}',
      '.dcs-header-title.dcs-header-title-hidden{max-width:0;margin-right:-4px;opacity:0;transform:translateX(-4px);visibility:hidden;transition-delay:0s,0s,0s,0s,180ms}',
      '.dcs-header-toggle{display:inline-flex;align-items:center;gap:1px;height:24px;margin:0;padding:0 3px 0 0;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:inherit;font:inherit;line-height:20px;white-space:nowrap;cursor:pointer}',
      '.dcs-header-toggle:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14));color:var(--dsw-alias-label-primary,inherit)}',
      '.dcs-header-toggle:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#5b8def);outline-offset:-2px}',
      '.dcs-collapse-chevron{display:inline-flex;flex:none;align-items:center;justify-content:center;width:14px;height:14px;color:var(--dsw-alias-label-caption,var(--dsw-alias-label-tertiary,#8a8a8a));transition:transform 150ms var(--ds-ease-in-out,ease-in-out)}',
      '.dcs-header-toggle:hover .dcs-collapse-chevron{color:inherit}',
      '.dcs-panel[data-dsh-chat-collapsed="true"] .dcs-collapse-chevron{transform:rotate(-90deg)}',
      '@media(prefers-reduced-motion:reduce){.dcs-collapse-chevron{transition:none}}',
      '.dcs-header-actions{display:flex;flex:none;align-items:center;gap:4px;max-width:28px;opacity:1;overflow:hidden;visibility:visible;transform:translateX(0);transition:max-width 180ms var(--ds-ease-in-out,ease-in-out),opacity 120ms var(--ds-ease-in-out,ease-in-out),transform 180ms var(--ds-ease-in-out,ease-in-out),visibility 0s linear}',
      '.dcs-header-actions.dcs-header-actions-hidden{max-width:0;opacity:0;transform:translateX(4px);visibility:hidden;pointer-events:none;transition-delay:0s,0s,0s,180ms}',
      '.dcs-header.dcs-search-open{gap:0;margin-right:0;padding-left:calc(var(--dsh-sidebar-paint-inset,3px) + 1px);padding-right:calc(var(--dsh-sidebar-paint-inset,3px) + 1px)}',
      '.dcs-search-slot{display:flex;flex:1 1 auto;align-items:center;min-width:0;max-width:28px;margin-left:auto;padding-left:0;box-sizing:border-box;transition:max-width 180ms var(--ds-ease-in-out,ease-in-out),padding-left 180ms var(--ds-ease-in-out,ease-in-out)}',
      '.dcs-search-slot.dcs-search-slot-expanded{max-width:100%;padding-left:0}',
      '.dcs-icon-btn{display:inline-flex;flex:none;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:inherit;font:inherit;line-height:1;cursor:pointer;opacity:.78;transition:background-color .12s ease,opacity .12s ease,color .12s ease}',
      '.dcs-icon-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14));color:var(--dsw-alias-label-primary,inherit);opacity:1}',
      '.dcs-icon-btn:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#5b8def);outline-offset:-2px;opacity:1}',
      '.dcs-search-shell{display:flex;flex:none;align-items:center;gap:0;width:100%;height:28px;margin:0;padding:0;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-secondary,#6f6f6f);cursor:text;overflow:hidden;transition:height 180ms var(--ds-ease-in-out,ease-in-out),padding 180ms var(--ds-ease-in-out,ease-in-out),border-color 180ms var(--ds-ease-in-out,ease-in-out),background-color 180ms var(--ds-ease-in-out,ease-in-out)}',
      '.dcs-search-shell.dcs-search-shell-expanded{height:32px;margin-inline:0;padding:0 4px 0 0;border:0.5px solid var(--dsw-alias-border-l4,rgba(128,128,128,.24));border-radius:var(--dsw-radius-md,8px);background:transparent;color:var(--dsw-alias-label-tertiary,#8a8a8a)}',
      '.dcs-search-button{display:inline-flex;flex:none;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:inherit;font:inherit;line-height:1;cursor:pointer}',
      '.dcs-search-shell:not(.dcs-search-shell-expanded) .dcs-search-button:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14))}',
      '.dcs-search-shell.dcs-search-shell-expanded .dcs-search-button{height:32px;background:transparent}',
      '.dcs-search-button:focus-visible,.dcs-search-clear:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#5b8def));outline-offset:-2px}',
      '.dcs-search-clear{display:inline-flex;flex:none;align-items:center;justify-content:center;width:24px;height:24px;padding:0;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-secondary,#6f6f6f);cursor:pointer;transition:background-color .12s ease}',
      '.dcs-search-clear:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14))}',
      '.dcs-chat-body[hidden]{display:none!important}',
      '.dcs-chat-list{display:flex;flex-direction:column;gap:1px;min-width:0;max-height:min(34vh,320px);overflow-y:auto;overflow-x:hidden;padding-bottom:2px;scrollbar-gutter:stable}',
      '.dcs-row{display:flex;align-items:center;gap:0;width:100%;height:32px;min-width:0;box-sizing:border-box;padding:0 8px;padding-inline-start:calc(var(--dsh-sidebar-row-padding,12px) - var(--dsh-sidebar-paint-inset,3px) + var(--dsh-workspace-indent,0px));border:0;border-inline:var(--dsh-sidebar-paint-inset,3px) solid transparent;border-radius:var(--dsw-radius-md,8px);background-color:transparent;background-clip:padding-box;color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:14px;font-weight:400;line-height:20px;text-align:left;cursor:pointer;outline:none;-webkit-user-select:none;user-select:none}',
      '@media(hover:hover){.dcs-row:hover{background-color:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12))}}',
      '.dcs-row:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#5b8def);outline-offset:-2px}',
      '.dcs-row:disabled,.dcs-row[aria-disabled="true"]{opacity:.5;cursor:default}',
      '.dcs-row-active{background-color:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12));color:var(--dsw-alias-label-primary,inherit);font-weight:400}',
      '.dcs-row-slot{display:inline-flex;flex:none;align-items:center;justify-content:center;width:16px;height:20px;color:var(--dsw-alias-label-tertiary,#8a8a8a)}',
      '.dcs-row-title{flex:1 1 0%;min-width:0;margin:0 12px 0 var(--dsh-sidebar-label-gap,6px);overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:14px;font-weight:400;line-height:20px}',
      '.dcs-status-dot{flex:none;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-business-primary,#4f8cff);box-shadow:0 0 0 2px rgba(79,140,255,.16)}',
      '.dcs-row-resting{display:inline-flex;flex:none;align-items:center;gap:6px;color:var(--dsw-alias-label-tertiary,#8a8a8a)}',
      '.dcs-row-time{flex:none;margin-inline-end:-1px;color:var(--dsw-alias-label-tertiary,#8a8a8a);font-size:10px;font-weight:400;line-height:16px;white-space:nowrap}',
      '.dcs-row-pin{display:inline-flex;flex:none;align-items:center;justify-content:center;width:16px;height:20px;color:var(--dsw-alias-label-caption,#8a8a8a)}',
      '.dcs-row-actions{display:none;flex:none;align-items:center;gap:12px;margin-left:1px;color:var(--dsw-alias-label-tertiary,#8a8a8a)}',
      '.dcs-row-quick-actions{display:contents}',
      '@media(hover:hover){.dcs-row:hover .dcs-row-actions,.dcs-row-menu-open .dcs-row-actions{display:inline-flex}.dcs-row:hover .dcs-row-resting,.dcs-row-menu-open .dcs-row-resting{display:none}.dcs-row:hover .dcs-row-title,.dcs-row-menu-open .dcs-row-title{text-overflow:clip}}',
      'html[data-input-modality="keyboard"] .dcs-row:focus-within .dcs-row-actions{display:inline-flex}',
      'html[data-input-modality="keyboard"] .dcs-row:focus-within .dcs-row-resting{display:none}',
      '@media(hover:none){.dcs-row-actions{display:inline-flex}.dcs-row-resting{display:none}}',
      '.dcs-empty{padding:2px 10px 8px;color:var(--dsw-alias-label-tertiary,#888);font-size:12px;line-height:18px;user-select:none}',
      '.dcs-search{display:flex;flex-direction:column;flex:none;min-width:0;padding-bottom:2px}',
      '.dcs-search-input{flex:1 1 auto;width:0;min-width:0;margin:0;padding:0;border:0;outline:0;background:transparent;color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:13px;line-height:18px;opacity:0;pointer-events:none;transition:opacity 120ms var(--ds-ease-in-out,ease-in-out)}',
      '.dcs-search-shell.dcs-search-shell-expanded .dcs-search-input{margin-left:-2px;opacity:1;pointer-events:auto}',
      '.dcs-search-input::placeholder{color:var(--dsw-alias-label-tertiary,#8a8a8a);opacity:.85}',
      '.dcs-search-input::-webkit-search-cancel-button{display:none}',
      '.dcs-search-hint{padding:0 10px 7px;color:var(--dsw-alias-label-tertiary,#888);font-size:12px;line-height:18px}',
      '.dcs-search-results{display:flex;flex-direction:column;gap:1px;min-width:0;max-height:min(46vh,380px);overflow-y:auto;overflow-x:hidden;padding:0 0 2px;scrollbar-gutter:stable}',
      '.dcs-result{display:flex;flex-direction:column;align-items:stretch;gap:2px;width:100%;min-width:0;padding:6px 8px;border:0;border-radius:var(--dsw-radius-md,8px);background:transparent;color:var(--dsw-alias-label-secondary,inherit);font:inherit;text-align:left;cursor:pointer;outline:none}',
      '.dcs-result:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12));color:var(--dsw-alias-label-primary,inherit)}',
      '.dcs-result:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#5b8def);outline-offset:-2px}',
      '.dcs-result:disabled{opacity:.5;cursor:default}',
      '.dcs-result-head{display:flex;align-items:center;gap:6px;min-width:0;width:100%}',
      '.dcs-result-title{flex:1 1 auto;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:13px;line-height:20px}',
      '.dcs-result-tags{display:inline-flex;flex:none;align-items:center;gap:4px}',
      '.dcs-result-tag{display:inline-flex;align-items:center;flex:none;padding:0 5px;height:16px;border-radius:4px;font-size:10px;font-weight:500;line-height:16px;white-space:nowrap}',
      '.dcs-tag-chat{color:var(--dsw-alias-state-business-primary,#4f8cff);background:rgba(79,140,255,.13)}',
      '.dcs-tag-other{color:var(--dsw-alias-label-tertiary,#8a8a8a);background:rgba(128,128,128,.12)}',
      '.dcs-tag-archived{color:var(--dsw-alias-label-tertiary,#8a8a8a);background:rgba(128,128,128,.08);border:1px solid rgba(128,128,128,.16)}',
      '.dcs-result-meta{display:flex;align-items:center;gap:6px;width:100%;min-width:0;color:var(--dsw-alias-label-tertiary,#888);font-size:11px;line-height:16px}',
      '.dcs-result-workspace{flex:none;max-width:52%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}',
      '.dcs-result-snippet{flex:1 1 auto;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}',
      '.dcs-search-note{padding:1px 10px 5px;color:var(--dsw-alias-label-tertiary,#888);font-size:11px;line-height:16px}',
      '.dcs-search-empty{padding:2px 10px 7px;color:var(--dsw-alias-label-tertiary,#888);font-size:12px;line-height:18px}',
    ].join('')

    /** Raw snapshot -> filtered snapshot. Keeps snapshot identity stable. */
    const filteredSnapshotCache = new WeakMap()

    /**
     * Add a stylesheet for this plugin lifetime. Every instance owns its own
     * node on purpose: during hot reload the new instance can be applied
     * before the old one is disposed, and removing the old node must not take
     * the new instance's styles with it.
     * @returns {() => void} disposer removing only the node this call created.
     */
    function ensureStyles() {
      if (typeof document === 'undefined') return () => {}
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = CSS
      document.head.appendChild(style)
      return () => {
        if (typeof style.remove === 'function') style.remove()
      }
    }

    /** @param {string | undefined} [language] BCP-47 language tag. */
    function fallbackTranslator(language) {
      const tag = typeof language === 'string'
        ? language
        : (typeof navigator !== 'undefined' && typeof navigator.language === 'string'
          ? navigator.language
          : 'en')
      const dictionary = /^zh(?:-|_|$)/i.test(tag) ? ZH : EN
      return (key, params) => {
        let template = dictionary[key] ?? EN[key] ?? key
        if (params !== undefined) {
          template = template.replace(/\{(\w+)\}/g, (match, name) => (
            name in params ? String(params[name]) : match
          ))
        }
        return template
      }
    }

    /**
     * Prefer the locale runtime (it follows live language switches); keep a
     * local dictionary fallback so missing locale wiring cannot break the UI.
     * @param {any} ctx Cordis context.
     */
    function makeTranslator(ctx) {
      let bound
      try {
        if (typeof ctx?.locale?.bind === 'function') bound = ctx.locale.bind(NAMESPACE)
      } catch {
        bound = undefined
      }
      const fallback = fallbackTranslator()
      return (key, params) => {
        if (typeof bound === 'function') {
          try {
            const translated = bound(key, params)
            if (typeof translated === 'string' && translated !== key) return translated
          } catch {
            // fall through to the bundled copy
          }
        }
        return fallback(key, params)
      }
    }

    /**
     * Remember only the chat section's open/collapsed preference. Web storage
     * can be unavailable (private contexts, embedded shells) and is strictly
     * optional: the section still collapses for this mounted session.
     */
    function readCollapsedPreference() {
      try {
        const storage = typeof window !== 'undefined' ? window.localStorage : undefined
        if (!storage || typeof storage.getItem !== 'function') return false
        return storage.getItem(COLLAPSED_STORAGE_KEY) === '1'
      } catch {
        return false
      }
    }

    /** @param {boolean} collapsed */
    function writeCollapsedPreference(collapsed) {
      try {
        const storage = typeof window !== 'undefined' ? window.localStorage : undefined
        if (!storage) return
        if (collapsed) {
          if (typeof storage.setItem === 'function') storage.setItem(COLLAPSED_STORAGE_KEY, '1')
        } else if (typeof storage.removeItem === 'function') {
          storage.removeItem(COLLAPSED_STORAGE_KEY)
        }
      } catch {
        // A blocked storage area must never block the collapse interaction.
      }
    }

    /** @param {any} summary session summary. @param {any} projections full projection map. */
    function projectedPreset(summary, projections) {
      const fromSummary = summary?.projectionValues?.agentPreset
      // A summary may carry a null placeholder before its projection has
      // hydrated. Only a real string is authoritative; otherwise fall back
      // to the full projection map.
      if (typeof fromSummary === 'string' && fromSummary !== '') return fromSummary
      const id = summary?.id
      if (typeof id !== 'string' || projections === null || typeof projections !== 'object') return undefined
      return projections[id]?.values?.agentPreset
    }

    /**
     * Classification follows the projected agent preset. A derived row
     * (subagent/side) may not repeat its parent's projection, so inherit it
     * along parentId. This is intentionally read-only and tolerant of missing
     * fields from other client versions.
     */
    function presetForRow(summary, sessions, seen) {
      if (summary === null || typeof summary !== 'object') return undefined
      const direct = projectedPreset(summary, sessions?.projectionsBySession)
      if (typeof direct === 'string' && direct !== '') return direct
      const parentId = summary.parentId
      if (typeof parentId !== 'string') return undefined
      const visited = seen ?? new Set()
      if (typeof summary.id === 'string') visited.add(summary.id)
      if (visited.has(parentId)) return undefined
      visited.add(parentId)
      const byId = sessions?.byId
      const parent = byId !== null && typeof byId === 'object' ? byId[parentId] : undefined
      if (parent !== undefined) return presetForRow(parent, sessions, visited)
      const projections = sessions?.projectionsBySession
      return projections !== null && typeof projections === 'object'
        ? projections[parentId]?.values?.agentPreset
        : undefined
    }

    function isChatSummary(summary, sessions) {
      return presetForRow(summary, sessions) === CHAT_PRESET
    }

    /** Find the row representing the main view, climbing to an ordinary parent. */
    function findCurrentRow(sessions) {
      const byId = sessions?.byId
      if (byId === null || typeof byId !== 'object') return undefined
      const seen = new Set()
      let row = Object.values(byId).find(candidate => (
        candidate !== null
        && typeof candidate === 'object'
        && Number(candidate.retainedBy?.mainView ?? 0) > 0
      ))
      while (row !== undefined && row !== null) {
        if (seen.has(row.id)) break
        seen.add(row.id)
        if ((row.origin === 'subagent' || row.origin === 'side')
          && typeof row.parentId === 'string'
          && byId[row.parentId] !== undefined) {
          row = byId[row.parentId]
          continue
        }
        return row.id
      }
      return undefined
    }

    /** @param {any} summary session summary. */
    function displayTitle(summary) {
      for (const value of [summary?.displayTitle, summary?.title, summary?.id]) {
        if (typeof value === 'string' && value.trim() !== '') return value
      }
      return ''
    }

    /**
     * Compact relative-time bucket shared with the native workspace rows:
     * now / minutes / hours / days / months / years.
     * @param {number} at epoch milliseconds.
     * @param {number} now current epoch milliseconds.
     * @returns {{unit: 'now' | 'minutes' | 'hours' | 'days' | 'months' | 'years', n: number}}
     */
    function relativeTimeBucket(at, now) {
      const MIN = 60_000
      const HOUR = 3_600_000
      const DAY = 86_400_000
      const diff = Math.max(0, Number(now) - Number(at))
      if (!Number.isFinite(diff)) return { unit: 'now', n: 0 }
      if (diff < MIN) return { unit: 'now', n: 0 }
      if (diff < HOUR) return { unit: 'minutes', n: Math.floor(diff / MIN) }
      if (diff < DAY) return { unit: 'hours', n: Math.floor(diff / HOUR) }
      if (diff < 30 * DAY) return { unit: 'days', n: Math.floor(diff / DAY) }
      if (diff < 365 * DAY) return { unit: 'months', n: Math.floor(diff / (30 * DAY)) }
      return { unit: 'years', n: Math.floor(diff / (365 * DAY)) }
    }

    /** Localized compact trailing label, matching the native workspace row. */
    function formatRowTime(updatedAt, now, t) {
      const bucket = relativeTimeBucket(updatedAt, now)
      if (bucket.unit === 'now') return t('timeNow')
      const unitKey = bucket.unit.charAt(0).toUpperCase() + bucket.unit.slice(1)
      return t('time' + unitKey, { n: bucket.n })
    }

    /** @param {any} workspace workspace view. */
    function displayWorkspaceTitle(workspace) {
      return typeof workspace?.title === 'string' && workspace.title.trim() !== ''
        ? workspace.title
        : ''
    }

    function archivedIds(workspaces) {
      return new Set(Array.isArray(workspaces?.archivedSessionIds)
        ? workspaces.archivedSessionIds
        : [])
    }

    /** Workspace labels and membership used by local search. */
    function workspaceInfo(workspaces) {
      const workspacesById = new Map()
      const sessionWorkspace = new Map()
      const items = Array.isArray(workspaces?.items) ? workspaces.items : []
      for (const workspace of items) {
        if (workspace === null || typeof workspace !== 'object') continue
        if (typeof workspace.workspaceId !== 'string') continue
        workspacesById.set(workspace.workspaceId, {
          id: workspace.workspaceId,
          title: displayWorkspaceTitle(workspace),
        })
        if (!Array.isArray(workspace.sessionIds)) continue
        for (const id of workspace.sessionIds) {
          if (typeof id === 'string' && !sessionWorkspace.has(id)) sessionWorkspace.set(id, workspace.workspaceId)
        }
      }
      return { workspacesById, sessionWorkspace }
    }

    /**
     * The filtered snapshot handed to the native WorkspaceBrowser. Only the
     * session-list projection is changed: ids and byId lose chat-mode rows and
     * their derived rows. Everything else (phase, projections, hooks) stays.
     *
     * The result is cached per raw snapshot because selectors inside the
     * native component compare snapshot results by identity.
     *
     * @param {any} sessions raw SessionListState.
     * @returns {any} filtered snapshot, or the original snapshot when no chat exists.
     */
    function withoutChatSessions(sessions) {
      if (sessions === null || typeof sessions !== 'object') return sessions
      const cached = filteredSnapshotCache.get(sessions)
      if (cached !== undefined) return cached
      const byId = sessions.byId
      if (byId === null || typeof byId !== 'object') return sessions
      const rawIds = Array.isArray(sessions.ids) ? sessions.ids : Object.keys(byId)
      const projections = sessions.projectionsBySession
      const hidden = new Set()
      const seen = new Set()
      const consider = (id) => {
        if (typeof id !== 'string' || seen.has(id)) return
        seen.add(id)
        const summary = byId[id]
        if (summary !== undefined) {
          if (isChatSummary(summary, sessions)) hidden.add(id)
        } else if (projections !== null && typeof projections === 'object'
          && projections[id]?.values?.agentPreset === CHAT_PRESET) {
          hidden.add(id)
        }
      }
      for (const id of rawIds) consider(id)
      for (const id of Object.keys(byId)) consider(id)
      if (hidden.size === 0) {
        filteredSnapshotCache.set(sessions, sessions)
        return sessions
      }
      const nextById = {}
      for (const id of Object.keys(byId)) {
        if (!hidden.has(id)) nextById[id] = byId[id]
      }
      const filtered = {
        ...sessions,
        ids: rawIds.filter(id => !hidden.has(id)),
        byId: nextById,
      }
      filteredSnapshotCache.set(sessions, filtered)
      return filtered
    }

    /**
     * Presentation model for the chat section only. Archived rows and
     * inactive blank drafts are omitted; the current active blank chat and
     * pinned chats are ordered first.
     * @param {any} sessions raw SessionListState.
     * @param {any} workspaces workspace snapshot.
     */
    function buildChatModel(sessions, workspaces) {
      const byId = sessions?.byId !== null && typeof sessions?.byId === 'object' ? sessions.byId : {}
      const rawIds = Array.isArray(sessions?.ids) ? sessions.ids : Object.keys(byId)
      const archived = archivedIds(workspaces)
      const pinned = Array.isArray(workspaces?.pinnedSessionIds) ? workspaces.pinnedSessionIds : []
      const pinIndex = new Map(pinned.map((id, index) => [id, index]))
      const current = findCurrentRow(sessions)
      const seen = new Set()
      const items = []
      for (const id of rawIds) {
        if (typeof id !== 'string' || seen.has(id)) continue
        seen.add(id)
        const summary = byId[id]
        if (summary === null || typeof summary !== 'object') continue
        if (summary.origin === 'subagent' || summary.origin === 'side') continue
        if (archived.has(id)) continue
        if (summary.blank === true && id !== current) continue
        if (!isChatSummary(summary, sessions)) continue
        items.push({ summary, id, title: displayTitle(summary), pinned: pinIndex.has(id) })
      }
      const rank = (item) => (
        item.id === current && item.summary.blank === true ? 0 : pinIndex.has(item.id) ? 1 : 2
      )
      items.sort((a, b) => {
        const diff = rank(a) - rank(b)
        if (diff !== 0) return diff
        if (rank(a) === 1) return pinIndex.get(a.id) - pinIndex.get(b.id)
        const updated = (Number(b.summary.updatedAt) || 0) - (Number(a.summary.updatedAt) || 0)
        return updated !== 0 ? updated : a.id.localeCompare(b.id)
      })
      return { current, chat: items, sessionsPending: sessions?.phase === 'pending' }
    }

    function normalizeQuery(value) {
      return String(value ?? '').trim().slice(0, MAX_QUERY_LENGTH)
    }

    function normalizeLimit(value) {
      const number = Number(value)
      if (!Number.isFinite(number) || number <= 0) return SEARCH_RESULT_LIMIT
      return Math.min(100, Math.floor(number))
    }

    function cleanSnippet(value) {
      return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 500) : ''
    }

    function searchableSummary(summary, id, current) {
      if (summary === null || typeof summary !== 'object') return false
      if (summary.origin === 'subagent' || summary.origin === 'side') return false
      if (summary.blank === true && id !== current) return false
      return true
    }

    /**
     * Local search over all modes: title, workspace label and session id.
     * It is intentionally independent of the native browser's filtered list.
     * Archived rows stay searchable and carry `archived: true`.
     *
     * @returns {{items: Array<any>, total: number}}
     */
    function searchLocalSessions(sessions, workspaces, query, limit) {
      const normalized = normalizeQuery(query)
      const max = normalizeLimit(limit)
      if (normalized === '') return { items: [], total: 0 }
      const lower = normalized.toLocaleLowerCase()
      const tokens = lower.split(/\s+/).filter(Boolean)
      const byId = sessions?.byId !== null && typeof sessions?.byId === 'object' ? sessions.byId : {}
      const rawIds = Array.isArray(sessions?.ids) ? sessions.ids : Object.keys(byId)
      const current = findCurrentRow(sessions)
      const { workspacesById, sessionWorkspace } = workspaceInfo(workspaces)
      const archived = archivedIds(workspaces)
      const pinned = Array.isArray(workspaces?.pinnedSessionIds) ? workspaces.pinnedSessionIds : []
      const pinIndex = new Map(pinned.map((id, index) => [id, index]))
      const seen = new Set()
      const matches = []
      for (const id of rawIds) {
        if (typeof id !== 'string' || seen.has(id)) continue
        seen.add(id)
        const summary = byId[id]
        if (!searchableSummary(summary, id, current)) continue
        const title = displayTitle(summary)
        const workspaceId = sessionWorkspace.get(id)
        const workspaceTitle = typeof workspaceId === 'string'
          ? (workspacesById.get(workspaceId)?.title ?? '')
          : ''
        const titleLower = title.toLocaleLowerCase()
        const idLower = id.toLocaleLowerCase()
        const workspaceLower = workspaceTitle.toLocaleLowerCase()
        let score = 0
        let matched = true
        for (const token of tokens) {
          let tokenScore = 0
          if (titleLower === token) tokenScore = 1000
          else if (titleLower.startsWith(token)) tokenScore = 600
          else if (titleLower.includes(token)) tokenScore = 400
          else if (idLower.includes(token)) tokenScore = 200
          else if (workspaceLower.includes(token)) tokenScore = 100
          if (tokenScore === 0) {
            matched = false
            break
          }
          score += tokenScore
        }
        if (!matched) continue
        if (titleLower.includes(lower)) score += 100
        if (pinIndex.has(id)) score += 20
        matches.push({
          id,
          title,
          mode: isChatSummary(summary, sessions) ? 'chat' : 'other',
          archived: archived.has(id),
          workspaceId,
          workspaceTitle,
          disabled: summary.formatStatus === 'migration-required',
          snippet: '',
          score,
          updatedAt: Number(summary.updatedAt) || 0,
        })
      }
      matches.sort((a, b) => (
        (b.score - a.score)
        || (b.updatedAt - a.updatedAt)
        || a.title.localeCompare(b.title)
        || a.id.localeCompare(b.id)
      ))
      return { items: matches.slice(0, max), total: matches.length }
    }

    /**
     * Merge content-search hits from the host with local hits. Content hits
     * become rows only when the session still exists, is not a subagent/side
     * row and is not an inactive draft. Duplicate session ids are one result
     * with the content snippet attached.
     *
     * @param {{items: Array<any>, total?: number}} local result of searchLocalSessions.
     * @param {{items?: Array<any>, hasMore?: boolean} | undefined} remote host result.
     * @param {any} sessions raw SessionListState.
     * @param {any} workspaces workspace snapshot.
     * @param {number | undefined} limit maximum result count.
     * @returns {{items: Array<any>, hasMore: boolean}}
     */
    function mergeGlobalSearch(local, remote, sessions, workspaces, limit) {
      const max = normalizeLimit(limit)
      const localItems = local !== null && typeof local === 'object' && Array.isArray(local.items)
        ? local.items
        : Array.isArray(local) ? local : []
      const localTotal = typeof local?.total === 'number' ? local.total : localItems.length
      const items = localItems.slice(0, max).map(item => ({ ...item }))
      const index = new Map(items.map((item, position) => [item.id, position]))
      const byId = sessions?.byId !== null && typeof sessions?.byId === 'object' ? sessions.byId : {}
      const current = findCurrentRow(sessions)
      const { workspacesById, sessionWorkspace } = workspaceInfo(workspaces)
      const archived = archivedIds(workspaces)
      const remoteItems = Array.isArray(remote?.items) ? remote.items : []
      for (const raw of remoteItems) {
        if (raw === null || typeof raw !== 'object' || typeof raw.sessionId !== 'string') continue
        const id = raw.sessionId
        const snippet = cleanSnippet(raw.snippet)
        const existing = index.get(id)
        if (existing !== undefined) {
          if (items[existing].snippet === '' && snippet !== '') items[existing].snippet = snippet
          continue
        }
        const summary = byId[id]
        if (!searchableSummary(summary, id, current)) continue
        const workspaceId = sessionWorkspace.get(id)
        const workspaceTitle = typeof workspaceId === 'string'
          ? (workspacesById.get(workspaceId)?.title ?? '')
          : ''
        index.set(id, items.length)
        items.push({
          id,
          title: displayTitle(summary),
          mode: isChatSummary(summary, sessions) ? 'chat' : 'other',
          archived: archived.has(id),
          workspaceId,
          workspaceTitle,
          disabled: summary.formatStatus === 'migration-required',
          snippet,
          source: 'content',
        })
      }
      const hasMore = localTotal > max || remote?.hasMore === true || items.length > max
      return { items: items.slice(0, max), hasMore }
    }

    /**
     * Whether a host search call returned the streaming protocol introduced
     * with the session-search index. Keep this shape check local: a newer host
     * may add frames, but a returned AsyncIterable still means the request must
     * be a SessionSearchStreamRequest rather than a plain query string.
     *
     * @param {any} value value returned by the host searchSessions prop.
     * @returns {boolean}
     */
    function isHostSearchStream(value) {
      return value !== null
        && (typeof value === 'object' || typeof value === 'function')
        && typeof value[Symbol.asyncIterator] === 'function'
    }

    function abortError() {
      const error = new Error('session search aborted')
      error.name = 'AbortError'
      return error
    }

    /**
     * Consume one SessionSearchFrame stream:
     *   { type: 'matches', items: SessionSearchItem[] }
     *   { type: 'done', hasMore: boolean, ... }
     * Only the stable fields needed by this plugin are copied. Unknown future
     * frames are ignored, and repeated batches never duplicate a session row.
     *
     * @param {AsyncIterable<any>} source host search frames.
     * @param {AbortSignal | undefined} signal cancellation signal.
     * @param {((partial: {items: Array<any>, hasMore: boolean}) => void) | undefined} onProgress partial-result callback.
     * @returns {Promise<{items: Array<any>, hasMore: boolean}>} aggregated host hits.
     */
    async function consumeHostSearchStream(source, signal, onProgress) {
      const items = []
      const seen = new Set()
      let hasMore = false
      const progress = (changed) => {
        if (!changed || typeof onProgress !== 'function') return
        try { onProgress({ items: items.slice(), hasMore }) } catch { /* progress is best effort */ }
      }
      if (signal?.aborted) throw abortError()
      for await (const frame of source) {
        if (signal?.aborted) throw abortError()
        if (frame === null || typeof frame !== 'object') continue
        if (frame.type === 'matches' && Array.isArray(frame.items)) {
          let changed = false
          for (const item of frame.items) {
            if (item === null || typeof item !== 'object' || typeof item.sessionId !== 'string') continue
            if (seen.has(item.sessionId)) continue
            seen.add(item.sessionId)
            items.push({
              sessionId: item.sessionId,
              snippet: typeof item.snippet === 'string' ? item.snippet : '',
            })
            changed = true
          }
          progress(changed)
        } else if (frame.type === 'done') {
          hasMore = frame.hasMore === true
          progress(true)
        }
      }
      if (signal?.aborted) throw abortError()
      return { items, hasMore }
    }

    async function settleHostSearch(result, signal, onProgress) {
      let resolved = result
      if (!isHostSearchStream(resolved)
        && resolved !== null
        && (typeof resolved === 'object' || typeof resolved === 'function')
        && typeof resolved.then === 'function') {
        resolved = await resolved
      }
      if (isHostSearchStream(resolved)) {
        return consumeHostSearchStream(resolved, signal, onProgress)
      }
      if (resolved !== null
        && typeof resolved === 'object'
        && Array.isArray(resolved.items)) {
        return {
          items: resolved.items,
          hasMore: resolved.hasMore === true,
        }
      }
      throw new TypeError('[dsh-chat-sidebar] unsupported host session-search result')
    }

    /**
     * Run full-text search against either host generation:
     *   <= 0.3: searchSessions(query, signal) -> Promise<{items, hasMore}>
     *   >= 0.4: searchSessions({query, archived}, signal) -> AsyncIterable<frames>
     * The 0.4 browser passes useSearchRetryMs/useSearchRetryMaxMs hook props;
     * preferStream uses that signal. A result of the wrong shape (for example
     * the old string call returning an AsyncIterable) is retried with the
     * streaming request, so a future shell that drops those hook props still
     * reaches the right protocol when we are called first with a string.
     *
     * @param {Function} searchSessions host WorkspaceBrowser searchSessions prop.
     * @param {string} query normalized non-empty query.
     * @param {AbortSignal | undefined} signal cancellation signal.
     * @param {{preferStream?: boolean, onProgress?: (partial: {items: Array<any>, hasMore: boolean}) => void}} [options]
     * @returns {Promise<{items: Array<any>, hasMore: boolean}>}
     */
    async function runHostSearch(searchSessions, query, signal, options = {}) {
      if (typeof searchSessions !== 'function') return { items: [], hasMore: false }
      const preferStream = options?.preferStream === true
      const onProgress = typeof options?.onProgress === 'function' ? options.onProgress : undefined
      const streamRequest = { query, archived: 'include' }
      if (preferStream) {
        try {
          return await settleHostSearch(searchSessions(streamRequest, signal), signal, onProgress)
        } catch (error) {
          if (signal?.aborted) throw error
          try {
            return await settleHostSearch(searchSessions(query, signal), signal, onProgress)
          } catch (fallbackError) {
            if (signal?.aborted) throw fallbackError
            throw error
          }
        }
      }
      let legacyError
      try {
        const legacy = searchSessions(query, signal)
        if (!isHostSearchStream(legacy)) {
          return await settleHostSearch(legacy, signal, onProgress)
        }
        // A 0.4+ host hit through the legacy signature returns a stream. Do
        // not iterate a request that was passed as a bare string; retry below.
      } catch (error) {
        if (signal?.aborted) throw error
        legacyError = error
      }
      try {
        return await settleHostSearch(searchSessions(streamRequest, signal), signal, onProgress)
      } catch (error) {
        if (signal?.aborted) throw error
        throw legacyError ?? error
      }
    }

    /**
     * Draw one inline icon from the product's own artwork grid. The regular
     * glyphs use 16-unit geometry, a one-unit stroke, and non-scaling strokes;
     * they are inlined so a sprite or icon-export rename cannot break the
     * plugin. The explicit custom property and inline size still protect the
     * icons from shell button/SVG rules. `pin` is the solid context-menu glyph.
     * @param {typeof h} createElement React element factory.
     * @param {'plus' | 'search' | 'close' | 'pin' | 'chevron'} name icon name.
     * @param {number} [size] square edge in pixels.
     */
    function iconElement(createElement, name, size = 16) {
      const edge = Number.isFinite(size) && size > 0 ? size : 16
      const isPin = name === 'pin'
      const common = {
        width: edge,
        height: edge,
        viewBox: name === 'close' || name === 'chevron' ? '1 1 14 14' : isPin ? '0 0 24 24' : '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: isPin ? 0 : 1,
        'aria-hidden': 'true',
        focusable: 'false',
        className: 'dcs-svg',
        style: {
          '--dcs-icon-size': `${edge}px`,
          width: edge,
          height: edge,
          minWidth: edge,
          minHeight: edge,
          flex: 'none',
          display: 'block',
        },
      }
      const strokePath = (key, d) => createElement('path', {
        key,
        d,
        stroke: 'currentColor',
        strokeWidth: 1,
        vectorEffect: 'non-scaling-stroke',
      })
      if (name === 'chevron') {
        return createElement('svg', common,
          strokePath('chevron', 'M4 6L7.29289 9.29289C7.68342 9.68342 8.31658 9.68342 8.70711 9.29289L12 6'))
      }
      if (name === 'plus') {
        return createElement('svg', common,
          strokePath('v', 'M8 2V14'),
          strokePath('h', 'M2 8H14'))
      }
      if (name === 'search') {
        return createElement('svg', common,
          strokePath('lens', 'M6.58727 11.8586C9.55061 11.8586 11.9529 9.45637 11.9529 6.49304C11.9529 3.5297 9.55061 1.12744 6.58727 1.12744C3.62394 1.12744 1.22168 3.5297 1.22168 6.49304C1.22168 9.45637 3.62394 11.8586 6.58727 11.8586Z'),
          strokePath('handle', 'M10.2991 10.3933L14.7783 14.8725'))
      }
      if (name === 'close') {
        return createElement('svg', common,
          strokePath('a', 'M3.5 3.5L12.5 12.5'),
          strokePath('b', 'M12.5 3.5L3.5 12.5'))
      }
      return createElement('svg', { ...common, fill: 'currentColor', stroke: 'none' },
        createElement('path', {
          key: 'pin',
          d: 'M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z',
        }))
    }

    function getWorkspaceService(ctx) {
      try {
        return typeof ctx?.get === 'function' ? ctx.get('uiWorkspace') : undefined
      } catch {
        return undefined
      }
    }

    function openSessionFromProps(props, ctx, id) {
      try {
        if (typeof props.open === 'function') {
          props.open(id)
          return
        }
        const service = getWorkspaceService(ctx)
        if (typeof service?.openSession === 'function') service.openSession(id)
      } catch (error) {
        console.error('[dsh-chat-sidebar] openSession failed', error)
      }
    }

    function startChatFromProps(props, ctx) {
      try {
        if (typeof props.startSession === 'function') {
          props.startSession(undefined, { agentPreset: CHAT_PRESET })
          return
        }
        const service = getWorkspaceService(ctx)
        if (typeof service?.startSession === 'function') {
          service.startSession(undefined, { agentPreset: CHAT_PRESET })
        }
      } catch (error) {
        console.error('[dsh-chat-sidebar] start chat failed', error)
      }
    }

    function notifyArchivedFromProps(props) {
      if (typeof props.notifyArchivedNotOpenable !== 'function') return
      try {
        props.notifyArchivedNotOpenable()
      } catch (error) {
        console.error('[dsh-chat-sidebar] archived notice failed', error)
      }
    }

    const EMPTY_REMOTE = Object.freeze({ query: '', status: 'idle', items: [], hasMore: false })
    const NO_MENU_OPENER = () => false
    const NO_CONTEXT_MENU = () => ({
      getTriggerProps(target, handlers = {}) { return handlers },
    })

    function searchResultRow(item, t, onPick) {
      const title = item.title || t('untitled')
      const workspaceTitle = item.workspaceTitle || t('unnamedWorkspace')
      return h('button', {
        key: item.id,
        type: 'button',
        className: 'dcs-result',
        disabled: item.disabled === true,
        title,
        'data-dsh-search-result': item.id,
        'data-session-id': item.id,
        'data-session-mode': item.mode,
        onClick: () => { onPick(item) },
      },
      h('span', { className: 'dcs-result-head' },
        h('span', { className: 'dcs-result-title' }, title),
        h('span', { className: 'dcs-result-tags' },
          h('span', {
            className: 'dcs-result-tag ' + (item.mode === 'chat' ? 'dcs-tag-chat' : 'dcs-tag-other'),
          }, item.mode === 'chat' ? t('tagChat') : t('tagOther')),
          item.archived === true
            ? h('span', { className: 'dcs-result-tag dcs-tag-archived' }, t('tagArchived'))
            : null)),
      h('span', { className: 'dcs-result-meta' },
        h('span', { className: 'dcs-result-workspace' }, workspaceTitle),
        item.snippet
          ? h('span', { className: 'dcs-result-snippet' }, item.snippet)
          : null))
    }

    /**
     * Results shown below the header while the header search shell is open.
     * Query and remote-search state live in ChatPanel: the shell is part of
     * the header and has to animate there, while the results replace the
     * chat list directly underneath it.
     */
    function GlobalSearchResults(props) {
      const { query, remote, sessions, workspaces, t, limit, onPick } = props
      const normalized = normalizeQuery(query)

      const local = useMemo(
        () => searchLocalSessions(sessions, workspaces, normalized, limit),
        [sessions, workspaces, normalized, limit],
      )
      const remoteForQuery = remote.query === normalized && (remote.status === 'ready' || remote.status === 'error')
        ? remote
        : { items: [], hasMore: false }
      const merged = useMemo(
        () => mergeGlobalSearch(local, remoteForQuery, sessions, workspaces, limit),
        [local, remoteForQuery, sessions, workspaces, limit],
      )

      const hasQuery = normalized !== ''
      const loading = hasQuery && remote.query === normalized && remote.status === 'loading'
      const failed = hasQuery && remote.query === normalized && remote.status === 'error'
      const results = merged.items.map(item => searchResultRow(item, t, onPick))
      const children = []
      if (!hasQuery) {
        children.push(h('div', { key: 'hint', className: 'dcs-search-hint' }, t('searchHint')))
      } else {
        if (results.length > 0) {
          children.push(h('div', {
            key: 'results',
            id: 'dsh-chat-global-search-results',
            className: 'dcs-search-results',
            role: 'list',
            'aria-label': t('globalResults'),
            'data-dsh-global-search-results': '',
          }, results))
        }
        if (results.length === 0 && !loading && !failed) {
          children.push(h('div', { key: 'empty', className: 'dcs-search-empty', role: 'status' }, t('searchEmpty')))
        }
        if (failed && results.length === 0) {
          children.push(h('div', { key: 'error', className: 'dcs-search-note', role: 'status' }, t('searchError')))
        }
        if (loading) {
          children.push(h('div', { key: 'loading', className: 'dcs-search-note', role: 'status' }, t('searchLoading')))
        }
        if (merged.hasMore) {
          children.push(h('div', { key: 'more', className: 'dcs-search-note' }, t('searchMore')))
        }
      }

      return h('div', { className: 'dcs-search', 'data-dsh-global-search': '' }, children)
    }

    /**
     * One chat-mode row. It mirrors the native workspace row's geometry and
     * resting state: a 16px leading slot, a 14px primary-colour title, the
     * compact relative time and, on hover or while its menu is open, the
     * official context-menu button plus native row action slots.
     */
    function ChatSessionRow(props) {
      const { item, t, current } = props
      const { summary, id } = item
      const selected = id === current
      const running = summary.running === true
      const blank = summary.blank === true
      const disabled = summary.formatStatus === 'migration-required'
      const title = blank ? t('sessionNew') : (item.title || t('untitled'))
      const menuOpener = 'dcs-chat-row:' + id
      const useContextMenu = typeof props.useContextMenu === 'function'
        ? props.useContextMenu
        : NO_CONTEXT_MENU
      const useContextMenuOpener = typeof props.useContextMenuOpener === 'function'
        ? props.useContextMenuOpener
        : NO_MENU_OPENER
      const contextMenu = useContextMenu()
      const menuOpen = useContextMenuOpener((opener) => opener === menuOpener) === true

      const open = () => {
        if (disabled) return
        if (typeof props.onOpen === 'function') props.onOpen(id)
      }
      const onKeyDown = (event) => {
        if (event?.target !== event?.currentTarget) return
        if (event?.key !== 'Enter' && event?.key !== ' ') return
        if (event?.altKey || event?.ctrlKey || event?.metaKey || event?.shiftKey) return
        if (typeof event.preventDefault === 'function') event.preventDefault()
        open()
      }
      // Native rows expose their menu trigger and quick actions for every
      // non-blank row (archived and migration-blocked included). Only a
      // blank composer row has no existing content to act on.
      const menuTarget = blank
        ? undefined
        : { kind: 'session', value: { sessionId: id, displayTitle: title } }
      let triggerProps
      try {
        if (menuTarget !== undefined && contextMenu !== null && typeof contextMenu === 'object'
          && typeof contextMenu.getTriggerProps === 'function') {
          triggerProps = contextMenu.getTriggerProps(menuTarget, { onKeyDown }, menuOpener)
        }
      } catch (error) {
        console.warn('[dsh-chat-sidebar] could not bind chat row menu trigger', error)
      }

      const rowProps = {
        key: 'chat:' + id,
        role: 'treeitem',
        'aria-selected': selected,
        'aria-current': selected ? 'true' : undefined,
        'aria-disabled': disabled ? 'true' : undefined,
        className: 'dcs-row'
          + (selected ? ' dcs-row-active' : '')
          + (menuOpen ? ' dcs-row-menu-open' : ''),
        'data-session-id': id,
        'data-session-mode': 'chat',
        onClick: open,
        ...(triggerProps ?? { onKeyDown }),
        tabIndex: disabled ? -1 : 0,
      }

      const leading = h('span', { className: 'dcs-row-slot' },
        running
          ? h('span', {
              className: 'dcs-status-dot',
              role: 'img',
              'aria-label': t('running'),
              title: t('running'),
            })
          : null)

      let tail = null
      if (!blank) {
        const time = formatRowTime(summary.updatedAt, props.timeNow, t)
        const trailing = typeof props.renderSlot === 'function'
          ? props.renderSlot('sidebar.session.row.trailing', { sessionId: id })
          : null
        const menuButton = typeof props.renderFactorySlot === 'function'
          ? props.renderFactorySlot('contextMenu.button', {
              target: menuTarget,
              label: t('sessionActions', { name: title }),
              size: 'row',
              opener: menuOpener,
            })
          : null
        const quickActions = typeof props.renderSlot === 'function'
          ? props.renderSlot('sidebar.workspaces.session.row.action', {
              sessionId: id,
              displayTitle: title,
            })
          : null
        tail = h(Fragment, null,
          h('span', { className: 'dcs-row-resting' },
            time !== '' ? h('span', { className: 'dcs-row-time' }, time) : null,
            trailing,
            item.pinned === true
              ? h('span', {
                  className: 'dcs-row-pin',
                  role: 'img',
                  'aria-label': t('pinned'),
                  title: t('pinned'),
                }, iconElement(h, 'pin', 14))
              : null),
          h('span', { className: 'dcs-row-actions' },
            menuButton,
            h('span', { className: 'dcs-row-quick-actions' }, quickActions)))
      }

      return h('div', rowProps,
        leading,
        h('span', { className: 'dcs-row-title' }, title),
        tail)
    }

    /**
     * The chat-mode section. The header mirrors the native workspace header:
     * a magnifier button just left of the primary "+" action expands in
     * place into the search field, collapsing the section label and actions
     * with the same timings. Query and remote-search state live here so the
     * shell and results stay in sync.
     */
    function ChatPanel(props) {
      const { model, t } = props
      const [searchOpen, setSearchOpen] = useState(false)
      const [searchSpacingMotion, setSearchSpacingMotion] = useState(false)
      const [query, setQuery] = useState('')
      const [remote, setRemote] = useState(EMPTY_REMOTE)
      const inputRef = useRef(null)
      const searchRootRef = useRef(null)
      const [clockNow, setClockNow] = useState(() => Date.now())
      const [collapsed, setCollapsed] = useState(() => readCollapsedPreference())
      const searchSessions = props.searchSessions
      const preferStreamSearch = props.preferStreamSearch === true
      const normalized = normalizeQuery(query)

      // Refresh compact relative times while the panel stays mounted.
      useEffect(() => {
        const timer = setInterval(() => setClockNow(Date.now()), 60_000)
        return () => clearInterval(timer)
      }, [])

      // Mirrors the native WorkspaceBrowser: the first gesture enables the
      // header spacing transition, then every expand/collapse animates.
      const changeSearchExpanded = useCallback((expanded) => {
        setSearchSpacingMotion(true)
        setSearchOpen(expanded)
      }, [])
      const focusSearch = useCallback(() => {
        const node = inputRef.current
        if (node !== null && typeof node?.focus === 'function') {
          try {
            node.focus({ preventScroll: true })
          } catch {
            try { node.focus() } catch { /* focus is optional */ }
          }
        }
      }, [])
      const setCollapsedPreference = useCallback((next) => {
        setCollapsed(next)
        writeCollapsedPreference(next)
      }, [])
      const toggleCollapsed = useCallback(() => {
        if (collapsed) {
          setCollapsedPreference(false)
          return
        }
        // The title is hidden while search is open, so this only matters for
        // a programmatic toggle. Keep the panel state internally consistent.
        if (searchOpen) {
          setQuery('')
          changeSearchExpanded(false)
        }
        setCollapsedPreference(true)
      }, [collapsed, searchOpen, changeSearchExpanded, setCollapsedPreference])
      const openSearch = useCallback(() => {
        setCollapsedPreference(false)
        changeSearchExpanded(true)
        focusSearch()
      }, [changeSearchExpanded, focusSearch, setCollapsedPreference])
      const closeSearch = useCallback(() => {
        setQuery('')
        changeSearchExpanded(false)
      }, [changeSearchExpanded])

      useEffect(() => {
        if (!searchOpen) return
        focusSearch()
      }, [searchOpen, focusSearch])

      useEffect(() => {
        if (normalized === '') {
          setRemote(EMPTY_REMOTE)
          return undefined
        }
        if (typeof searchSessions !== 'function') {
          setRemote({ query: normalized, status: 'ready', items: [], hasMore: false })
          return undefined
        }
        let cancelled = false
        const controller = new AbortController()
        setRemote({ query: normalized, status: 'loading', items: [], hasMore: false })
        const timer = setTimeout(() => {
          Promise.resolve()
            .then(() => runHostSearch(searchSessions, normalized, controller.signal, {
              preferStream: preferStreamSearch,
              onProgress: (partial) => {
                if (cancelled) return
                setRemote({
                  query: normalized,
                  status: 'loading',
                  items: partial.items,
                  hasMore: partial.hasMore,
                })
              },
            }))
            .then(result => {
              if (cancelled) return
              setRemote({
                query: normalized,
                status: 'ready',
                items: Array.isArray(result?.items) ? result.items : [],
                hasMore: result?.hasMore === true,
              })
            })
            .catch(error => {
              if (cancelled) return
              console.warn('[dsh-chat-sidebar] global session search failed', error)
              setRemote({ query: normalized, status: 'error', items: [], hasMore: false })
            })
        }, SEARCH_DEBOUNCE_MS)
        return () => {
          cancelled = true
          clearTimeout(timer)
          controller.abort()
        }
      }, [normalized, searchSessions, preferStreamSearch])

      // Native behavior: click outside blurs the field; collapse only when
      // the query is empty. A non-empty search stays open for result picking.
      useEffect(() => {
        if (!searchOpen || typeof document === 'undefined' || typeof document.addEventListener !== 'function') {
          return undefined
        }
        const onClick = (event) => {
          const root = searchRootRef.current
          if (root !== null && typeof root.contains === 'function' && root.contains(event?.target)) return
          const input = inputRef.current
          if (input !== null && typeof input.blur === 'function') {
            try { input.blur() } catch { /* blur is optional */ }
          }
          if (normalized !== '') return
          changeSearchExpanded(false)
        }
        document.addEventListener('click', onClick)
        return () => { document.removeEventListener('click', onClick) }
      }, [normalized, searchOpen, changeSearchExpanded])

      const pickResult = useCallback((item) => {
        if (item.archived === true) {
          if (typeof props.notifyArchived === 'function') props.notifyArchived()
          return
        }
        setQuery('')
        changeSearchExpanded(false)
        if (typeof props.openSession === 'function') props.openSession(item.id)
      }, [props.openSession, props.notifyArchived, changeSearchExpanded])

      const openChat = (id) => {
        if (typeof props.openSession === 'function') props.openSession(id)
      }
      const renderChatRow = (item) => h(ChatSessionRow, {
        key: 'chat:' + item.id,
        item,
        t,
        current: model.current,
        timeNow: clockNow,
        onOpen: openChat,
        useContextMenu: props.useContextMenu,
        useContextMenuOpener: props.useContextMenuOpener,
        renderSlot: props.renderSlot,
        renderFactorySlot: props.renderFactorySlot,
      })

      const headerActions = h('button', {
        type: 'button',
        className: 'dcs-icon-btn',
        title: t('newChat'),
        'aria-label': t('newChat'),
        'data-dsh-new-chat': '',
        onClick: () => {
          if (collapsed) setCollapsedPreference(false)
          if (typeof props.startChat === 'function') props.startChat()
        },
      }, iconElement(h, 'plus', 16))

      const searchButton = h('button', {
        type: 'button',
        className: 'dcs-search-button',
        title: t('globalSearch'),
        'aria-label': t('globalSearch'),
        'aria-expanded': searchOpen,
        'aria-controls': 'dsh-chat-global-search-results',
        'data-dsh-global-search-entry': '',
        'data-dsh-global-search-trigger': '',
        onClick: openSearch,
      }, iconElement(h, 'search', searchOpen ? 11 : 14))

      const searchInput = h('input', {
        ref: inputRef,
        type: 'text',
        className: 'dcs-search-input',
        value: query,
        placeholder: t('searchPlaceholder'),
        'aria-label': t('globalSearch'),
        'aria-controls': 'dsh-chat-global-search-results',
        maxLength: MAX_QUERY_LENGTH,
        tabIndex: searchOpen ? 0 : -1,
        autoComplete: 'off',
        autoCorrect: 'off',
        autoCapitalize: 'off',
        spellCheck: false,
        'data-dsh-global-search-input': '',
        onChange: event => setQuery(event?.target?.value ?? ''),
        onKeyDown: event => {
          if (event?.key !== 'Escape') return
          closeSearch()
        },
      })

      const searchClear = searchOpen
        ? h('button', {
            type: 'button',
            className: 'dcs-search-clear',
            title: t('clearSearch'),
            'aria-label': t('clearSearch'),
            'data-dsh-search-clear': '',
            onClick: event => {
              if (typeof event?.stopPropagation === 'function') event.stopPropagation()
              closeSearch()
            },
          }, iconElement(h, 'close', 14))
        : null

      const headerClass = 'dcs-header'
        + (searchSpacingMotion ? ' dcs-search-motion' : '')
        + (searchOpen ? ' dcs-search-open' : '')
      const titleClass = 'dcs-header-title' + (searchOpen ? ' dcs-header-title-hidden' : '')
      const actionsClass = 'dcs-header-actions' + (searchOpen ? ' dcs-header-actions-hidden' : '')
      const slotClass = 'dcs-search-slot' + (searchOpen ? ' dcs-search-slot-expanded' : '')
      const shellClass = 'dcs-search-shell' + (searchOpen ? ' dcs-search-shell-expanded' : '')
      const collapseLabel = t(collapsed ? 'expandChat' : 'collapseChat')

      const header = h('div', { className: headerClass, 'data-dsh-chat-header': '' },
        h('span', { className: titleClass },
          h('button', {
            type: 'button',
            className: 'dcs-header-toggle',
            title: collapseLabel,
            'aria-label': collapseLabel,
            'aria-expanded': !collapsed,
            'aria-controls': 'dsh-chat-section-body',
            'data-dsh-chat-collapse-toggle': '',
            onClick: toggleCollapsed,
          },
          h('span', { className: 'dcs-header-label' }, t('chat')),
          h('span', { className: 'dcs-collapse-chevron', 'aria-hidden': 'true' },
            iconElement(h, 'chevron', 14)))),
        h('div', { className: slotClass },
          h('div', {
            ref: searchRootRef,
            className: shellClass,
            'data-dsh-chat-search': '',
            onClick: openSearch,
          }, searchButton, searchInput, searchClear)),
        h('div', { className: actionsClass }, headerActions))

      const closedContent = model.chat.length > 0
        ? h('div', {
            key: 'chat-list',
            className: 'dcs-chat-list',
            role: 'tree',
            'aria-label': t('chatAria'),
            'data-dsh-chat-list': '',
          }, model.chat.map(renderChatRow))
        : h('div', { key: 'empty', className: 'dcs-empty' }, model.sessionsPending ? t('loading') : t('noChats'))

      const body = h('div', {
        key: 'body',
        id: 'dsh-chat-section-body',
        className: 'dcs-chat-body',
        hidden: collapsed,
        'data-dsh-chat-body': '',
      }, collapsed
        ? null
        : searchOpen
          ? h(GlobalSearchResults, {
              key: 'global-search',
              query,
              remote,
              sessions: props.sessions,
              workspaces: props.workspaces,
              t,
              limit: props.searchResultLimit,
              onPick: pickResult,
            })
          : closedContent)

      return h('section', {
        className: 'dcs-panel',
        'aria-label': t('chatAria'),
        'data-dsh-chat-sidebar': '',
        'data-dsh-chat-section': '',
        'data-dsh-chat-collapsed': collapsed ? 'true' : undefined,
      },
      header,
      body)
    }

    /**
     * Wrap one native WorkspaceBrowser. The original component (and therefore
     * every native slot, store action, dialog and drag interaction) is still
     * rendered with exactly its original props, except the session hook is
     * shadowed by a filtered view. The added chat section lives before it.
     */
    function createEnhancedComponent(Original, ctx, translate) {
      function EnhancedWorkspaceBrowser(props) {
        const baseUseSessions = props?.useSessions
        const baseUseWorkspaces = props?.useWorkspaces
        const adaptedUseSessions = useMemo(() => {
          if (typeof baseUseSessions !== 'function') return baseUseSessions
          return function useSessionsWithChatFilter(selector) {
            return baseUseSessions(state => {
              const filtered = withoutChatSessions(state)
              return typeof selector === 'function' ? selector(filtered) : filtered
            })
          }
        }, [baseUseSessions])
        const rawSessions = typeof baseUseSessions === 'function'
          ? baseUseSessions(state => state)
          : undefined
        const rawWorkspaces = typeof baseUseWorkspaces === 'function'
          ? baseUseWorkspaces(state => state)
          : undefined
        const visible = props?.wide !== false && typeof baseUseSessions === 'function'
        const model = useMemo(
          () => visible ? buildChatModel(rawSessions, rawWorkspaces) : null,
          [visible, rawSessions, rawWorkspaces],
        )
        if (!visible || model === null) return h(Original, props)
        return h(Fragment, null,
          h(ChatPanel, {
            key: 'dsh-chat-area',
            model,
            sessions: rawSessions,
            workspaces: rawWorkspaces,
            t: translate,
            searchSessions: props.searchSessions,
            preferStreamSearch: typeof props.useSearchRetryMs === 'function'
              || typeof props.useSearchRetryMaxMs === 'function',
            searchResultLimit: props.searchResultLimit,
            useContextMenu: props.useContextMenu,
            useContextMenuOpener: props.useContextMenuOpener,
            renderSlot: props.renderSlot,
            renderFactorySlot: props.renderFactorySlot,
            startChat: () => startChatFromProps(props, ctx),
            openSession: (id) => openSessionFromProps(props, ctx, id),
            notifyArchived: () => notifyArchivedFromProps(props),
          }),
          h(Original, { ...props, useSessions: adaptedUseSessions }))
      }
      EnhancedWorkspaceBrowser.displayName = 'DshChatSidebarWorkspaceBrowser'
      EnhancedWorkspaceBrowser[ENHANCED_MARK] = true
      EnhancedWorkspaceBrowser[ORIGINAL_MARK] = Original
      return EnhancedWorkspaceBrowser
    }

    /**
     * Keep the winning native workspace-browser entry wrapped while this
     * effect is alive. If the registry API is unavailable, or the entry's
     * component can no longer be written, the native UI is left untouched.
     */
    function installNativeSidebar(ctx, translate) {
      const slots = ctx?.slots
      if (slots === undefined || slots === null
        || typeof slots.entriesOfSlot !== 'function'
        || typeof slots.subscribe !== 'function') {
        console.warn('[dsh-chat-sidebar] slot registry cannot be observed; leaving native sidebar untouched')
        return () => {}
      }
      const patched = new Map()
      let disposed = false

      const restore = (entry, patch) => {
        if (entry === null || typeof entry !== 'object' || entry.component !== patch.wrapper) return
        try {
          entry.component = patch.original
        } catch (error) {
          console.warn('[dsh-chat-sidebar] could not restore native sidebar component', error)
        }
      }

      const reconcile = () => {
        if (disposed) return
        let winner
        try {
          const winners = slots.entriesOfSlot(WORKSPACE_SLOT)
          winner = Array.isArray(winners) ? winners[0] : undefined
        } catch {
          winner = undefined
        }
        // Restore entries that are no longer the live winner, or whose
        // component was changed by someone else since we wrapped it.
        for (const [entry, patch] of Array.from(patched)) {
          if (winner !== entry || entry.component !== patch.wrapper) {
            restore(entry, patch)
            patched.delete(entry)
          }
        }
        if (winner === null || typeof winner !== 'object' || typeof winner.component !== 'function') return
        const tracked = patched.get(winner)
        if (tracked !== undefined && winner.component === tracked.wrapper) return

        let original = winner.component
        if (original[ENHANCED_MARK] === true) {
          // A previous instance of this plugin (hot reload) or an older
          // version can still be installed while the new one is applying.
          // Wrap its underlying native component instead of stacking wrappers.
          original = original[ORIGINAL_MARK]
          if (typeof original !== 'function') return
        }
        const wrapper = createEnhancedComponent(original, ctx, translate)
        try {
          winner.component = wrapper
        } catch (error) {
          console.warn('[dsh-chat-sidebar] native sidebar entry is not writable; using it unchanged', error)
          return
        }
        if (winner.component !== wrapper) return
        patched.set(winner, { original, wrapper })
      }

      let unsubscribe
      try {
        unsubscribe = slots.subscribe(WORKSPACE_SLOT, reconcile)
      } catch (error) {
        console.warn('[dsh-chat-sidebar] could not subscribe to sidebar slot; leaving native sidebar untouched', error)
        return () => {}
      }
      try {
        reconcile()
      } catch (error) {
        // Never let a structural mismatch in a newer shell break the shell.
        console.warn('[dsh-chat-sidebar] could not attach to native sidebar; leaving it unchanged', error)
      }

      return () => {
        if (disposed) return
        disposed = true
        try {
          if (typeof unsubscribe === 'function') unsubscribe()
          else if (typeof unsubscribe?.dispose === 'function') unsubscribe.dispose()
        } catch {
          // unsubscribing is best effort during teardown
        }
        for (const [entry, patch] of patched) restore(entry, patch)
        patched.clear()
      }
    }

    const plugin = {
      inject: ['slots', 'locale'],
      apply(ctx) {
        if (typeof ctx?.locale?.register === 'function') {
          ctx.effect(
            () => ctx.locale.register(NAMESPACE, { zh: ZH, en: EN }),
            'dsh-chat-sidebar: locale',
          )
        }
        const translate = makeTranslator(ctx)
        ctx.effect(
          () => ensureStyles(),
          'dsh-chat-sidebar: styles',
        )
        ctx.effect(
          () => installNativeSidebar(ctx, translate),
          'dsh-chat-sidebar: native workspace browser',
        )
      },
    }

    // Small, non-enumerable surface for the offline contract tests. The
    // module loader / Cordis only see inject + apply.
    Object.defineProperty(plugin, '__dshChatSidebarInternals', {
      value: Object.freeze({
        CHAT_PRESET,
        SEARCH_DEBOUNCE_MS,
        SEARCH_RESULT_LIMIT,
        MAX_QUERY_LENGTH,
        COLLAPSED_STORAGE_KEY,
        ENHANCED_MARK,
        ORIGINAL_MARK,
        WORKSPACE_SLOT,
        CSS,
        ZH,
        EN,
        fallbackTranslator,
        makeTranslator,
        readCollapsedPreference,
        writeCollapsedPreference,
        projectedPreset,
        relativeTimeBucket,
        formatRowTime,
        findCurrentRow,
        withoutChatSessions,
        buildChatModel,
        searchLocalSessions,
        mergeGlobalSearch,
        isHostSearchStream,
        consumeHostSearchStream,
        runHostSearch,
        iconElement,
        createEnhancedComponent,
        installNativeSidebar,
      }),
      enumerable: false,
    })
    return plugin
  },
})
