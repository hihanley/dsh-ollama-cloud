window.__ModuleLoader__.load({
  id: '@hihanley/dsh-ollama-cloud',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const API = '/ollama-cloud/api'

    // Last successful `/usage` reading, kept outside the component so leaving the panel and
    // coming back paints the previous numbers immediately (with their timestamp) while the
    // background refresh runs, instead of showing the loading skeleton on every visit.
    let usageMemo = null

    // Keep the busy state on screen at least this long: a cached round-trip takes a few
    // milliseconds, and without a floor rapid clicks make the refresh button blink on/off.
    const USAGE_BUSY_MIN_MS = 600

    const DICT = {
      zh: {
        title: 'Ollama Cloud',
        connected: '已连接',
        disconnected: '未连接',
        keyOn: '密钥已保存',
        keyOff: '密钥未保存',
        chipModels: n => `已接入 ${n} 个模型`,
        chipNoModels: '未接入模型',
        searchOn: '搜索已开启',
        searchOff: '搜索已关闭',
        modelsTitle: '模型',
        modelsInfo: '已接入的模型会出现在对话的模型列表里，移除后立即消失。',
        currentDefault: '当前会话默认：',
        unset: '未设置',
        addModel: '添加模型',
        addModelsTitle: '添加模型',
        context: '上下文',
        maxOutput: '最大输出',
        vision: '视觉',
        reasoning: '推理',
        defaultTag: '默认',
        makeDefault: '设为默认',
        remove: '移除',
        removing: '移除中…',
        emptyTitle: '还没有接入模型',
        emptyDesc: '接入后即可在会话里选择 Ollama 的云端模型。',
        cardFootnote: '只显示已接入的模型；添加时会读取所选模型的上下文与最大输出。',
        sectionConnection: '连接与凭据',
        sectionSearch: '网页搜索',
        testConnection: '测试连接',
        testing: '测试中…',
        connectedOk: '连通正常',
        connectionFailed: '连接失败',
        endpoint: '接口地址',
        connectionHint: 'API Key 保存在 DSH 凭据库中，不写入配置文件。',
        apiKey: 'API Key',
        apiKeyPlaceholder: '粘贴 ollama.com 的 API Key',
        save: '保存',
        saving: '保存中…',
        retry: '重试',
        searchSwitch: '启用 Ollama 搜索',
        searchHardOff: '插件配置已禁用搜索。',
        searchNoEditor: '配置编辑器不可用，暂时无法切换。',
        addDesc: n => `从 ollama.com 的 ${n} 个模型中选择。`,
        addDescUnknown: '从 ollama.com 的模型中选择。',
        searchModels: '搜索模型名称…',
        refreshList: '刷新列表',
        installedTag: '已接入',
        selectedCount: n => `已选 ${n} 个`,
        addHint: '接入时会读取所选模型的上下文与最大输出。',
        addAction: n => `添加 ${n} 个`,
        adding: '添加中…',
        addingProgress: (done, total) => `正在读取所选模型的信息… ${done}/${total}`,
        rowReading: '读取中…',
        rowDone: '已完成',
        rowSkipped: '已跳过',
        rowSkippedTip: 'ollama.com 上没有该模型',
        rowDegraded: '读取失败，将使用默认上限 32K',
        retryRead: '重新读取',
        cancel: '取消',
        close: '关闭',
        removeConfirmTitle: id => `移除 ${id}？`,
        removeDefaultConfirm: id => `${id} 是当前默认模型，请选择新的默认模型：`,
        removeAndSwitch: '移除并切换',
        removeLastBlocked: '至少保留一个模型；如需完全停用 Ollama，请先在设置里切换默认模型。',
        defaultRequiresReplacement: '这是当前默认模型，请先选择新的默认模型。',
        blockedTitle: '无法移除',
        gotIt: '知道了',
        toastAdded: n => `已接入 ${n} 个模型`,
        toastRemoved: id => `已移除 ${id}`,
        toastDefault: id => `默认模型已切换为 ${id}`,
        toastRead: id => `已重新读取 ${id}`,
        skippedSuffix: n => `，跳过 ${n} 个`,
        undo: '撤销',
        needKeyFirst: '先填写密钥再添加模型',
        fillKey: '填写密钥',
        modelsUnit: '个模型',
        error: '出错了',
        bootFailed: '面板加载失败',
        loading: '加载中…',
        catalogEmpty: '目录里暂时没有模型。',
        catalogNoMatch: '没有匹配的模型',
        skeleton: '正在加载模型列表…',
        streamIncomplete: '连接中断，请重试。',
        usageTitle: '用量与限额',
        usageInfo: '老套餐的 5 小时窗口与每周限额来自 ollama.com 的余额接口；剩余百分比越低越接近上限。',
        usageNoKey: '保存 API Key 后显示用量与限额。',
        usageLoading: '正在读取用量…',
        usageUpdated: t => `更新于 ${t}`,
        usageRefresh: '刷新用量',
        usageRefreshing: '刷新中…',
        usageRetry: '重试',
        planLegacy: '老套餐 · 5 小时 / 每周',
        planCredits: '按量额度',
        planUnknown: '未知套餐',
        usageUnknown: '未识别账户类型，请检查 API Key 或套餐。',
        sessionLabel: '5 小时窗口',
        weeklyLabel: '每周限额',
        creditLabel: '本月剩余额度',
        purchasedLabel: '已购余额',
        remainingText: percent => `剩余 ${percent}%`,
        usedAmount: amount => `已用 ${amount}`,
        usedLabel: '已用',
        noData: '暂无数据',
        resetsSoon: '即将重置',
        resetInMinutes: m => `${m} 分钟后重置`,
        resetInHours: (h, m) => `${h} 小时 ${m} 分后重置`,
        resetInDays: (d, h) => `${d} 天 ${h} 小时后重置`,
        usageSource: '数据来自 ollama.com /api/balance，每 60 秒自动刷新。',
        usageKeyInvalid: 'API Key 无效或没有权限。',
        usageRateLimited: '查询过于频繁，请稍后再试。',
        resetAtLabel: '重置时间',
        staleUsage: '刷新失败，显示上次数据。',
      },
      en: {
        title: 'Ollama Cloud',
        connected: 'Connected',
        disconnected: 'Not connected',
        keyOn: 'Key saved',
        keyOff: 'No key saved',
        chipModels: n => `${n} model${n === 1 ? '' : 's'} enabled`,
        chipNoModels: 'No models enabled',
        searchOn: 'Search on',
        searchOff: 'Search off',
        modelsTitle: 'Models',
        modelsInfo: 'Enabled models show up in the session model list and disappear as soon as you remove them.',
        currentDefault: 'Session default:',
        unset: 'Unset',
        addModel: 'Add models',
        addModelsTitle: 'Add models',
        context: 'Context',
        maxOutput: 'Max output',
        vision: 'vision',
        reasoning: 'reasoning',
        defaultTag: 'Default',
        makeDefault: 'Make default',
        remove: 'Remove',
        removing: 'Removing…',
        emptyTitle: 'No models enabled yet',
        emptyDesc: 'Enable a model to use Ollama cloud models in your sessions.',
        cardFootnote: 'Only enabled models are listed; context and output limits are read when you add one.',
        sectionConnection: 'Connection and credentials',
        sectionSearch: 'Web search',
        testConnection: 'Test connection',
        testing: 'Testing…',
        connectedOk: 'Reachable',
        connectionFailed: 'Connection failed',
        endpoint: 'Endpoint',
        connectionHint: 'The API key is kept in the DSH credential store, never in the config file.',
        apiKey: 'API key',
        apiKeyPlaceholder: 'Paste an ollama.com API key',
        save: 'Save',
        saving: 'Saving…',
        retry: 'Retry',
        searchSwitch: 'Use Ollama for search',
        searchHardOff: 'Search is disabled by the plugin config.',
        searchNoEditor: 'The config editor is unavailable, so the switch cannot change.',
        addDesc: n => `Pick from the ${n} models on ollama.com.`,
        addDescUnknown: 'Pick from the models on ollama.com.',
        searchModels: 'Search model names…',
        refreshList: 'Refresh list',
        installedTag: 'Enabled',
        selectedCount: n => `${n} selected`,
        addHint: 'Context and output limits are read for the models you add.',
        addAction: n => `Add ${n}`,
        adding: 'Adding…',
        addingProgress: (done, total) => `Reading selected models… ${done}/${total}`,
        rowReading: 'Reading…',
        rowDone: 'Done',
        rowSkipped: 'Skipped',
        rowSkippedTip: 'Not on ollama.com',
        rowDegraded: 'Read failed; default limit 32K will be used',
        retryRead: 'Re-read',
        cancel: 'Cancel',
        close: 'Close',
        removeConfirmTitle: id => `Remove ${id}?`,
        removeDefaultConfirm: id => `${id} is the current default; choose a new default:`,
        removeAndSwitch: 'Remove and switch',
        removeLastBlocked: 'Keep at least one model; to disable Ollama entirely, switch your default model first.',
        defaultRequiresReplacement: 'This is the current default model; choose a new default first.',
        blockedTitle: 'Cannot remove',
        gotIt: 'Got it',
        toastAdded: n => `${n} model${n === 1 ? '' : 's'} enabled`,
        toastRemoved: id => `${id} removed`,
        toastDefault: id => `Default is now ${id}`,
        toastRead: id => `${id} re-read`,
        skippedSuffix: n => `, ${n} skipped`,
        undo: 'Undo',
        needKeyFirst: 'Save an API key before adding models',
        fillKey: 'Enter API key',
        modelsUnit: 'models',
        error: 'Error',
        bootFailed: 'The panel failed to load',
        loading: 'Loading…',
        catalogEmpty: 'No models in ollama.com right now.',
        catalogNoMatch: 'No matching models',
        skeleton: 'Loading model list…',
        streamIncomplete: 'The connection dropped. Try again.',
        usageTitle: 'Usage & limits',
        usageInfo: 'Legacy plans report a 5-hour window and a weekly limit from ollama.com; lower remaining means closer to the cap.',
        usageNoKey: 'Save an API key to show usage and limits.',
        usageLoading: 'Loading usage…',
        usageUpdated: t => `Updated ${t}`,
        usageRefresh: 'Refresh usage',
        usageRefreshing: 'Refreshing…',
        usageRetry: 'Retry',
        planLegacy: 'Legacy plan · 5h / weekly',
        planCredits: 'Usage credits',
        planUnknown: 'Unknown plan',
        usageUnknown: 'Unrecognized account type; check the API key or plan.',
        sessionLabel: '5-hour window',
        weeklyLabel: 'Weekly limit',
        creditLabel: 'Included credits left',
        purchasedLabel: 'Purchased balance',
        remainingText: percent => `${percent}% left`,
        usedAmount: amount => `${amount} used`,
        usedLabel: 'used',
        noData: 'No data',
        resetsSoon: 'Resetting soon',
        resetInMinutes: m => `resets in ${m}m`,
        resetInHours: (h, m) => `resets in ${h}h ${m}m`,
        resetInDays: (d, h) => `resets in ${d}d ${h}h`,
        usageSource: 'Data from ollama.com /api/balance; refreshes every 60 seconds.',
        usageKeyInvalid: 'The API key is invalid or lacks permission.',
        usageRateLimited: 'Too many requests; try again shortly.',
        resetAtLabel: 'Resets at',
        staleUsage: 'Refresh failed; showing the previous reading.',
      },
    }

    function dictFor(localeId) {
      return String(localeId || 'en').toLowerCase().startsWith('zh') ? DICT.zh : DICT.en
    }

    function messageOf(caught) {
      return caught instanceof Error ? caught.message : String(caught)
    }

    async function api(path, init) {
      const options = init || {}
      const method = String(options.method || 'GET').toUpperCase()
      let response
      for (let attempt = 0; attempt < 5; attempt += 1) {
        response = await fetch(API + path, {
          headers: { 'content-type': 'application/json' },
          ...options,
        })
        // A cold boot can serve the page before the Host mounts this route. Retry only
        // idempotent GETs: a POST 404 is a real answer (`NOT_INSTALLED`, unknown endpoint)
        // and replaying a mutation would be wrong.
        if (response.status !== 404 || method !== 'GET') break
        await new Promise(resolve => setTimeout(resolve, 400))
      }
      let body = {}
      try {
        body = await response.json()
      } catch {}
      if (!response.ok) {
        const error = new Error((body && body.error) || `HTTP ${response.status}`)
        error.status = response.status
        error.code = body && body.code
        throw error
      }
      return body
    }

    function formatTokens(value) {
      const number = Number(value)
      if (!Number.isFinite(number) || number <= 0) return '—'
      if (number >= 1024 * 1024) {
        return `${(number / (1024 * 1024)).toFixed(number % (1024 * 1024) === 0 ? 0 : 1)}M`
      }
      if (number >= 1024) return `${Math.round(number / 1024)}K`
      return String(number)
    }

    function formatLatency(value) {
      const number = Number(value)
      if (!Number.isFinite(number) || number < 0) return '—'
      if (number < 1000) return `${Math.max(0, Math.round(number))} ms`
      return `${(number / 1000).toFixed(1)} s`
    }

    function formatUsd(value) {
      if (value === null || value === undefined || value === '') return '—'
      const number = Number(value)
      if (!Number.isFinite(number)) return '—'
      return `$${number.toFixed(2)}`
    }

    // Local wall clock: `HH:MM` while it is still today, `MM-DD HH:MM` once the reset
    // crosses midnight, so a weekly window never looks like it resets in a few hours.
    function formatClock(value, now) {
      if (value === null || value === undefined || value === '') return ''
      const date = new Date(value)
      if (!Number.isFinite(date.getTime())) return ''
      const reference = new Date(Number.isFinite(Number(now)) ? Number(now) : Date.now())
      const sameDay = date.getFullYear() === reference.getFullYear()
        && date.getMonth() === reference.getMonth()
        && date.getDate() === reference.getDate()
      const options = sameDay
        ? { hour: '2-digit', minute: '2-digit' }
        : { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }
      try {
        return new Intl.DateTimeFormat(undefined, { ...options, hour12: false }).format(date)
      } catch {
        return ''
      }
    }

    function clampPercent(value) {
      const number = Number(value)
      if (!Number.isFinite(number)) return null
      return Math.min(100, Math.max(0, Math.round(number)))
    }

    // Thresholds are on *remaining*: a nearly spent window must read as danger.
    function usageTone(percent) {
      if (percent >= 40) return 'is-ok'
      if (percent >= 15) return 'is-warn'
      return 'is-low'
    }

    function usageCountdown(d, resetsAt, now) {
      if (resetsAt === null || resetsAt === undefined || resetsAt === '') return ''
      const target = new Date(resetsAt).getTime()
      if (!Number.isFinite(target)) return ''
      const reference = Number.isFinite(Number(now)) ? Number(now) : Date.now()
      const remainingMs = target - reference
      if (remainingMs <= 0) return d.resetsSoon
      // Split the ceiling number of minutes so an exact "2h 13m" never renders as "2h 12m"
      // just because a few milliseconds have already elapsed.
      const totalMinutes = Math.ceil(remainingMs / 60000)
      if (totalMinutes < 60) return d.resetInMinutes(Math.max(1, totalMinutes))
      const totalHours = Math.floor(totalMinutes / 60)
      if (totalHours < 24) return d.resetInHours(totalHours, totalMinutes % 60)
      const days = Math.floor(totalHours / 24)
      return d.resetInDays(days, totalHours % 24)
    }

    // Host maps upstream 401/403 and 429 to these codes; anything else falls back to the
    // message the route already produced.
    function usageErrorText(d, caught) {
      const code = caught && caught.code
      if (code === 'KEY_INVALID') return d.usageKeyInvalid
      if (code === 'RATE_LIMITED') return d.usageRateLimited
      return messageOf(caught)
    }

    function button(label, onClick, options) {
      const opts = options || {}
      const classes = ['oc-btn']
      if (opts.primary) classes.push('oc-btn-primary')
      if (opts.danger) classes.push('oc-btn-danger')
      if (opts.small) classes.push('oc-btn-sm')
      if (opts.flat) classes.push('oc-btn-flat')
      return h('button', {
        type: 'button',
        ref: opts.ref,
        className: classes.join(' '),
        onClick,
        disabled: Boolean(opts.disabled),
        title: opts.title || undefined,
        'aria-label': opts.ariaLabel || undefined,
        'aria-expanded': typeof opts.expanded === 'boolean' ? opts.expanded : undefined,
        'aria-controls': opts.controls || undefined,
      },
      opts.icon ? h('span', { className: 'oc-btn-icon', 'aria-hidden': true }, opts.icon) : null,
      h('span', { className: 'oc-btn-label' }, label))
    }

    function rowAction(label, onClick, options) {
      const opts = options || {}
      return h('button', {
        type: 'button',
        className: `oc-row-act${opts.danger ? ' oc-row-act-danger' : ''}`,
        onClick,
        disabled: Boolean(opts.disabled),
      }, label)
    }

    function toggle(on, onChange, options) {
      const opts = options || {}
      return h('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': Boolean(on),
        'aria-label': opts.label || undefined,
        title: opts.title || undefined,
        className: `oc-switch${on ? ' oc-switch-on' : ''}`,
        onClick: onChange,
        disabled: Boolean(opts.disabled),
      }, h('span', { className: 'oc-knob' }))
    }

    function infoTip(label, text, size) {
      return h('button', {
        type: 'button',
        className: 'oc-info',
        'aria-label': `${label}: ${text}`,
      },
      infoIcon(size || 13),
      h('span', { className: 'oc-tip', role: 'tooltip' }, text))
    }

    /* ---------- inline SVG icons ---------- */
    function svgProps(size, filled) {
      return {
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        fill: filled ? 'currentColor' : 'none',
        stroke: filled ? 'none' : 'currentColor',
        strokeWidth: filled ? 0 : 1.6,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: false,
      }
    }

    function brandIcon(size) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 64 64',
        'aria-hidden': true,
        focusable: false,
      }, h('path', {
        fill: 'currentColor',
        d: 'M20.5 48h24.2c6.8 0 12.3-5.1 12.3-11.6 0-6.2-5-11.1-11.4-11.6C43.9 18.4 38.4 14 32 14c-7.1 0-13 5.2-13.9 12C12.3 26.6 8 31.4 8 37.1 8 43.4 13.4 48 20.5 48Z',
      }))
    }

    function plusIcon(size) {
      return h('svg', svgProps(size, false), h('path', { d: 'M8 3.2v9.6M3.2 8h9.6', strokeWidth: 1.7 }))
    }

    function infoIcon(size) {
      return h('svg', svgProps(size, false),
        h('circle', { cx: 8, cy: 8, r: 5.8, strokeWidth: 1.4 }),
        h('path', { d: 'M8 7.2v3.5', strokeWidth: 1.4 }),
        h('circle', { cx: 8, cy: 5.1, r: 0.9, fill: 'currentColor', stroke: 'none', strokeWidth: 0 }))
    }

    function xIcon(size) {
      return h('svg', svgProps(size, false), h('path', { d: 'M4 4l8 8M12 4l-8 8' }))
    }

    function searchIcon(size) {
      return h('svg', svgProps(size, false),
        h('circle', { cx: 7, cy: 7, r: 4.2 }),
        h('path', { d: 'M10.2 10.2 13.6 13.6' }))
    }

    function refreshIcon(size) {
      return h('svg', svgProps(size, false),
        h('path', { d: 'M2.9 8a5.2 5.2 0 0 1 9-3.6L13.5 6' }),
        h('path', { d: 'M13.6 2.9v3.4h-3.4' }),
        h('path', { d: 'M13.1 8a5.2 5.2 0 0 1-9 3.6L2.5 10' }),
        h('path', { d: 'M2.4 13.1v-3.4H5.8' }))
    }

    function eyeIcon(size) {
      return h('svg', svgProps(size, false),
        h('path', { d: 'M1.8 8S4.2 3.9 8 3.9 14.2 8 14.2 8 11.8 12.1 8 12.1 1.8 8 1.8 8Z', strokeWidth: 1.4 }),
        h('circle', { cx: 8, cy: 8, r: 1.9, strokeWidth: 1.4 }))
    }

    function sparkIcon(size) {
      return h('svg', svgProps(size, false), h('path', { d: 'M8 2.2 9.5 6.5 13.8 8 9.5 9.5 8 13.8 6.5 9.5 2.2 8 6.5 6.5Z', strokeWidth: 1.4 }))
    }

    function starIcon(size) {
      return h('svg', svgProps(size, true), h('path', { d: 'M8 1.7l1.9 3.9 4.3.6-3.1 3 .7 4.2L8 11.5l-3.8 2 .7-4.2-3.1-3 4.3-.6z' }))
    }

    function checkIcon(size) {
      return h('svg', svgProps(size, false), h('path', { d: 'm3.2 8.4 3 3 6.4-6.8', strokeWidth: 2 }))
    }

    function warnIcon(size) {
      return h('svg', svgProps(size, false),
        h('path', { d: 'M8 2.8 14 13H2Z', strokeWidth: 1.5 }),
        h('path', { d: 'M8 6.6v3', strokeWidth: 1.5 }),
        h('circle', { cx: 8, cy: 11.2, r: 0.8, fill: 'currentColor', stroke: 'none', strokeWidth: 0 }))
    }

    function capBadge(label, icon) {
      return h('span', { className: 'oc-badge' }, icon, h('span', null, label))
    }

    const plugin = {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const locale = ctx.locale

        function useLocale() {
          const [, force] = React.useReducer(value => value + 1, 0)
          React.useEffect(() => locale.subscribe(() => force()), [])
          return dictFor(locale.getSnapshot().active)
        }

        function Panel() {
          const d = useLocale()
          const [status, setStatus] = React.useState(null)
          const [bootError, setBootError] = React.useState('')
          const [error, setError] = React.useState('')
          const [toasts, setToasts] = React.useState([])
          const [keyDraft, setKeyDraft] = React.useState('')
          // Per-operation busy slots. A single tag let one operation's `finally` clear
          // another's state (e.g. a finishing connection test re-enabling Save mid-save).
          const [busy, setBusy] = React.useState({})
          const [connectionResult, setConnectionResult] = React.useState(null)
          const [dialog, setDialog] = React.useState(null)
          const [catalog, setCatalog] = React.useState({ loading: false, refreshing: false, models: null, count: 0, error: '' })
          const [catalogQuery, setCatalogQuery] = React.useState('')
          const [selection, setSelection] = React.useState(() => new Set())
          const [addProgress, setAddProgress] = React.useState(null)
          const [confirmRemove, setConfirmRemove] = React.useState(null)
          // Usage is its own state: the card reports its own failures and must never raise
          // the page banner (`error` above), which is reserved for account/model operations.
          // `refreshing` drives the spinner while a request is in flight; a remount starts
          // from `usageMemo` so the card never flashes a skeleton when a reading exists.
          const [usage, setUsage] = React.useState(() => (usageMemo === null
            ? { loading: false, refreshing: false, data: null, error: '', fetchedAt: 0 }
            : { loading: false, refreshing: false, data: usageMemo.data, error: '', fetchedAt: usageMemo.fetchedAt }))
          const [usageNow, setUsageNow] = React.useState(() => Date.now())

          const keyInputRef = React.useRef(null)
          const modelCardRef = React.useRef(null)
          const connectionSectionRef = React.useRef(null)
          const searchRowRef = React.useRef(null)
          const addButtonRef = React.useRef(null)
          const dialogRef = React.useRef(null)
          const dialogSearchRef = React.useRef(null)
          const lastFocusRef = React.useRef(null)
          const aliveRef = React.useRef(true)
          const addAbortRef = React.useRef(null)
          const toastIdRef = React.useRef(0)
          const toastTimersRef = React.useRef(new Map())
          // One `/usage` request at a time, even if clicks land before the disabled state renders.
          const usageInFlightRef = React.useRef(false)
          const usageStartedRef = React.useRef(0)

          const models = React.useMemo(
            () => (status && Array.isArray(status.models) ? status.models.filter(model => model && typeof model.id === 'string') : []),
            [status],
          )
          const hasKey = Boolean(status && status.keyPresent)
          const statusLoaded = status !== null
          const searchOn = Boolean(status && status.search && status.search.on)
          const searchAllowed = !(status && status.search && status.search.allowed === false)
          const searchEditable = searchAllowed && Boolean(status && status.editorAvailable)
          const defaultSelection = status && status.defaultModel ? status.defaultModel : null
          const defaultId = defaultSelection && typeof defaultSelection.model === 'string' ? defaultSelection.model : ''
          const isAdding = Boolean(addProgress && addProgress.running)
          const installedIds = React.useMemo(() => {
            const ids = new Set(models.map(model => model.id))
            const routeIds = status && status.route && Array.isArray(status.route.modelIds) ? status.route.modelIds : []
            for (const id of routeIds) ids.add(id)
            return ids
          }, [models, status])
          const hostName = React.useMemo(() => {
            try {
              return new URL(String((status && status.baseURL) || 'https://ollama.com/v1')).host
            } catch {
              return 'ollama.com'
            }
          }, [status])

          function dismissToast(id) {
            const timer = toastTimersRef.current.get(id)
            if (timer !== undefined) clearTimeout(timer)
            toastTimersRef.current.delete(id)
            setToasts(list => list.filter(item => item.id !== id))
          }

          function pushToast(text, options) {
            const opts = options || {}
            const id = toastIdRef.current + 1
            toastIdRef.current = id
            setToasts(list => [...list, { id, text, undo: opts.undo || '' }])
            const duration = Number.isFinite(opts.duration) ? opts.duration : 4000
            const timer = setTimeout(() => dismissToast(id), duration)
            toastTimersRef.current.set(id, timer)
          }

          const refresh = React.useCallback(async () => {
            const next = await api('/status')
            if (aliveRef.current) setStatus(next)
            return next
          }, [])

          const setBusyTag = React.useCallback((tag, value) => {
            setBusy(previous => ({ ...previous, [tag]: value }))
          }, [])

          const run = React.useCallback(async (tag, operation) => {
            setBusy(previous => ({ ...previous, [tag]: true }))
            setError('')
            try {
              await operation()
            } catch (caught) {
              setError(messageOf(caught))
            } finally {
              setBusy(previous => ({ ...previous, [tag]: false }))
            }
          }, [])

          const isBusy = Object.keys(busy).some(key => busy[key])

          // `loading` only drives the skeleton while there is nothing to show: a background
          // refresh keeps the previous reading on screen and silently swaps it on success.
          // `refreshing` stays true for the whole request (plus a short minimum) so the
          // refresh button spins instead of blinking; the in-flight ref makes rapid clicks a
          // no-op even before React flushes the disabled state. `d` is a stable DICT object,
          // so the callback only changes on a locale switch.
          const loadUsage = React.useCallback(async (force) => {
            if (usageInFlightRef.current) return
            usageInFlightRef.current = true
            usageStartedRef.current = Date.now()
            setUsage(previous => ({
              ...previous,
              refreshing: true,
              loading: previous.data ? previous.loading : true,
              error: '',
            }))
            try {
              const body = await api(`/usage${force ? '?refresh=1' : ''}`)
              if (!aliveRef.current) return
              if (!body || body.available === false) {
                usageMemo = null
                setUsage({ loading: false, refreshing: true, data: null, error: '', fetchedAt: 0 })
                return
              }
              // Host answers `fetchedAt: null` for an unrecognized account shape; keep 0 so the
              // header does not claim a reading was updated "now" when there is no reading.
              const fetchedAt = Number(body.fetchedAt)
              const stamp = Number.isFinite(fetchedAt) && fetchedAt > 0 ? fetchedAt : 0
              usageMemo = { data: body, fetchedAt: stamp }
              setUsage({ loading: false, refreshing: true, data: body, error: '', fetchedAt: stamp })
              setUsageNow(Date.now())
            } catch (caught) {
              if (!aliveRef.current) return
              setUsage(previous => ({
                ...previous,
                loading: false,
                error: usageErrorText(d, caught),
              }))
            } finally {
              const remaining = USAGE_BUSY_MIN_MS - (Date.now() - usageStartedRef.current)
              if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining))
              usageInFlightRef.current = false
              if (aliveRef.current) {
                setUsage(previous => (previous.refreshing ? { ...previous, refreshing: false } : previous))
              }
            }
          }, [d])

          React.useEffect(() => {
            let cancelled = false
            ;(async () => {
              try {
                const body = await api('/status')
                if (!cancelled) setStatus(body)
              } catch (caught) {
                if (!cancelled) setBootError(messageOf(caught))
              }
            })()
            return () => { cancelled = true }
          }, [])

          React.useEffect(() => {
            if (!statusLoaded || !hasKey) return undefined
            loadUsage(false)
            const timer = setInterval(() => {
              // A hidden tab keeps this panel mounted; polling ollama.com from there would
              // spend the shared 10 requests/minute budget for nothing.
              if (document.visibilityState === 'visible') loadUsage(false)
            }, 60000)
            return () => clearInterval(timer)
          }, [statusLoaded, hasKey, loadUsage])

          React.useEffect(() => {
            if (!usage.data) return undefined
            const timer = setInterval(() => setUsageNow(Date.now()), 30000)
            return () => clearInterval(timer)
          }, [usage.data])

          React.useEffect(() => {
            aliveRef.current = true
            return () => {
              aliveRef.current = false
              if (addAbortRef.current !== null) addAbortRef.current.abort()
              for (const timer of toastTimersRef.current.values()) clearTimeout(timer)
              toastTimersRef.current.clear()
            }
          }, [])

          const modalKey = confirmRemove
            ? `confirm:${confirmRemove.modelId}`
            : (dialog ? `dialog:${dialog.type}:${dialog.modelId || ''}` : '')

          React.useEffect(() => {
            if (modalKey.length > 0) {
              let target = dialogRef.current
              if (!confirmRemove && dialog && dialog.type === 'add') {
                target = dialogSearchRef.current || dialogRef.current
              }
              if (target && typeof target.focus === 'function') target.focus()
              return
            }
            const previous = lastFocusRef.current
            lastFocusRef.current = null
            if (previous && document.contains(previous) && typeof previous.focus === 'function') {
              previous.focus()
            } else if (addButtonRef.current && document.contains(addButtonRef.current)) {
              addButtonRef.current.focus()
            }
          }, [modalKey])

          function closeDialog() {
            if (addProgress && addProgress.running) return
            setDialog(null)
            setConfirmRemove(null)
            setAddProgress(null)
            setSelection(new Set())
            setCatalogQuery('')
          }

          function forceCloseDialog() {
            setDialog(null)
            setConfirmRemove(null)
            setAddProgress(null)
            setSelection(new Set())
            setCatalogQuery('')
          }

          React.useEffect(() => {
            if (modalKey.length === 0) return undefined
            const onKeyDown = event => {
              if (event.key === 'Escape') {
                if (isAdding) return
                if (confirmRemove && busy.remove) return
                event.preventDefault()
                if (confirmRemove) setConfirmRemove(null)
                else closeDialog()
                return
              }
              if (event.key !== 'Tab') return
              const root = dialogRef.current
              if (!root) return
              const nodes = root.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')
              if (nodes.length === 0) {
                // A running add disables every control in the dialog, so there is nothing
                // to cycle to. Keep focus on the dialog container instead of letting Tab
                // walk out to the still-focusable page behind the scrim.
                event.preventDefault()
                if (typeof root.focus === 'function') root.focus()
                return
              }
              const first = nodes[0]
              const last = nodes[nodes.length - 1]
              const active = document.activeElement
              // `active === root` counts as a boundary: the confirm/blocked dialog focuses
              // its container, and without this Shift+Tab would walk out to the page.
              const atBoundary = active === root || root.contains(active) === false
              if (event.shiftKey) {
                if (atBoundary || active === first) {
                  event.preventDefault()
                  last.focus()
                }
              } else if (atBoundary || active === last) {
                event.preventDefault()
                first.focus()
              }
            }
            window.addEventListener('keydown', onKeyDown)
            return () => window.removeEventListener('keydown', onKeyDown)
          }, [modalKey, isAdding, confirmRemove, busy])

          function scrollToSection(ref) {
            const node = ref.current
            if (!node) return
            if (typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
            if (typeof node.focus === 'function') node.focus()
          }

          function focusKeyInput() {
            scrollToSection(connectionSectionRef)
            setTimeout(() => {
              if (keyInputRef.current && typeof keyInputRef.current.focus === 'function') keyInputRef.current.focus()
            }, 0)
          }

          async function loadCatalog(forceRefresh) {
            setCatalog(previous => ({
              ...previous,
              loading: !previous.models,
              refreshing: Boolean(previous.models),
              error: '',
            }))
            try {
              const body = await api(`/catalog${forceRefresh ? '?refresh=1' : ''}`)
              if (!aliveRef.current) return
              const list = Array.isArray(body.models)
                ? body.models.filter(entry => entry && typeof entry.id === 'string')
                : []
              setCatalog({
                loading: false,
                refreshing: false,
                models: list,
                count: Number.isFinite(Number(body.count)) ? Number(body.count) : list.length,
                error: '',
              })
            } catch (caught) {
              if (!aliveRef.current) return
              setCatalog(previous => ({ ...previous, loading: false, refreshing: false, error: messageOf(caught) }))
            }
          }

          function openAddDialog() {
            // Never stack overlays: the three dialogs share one focus-trap ref.
            if (confirmRemove !== null || dialog !== null) return
            if (!hasKey) {
              setError(d.needKeyFirst)
              focusKeyInput()
              return
            }
            lastFocusRef.current = document.activeElement
            setDialog({ type: 'add' })
            setSelection(new Set())
            setAddProgress(null)
            setCatalogQuery('')
            setCatalog({ loading: true, refreshing: false, models: null, count: 0, error: '' })
            loadCatalog(false)
          }

          function openBlockedDialog(message) {
            // `removeModel` clears confirmRemove and then calls this; do not look at that
            // soon-to-be-stale state here, only at the shared `dialog` slot.
            if (dialog !== null && dialog.type === 'add') return
            lastFocusRef.current = document.activeElement
            setDialog({ type: 'blocked', message })
          }

          function toggleSelection(id) {
            if (isAdding) return
            setSelection(previous => {
              const next = new Set(previous)
              if (next.has(id)) next.delete(id)
              else next.add(id)
              return next
            })
          }

          function isDefaultModel(id) {
            return defaultId.length > 0 && defaultId === id
          }

          async function submitAdd() {
            if (addProgress && addProgress.running) return
            const ids = Array.from(selection)
            if (ids.length === 0) return
            const rows = {}
            for (const id of ids) rows[id] = 'reading'
            setAddProgress({ total: ids.length, done: 0, rows, running: true, error: '' })
            setError('')
            const controller = new AbortController()
            addAbortRef.current = controller
            let finished = false

            const applyDone = message => {
              finished = true
              const added = Array.isArray(message.added) ? message.added : []
              const skipped = Array.isArray(message.skipped) ? message.skipped : []
              let text = d.toastAdded(added.length)
              if (skipped.length > 0) text += d.skippedSuffix(skipped.length)
              pushToast(text)
              forceCloseDialog()
              if (message.status) setStatus(message.status)
              else refresh().catch(() => {})
            }

            const handleLine = rawLine => {
              if (finished || rawLine.length === 0) return
              let message
              try {
                message = JSON.parse(rawLine)
              } catch {
                return
              }
              if (!message || typeof message !== 'object') return
              if (message.type === 'start') {
                const total = Number(message.total)
                setAddProgress(previous => (
                  previous ? { ...previous, total: Number.isFinite(total) ? total : previous.total } : previous
                ))
                return
              }
              if (message.type === 'model') {
                setAddProgress(previous => {
                  if (!previous) return previous
                  const nextRows = { ...previous.rows }
                  // `skipped` marks a model that will not be added (not on Ollama Cloud);
                  // it still resolves the row and advances the counter, so the progress
                  // bar always reaches N/N.
                  // Judge success by `degraded`, not by the optional `ok` flag: a Host that
                  // predates the flag still resolves the model, and a degraded read is a
                  // completed row with a fallback, not a failure.
                  nextRows[String(message.id)] = typeof message.skipped === 'string' && message.skipped.length > 0
                    ? 'skipped'
                    : (message.ok !== false && message.degraded !== true ? 'done' : 'degraded')
                  return { ...previous, rows: nextRows, done: previous.done + 1 }
                })
                return
              }
              if (message.type === 'done') {
                applyDone(message)
                return
              }
              if (message.type === 'error') {
                throw new Error(typeof message.error === 'string' && message.error.length > 0 ? message.error : d.error)
              }
            }

            try {
              const response = await fetch(`${API}/models/add?stream=1`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ models: ids }),
                signal: controller.signal,
              })
              if (!response.ok) {
                let payload = {}
                try {
                  payload = await response.json()
                } catch {}
                const failure = new Error((payload && payload.error) || `HTTP ${response.status}`)
                failure.status = response.status
                failure.code = payload && payload.code
                throw failure
              }
              if (!response.body || typeof response.body.getReader !== 'function') {
                const payload = await response.json()
                if (payload && payload.type === 'error') throw new Error(payload.error || d.error)
                applyDone(payload || {})
                return
              }
              // A host that answers `?stream=1` with plain JSON (older build) still works.
              let contentType = ''
              try {
                contentType = String(response.headers && response.headers.get ? response.headers.get('content-type') || '' : '')
              } catch {}
              if (contentType.includes('application/json') && !contentType.includes('ndjson')) {
                const payload = await response.json()
                if (payload && payload.type === 'error') throw new Error(payload.error || d.error)
                applyDone(payload || {})
                return
              }
              const reader = response.body.getReader()
              const decoder = new TextDecoder()
              let buffer = ''
              while (!finished) {
                const step = await reader.read()
                if (step.done) break
                buffer += decoder.decode(step.value, { stream: true })
                let newline = buffer.indexOf('\n')
                while (newline >= 0) {
                  const line = buffer.slice(0, newline).trim()
                  buffer = buffer.slice(newline + 1)
                  handleLine(line)
                  if (finished) break
                  newline = buffer.indexOf('\n')
                }
              }
              if (!finished) {
                buffer += decoder.decode()
                if (buffer.trim().length > 0) handleLine(buffer.trim())
              }
              if (!finished) throw new Error(d.streamIncomplete)
              try {
                await reader.cancel()
              } catch {}
            } catch (caught) {
              if (!aliveRef.current) return
              if (caught && caught.name === 'AbortError') return
              setAddProgress(previous => (
                previous ? { ...previous, running: false, error: messageOf(caught) } : previous
              ))
            } finally {
              addAbortRef.current = null
            }
          }

          async function removeModel(id, newDefault, options) {
            const opts = options || {}
            setBusyTag('remove', true)
            setError('')
            try {
              const payload = { model: id }
              if (typeof newDefault === 'string' && newDefault.length > 0) payload.newDefault = newDefault
              const body = await api('/models/remove', { method: 'POST', body: JSON.stringify(payload) })
              if (body.status) setStatus(body.status)
              else await refresh()
              pushToast(d.toastRemoved(id), opts.undo ? { duration: 5000, undo: id } : {})
              return true
            } catch (caught) {
              setConfirmRemove(null)
              if (caught && caught.code === 'LAST_MODEL') {
                openBlockedDialog(d.removeLastBlocked)
              } else if (caught && caught.code === 'DEFAULT_MODEL_REQUIRES_REPLACEMENT') {
                openBlockedDialog(d.defaultRequiresReplacement)
              } else {
                setError(messageOf(caught))
              }
              return false
            } finally {
              setBusyTag('remove', false)
            }
          }

          function requestRemove(model) {
            // One overlay at a time: the add/blocked dialog and this confirm share a ref.
            if (isBusy || dialog !== null || confirmRemove !== null) return
            if (models.length <= 1) {
              openBlockedDialog(d.removeLastBlocked)
              return
            }
            if (isDefaultModel(model.id)) {
              const remaining = models.filter(entry => entry.id !== model.id)
              lastFocusRef.current = document.activeElement
              setConfirmRemove({ modelId: model.id, newDefault: remaining.length > 0 ? remaining[0].id : '' })
              return
            }
            removeModel(model.id, undefined, { undo: true })
          }

          async function confirmRemoveApply() {
            if (!confirmRemove || !confirmRemove.newDefault || isBusy) return
            const target = confirmRemove
            const ok = await removeModel(target.modelId, target.newDefault, { undo: false })
            if (ok) setConfirmRemove(null)
          }

          async function undoRemove(id) {
            // Defense in depth: the toast is not clickable under a modal, and an undo must
            // never race an in-flight add/remove with a route write.
            if (isAdding || isBusy || dialog !== null || confirmRemove !== null) return
            try {
              const body = await api('/models/add', { method: 'POST', body: JSON.stringify({ models: [id] }) })
              if (body.status) setStatus(body.status)
              else await refresh()
              const added = Array.isArray(body.added) ? body.added.length : 1
              pushToast(d.toastAdded(added))
            } catch (caught) {
              setError(messageOf(caught))
            }
          }

          function saveKey() {
            return run('key', async () => {
              await api('/key', { method: 'POST', body: JSON.stringify({ value: keyDraft }) })
              setKeyDraft('')
              await refresh()
              // A new key can belong to a different account or plan. With an existing key the
              // hasKey effect below will not re-run, so read once here; saving the first key
              // lets that effect do it, keeping one request per save.
              if (hasKey) loadUsage(true)
              pushToast(d.keyOn)
            })
          }

          function testConnection() {
            setBusyTag('connection', true)
            setConnectionResult(null)
            setError('')
            ;(async () => {
              try {
                const body = await api('/connection-test', { method: 'POST', body: '{}' })
                if (!aliveRef.current) return
                setConnectionResult({
                  ok: true,
                  latencyMs: Number(body.latencyMs) || 0,
                  models: Number(body.models) || 0,
                })
              } catch (caught) {
                if (!aliveRef.current) return
                setConnectionResult({ ok: false, error: messageOf(caught) })
              } finally {
                if (aliveRef.current) setBusyTag('connection', false)
              }
            })()
          }

          function toggleSearch() {
            return run('toggle', async () => {
              const enabled = !searchOn
              const body = await api('/search-toggle', { method: 'POST', body: JSON.stringify({ enabled }) })
              if (body.status) setStatus(body.status)
              else await refresh()
              pushToast(enabled ? d.searchOn : d.searchOff)
            })
          }

          function applyDefault(id) {
            return run('default', async () => {
              await api('/default-model', { method: 'POST', body: JSON.stringify({ model: id }) })
              await refresh()
              pushToast(d.toastDefault(id))
            })
          }

          function reprobe(id) {
            return run(`probe:${id}`, async () => {
              const body = await api('/models/probe', { method: 'POST', body: JSON.stringify({ model: id }) })
              if (body.status) setStatus(body.status)
              else await refresh()
              pushToast(d.toastRead(id))
            })
          }

          function retryBoot() {
            setBootError('')
            refresh().catch(caught => {
              if (aliveRef.current) setBootError(messageOf(caught))
            })
          }

          function renderModelRow(model) {
            const isDefault = isDefaultModel(model.id)
            const vision = Array.isArray(model.input) && model.input.includes('image')
            const hasReasoning = model.reasoningEfforts !== null
              && typeof model.reasoningEfforts === 'object'
              && Object.keys(model.reasoningEfforts).length > 0
            const maxTokens = Number(model.maxTokens)
            const degraded = !Number.isFinite(maxTokens) || maxTokens <= 0
            return h('div', { key: model.id, className: 'oc-row' },
              h('div', { className: 'oc-row-main' },
                h('div', { className: 'oc-row-name' },
                  h('span', { className: 'oc-mono' }, model.id),
                  vision ? capBadge(d.vision, eyeIcon(10)) : null,
                  hasReasoning ? capBadge(d.reasoning, sparkIcon(10)) : null,
                  isDefault ? h('span', { className: 'oc-tag-default' }, starIcon(10), h('span', null, d.defaultTag)) : null),
                h('div', { className: 'oc-row-meta' },
                  h('span', null, d.context),
                  h('b', null, formatTokens(model.contextWindow)),
                  h('span', null, '·'),
                  h('span', null, d.maxOutput),
                  h('b', null, formatTokens(model.maxTokens)),
                  degraded ? infoTip(d.maxOutput, d.rowDegraded, 12) : null)),
              h('div', { className: 'oc-row-actions' },
                degraded ? rowAction(
                  busy[`probe:${model.id}`] ? d.rowReading : d.retryRead,
                  () => reprobe(model.id),
                  { disabled: isBusy },
                ) : null,
                !isDefault ? rowAction(d.makeDefault, () => applyDefault(model.id), { disabled: isBusy }) : null,
                rowAction(
                  busy.remove ? d.removing : d.remove,
                  () => requestRemove(model),
                  { danger: true, disabled: isBusy },
                )))
          }

          function renderEmptyState() {
            const callToAction = hasKey
              ? button(d.addModel, openAddDialog, { primary: true, icon: plusIcon(14) })
              : button(d.fillKey, focusKeyInput, { primary: true })
            return h('div', { className: 'oc-empty' },
              h('div', { className: 'oc-empty-icon' }, brandIcon(22)),
              h('h3', { className: 'oc-empty-title' }, d.emptyTitle),
              h('p', { className: 'oc-empty-desc' }, d.emptyDesc),
              callToAction)
          }

          function renderUsageQuota(key, label, quota) {
            const percent = quota && typeof quota === 'object' ? clampPercent(quota.remainingPercent) : null
            if (percent === null) {
              return h('div', { key, className: 'oc-quota' },
                h('div', { className: 'oc-quota-head' },
                  h('span', { className: 'oc-quota-label' }, label),
                  h('span', { className: 'oc-quota-remain oc-quota-empty' }, d.noData)))
            }
            const used = Math.min(100, Math.max(0, 100 - percent))
            const countdown = usageCountdown(d, quota.resetsAt, usageNow)
            const clock = formatClock(quota.resetsAt, usageNow)
            return h('div', { key, className: 'oc-quota' },
              h('div', { className: 'oc-quota-head' },
                h('span', { className: 'oc-quota-label' }, label),
                h('span', { className: 'oc-quota-remain' }, d.remainingText(percent))),
              // Width tracks what is *left*, so a full bar always means a healthy window.
              h('div', {
                className: `oc-bar oc-quota-bar ${usageTone(percent)}`,
                role: 'progressbar',
                'aria-valuemin': 0,
                'aria-valuemax': 100,
                'aria-valuenow': percent,
                'aria-label': `${label} · ${d.remainingText(percent)}`,
              },
              h('i', { className: 'oc-bar-fill', style: { width: `${percent}%` } })),
              h('div', { className: 'oc-quota-meta' },
                h('span', null, `${d.usedLabel} ${used}%`),
                countdown ? h('span', null, '·') : null,
                countdown ? h('span', null, countdown) : null,
                clock ? h('span', null, '·') : null,
                clock ? h('span', { title: `${d.resetAtLabel} ${clock}` }, clock) : null))
          }

          function renderUsageCredits(credits) {
            const source = credits && typeof credits === 'object' ? credits : null
            // Host allows `remainingUsd: null`; `Number(null)` would read as $0.00 and paint a
            // red 0% bar, so a missing dollar amount is "no data", not a spent balance.
            const remainingValue = source ? source.remainingUsd : null
            const remainingUsd = remainingValue === null || remainingValue === undefined ? NaN : Number(remainingValue)
            if (!source || !Number.isFinite(remainingUsd)) {
              return h('div', { className: 'oc-quota' },
                h('div', { className: 'oc-quota-head' },
                  h('span', { className: 'oc-quota-label' }, d.creditLabel),
                  h('span', { className: 'oc-quota-remain oc-quota-empty' }, d.noData)))
            }
            const allowanceValue = source.allowanceUsd
            const allowanceUsd = allowanceValue === null || allowanceValue === undefined ? NaN : Number(allowanceValue)
            // A credit plan may report a balance without an allowance (e.g. a plan change took
            // effect mid-period). Show the remaining amount without inventing a 0% bar.
            const hasAllowance = Number.isFinite(allowanceUsd) && allowanceUsd > 0
            const percent = hasAllowance ? clampPercent((remainingUsd / allowanceUsd) * 100) : null
            const usedUsd = hasAllowance ? Math.max(0, allowanceUsd - remainingUsd) : NaN
            const countdown = usageCountdown(d, source.periodUntil, usageNow)
            const clock = formatClock(source.periodUntil, usageNow)
            return h('div', { className: 'oc-quota' },
              h('div', { className: 'oc-quota-head' },
                h('span', { className: 'oc-quota-label' }, d.creditLabel),
                h('span', { className: 'oc-quota-remain' },
                  `${formatUsd(remainingUsd)} / ${formatUsd(hasAllowance ? allowanceUsd : null)}`)),
              percent === null
                ? null
                : h('div', {
                  className: `oc-bar oc-quota-bar ${usageTone(percent)}`,
                  role: 'progressbar',
                  'aria-valuemin': 0,
                  'aria-valuemax': 100,
                  'aria-valuenow': percent,
                  'aria-label': `${d.creditLabel} · ${d.remainingText(percent)}`,
                },
                h('i', { className: 'oc-bar-fill', style: { width: `${percent}%` } })),
              h('div', { className: 'oc-quota-meta' },
                Number.isFinite(usedUsd) ? h('span', null, d.usedAmount(formatUsd(usedUsd))) : null,
                Number.isFinite(usedUsd) && countdown ? h('span', null, '·') : null,
                countdown ? h('span', null, countdown) : null,
                countdown && clock ? h('span', null, '·') : null,
                clock ? h('span', { title: `${d.resetAtLabel} ${clock}` }, clock) : null))
          }

          function renderUsagePurchased(purchasedUsd) {
            const amount = purchasedUsd === null || purchasedUsd === undefined ? NaN : Number(purchasedUsd)
            if (!Number.isFinite(amount) || amount <= 0) return null
            return h('div', { className: 'oc-quota oc-quota-purchased' },
              h('span', { className: 'oc-quota-label' }, d.purchasedLabel),
              h('span', { className: 'oc-quota-remain' }, formatUsd(amount)))
          }

          function renderUsageCard() {
            const data = usage.data
            const plan = data && typeof data.plan === 'string' ? data.plan : ''
            const planText = !data
              ? ''
              : (plan === 'legacy' ? d.planLegacy : (plan === 'credits' ? d.planCredits : d.planUnknown))
            const updatedText = data && usage.fetchedAt > 0 ? formatClock(usage.fetchedAt, usageNow) : ''
            const skeleton = h('div', { className: 'oc-skeleton', role: 'status', 'aria-label': d.usageLoading },
              h('span', { className: 'oc-sr' }, d.usageLoading),
              [0, 1].map(index => h('div', { key: index, className: 'oc-skel-row' })))

            let body
            if (!hasKey) {
              body = h('p', { className: 'oc-usage-hint' }, d.usageNoKey)
            } else if (usage.loading && !data) {
              body = skeleton
            } else if (usage.error && !data) {
              body = h('div', { className: 'oc-usage-error' },
                h('p', { className: 'oc-err' }, usage.error),
                button(d.usageRetry, () => loadUsage(true), { small: true }))
            } else if (!data) {
              // Has a key but no reading yet: keep the skeleton rather than flashing a
              // "save a key" hint in the frame before the first request starts.
              body = skeleton
            } else if (plan === 'legacy') {
              body = h(React.Fragment, null,
                renderUsageQuota('session', d.sessionLabel, data.session),
                renderUsageQuota('weekly', d.weeklyLabel, data.weekly),
                // Purchased credits are extra balance on either plan generation.
                renderUsagePurchased(data.purchasedUsd))
            } else if (plan === 'credits') {
              body = h(React.Fragment, null,
                renderUsageCredits(data.credits),
                renderUsagePurchased(data.purchasedUsd))
            } else {
              body = h('p', { className: 'oc-usage-hint' }, d.usageUnknown)
            }

            return h('section', {
              className: 'oc-card oc-usage',
              'aria-label': d.usageTitle,
            },
            h('div', { className: 'oc-card-head' },
              h('div', { className: 'oc-card-head-title' },
                h('h2', { className: 'oc-card-title' }, d.usageTitle),
                infoTip(d.usageTitle, d.usageInfo)),
              h('div', { className: 'oc-head-right oc-usage-head-right' },
                planText ? h('span', { className: 'oc-badge oc-usage-plan' }, planText) : null,
                updatedText ? h('span', { className: 'oc-usage-updated' }, d.usageUpdated(updatedText)) : null,
                hasKey
                  // The label never changes: swapping "刷新用量" for "刷新中…" resized the
                  // button and made the header jitter on every refresh. The spinning icon (plus
                  // the screen-reader status below) carries the busy state instead.
                  ? button(d.usageRefresh, () => loadUsage(true), {
                    small: true,
                    flat: true,
                    // The icon spins for the whole request, so a manual refresh and the silent
                    // 60 s poll both read as "working" rather than "nothing happened".
                    icon: h('span', { className: usage.refreshing ? 'oc-usage-spin' : undefined }, refreshIcon(13)),
                    ariaLabel: usage.refreshing ? d.usageRefreshing : d.usageRefresh,
                    disabled: usage.refreshing,
                  })
                  : null,
                hasKey && usage.refreshing
                  ? h('span', { className: 'oc-sr', role: 'status' }, d.usageRefreshing)
                  : null)),
            h('div', { className: 'oc-usage-body' },
              body,
              // A failed refresh keeps the last good reading on the card, with the failure
              // stated underneath instead of replacing data the user can still use.
              data && usage.error
                ? h('div', { className: 'oc-usage-stale' },
                  warnIcon(12),
                  h('span', { className: 'oc-usage-stale-text', title: usage.error }, d.staleUsage),
                  button(d.usageRetry, () => loadUsage(true), { small: true, flat: true }))
                : null),
            h('div', { className: 'oc-card-note' },
              infoIcon(12),
              h('span', null, d.usageSource)))
          }

          const styleNode = h('style', null, STYLES)

          if (!status) {
            return h('div', { className: 'oc-root' }, styleNode,
              h('div', { className: 'oc-page' },
                h('header', { className: 'oc-topbar' },
                  h('div', { className: 'oc-brand' },
                    h('span', { className: 'oc-brand-mark' }, brandIcon(19)),
                    h('h1', { className: 'oc-title' }, d.title))),
                bootError
                  ? h('div', { className: 'oc-banner oc-banner-error' },
                    h('span', { className: 'oc-banner-text' }, `${d.bootFailed}: ${bootError}`),
                    button(d.retry, retryBoot, { small: true }))
                  : h('div', { className: 'oc-card oc-card-main' },
                    h('div', { className: 'oc-loading' }, d.loading))))
          }

          const modelCount = models.length
          const connectionSummary = h(React.Fragment, null,
            h('span', { className: `oc-dot${hasKey ? '' : ' oc-dot-idle'}` }),
            h('span', null, hasKey ? d.connected : d.disconnected),
            h('span', null, '·'),
            h('span', { className: 'oc-mono-sm' }, hostName),
            h('span', null, '·'),
            h('span', null, hasKey ? d.keyOn : d.keyOff))

          const connectionBody = h('div', { className: 'oc-body-stack' },
            h('div', { className: 'oc-field' },
              h('label', { className: 'oc-label' }, d.apiKey),
              h('div', { className: 'oc-inline' },
                h('input', {
                  ref: keyInputRef,
                  className: 'oc-input',
                  type: 'password',
                  value: keyDraft,
                  placeholder: d.apiKeyPlaceholder,
                  spellCheck: false,
                  autoComplete: 'off',
                  onChange: event => setKeyDraft(event.target.value),
                  disabled: busy.key === true,
                }),
                button(busy.key ? d.saving : d.save, saveKey, {
                  primary: true,
                  disabled: busy.key === true || keyDraft.trim().length === 0,
                }))),
            h('p', { className: 'oc-hint' }, d.connectionHint),
            h('div', { className: 'oc-kv' },
              h('span', { className: 'oc-label' }, d.endpoint),
              h('code', { className: 'oc-mono-sm' }, status.baseURL || 'https://ollama.com/v1')),
            connectionResult
              ? (connectionResult.ok
                ? h('p', { className: 'oc-ok' },
                  `${d.connectedOk} · ${formatLatency(connectionResult.latencyMs)} · ${connectionResult.models} ${d.modelsUnit}`)
                : h('div', { className: 'oc-inline' },
                  h('p', { className: 'oc-err' }, `${d.connectionFailed}: ${connectionResult.error}`),
                  button(d.retry, testConnection, { small: true })))
              : null)

          const settingsCard = h('section', { className: 'oc-card oc-settings' },
            h('div', {
              className: 'oc-set-block',
              ref: connectionSectionRef,
              tabIndex: -1,
              'aria-labelledby': 'oc-connection-title',
            },
            h('div', { className: 'oc-set-head' },
              h('div', { className: 'oc-set-head-main' },
                h('h2', { className: 'oc-card-title', id: 'oc-connection-title' }, d.sectionConnection),
                h('div', { className: 'oc-set-summary' }, connectionSummary)),
              button(busy.connection ? d.testing : d.testConnection, testConnection, {
                small: true,
                flat: true,
                disabled: isBusy || !hasKey,
              })),
            h('div', { className: 'oc-set-body' }, connectionBody)),
            h('div', {
              className: 'oc-set-row',
              ref: searchRowRef,
              tabIndex: -1,
              'aria-labelledby': 'oc-search-title',
            },
            h('div', { className: 'oc-set-row-main' },
              h('h2', { className: 'oc-card-title', id: 'oc-search-title' }, d.sectionSearch)),
            toggle(searchOn, toggleSearch, {
              label: d.searchSwitch,
              title: !searchAllowed ? d.searchHardOff : (!searchEditable ? d.searchNoEditor : undefined),
              disabled: isBusy || !searchEditable,
            })))

          let addDialog = null
          if (dialog && dialog.type === 'add') {
            const selectionCount = selection.size
            const query = catalogQuery.trim().toLowerCase()
            const visible = (catalog.models || []).filter(entry => query.length === 0 || entry.id.toLowerCase().includes(query))
            const progress = addProgress
            const running = Boolean(progress && progress.running)
            const doneCount = progress ? progress.done : 0
            const totalCount = progress ? progress.total : selectionCount
            const percent = totalCount > 0 ? Math.min(100, Math.round((doneCount / totalCount) * 100)) : 0
            const description = catalog.models && catalog.models.length > 0
              ? d.addDesc(catalog.count || catalog.models.length)
              : d.addDescUnknown

            let listBody
            if (catalog.loading) {
              listBody = h('div', { className: 'oc-skeleton', role: 'status', 'aria-label': d.skeleton },
                h('span', { className: 'oc-sr' }, d.skeleton),
                [0, 1, 2, 3, 4].map(index => h('div', { key: index, className: 'oc-skel-row' })))
            } else if (catalog.error) {
              listBody = h('div', { className: 'oc-dialog-state' },
                h('p', { className: 'oc-dialog-state-text' }, catalog.error),
                h('div', { className: 'oc-inline' },
                  button(d.retry, () => loadCatalog(false), { small: true }),
                  !hasKey
                    ? button(d.fillKey, () => {
                      forceCloseDialog()
                      focusKeyInput()
                    }, { small: true })
                    : null))
            } else if (visible.length === 0) {
              listBody = h('div', { className: 'oc-dialog-state' },
                h('p', { className: 'oc-dialog-state-text' }, query.length > 0 ? d.catalogNoMatch : d.catalogEmpty))
            } else {
              listBody = visible.map(entry => {
                const installed = installedIds.has(entry.id)
                const checked = selection.has(entry.id)
                const rowState = progress && progress.rows ? progress.rows[entry.id] : undefined
                let statusNode = null
                if (rowState === 'done') {
                  statusNode = h('span', { className: 'oc-pick-status is-done' }, checkIcon(12), d.rowDone)
                } else if (rowState === 'skipped') {
                  statusNode = h('span', { className: 'oc-pick-status is-skip', title: d.rowSkippedTip }, xIcon(12), d.rowSkipped)
                } else if (rowState === 'degraded') {
                  statusNode = h('span', { className: 'oc-pick-status is-warn' }, warnIcon(12), d.rowDegraded)
                } else if (rowState === 'reading') {
                  statusNode = h('span', { className: 'oc-pick-status is-run' }, h('span', { className: 'oc-spinner' }), d.rowReading)
                }
                return h('label', {
                  key: entry.id,
                  className: `oc-pick${installed ? ' is-disabled' : ''}`,
                },
                h('input', {
                  type: 'checkbox',
                  checked: checked,
                  disabled: installed || running,
                  'aria-label': entry.id,
                  'aria-disabled': installed ? true : undefined,
                  onChange: () => toggleSelection(entry.id),
                }),
                h('span', { className: 'oc-pick-name' }, entry.id),
                installed ? h('span', { className: 'oc-tag-live' }, d.installedTag) : null,
                statusNode)
              })
            }

            addDialog = h('div', { className: 'oc-dialog-layer' },
              h('div', {
                className: 'oc-scrim',
                onClick: () => { if (!running) closeDialog() },
              }),
              h('div', {
                className: 'oc-dialog',
                ref: dialogRef,
                role: 'dialog',
                'aria-modal': 'true',
                'aria-labelledby': 'oc-add-title',
                tabIndex: -1,
              },
              h('div', { className: 'oc-dialog-head' },
                h('div', { className: 'oc-dialog-titlebar' },
                  h('h2', { className: 'oc-dialog-title', id: 'oc-add-title' }, d.addModelsTitle),
                  h('button', {
                    type: 'button',
                    className: 'oc-dialog-x',
                    'aria-label': d.close,
                    disabled: running,
                    onClick: closeDialog,
                  }, xIcon(14))),
                h('p', { className: 'oc-dialog-desc' }, description)),
              h('div', { className: 'oc-dialog-toolbar' },
                h('label', { className: 'oc-search' },
                  h('span', { className: 'oc-search-icon' }, searchIcon(14)),
                  h('input', {
                    ref: dialogSearchRef,
                    type: 'text',
                    className: 'oc-search-input',
                    placeholder: d.searchModels,
                    value: catalogQuery,
                    onChange: event => setCatalogQuery(event.target.value),
                    disabled: running,
                    'aria-label': d.searchModels,
                  })),
                button(d.refreshList, () => loadCatalog(true), {
                  small: true,
                  icon: refreshIcon(14),
                  disabled: running || catalog.loading || catalog.refreshing,
                })),
              h('div', { className: 'oc-dialog-list' }, listBody),
              progress && progress.error
                ? h('div', { className: 'oc-dialog-error' },
                  h('span', null, progress.error),
                  button(d.retry, submitAdd, { small: true }))
                : null,
              h('div', { className: 'oc-dialog-foot' },
                running
                  ? h('div', { className: 'oc-foot-progress' },
                    h('div', { className: 'oc-prog-text' }, d.addingProgress(doneCount, totalCount)),
                    h('div', {
                      className: 'oc-bar',
                      role: 'progressbar',
                      'aria-valuemin': 0,
                      'aria-valuemax': totalCount,
                      'aria-valuenow': doneCount,
                    }, h('i', { className: 'oc-bar-fill', style: { width: `${percent}%` } })))
                  : h('div', { className: 'oc-dialog-foot-left' },
                    h('span', { className: 'oc-strong' }, d.selectedCount(selectionCount)),
                    ' · ',
                    d.addHint),
                h('div', { className: 'oc-dialog-foot-right' },
                  button(d.cancel, closeDialog, { small: true, disabled: running }),
                  button(running ? d.adding : d.addAction(selectionCount), submitAdd, {
                    small: true,
                    primary: true,
                    disabled: running || selectionCount === 0,
                  })))))
          }

          let removeDialog = null
          if (confirmRemove) {
            const remaining = models.filter(entry => entry.id !== confirmRemove.modelId)
            removeDialog = h('div', { className: 'oc-dialog-layer' },
              h('div', {
                className: 'oc-scrim',
                onClick: () => { if (!busy.remove) setConfirmRemove(null) },
              }),
              h('div', {
                className: 'oc-dialog',
                ref: dialogRef,
                role: 'dialog',
                'aria-modal': 'true',
                'aria-labelledby': 'oc-remove-title',
                tabIndex: -1,
              },
              h('div', { className: 'oc-dialog-head' },
                h('div', { className: 'oc-dialog-titlebar' },
                  h('h2', { className: 'oc-dialog-title', id: 'oc-remove-title' }, d.removeConfirmTitle(confirmRemove.modelId)),
                  h('button', {
                    type: 'button',
                    className: 'oc-dialog-x',
                    'aria-label': d.close,
                    disabled: busy.remove === true,
                    onClick: () => setConfirmRemove(null),
                  }, xIcon(14))),
                h('p', { className: 'oc-dialog-desc' }, d.removeDefaultConfirm(confirmRemove.modelId))),
              h('div', { className: 'oc-radio-list', role: 'radiogroup', 'aria-label': d.removeDefaultConfirm(confirmRemove.modelId) },
                remaining.map(entry => h('label', { key: entry.id, className: 'oc-radio' },
                  h('input', {
                    type: 'radio',
                    name: 'oc-new-default',
                    checked: confirmRemove.newDefault === entry.id,
                    disabled: busy.remove === true,
                    onChange: () => setConfirmRemove(current => (
                      current ? { ...current, newDefault: entry.id } : current
                    )),
                  }),
                  h('span', { className: 'oc-pick-name' }, entry.id)))),
              h('div', { className: 'oc-dialog-foot' },
                h('div', { className: 'oc-dialog-foot-right' },
                  button(d.cancel, () => setConfirmRemove(null), { small: true, disabled: busy.remove === true }),
                  button(busy.remove ? d.removing : d.removeAndSwitch, confirmRemoveApply, {
                    small: true,
                    primary: true,
                    disabled: busy.remove === true || confirmRemove.newDefault.length === 0,
                  })))))
          }

          let blockedDialog = null
          if (dialog && dialog.type === 'blocked') {
            blockedDialog = h('div', { className: 'oc-dialog-layer' },
              h('div', { className: 'oc-scrim', onClick: closeDialog }),
              h('div', {
                className: 'oc-dialog',
                ref: dialogRef,
                role: 'dialog',
                'aria-modal': 'true',
                'aria-labelledby': 'oc-blocked-title',
                tabIndex: -1,
              },
              h('div', { className: 'oc-dialog-head' },
                h('div', { className: 'oc-dialog-titlebar' },
                  h('h2', { className: 'oc-dialog-title', id: 'oc-blocked-title' }, d.blockedTitle),
                  h('button', {
                    type: 'button',
                    className: 'oc-dialog-x',
                    'aria-label': d.close,
                    onClick: closeDialog,
                  }, xIcon(14))),
                h('p', { className: 'oc-dialog-desc' }, dialog.message)),
              h('div', { className: 'oc-dialog-foot' },
                h('div', { className: 'oc-dialog-foot-right' },
                  button(d.gotIt, closeDialog, { small: true, primary: true })))))
          }

          const banner = error
            ? h('div', { className: 'oc-banner oc-banner-error' },
              h('span', { className: 'oc-banner-text' }, `${d.error}: ${error}`),
              h('button', {
                type: 'button',
                className: 'oc-banner-x',
                'aria-label': d.close,
                onClick: () => setError(''),
              }, xIcon(12)))
            : null

          const usageCard = renderUsageCard()

          const topbar = h('header', { className: 'oc-topbar' },
            h('div', { className: 'oc-brand' },
              h('span', { className: 'oc-brand-mark' }, brandIcon(19)),
              h('h1', { className: 'oc-title' }, d.title)),
            h('div', { className: 'oc-chips' },
              h('button', {
                type: 'button',
                className: 'oc-chip',
                onClick: () => scrollToSection(connectionSectionRef),
              },
              h('span', { className: `oc-dot${hasKey ? '' : ' oc-dot-idle'}` }),
              h('span', null, hasKey ? d.connected : d.disconnected),
              h('span', { className: 'oc-chip-host' }, hostName)),
              h('button', {
                type: 'button',
                className: 'oc-chip',
                onClick: () => scrollToSection(modelCardRef),
              },
              h('span', { className: `oc-dot${modelCount > 0 ? '' : ' oc-dot-idle'}` }),
              h('span', null, modelCount > 0 ? d.chipModels(modelCount) : d.chipNoModels)),
              h('button', {
                type: 'button',
                className: 'oc-chip',
                onClick: () => scrollToSection(searchRowRef),
              },
              h('span', { className: `oc-dot${searchOn ? '' : ' oc-dot-idle'}` }),
              h('span', null, searchOn ? d.searchOn : d.searchOff))))

          const modelCard = h('section', {
            className: 'oc-card oc-card-main',
            ref: modelCardRef,
            tabIndex: -1,
            'aria-label': d.modelsTitle,
          },
          h('div', { className: 'oc-card-head' },
            h('div', { className: 'oc-card-head-title' },
              h('h2', { className: 'oc-card-title' }, d.modelsTitle),
              infoTip(d.modelsTitle, d.modelsInfo)),
            h('div', { className: 'oc-head-right' },
              h('div', { className: 'oc-default-line' },
                h('span', null, d.currentDefault),
                defaultSelection
                  ? h('code', null, `${defaultSelection.provider || ''} / ${defaultSelection.model || ''}`)
                  : h('span', { className: 'oc-unset' }, d.unset)),
              modelCount > 0
                ? button(d.addModel, openAddDialog, {
                  ref: addButtonRef,
                  primary: true,
                  icon: plusIcon(14),
                  disabled: !hasKey || isBusy,
                  title: hasKey ? undefined : d.needKeyFirst,
                  ariaLabel: d.addModel,
                })
                : null)),
          h('div', { className: 'oc-rows' },
            modelCount > 0 ? models.map(renderModelRow) : renderEmptyState()),
          h('div', { className: 'oc-card-note' },
            infoIcon(12),
            h('span', null, d.cardFootnote)))

          const toastsNode = h('div', {
            // Under a modal the toast stays visible but drops below the scrim and stops
            // taking clicks: only one aria-modal surface may be interactive, and its undo
            // must not fire a route write while the dialog's add flow is running.
            className: `oc-toasts${modalKey.length > 0 ? ' is-under' : ''}`,
            'aria-live': 'polite',
            'aria-atomic': 'false',
            'aria-hidden': modalKey.length > 0 ? true : undefined,
          }, toasts.map(item => h('div', { key: item.id, className: 'oc-toast', role: 'status' },
            h('span', { className: 'oc-toast-text' }, item.text),
            item.undo
              ? h('button', {
                type: 'button',
                className: 'oc-toast-btn',
                onClick: () => {
                  dismissToast(item.id)
                  undoRemove(item.undo)
                },
              }, d.undo)
              : null,
            h('button', {
              type: 'button',
              className: 'oc-toast-x',
              'aria-label': d.close,
              onClick: () => dismissToast(item.id),
            }, xIcon(12)))))

          return h('div', { className: 'oc-root' }, styleNode,
            h('div', { className: 'oc-page' },
              topbar,
              banner,
              usageCard,
              modelCard,
              settingsCard,
              toastsNode,
              addDialog,
              removeDialog,
              blockedDialog))
        }

        function SidebarIcon(props) {
          const size = props && Number.isFinite(props.size) ? props.size : 18
          return h('svg', {
            width: size,
            height: size,
            viewBox: '0 0 64 64',
            'aria-hidden': true,
            style: { display: 'block', opacity: props && props.active ? 1 : 0.72 },
          }, h('path', {
            fill: 'currentColor',
            d: 'M20.5 48h24.2c6.8 0 12.3-5.1 12.3-11.6 0-6.2-5-11.1-11.4-11.6C43.9 18.4 38.4 14 32 14c-7.1 0-13 5.2-13.9 12C12.3 26.6 8 31.4 8 37.1 8 43.4 13.4 48 20.5 48Z',
          }))
        }

        const labelThunk = () => dictFor(locale.getSnapshot().active).title

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'ollama-cloud',
          order: 20,
          label: labelThunk,
        }, SidebarIcon))

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: 'ollama-cloud',
        }, Panel))
      },
    }

    const STYLES = `
.oc-root { --oc-line: var(--dsw-alias-border-l2); height: 100%; overflow-y: auto; overflow-x: hidden; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 1.5; }
.oc-root, .oc-root *, .oc-root *::before, .oc-root *::after { box-sizing: border-box; }
.oc-page { box-sizing: content-box; max-width: 960px; margin: 0 auto; padding: 0 clamp(24px, 4vw, 48px) 48px; display: flex; flex-direction: column; gap: 32px; }
.oc-topbar { position: sticky; top: 0; z-index: 30; display: flex; align-items: center; gap: 18px; flex-wrap: wrap; padding: calc(28px + var(--dsh-frame-top-clearance, 0px)) 0 12px; background: var(--dsw-alias-bg-base); border-bottom: 1px solid var(--oc-line); }
.oc-brand { display: flex; align-items: center; gap: 8px; flex: none; }
.oc-brand-mark { display: inline-flex; color: var(--dsw-alias-label-primary); opacity: .9; }
.oc-title { margin: 0; font-size: 15px; font-weight: 600; letter-spacing: -.01em; }
.oc-chips { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.oc-chip { display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 10px; border-radius: 999px; border: 1px solid var(--oc-line); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 12px; white-space: nowrap; cursor: pointer; }
.oc-chip:hover { border-color: var(--dsw-alias-label-secondary); }
.oc-chip:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.oc-chip-host { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; color: var(--dsw-alias-label-secondary); font-weight: 400; }
.oc-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; background: var(--dsw-alias-state-success-primary); }
.oc-dot-idle { background: var(--dsw-alias-state-idle-primary); }
.oc-banner { display: flex; align-items: center; gap: 12px; padding: 10px 14px; border-radius: 10px; border: 1px solid var(--oc-line); background: var(--dsw-alias-bg-layer-1); font-size: 13px; }
.oc-banner-text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.oc-banner-error { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.oc-banner .oc-btn { flex: none; }
.oc-banner-x { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; flex: none; padding: 0; border: 0; border-radius: 6px; background: transparent; color: inherit; cursor: pointer; }
.oc-banner-x:hover { background: var(--dsw-alias-interactive-bg-hover); }
.oc-card { background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--oc-line); border-radius: 14px; }
.oc-card-main { border-radius: 14px; }
.oc-card-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; padding: 18px 20px 14px; }
.oc-card-head-title { display: flex; align-items: center; gap: 6px; }
.oc-card-title { margin: 0; font-size: 14px; font-weight: 600; letter-spacing: -.005em; }
.oc-head-right { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; min-width: 0; }
.oc-default-line { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; font-size: 12px; color: var(--dsw-alias-label-secondary); min-width: 0; }
.oc-default-line code { min-width: 0; max-width: 100%; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; padding: 3px 7px; border-radius: 6px; background: var(--dsw-alias-bg-module-platform); color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.oc-unset { color: var(--dsw-alias-state-idle-primary); }
.oc-rows { border-top: 1px solid var(--oc-line); }
.oc-row { display: flex; align-items: center; gap: 16px; padding: 14px 20px; }
.oc-row + .oc-row { border-top: 1px solid var(--oc-line); }
.oc-row:hover, .oc-row:focus-within { background: var(--dsw-alias-interactive-bg-hover); }
.oc-row-main { display: flex; flex-direction: column; gap: 6px; min-width: 0; flex: 1; }
.oc-row-name { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.oc-mono { min-width: 0; max-width: 100%; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; letter-spacing: -.01em; overflow-wrap: anywhere; }
.oc-mono-sm { min-width: 0; max-width: 100%; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; overflow-wrap: anywhere; }
.oc-badge { display: inline-flex; align-items: center; gap: 4px; height: 19px; padding: 0 6px; border: 1px solid transparent; border-radius: 5px; background: var(--dsw-alias-bg-module-platform); color: var(--dsw-alias-label-secondary); font-size: 11px; white-space: nowrap; }
.oc-row:hover .oc-badge, .oc-row:focus-within .oc-badge { background: var(--dsw-alias-bg-module-platform); border-color: var(--oc-line); }
.oc-tag-default { display: inline-flex; align-items: center; gap: 4px; height: 19px; padding: 0 6px; border: 1px solid var(--oc-line); border-radius: 5px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-size: 11px; font-weight: 500; white-space: nowrap; }
.oc-row-meta { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.oc-row-meta b { color: var(--dsw-alias-label-primary); font-weight: 500; }
.oc-row-actions { margin-left: auto; display: flex; align-items: center; gap: 4px; flex: none; opacity: 0; transition: opacity .12s ease; }
.oc-row:hover .oc-row-actions, .oc-row:focus-within .oc-row-actions { opacity: 1; }
.oc-row-act { height: 26px; padding: 0 9px; border: 1px solid transparent; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-secondary); font-family: inherit; font-size: 12px; cursor: pointer; white-space: nowrap; }
.oc-row-act:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); border-color: var(--oc-line); color: var(--dsw-alias-label-primary); }
.oc-row-act:disabled { opacity: .5; cursor: default; }
.oc-row-act-danger { color: var(--dsw-alias-state-error-primary); }
.oc-row-act-danger:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover-danger); border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.oc-empty { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 36px 20px 38px; border-top: 1px solid var(--oc-line); }
.oc-empty-icon { display: flex; align-items: center; justify-content: center; width: 46px; height: 46px; border-radius: 50%; background: var(--dsw-alias-bg-module-platform); color: var(--dsw-alias-label-secondary); }
.oc-empty-title { margin: 14px 0 0; font-size: 14px; font-weight: 600; }
.oc-empty-desc { margin: 6px 0 0; font-size: 12.5px; color: var(--dsw-alias-label-secondary); }
.oc-empty .oc-btn { margin-top: 18px; }
.oc-card-note { display: flex; align-items: center; gap: 6px; padding: 11px 20px; border-top: 1px solid var(--oc-line); font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.oc-card-note svg { flex: none; color: var(--dsw-alias-state-idle-primary); }
.oc-settings { overflow: hidden; }
.oc-set-block { padding: 16px 20px 18px; }
.oc-set-block:focus, .oc-set-row:focus { outline: none; }
.oc-set-block + .oc-set-row { border-top: 1px solid var(--oc-line); }
.oc-set-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.oc-set-head-main { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.oc-set-summary { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.oc-set-body { margin-top: 14px; }
.oc-set-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 20px; }
.oc-set-row-main { display: flex; align-items: center; gap: 8px; min-width: 0; }
.oc-body-stack { display: flex; flex-direction: column; gap: 10px; }
.oc-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.oc-label { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.oc-inline { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.oc-input { flex: 1; min-width: 0; height: 32px; padding: 0 10px; border: 1px solid var(--oc-line); border-radius: 8px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 13px; }
.oc-input:focus { outline: none; border-color: var(--dsw-alias-brand-primary); }
.oc-input:disabled { opacity: .55; }
.oc-hint { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.oc-kv { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 12px; min-width: 0; }
.oc-ok { margin: 0; font-size: 12px; color: var(--dsw-alias-state-success-primary); overflow-wrap: anywhere; }
.oc-err { margin: 0; font-size: 12px; color: var(--dsw-alias-state-error-primary); overflow-wrap: anywhere; }
.oc-btn { display: inline-flex; align-items: center; justify-content: center; flex: none; gap: 6px; height: 32px; padding: 0 12px; border: 1px solid var(--oc-line); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 13px; font-weight: 500; white-space: nowrap; cursor: pointer; }
.oc-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.oc-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.oc-btn:disabled { opacity: .42; cursor: default; }
.oc-btn-primary { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-layer-1); }
.oc-btn-primary:hover:not(:disabled) { background: var(--dsw-alias-brand-primary); opacity: .9; }
.oc-btn-danger { color: var(--dsw-alias-state-error-primary); }
.oc-btn-sm { height: 30px; padding: 0 10px; font-size: 12.5px; }
.oc-btn-flat { background: transparent; border-color: transparent; color: var(--dsw-alias-label-secondary); font-weight: 400; }
.oc-btn-flat:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.oc-btn-icon { display: inline-flex; align-items: center; justify-content: center; }
.oc-btn-label { min-width: 0; }
.oc-switch { position: relative; flex: none; width: 36px; height: 20px; padding: 0; border: 1px solid var(--oc-line); border-radius: 999px; background: var(--dsw-alias-bg-module-platform); cursor: pointer; transition: background .15s ease, border-color .15s ease; }
.oc-switch .oc-knob { position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: var(--dsw-alias-label-secondary); transition: transform .15s ease, background .15s ease; }
.oc-switch-on { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
.oc-switch-on .oc-knob { transform: translateX(16px); background: var(--dsw-alias-bg-layer-1); }
.oc-switch:disabled { opacity: .42; cursor: default; }
.oc-switch:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.oc-info { position: relative; display: inline-flex; align-items: center; justify-content: center; padding: 0; border: 0; background: transparent; color: var(--dsw-alias-state-idle-primary); cursor: help; }
.oc-info:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; border-radius: 4px; }
.oc-tip { position: absolute; z-index: 50; left: calc(100% + 10px); top: 50%; transform: translateY(-50%); width: 264px; max-width: 60vw; padding: 7px 10px; border-radius: 8px; background: var(--dsw-alias-label-primary); color: var(--dsw-alias-bg-layer-1); font-size: 12px; line-height: 1.5; font-weight: 400; text-align: left; white-space: normal; opacity: 0; visibility: hidden; transition: opacity .12s ease, visibility .12s ease; pointer-events: none; }
.oc-tip::before { content: ""; position: absolute; right: 100%; top: calc(50% - 5px); border: 5px solid transparent; border-right-color: var(--dsw-alias-label-primary); }
.oc-info:hover .oc-tip { opacity: 1; visibility: visible; transition-delay: .3s; }
.oc-info:focus-visible .oc-tip { opacity: 1; visibility: visible; transition-delay: 0s; }
.oc-dialog-layer { position: fixed; inset: 0; z-index: 100; display: flex; align-items: center; justify-content: center; padding: 24px; }
.oc-scrim { position: absolute; inset: 0; background: var(--dsw-alias-bg-mask-3); }
.oc-dialog { position: relative; z-index: 1; display: flex; flex-direction: column; width: min(640px, 100%); max-height: calc(100vh - 48px); background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--oc-line); border-radius: 16px; overflow: hidden; }
.oc-dialog:focus { outline: none; }
.oc-dialog-head { padding: 18px 22px 8px; }
.oc-dialog-titlebar { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.oc-dialog-title { margin: 0; font-size: 15px; font-weight: 600; letter-spacing: -.01em; overflow-wrap: anywhere; }
.oc-dialog-x { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; margin: -3px -7px 0 0; flex: none; padding: 0; border: 0; border-radius: 7px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.oc-dialog-x:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.oc-dialog-x:disabled { opacity: .38; cursor: default; }
.oc-dialog-desc { margin: 6px 0 0; font-size: 12.5px; line-height: 1.5; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.oc-dialog-toolbar { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 8px; padding: 14px 22px 10px; }
.oc-search { position: relative; min-width: 0; display: block; }
.oc-search-icon { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); display: inline-flex; color: var(--dsw-alias-state-idle-primary); pointer-events: none; }
.oc-search-input { display: block; width: 100%; height: 32px; padding: 0 10px 0 30px; border: 1px solid var(--oc-line); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 12.5px; }
.oc-search-input:focus { outline: none; border-color: var(--dsw-alias-brand-primary); }
.oc-search-input:disabled { opacity: .55; }
.oc-dialog-list { padding: 2px 10px 8px; overflow-y: auto; max-height: min(420px, 45vh); min-height: 120px; }
.oc-skeleton { display: flex; flex-direction: column; gap: 6px; padding: 4px 2px; }
.oc-skel-row { height: 36px; border-radius: 8px; background: var(--dsw-alias-bg-skeleton); animation: oc-pulse 1.2s ease-in-out infinite; }
@keyframes oc-pulse { 0%, 100% { opacity: .55; } 50% { opacity: 1; } }
.oc-pick { display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 6px 12px; border-radius: 8px; cursor: pointer; }
.oc-pick:hover { background: var(--dsw-alias-interactive-bg-hover); }
.oc-pick.is-disabled { opacity: .55; cursor: default; }
.oc-pick.is-disabled:hover { background: transparent; }
.oc-pick input[type="checkbox"] { width: 16px; height: 16px; margin: 0; flex: none; accent-color: var(--dsw-alias-brand-primary); cursor: pointer; }
.oc-pick input:disabled { cursor: default; }
.oc-pick-name { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; letter-spacing: -.01em; overflow-wrap: anywhere; min-width: 0; }
.oc-pick.is-disabled .oc-pick-name { color: var(--dsw-alias-label-secondary); }
.oc-tag-live { display: inline-flex; align-items: center; flex: none; height: 18px; padding: 0 6px; border-radius: 5px; background: var(--dsw-alias-bg-module-platform); color: var(--dsw-alias-state-success-primary); font-size: 11px; font-weight: 500; }
.oc-pick-status { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; flex: none; font-size: 11.5px; white-space: nowrap; }
.oc-pick-status.is-done { color: var(--dsw-alias-state-success-primary); }
.oc-pick-status.is-run { color: var(--dsw-alias-label-secondary); }
.oc-pick-status.is-warn { color: var(--dsw-alias-state-error-primary); white-space: normal; text-align: right; }
.oc-pick-status.is-skip { color: var(--dsw-alias-label-tertiary); }
.oc-spinner { width: 12px; height: 12px; border-radius: 50%; border: 1.6px solid var(--dsw-alias-border-l2); border-top-color: var(--dsw-alias-label-secondary); animation: oc-spin 1s linear infinite; flex: none; }
@keyframes oc-spin { to { transform: rotate(360deg); } }
.oc-dialog-state { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 28px 16px; text-align: center; }
.oc-dialog-state-text { margin: 0; font-size: 12.5px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.oc-dialog-error { display: flex; align-items: center; gap: 12px; margin: 0 22px 10px; padding: 9px 12px; border: 1px solid var(--dsw-alias-state-error-primary); border-radius: 8px; color: var(--dsw-alias-state-error-primary); font-size: 12px; overflow-wrap: anywhere; }
.oc-dialog-error span { flex: 1; min-width: 0; }
.oc-dialog-foot { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; padding: 14px 22px; border-top: 1px solid var(--oc-line); }
.oc-dialog-foot-left { flex: 1; min-width: 0; font-size: 12px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.oc-dialog-foot-right { display: flex; align-items: center; gap: 8px; flex: none; margin-left: auto; }
.oc-foot-progress { display: flex; flex-direction: column; gap: 8px; flex: 1; min-width: 0; }
.oc-prog-text { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.oc-prog-text b { color: var(--dsw-alias-label-primary); font-weight: 600; }
.oc-bar { height: 3px; border-radius: 999px; background: var(--dsw-alias-bg-module-platform); overflow: hidden; }
.oc-bar-fill { display: block; height: 100%; border-radius: 999px; background: var(--dsw-alias-brand-primary); opacity: .85; transition: width .2s ease; }
.oc-radio-list { display: flex; flex-direction: column; gap: 2px; padding: 4px 22px 12px; max-height: 40vh; overflow-y: auto; }
.oc-radio { display: flex; align-items: center; gap: 10px; min-height: 38px; padding: 4px 10px; border-radius: 8px; cursor: pointer; }
.oc-radio:hover { background: var(--dsw-alias-interactive-bg-hover); }
.oc-radio input { width: 16px; height: 16px; margin: 0; flex: none; accent-color: var(--dsw-alias-brand-primary); }
.oc-toasts { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); z-index: 120; display: flex; flex-direction: column; align-items: center; gap: 8px; width: min(520px, calc(100vw - 32px)); pointer-events: none; }
/* Below the modal layer (z-index 100) while a dialog is open: text stays visible through
   the scrim, but neither the toast nor its undo button can take a click. */
.oc-toasts.is-under { z-index: 90; pointer-events: none; }
.oc-toasts.is-under .oc-toast { pointer-events: none; }
.oc-toast { display: flex; align-items: center; gap: 10px; width: 100%; padding: 9px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-size: 12.5px; pointer-events: auto; }
.oc-toast-text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.oc-toast-btn { padding: 2px 6px; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-brand-primary); font-family: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }
.oc-toast-btn:hover { background: var(--dsw-alias-interactive-bg-hover); }
.oc-toast-x { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; flex: none; }
.oc-toast-x:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.oc-loading { display: flex; align-items: center; justify-content: center; padding: 40px 20px; color: var(--dsw-alias-label-secondary); font-size: 13px; }
.oc-strong { color: var(--dsw-alias-label-primary); font-weight: 600; }
.oc-sr { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
/* ---------- usage & limits ---------- */
/* No overflow:hidden here: the header's infoTip must be able to escape the card. */
.oc-usage-head-right { gap: 10px; }
/* Reuse the dialog spinner's keyframes so refresh reads as in-progress. */
.oc-usage-spin { display: inline-flex; animation: oc-spin .8s linear infinite; }
.oc-usage-plan { flex: none; }
.oc-usage-updated { font-size: 11.5px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.oc-usage-body { padding: 0 20px 18px; display: flex; flex-direction: column; gap: 18px; }
.oc-usage-body .oc-skeleton { padding: 0; }
.oc-usage-hint { margin: 0; font-size: 12.5px; line-height: 1.5; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.oc-usage-error { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.oc-usage-error .oc-err { flex: 1; min-width: 0; }
.oc-usage-stale { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 11.5px; line-height: 1.5; color: var(--dsw-alias-state-error-primary); }
.oc-usage-stale svg { flex: none; }
.oc-usage-stale-text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.oc-quota { display: flex; flex-direction: column; gap: 8px; }
.oc-quota-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.oc-quota-label { font-size: 12.5px; color: var(--dsw-alias-label-secondary); }
.oc-quota-remain { font-size: 18px; font-weight: 600; letter-spacing: -.01em; font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-primary); }
.oc-quota-empty { font-size: 12.5px; font-weight: 400; color: var(--dsw-alias-label-secondary); }
.oc-quota-bar { height: 6px; }
.oc-quota-bar .oc-bar-fill { opacity: 1; }
.oc-quota-bar.is-ok .oc-bar-fill { background: var(--dsw-alias-state-success-primary); }
.oc-quota-bar.is-warn .oc-bar-fill { background: var(--dsw-alias-state-warn-primary); }
.oc-quota-bar.is-low .oc-bar-fill { background: var(--dsw-alias-state-error-primary); }
.oc-quota-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.oc-quota-purchased { flex-direction: row; align-items: center; justify-content: space-between; gap: 12px; }
.oc-quota-purchased .oc-quota-remain { font-size: 13px; font-weight: 500; }
@media (max-width: 760px) {
  .oc-card-head { align-items: flex-start; }
  .oc-head-right { width: 100%; justify-content: space-between; }
  .oc-row { flex-wrap: wrap; gap: 10px; }
  .oc-row-actions { width: 100%; margin-left: 0; justify-content: flex-end; opacity: 1; }
  .oc-dialog-layer { padding: 12px; }
  .oc-dialog { max-height: calc(100vh - 24px); }
  .oc-dialog-list { max-height: 45vh; }
  /* Keep the tooltip inside the card on narrow screens: anchors are on the left edge. */
  .oc-tip { left: 0; right: auto; top: calc(100% + 8px); transform: none; width: 200px; max-width: 70vw; }
  .oc-tip::before { display: none; }
  /* Usage header meta group drops under the title and wraps instead of overflowing. */
  .oc-usage .oc-head-right { width: 100%; justify-content: flex-start; gap: 8px 10px; }
  .oc-usage-plan { max-width: 100%; overflow-wrap: anywhere; }
  .oc-usage-body { padding: 0 16px 16px; }
  .oc-usage-updated { white-space: normal; }
}
/* Touch devices have no hover, so row actions must be reachable without one. */
@media (hover: none) {
  .oc-row-actions { opacity: 1; }
}
`

    return plugin
  },
})
