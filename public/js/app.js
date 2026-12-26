// ==========================================================================
// Sift - Apple Fluid Interface Logic (P0-P3 Full Suite, Zero Mock Data)
// ==========================================================================

const API_BASE = '';
const THEME_STORAGE_KEY = 'diskaegis-theme';

const PROVIDER_DEFAULTS = {
    deepseek_openai: { protocol: 'openai', model: 'deepseek-v4-flash', baseUrl: 'https://api.deepseek.com' },
    deepseek_anthropic: { protocol: 'anthropic', model: 'deepseek-v4-flash', baseUrl: 'https://api.deepseek.com/anthropic' },
    claude: { protocol: 'anthropic', model: 'claude-3-5-sonnet-20241022', baseUrl: 'https://api.anthropic.com' },
    openai: { protocol: 'openai', model: 'gpt-4o', baseUrl: 'https://api.openai.com/v1' },
    moonshot: { protocol: 'openai', model: 'moonshot-v1-8k', baseUrl: 'https://api.moonshot.cn/v1' },
    ollama: { protocol: 'openai', model: 'qwen2.5:7b', baseUrl: 'http://localhost:11434/v1' },
    custom: { protocol: 'openai', model: '', baseUrl: '' }
};

const CATEGORY_META = {
    game: { label: '游戏娱乐', filter: 'game', cssVar: '--cat-game' },
    dev: { label: '开发环境', filter: 'dev', cssVar: '--cat-dev' },
    dev_cache: { label: '编译缓存', filter: 'dev', cssVar: '--cat-dev-cache' },
    media: { label: '影音录屏', filter: 'media', cssVar: '--cat-media' },
    iso_installer: { label: '镜像安装包', filter: 'all', cssVar: '--cat-iso' },
    system_temp: { label: '临时文件', filter: 'all', cssVar: '--cat-temp' },
    other: { label: '其他目录', filter: 'all', cssVar: '--cat-other' }
};

const state = {
    disks: [],
    ram: null,
    config: {},
    scanMode: 'c_focus',
    items: [],
    largeFiles: [],
    duplicateGroups: [],
    orphans: [],
    historyEntries: [],
    quarantineGB: 0,
    decisions: {},
    // 统一按规范化小写路径跟踪待清理项：{ path -> { path, sizeBytes, sizeGB, name } }
    selectedPaths: new Map(),
    activeFilter: 'all',
    activeView: 'overview',
    activeSubview: 'dirs',
    activeLens: 'overview',
    inspectCurrentPath: null,
    inspectParentPath: null,
    chatHistory: [],
    chatAbortController: null,
    lastUserMessage: '',
    isScanning: false,
    isAnalyzing: false,
    isOptimizingRam: false,
    isChatting: false
};

const $ = (id) => document.getElementById(id);

const dom = {
    brandLink: $('brand-link'),
    navCleanCount: $('nav-clean-count'),
    viewOverview: $('view-overview'),
    viewWorkspace: $('view-workspace'),
    viewCopilot: $('view-copilot'),
    viewMemory: $('view-memory'),
    viewSettings: $('view-settings'),

    btnAiIndicator: $('btn-ai-indicator'),
    aiStatusDot: $('ai-status-dot'),
    aiStatusText: $('ai-status-text'),
    btnThemeLight: $('btn-theme-light'),
    btnThemeDark: $('btn-theme-dark'),
    btnRefreshVitals: $('btn-refresh-vitals'),
    btnRefreshMobile: $('btn-refresh-mobile'),

    // 总览
    spaceLensSvg: $('space-lens-svg'),
    lensCenterLabel: $('lens-center-label'),
    lensCenterValue: $('lens-center-value'),
    lensCenterSub: $('lens-center-sub'),
    lensLegend: $('lens-legend'),
    ovCMeta: $('ov-c-meta'),
    ovDMeta: $('ov-d-meta'),
    ovRamMeta: $('ov-ram-meta'),
    ovBarC: $('ov-bar-c'),
    ovBarD: $('ov-bar-d'),
    ovBarRam: $('ov-bar-ram'),
    btnOverviewScan: $('btn-overview-scan'),
    ovScanSpinner: $('ov-scan-spinner'),
    ovScanText: $('ov-scan-text'),
    btnOverviewMemory: $('btn-overview-memory'),
    ovScanNote: $('ov-scan-note'),

    scanProgressBanner: $('scan-progress-banner'),
    scanProgressPhase: $('scan-progress-phase'),
    scanProgressStats: $('scan-progress-stats'),
    scanProgressPath: $('scan-progress-path'),
    wsProgressBanner: $('ws-progress-banner'),
    wsProgressPhase: $('ws-progress-phase'),
    wsProgressStats: $('ws-progress-stats'),
    wsProgressPath: $('ws-progress-path'),

    tileOpenClean: $('tile-open-clean'),
    tileOpenCopilot: $('tile-open-copilot'),
    tileOpenMemory: $('tile-open-memory'),
    tileOpenRules: $('tile-open-rules'),
    tileCleanValue: $('tile-clean-value'),
    tileCleanSub: $('tile-clean-sub'),
    tileRamValue: $('tile-ram-value'),
    tileRamSub: $('tile-ram-sub'),
    tileAiValue: $('tile-ai-value'),
    tileRoleSub: $('tile-role-sub'),

    // 清理清单
    btnStartScan: $('btn-start-scan'),
    scanSpinner: $('scan-spinner'),
    scanBtnText: $('scan-btn-text'),
    btnStartAi: $('btn-start-ai'),
    aiSpinner: $('ai-spinner'),
    aiBtnText: $('ai-btn-text'),
    itemsCount: $('items-count'),
    catDistBar: $('category-distribution-bar'),
    catDistLegend: $('category-distribution-legend'),
    aiSummaryCard: $('ai-summary-card'),
    aiSummaryText: $('ai-summary-text'),
    checkSelectAll: $('check-select-all'),
    selectedCount: $('selected-count'),
    selectedSize: $('selected-size'),
    btnSelectRecommended: $('btn-select-recommended'),
    btnClearSelection: $('btn-clear-selection'),
    emptyState: $('empty-state'),
    scanItemsList: $('scan-items-list'),

    // 大文件 / 重复 / 残留 / 历史
    largeFilesMeta: $('large-files-meta'),
    largeFilesList: $('large-files-list'),
    btnScanLargeC: $('btn-scan-large-c'),
    btnScanLargeAll: $('btn-scan-large-all'),
    duplicatesMeta: $('duplicates-meta'),
    duplicatesList: $('duplicates-list'),
    checkDupAppData: $('check-dup-appdata'),
    btnDupSelectExtra: $('btn-dup-select-extra'),
    btnScanDuplicates: $('btn-scan-duplicates'),
    orphansMeta: $('orphans-meta'),
    orphansList: $('orphans-list'),
    btnScanOrphans: $('btn-scan-orphans'),
    historyMeta: $('history-meta'),
    historyList: $('history-list'),
    btnRefreshHistory: $('btn-refresh-history'),
    btnPurgeAll: $('btn-purge-all'),

    // AI 副驾
    chatScrollContainer: $('chat-scroll-container'),
    chatEmptyState: $('chat-empty-state'),
    chatStream: $('chat-stream'),
    chatForm: $('chat-form'),
    chatInput: $('chat-input'),
    btnChatSend: $('btn-chat-send'),
    btnChatStop: $('btn-chat-stop'),
    btnChatScrollBottom: $('btn-chat-scroll-bottom'),
    btnCopilotModel: $('btn-copilot-model'),
    copilotModelDot: $('copilot-model-dot'),
    copilotModelLabel: $('copilot-model-label'),
    btnClearChat: $('btn-clear-chat'),

    // 内存
    memRingBar: $('mem-ring-bar'),
    ramPercent: $('ram-percent'),
    ramFree: $('ram-free'),
    ramFreeDetail: $('ram-free-detail'),
    ramUsed: $('ram-used'),
    ramTotal: $('ram-total'),
    btnRamOptimize: $('btn-ram-optimize'),
    procListContainer: $('proc-list-container'),

    // 设置 & MCP
    selectProtocol: $('select-protocol'),
    selectProvider: $('select-provider'),
    inputApiKey: $('input-api-key'),
    btnToggleKeyView: $('btn-toggle-key-view'),
    apiKeyStatusText: $('api-key-status-text'),
    btnClearApiKey: $('btn-clear-api-key'),
    inputModel: $('input-model'),
    inputBaseUrl: $('input-base-url'),
    aiLiveMonitor: $('ai-live-monitor'),
    monitorText: $('monitor-text'),
    inputProfession: $('input-profession'),
    inputCustomPrompt: $('input-custom-prompt'),
    btnSaveConfig: $('btn-save-config'),
    saveStatusTip: $('save-status-tip'),
    btnTestAi: $('btn-test-ai'),
    mcpConfigCode: $('mcp-config-code'),
    btnCopyMcp: $('btn-copy-mcp'),
    mcpCopyTip: $('mcp-copy-tip'),

    // Dock 与弹窗
    bottomBar: $('bottom-bar'),
    dockSelectedCount: $('dock-selected-count'),
    bottomFreeSize: $('bottom-free-size'),
    btnExecuteClean: $('btn-execute-clean'),
    confirmModal: $('confirm-modal'),
    modalItemCount: $('modal-item-count'),
    modalItemSize: $('modal-item-size'),
    modalPathsPreview: $('modal-paths-preview'),
    btnCloseModal: $('btn-close-modal'),
    btnCancelModal: $('btn-cancel-modal'),
    btnConfirmDelete: $('btn-confirm-delete'),

    inspectModal: $('inspect-modal'),
    inspectBreadcrumb: $('inspect-breadcrumb'),
    inspectMeta: $('inspect-meta'),
    inspectList: $('inspect-list'),
    btnCloseInspect: $('btn-close-inspect'),
    btnInspectUp: $('btn-inspect-up'),
    btnInspectReveal: $('btn-inspect-reveal'),

    resultModal: $('result-modal'),
    resultSummaryTitle: $('result-summary-title'),
    resultLogContent: $('result-log-content'),
    btnCloseResultModal: $('btn-close-result-modal'),
    btnFinishResult: $('btn-finish-result')
};

// ================== 工具与格式函数 ==================
function normKey(p) {
    return String(p || '').trim().replace(/\//g, '\\').toLowerCase();
}

function getCssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#8e8e93';
}

function getCategoryMeta(cat) {
    return CATEGORY_META[cat] || CATEGORY_META.other;
}

function formatSize(bytes, sizeGB, sizeMB) {
    if (sizeGB !== undefined && sizeGB >= 0.01) return `${Number(sizeGB).toFixed(2)} GB`;
    if (sizeMB !== undefined && sizeMB > 0) return `${Number(sizeMB).toFixed(1)} MB`;
    const b = Number(bytes) || 0;
    if (b >= 1024 ** 3) return `${(b / 1024 ** 3).toFixed(2)} GB`;
    if (b >= 1024 ** 2) return `${(b / 1024 ** 2).toFixed(1)} MB`;
    if (b >= 1024) return `${(b / 1024).toFixed(0)} KB`;
    return `${b} B`;
}

function escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/[&<>'"]/g,
        tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
    );
}

// ================== 物理弹簧 Segmented Control ==================
const prefersReducedMotion = () =>
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const springControllers = new Map();

function createSegmentedSpring(containerId) {
    const container = $(containerId);
    if (!container) return null;
    const thumb = container.querySelector('.seg-thumb');
    if (!thumb) return null;

    const dampingRatio = 1.0;
    const response = 0.3;
    const omega = (2 * Math.PI) / response;
    let x = 0, w = 0, vx = 0, vw = 0, targetX = 0, targetW = 0, rafId = null, lastTime = 0, initialized = false;

    const applyFrame = () => {
        thumb.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0)`;
        thumb.style.width = `${Math.max(0, w).toFixed(2)}px`;
    };

    const tick = (now) => {
        const dt = Math.min(0.032, (now - lastTime) / 1000);
        lastTime = now;
        const ax = -omega * omega * (x - targetX) - 2 * dampingRatio * omega * vx;
        const aw = -omega * omega * (w - targetW) - 2 * dampingRatio * omega * vw;
        vx += ax * dt; x += vx * dt;
        vw += aw * dt; w += vw * dt;
        applyFrame();

        if (Math.abs(x - targetX) < 0.15 && Math.abs(w - targetW) < 0.15 && Math.abs(vx) < 0.5 && Math.abs(vw) < 0.5) {
            x = targetX; w = targetW; vx = 0; vw = 0;
            applyFrame();
            rafId = null;
        } else {
            rafId = requestAnimationFrame(tick);
        }
    };

    const moveToActive = (instant = false) => {
        const active = container.querySelector('.seg-item.active, .seg-item[aria-checked="true"]');
        if (!active || container.offsetParent === null) return;
        const nextX = active.offsetLeft;
        const nextW = active.offsetWidth;
        if (nextW <= 0) return;

        targetX = nextX;
        targetW = nextW;
        if (instant || !initialized || prefersReducedMotion()) {
            x = nextX; w = nextW; vx = 0; vw = 0; initialized = true;
            if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
            applyFrame();
            return;
        }
        if (!rafId) {
            lastTime = performance.now();
            rafId = requestAnimationFrame(tick);
        }
    };

    const ctrl = { moveToActive };
    springControllers.set(containerId, ctrl);
    return ctrl;
}

function updateAllSprings(instant = false) {
    springControllers.forEach(c => c.moveToActive(instant));
}

// ================== Materialize 弹窗控制 ==================
function openModal(overlay) {
    if (!overlay) return;
    overlay.classList.remove('is-closing', 'hidden');
}

function closeModal(overlay) {
    if (!overlay || overlay.classList.contains('hidden')) return;
    if (prefersReducedMotion()) {
        overlay.classList.add('hidden');
        return;
    }
    overlay.classList.add('is-closing');
    setTimeout(() => {
        overlay.classList.add('hidden');
        overlay.classList.remove('is-closing');
    }, 180);
}

// ================== 统一待清理选择池 ==================
function setPathSelected(item, selected) {
    const key = normKey(item.path);
    if (!key) return;
    if (selected) {
        state.selectedPaths.set(key, {
            path: item.path,
            name: item.name || item.path,
            sizeBytes: Number(item.sizeBytes) || Math.round((Number(item.sizeGB) || 0) * 1024 ** 3),
            sizeGB: Number(item.sizeGB) || 0
        });
    } else {
        state.selectedPaths.delete(key);
    }
    updateSelectionSummary();
}

function isPathSelected(targetPath) {
    return state.selectedPaths.has(normKey(targetPath));
}

function updateSelectionSummary() {
    let totalBytes = 0;
    state.selectedPaths.forEach((v) => { totalBytes += Number(v.sizeBytes) || 0; });
    const count = state.selectedPaths.size;
    const totalGB = totalBytes / (1024 ** 3);

    dom.selectedCount.textContent = count;
    dom.selectedSize.textContent = `${totalGB.toFixed(2)} GB`;
    dom.dockSelectedCount.textContent = count;
    dom.bottomFreeSize.textContent = `${totalGB.toFixed(2)} GB`;
    dom.btnExecuteClean.disabled = count === 0;

    const visible = getFilteredItems();
    dom.checkSelectAll.checked = visible.length > 0 && visible.every(it => isPathSelected(it.path));
}

// ================== 主题与 Electron 标题栏同步 ==================
function getCurrentTheme() {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

function applyTheme(theme, persist = true, instant = false) {
    const normalized = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', normalized);
    dom.btnThemeLight.setAttribute('aria-checked', String(normalized === 'light'));
    dom.btnThemeDark.setAttribute('aria-checked', String(normalized === 'dark'));

    if (persist) {
        try { localStorage.setItem(THEME_STORAGE_KEY, normalized); } catch {}
    }

    const ctrl = springControllers.get('theme-segmented');
    if (ctrl) ctrl.moveToActive(instant);

    if (window.siftWindow && typeof window.siftWindow.setTheme === 'function') {
        window.siftWindow.setTheme(normalized);
    }

    renderSpaceLens();
    renderCategoryDistribution();
}

function initTheme() {
    if (window.siftWindow && window.siftWindow.isElectron) {
        document.documentElement.classList.add('is-electron');
    }
    applyTheme(getCurrentTheme(), false, true);
}

// ================== 视图与子视图切换 ==================
function syncScrollEdge() {
    const y = window.scrollY || document.documentElement.scrollTop || 0;
    document.querySelectorAll('.floating-toolbar').forEach(tb => tb.classList.toggle('scrolled', y > 10));
}

function switchView(view) {
    const map = {
        overview: dom.viewOverview,
        workspace: dom.viewWorkspace,
        copilot: dom.viewCopilot,
        memory: dom.viewMemory,
        settings: dom.viewSettings
    };
    const target = map[view] ? view : 'overview';
    state.activeView = target;

    Object.entries(map).forEach(([k, panel]) => {
        if (k === target) {
            panel.classList.remove('hidden', 'entering');
            void panel.offsetWidth;
            panel.classList.add('entering');
        } else {
            panel.classList.add('hidden');
            panel.classList.remove('entering');
        }
    });

    document.querySelectorAll('.side-nav-item').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-view') === target);
    });

    dom.bottomBar.classList.toggle('hidden', target !== 'workspace');
    document.body.classList.toggle('view-workspace-active', target === 'workspace');
    window.scrollTo({ top: 0, behavior: 'auto' });
    syncScrollEdge();

    if (target === 'workspace' && state.activeSubview === 'history') {
        loadHistory();
    }
    if (target === 'settings') {
        loadMcpConfig();
    }
    requestAnimationFrame(() => updateAllSprings(true));
}

function switchSubview(subview) {
    const valid = ['dirs', 'large', 'duplicates', 'orphans', 'history'];
    const target = valid.includes(subview) ? subview : 'dirs';
    state.activeSubview = target;

    document.querySelectorAll('.subview-tab').forEach(btn => {
        const match = btn.getAttribute('data-subview') === target;
        btn.classList.toggle('active', match);
        btn.setAttribute('aria-selected', String(match));
    });
    document.querySelectorAll('.subview-panel').forEach(p => {
        p.classList.toggle('hidden', p.id !== `subview-${target}`);
    });

    const ctrl = springControllers.get('subview-segmented');
    if (ctrl) ctrl.moveToActive(false);

    if (target === 'history') loadHistory();
    requestAnimationFrame(() => updateAllSprings(true));
}

// ================== 空间透镜 SVG ==================
function polarToCartesian(cx, cy, r, angleDeg) {
    const rad = (angleDeg - 90) * Math.PI / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArcSegment(cx, cy, rOuter, rInner, startAngle, endAngle) {
    const sweep = Math.min(359.95, Math.max(0.5, endAngle - startAngle));
    const end = startAngle + sweep;
    const p1 = polarToCartesian(cx, cy, rOuter, startAngle);
    const p2 = polarToCartesian(cx, cy, rOuter, end);
    const p3 = polarToCartesian(cx, cy, rInner, end);
    const p4 = polarToCartesian(cx, cy, rInner, startAngle);
    const largeArc = sweep > 180 ? 1 : 0;
    return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)} L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)} A ${rInner} ${rInner} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)} Z`;
}

function setLensCenter(label, value, sub) {
    dom.lensCenterLabel.textContent = label;
    dom.lensCenterValue.textContent = value;
    dom.lensCenterSub.textContent = sub;
}

function getCategoryBreakdown(driveFilter = null) {
    const buckets = {};
    let total = 0;
    state.items.forEach(item => {
        if (driveFilter && String(item.drive || '').toUpperCase() !== driveFilter) return;
        const size = Number(item.sizeGB) || 0;
        if (size <= 0) return;
        const key = CATEGORY_META[item.category] ? item.category : 'other';
        buckets[key] = (buckets[key] || 0) + size;
        total += size;
    });
    const entries = Object.keys(buckets).map(key => ({
        key,
        label: getCategoryMeta(key).label,
        filter: getCategoryMeta(key).filter,
        color: getCssVar(getCategoryMeta(key).cssVar),
        size: buckets[key],
        ratio: total > 0 ? buckets[key] / total : 0
    })).sort((a, b) => b.size - a.size);
    return { entries, total };
}

function renderSpaceLens() {
    if (!dom.spaceLensSvg) return;
    const svg = dom.spaceLensSvg;
    const trackColor = getCssVar('--track');
    const cColor = getCssVar('--cat-disk-c');
    const dColor = getCssVar('--cat-disk-d');
    const ramColor = getCssVar('--cat-ram');
    const cDrive = state.disks.find(d => d.Name.toUpperCase() === 'C');
    const dDrive = state.disks.find(d => d.Name.toUpperCase() === 'D');
    const ram = state.ram;
    const mode = state.activeLens;
    const driveScope = mode === 'c' ? 'C' : mode === 'd' ? 'D' : null;
    const hasScan = mode !== 'ram' && state.items.length > 0;
    const breakdown = hasScan ? getCategoryBreakdown(driveScope) : { entries: [], total: 0 };

    const parts = [];
    const legendItems = [];
    let defaultCenter = { label: '存储状态', value: '-- GB', sub: '检测中' };

    if (hasScan && breakdown.total > 0) {
        const cx = 160, cy = 160, rOuter = 138, rInner = 104, gap = breakdown.entries.length > 1 ? 2.4 : 0;
        defaultCenter = {
            label: driveScope ? `${driveScope} 盘分类` : '已扫描总计',
            value: `${breakdown.total.toFixed(1)} GB`,
            sub: '悬停查看 · 点击筛选'
        };
        parts.push(`<circle cx="${cx}" cy="${cy}" r="${(rOuter + rInner) / 2}" fill="none" stroke="${trackColor}" stroke-width="${rOuter - rInner}" opacity="0.5"/>`);
        let cursor = 0;
        breakdown.entries.forEach((seg, idx) => {
            const rawSweep = seg.ratio * 360;
            const start = cursor + gap / 2, end = cursor + rawSweep - gap / 2;
            if (end > start) {
                parts.push(`<path class="lens-arc" d="${describeArcSegment(cx, cy, rOuter, rInner, start, end)}" fill="${seg.color}" data-idx="${idx}"/>`);
            }
            cursor += rawSweep;
            legendItems.push({ color: seg.color, text: `${seg.label} ${seg.size.toFixed(1)} GB` });
        });
        svg.innerHTML = parts.join('');
        setLensCenter(defaultCenter.label, defaultCenter.value, defaultCenter.sub);
        svg.querySelectorAll('.lens-arc').forEach(el => {
            const seg = breakdown.entries[Number(el.getAttribute('data-idx'))];
            el.addEventListener('mouseenter', () => setLensCenter(seg.label, `${seg.size.toFixed(2)} GB`, `占比 ${(seg.ratio * 100).toFixed(1)}%`));
            el.addEventListener('mouseleave', () => setLensCenter(defaultCenter.label, defaultCenter.value, defaultCenter.sub));
            el.addEventListener('click', () => { switchSubview('dirs'); setFilterAndOpenWorkspace(seg.filter); });
        });
    } else if (mode === 'overview') {
        const cx = 160, cy = 160;
        const cPct = cDrive ? Math.max(0, Math.min(100, Number(cDrive.UsedPercent) || 0)) : 0;
        const dPct = dDrive ? Math.max(0, Math.min(100, Number(dDrive.UsedPercent) || 0)) : 0;
        const totalFree = (cDrive ? Number(cDrive.FreeGB) : 0) + (dDrive ? Number(dDrive.FreeGB) : 0);
        defaultCenter = {
            label: 'C / D 总可用',
            value: (cDrive || dDrive) ? `${totalFree.toFixed(1)} GB` : '-- GB',
            sub: (cDrive && dDrive) ? '悬停查看明细' : '读取中'
        };
        parts.push(`<circle cx="${cx}" cy="${cy}" r="132" fill="none" stroke="${trackColor}" stroke-width="17"/>`);
        if (cPct > 0) parts.push(`<path class="lens-arc" data-ring="c" d="${describeArcSegment(cx, cy, 140.5, 123.5, 0, cPct * 3.6)}" fill="${cColor}"/>`);
        parts.push(`<circle cx="${cx}" cy="${cy}" r="106" fill="none" stroke="${trackColor}" stroke-width="15"/>`);
        if (dPct > 0) parts.push(`<path class="lens-arc" data-ring="d" d="${describeArcSegment(cx, cy, 113.5, 98.5, 0, dPct * 3.6)}" fill="${dColor}"/>`);
        svg.innerHTML = parts.join('');
        setLensCenter(defaultCenter.label, defaultCenter.value, defaultCenter.sub);
        svg.querySelectorAll('.lens-arc').forEach(el => {
            const key = el.getAttribute('data-ring');
            el.addEventListener('mouseenter', () => {
                if (key === 'c' && cDrive) setLensCenter('C 盘', `${cDrive.FreeGB} GB`, `可用 · 已用 ${cDrive.UsedPercent}%`);
                if (key === 'd' && dDrive) setLensCenter('D 盘', `${dDrive.FreeGB} GB`, `可用 · 已用 ${dDrive.UsedPercent}%`);
            });
            el.addEventListener('mouseleave', () => setLensCenter(defaultCenter.label, defaultCenter.value, defaultCenter.sub));
        });
        legendItems.push(
            { color: cColor, text: `C 盘 ${cDrive ? cDrive.UsedPercent + '%' : '--'}` },
            { color: dColor, text: `D 盘 ${dDrive ? dDrive.UsedPercent + '%' : '--'}` },
            { color: trackColor, text: '剩余可用' }
        );
    } else {
        const cx = 160, cy = 160;
        let pct = 0, color = cColor;
        if (mode === 'c' && cDrive) {
            pct = Number(cDrive.UsedPercent) || 0; color = cColor;
            defaultCenter = { label: 'C 盘可用', value: `${cDrive.FreeGB} GB`, sub: `已用 ${pct}%` };
            legendItems.push({ color, text: `已用 ${cDrive.UsedGB} GB` }, { color: trackColor, text: `可用 ${cDrive.FreeGB} GB` });
        } else if (mode === 'd' && dDrive) {
            pct = Number(dDrive.UsedPercent) || 0; color = dColor;
            defaultCenter = { label: 'D 盘可用', value: `${dDrive.FreeGB} GB`, sub: `已用 ${pct}%` };
            legendItems.push({ color, text: `已用 ${dDrive.UsedGB} GB` }, { color: trackColor, text: `可用 ${dDrive.FreeGB} GB` });
        } else if (mode === 'ram' && ram) {
            pct = Number(ram.UsedPercent) || 0; color = ramColor;
            defaultCenter = { label: '空闲内存', value: `${ram.FreeGB} GB`, sub: `负荷 ${pct}%` };
            legendItems.push({ color, text: `已用 ${ram.UsedGB} GB` }, { color: trackColor, text: `空闲 ${ram.FreeGB} GB` });
        }
        parts.push(`<circle cx="${cx}" cy="${cy}" r="118" fill="none" stroke="${trackColor}" stroke-width="22"/>`);
        if (pct > 0) parts.push(`<path class="lens-arc" d="${describeArcSegment(cx, cy, 129, 107, 0, Math.min(100, pct) * 3.6)}" fill="${color}"/>`);
        svg.innerHTML = parts.join('');
        setLensCenter(defaultCenter.label, defaultCenter.value, defaultCenter.sub);
    }

    dom.lensLegend.innerHTML = legendItems.map(item => `
        <span class="legend-item"><span class="legend-dot" style="background-color: ${item.color};"></span><span>${escapeHtml(item.text)}</span></span>
    `).join('');
}

function renderCategoryDistribution() {
    if (!dom.catDistBar || !dom.catDistLegend) return;
    if (state.items.length === 0) {
        dom.catDistBar.innerHTML = '<span class="seg-placeholder" style="width: 100%;"></span>';
        dom.catDistLegend.innerHTML = '<span class="legend-hint">扫描后将按真实体积比例显示各分类分布。</span>';
        return;
    }
    const { entries, total } = getCategoryBreakdown(null);
    if (total <= 0) {
        dom.catDistBar.innerHTML = '<span class="seg-placeholder" style="width: 100%;"></span>';
        dom.catDistLegend.innerHTML = '<span class="legend-hint">暂未检出大体积分类项。</span>';
        return;
    }
    dom.catDistBar.innerHTML = entries.map(seg => `<span class="seg-cat-part" style="width: ${(seg.ratio * 100).toFixed(2)}%; background-color: ${seg.color};" title="${escapeHtml(seg.label)} ${seg.size.toFixed(2)} GB"></span>`).join('');
    dom.catDistLegend.innerHTML = entries.map(seg => `<span class="legend-item"><span class="legend-dot" style="background-color: ${seg.color};"></span><span>${escapeHtml(seg.label)} ${seg.size.toFixed(2)} GB</span></span>`).join('');
}

function setFilterAndOpenWorkspace(filter) {
    state.activeFilter = filter || 'all';
    document.querySelectorAll('.tab-btn').forEach(btn => {
        const match = btn.getAttribute('data-filter') === state.activeFilter;
        btn.classList.toggle('active', match);
        btn.setAttribute('aria-selected', String(match));
    });
    renderItemsList();
    updateSelectionSummary();
    switchView('workspace');
}

// ================== SSE 实时进度扫描 ==================
function setScanProgressVisible(show, info = null) {
    dom.scanProgressBanner.classList.toggle('hidden', !show);
    dom.wsProgressBanner.classList.toggle('hidden', !show);
    if (info) {
        const phase = info.phase || '正在扫描...';
        const stats = `已发现 ${info.foundCount || 0} 项 · ${Number(info.foundGB || 0).toFixed(2)} GB`;
        const curPath = info.currentPath || '';
        dom.scanProgressPhase.textContent = phase;
        dom.scanProgressStats.textContent = stats;
        dom.scanProgressPath.textContent = curPath;
        dom.wsProgressPhase.textContent = phase;
        dom.wsProgressStats.textContent = stats;
        dom.wsProgressPath.textContent = curPath;
    }
}

function setScanButtonsBusy(busy) {
    dom.btnStartScan.disabled = busy;
    dom.btnOverviewScan.disabled = busy;
    dom.scanSpinner.classList.toggle('hidden', !busy);
    dom.ovScanSpinner.classList.toggle('hidden', !busy);
    const idleText = state.items.length > 0 ? '重新扫描' : '开始扫描';
    dom.scanBtnText.textContent = busy ? '扫描中...' : idleText;
    dom.ovScanText.textContent = busy ? '扫描中...' : idleText;
}

function applyScanComplete(data) {
    state.items = Array.isArray(data.items) ? data.items : [];
    state.decisions = {};
    const totalGB = Number(data.totalGB) || state.items.reduce((acc, it) => acc + (Number(it.sizeGB) || 0), 0);
    const sec = data.scanDurationMs ? (data.scanDurationMs / 1000).toFixed(1) : '0.0';
    const appDataGB = data.scopeSummaryGB
        ? (data.scopeSummaryGB.appdata_local + data.scopeSummaryGB.appdata_roaming + data.scopeSummaryGB.appdata_locallow).toFixed(1)
        : '0.0';
    const userGB = data.scopeSummaryGB ? Number(data.scopeSummaryGB.user || 0).toFixed(1) : '0.0';
    const modeLabel = data.mode === 'c_focus' ? '仅 C 盘' : '全盘';

    dom.itemsCount.textContent = `${modeLabel} · ${state.items.length} 项 · ${sec}s · ${totalGB.toFixed(2)} GB`;
    dom.navCleanCount.textContent = String(state.items.length);
    dom.navCleanCount.classList.toggle('hidden', state.items.length === 0);
    dom.btnStartAi.disabled = state.items.length === 0;
    dom.tileCleanValue.textContent = `${state.items.length} 项`;
    dom.tileCleanSub.textContent = `AppData ${appDataGB} GB · Users ${userGB} GB`;
    dom.ovScanNote.textContent = `真实扫描（${modeLabel}）耗时 ${sec}s · AppData ${appDataGB} GB / Users ${userGB} GB`;

    renderSpaceLens();
    renderCategoryDistribution();
    renderItemsList();
    updateSelectionSummary();
    requestAnimationFrame(() => updateAllSprings(true));

    const hasKey = (dom.inputApiKey.value.trim().length > 0) || dom.selectProvider.value === 'ollama';
    if (hasKey && state.items.length > 0) {
        setTimeout(() => startAiAnalysis(), 250);
    } else {
        dom.aiSummaryCard.classList.add('hidden');
    }
}

async function startDiskScan() {
    if (state.isScanning) return;
    state.isScanning = true;
    setScanButtonsBusy(true);
    setScanProgressVisible(true, { phase: state.scanMode === 'c_focus' ? 'C 盘扫描' : '全盘扫描', currentPath: '连接实时进度流...', foundCount: 0, foundGB: 0 });
    dom.ovScanNote.textContent = '正在扫描 C:\\Users、AppData（Local / Roaming / LocalLow）...';

    try {
        await new Promise((resolve, reject) => {
            const es = new EventSource(`${API_BASE}/api/scan/stream?mode=${state.scanMode}`);
            es.addEventListener('progress', (ev) => {
                try {
                    const info = JSON.parse(ev.data);
                    setScanProgressVisible(true, info);
                } catch {}
            });
            es.addEventListener('complete', (ev) => {
                es.close();
                try {
                    applyScanComplete(JSON.parse(ev.data));
                    resolve();
                } catch (e) { reject(e); }
            });
            es.addEventListener('scan_error', (ev) => {
                es.close();
                try { reject(new Error(JSON.parse(ev.data).message || '扫描出错')); }
                catch { reject(new Error('扫描出错')); }
            });
            es.onerror = () => {
                es.close();
                reject(new Error('实时扫描连接中断'));
            };
        });
    } catch (e) {
        dom.ovScanNote.textContent = `扫描异常：${e.message}`;
        alert(`扫描异常：${e.message}`);
    } finally {
        state.isScanning = false;
        setScanProgressVisible(false);
        setScanButtonsBusy(false);
    }
}

// ================== AI 裁决（零模拟兜底） ==================
async function startAiAnalysis() {
    if (state.isAnalyzing || state.items.length === 0) return;
    state.isAnalyzing = true;
    dom.btnStartAi.disabled = true;
    dom.aiSpinner.classList.remove('hidden');
    dom.aiBtnText.textContent = '分析中...';
    dom.aiSummaryCard.classList.remove('hidden', 'is-error');
    dom.aiSummaryText.textContent = '正在调用真实大模型分析...';

    try {
        const res = await fetch(`${API_BASE}/api/ai/analyze`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                protocol: dom.selectProtocol.value,
                baseUrl: dom.inputBaseUrl.value.trim(),
                apiKey: dom.inputApiKey.value.trim(),
                model: dom.inputModel.value.trim(),
                items: state.items,
                userProfession: dom.inputProfession.value.trim(),
                customPrompt: dom.inputCustomPrompt.value.trim()
            })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            const errMsg = data.message || `HTTP ${res.status}`;
            dom.aiSummaryCard.classList.add('is-error');
            dom.aiSummaryText.textContent = `AI 裁决未完成：${errMsg}（未启用任何模拟兜底，请检查配置后重试）`;
            setAiLiveStatus('error', `AI 裁决失败：${errMsg}`);
            return;
        }
        dom.aiSummaryText.textContent = data.summary || '分析完成。';
        setAiLiveStatus('success', `裁决完成 · ${data.model || ''} · ${data.latency || ''}ms`);

        if (Array.isArray(data.decisions)) {
            state.decisions = {};
            data.decisions.forEach(dec => {
                state.decisions[dec.id] = dec;
                if (dec.recommend === 'DELETE') {
                    const match = state.items.find(it => it.id === dec.id);
                    if (match) setPathSelected(match, true);
                }
            });
            renderItemsList();
            updateSelectionSummary();
        }
    } catch (e) {
        dom.aiSummaryCard.classList.add('is-error');
        dom.aiSummaryText.textContent = `AI 请求失败：${e.message}（未启用模拟兜底）`;
        setAiLiveStatus('error', `AI 请求失败：${e.message}`);
    } finally {
        state.isAnalyzing = false;
        dom.btnStartAi.disabled = false;
        dom.aiSpinner.classList.add('hidden');
        dom.aiBtnText.textContent = '重新 AI 裁决';
    }
}

// ================== 目录二级钻取 Sheet ==================
async function openInspect(targetPath) {
    openModal(dom.inspectModal);
    dom.inspectBreadcrumb.textContent = targetPath;
    dom.inspectMeta.textContent = '正在读取真实子目录...';
    dom.inspectList.innerHTML = '';
    dom.btnInspectUp.disabled = true;
    state.inspectCurrentPath = targetPath;
    state.inspectParentPath = null;

    try {
        const res = await fetch(`${API_BASE}/api/fs/inspect?path=${encodeURIComponent(targetPath)}`);
        const data = await res.json();
        if (!res.ok || !data.success) {
            throw new Error(data.message || '读取失败');
        }
        state.inspectCurrentPath = data.path;
        state.inspectParentPath = data.parentPath;
        dom.inspectBreadcrumb.textContent = data.path;
        dom.btnInspectUp.disabled = !data.parentPath;
        dom.inspectMeta.textContent = `共 ${data.totalChildren} 个子项 · 合计 ${data.totalGB} GB · 耗时 ${data.durationMs}ms`;

        if (!data.children || data.children.length === 0) {
            dom.inspectList.innerHTML = '<div class="empty-state" style="padding: 32px;"><p>目录为空或无读取权限。</p></div>';
            return;
        }

        dom.inspectList.innerHTML = data.children.map((ch) => {
            const pct = Math.max(0, Math.min(100, (Number(ch.ratio) || 0) * 100));
            const checked = isPathSelected(ch.path);
            return `
                <div class="inspect-row">
                    <button type="button" class="inspect-name-btn ${ch.type === 'directory' ? 'is-dir' : ''}" data-path="${escapeHtml(ch.path)}" data-type="${ch.type}">
                        <span class="inspect-name" title="${escapeHtml(ch.path)}">${ch.type === 'directory' ? '▸ ' : ''}${escapeHtml(ch.name)}</span>
                        <span class="inspect-bar"><span style="width: ${pct.toFixed(1)}%;"></span></span>
                    </button>
                    <span class="inspect-size">${formatSize(ch.sizeBytes, ch.sizeGB, ch.sizeMB)}</span>
                    <span class="inspect-ratio">${pct.toFixed(1)}%</span>
                    <div class="item-row-actions">
                        <button type="button" class="item-reveal-btn inspect-select-btn" data-path="${escapeHtml(ch.path)}" data-name="${escapeHtml(ch.name)}" data-bytes="${ch.sizeBytes}" data-gb="${ch.sizeGB}" title="${checked ? '取消勾选' : '加入待清理清单'}">
                            ${checked ? '✓' : '+'}
                        </button>
                        <button type="button" class="item-reveal-btn inspect-open-btn" data-path="${escapeHtml(ch.path)}" title="在资源管理器中打开">
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14L21 3"/></svg>
                        </button>
                    </div>
                </div>
            `;
        }).join('');

        dom.inspectList.querySelectorAll('.inspect-name-btn.is-dir').forEach(btn => {
            btn.addEventListener('click', () => openInspect(btn.getAttribute('data-path')));
        });
        dom.inspectList.querySelectorAll('.inspect-open-btn').forEach(btn => {
            btn.addEventListener('click', () => revealInExplorer(btn.getAttribute('data-path')));
        });
        dom.inspectList.querySelectorAll('.inspect-select-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const p = btn.getAttribute('data-path');
                const next = !isPathSelected(p);
                setPathSelected({ path: p, name: btn.getAttribute('data-name'), sizeBytes: Number(btn.getAttribute('data-bytes')), sizeGB: Number(btn.getAttribute('data-gb')) }, next);
                btn.textContent = next ? '✓' : '+';
                btn.title = next ? '取消勾选' : '加入待清理清单';
            });
        });
    } catch (e) {
        dom.inspectMeta.textContent = `无法读取：${e.message}`;
    }
}

// ================== 大文件 / 重复文件 / 疑似残留 / 历史还原 ==================
async function loadLargeFiles(scope = 'all') {
    dom.btnScanLargeC.disabled = true;
    dom.btnScanLargeAll.disabled = true;
    dom.largeFilesMeta.textContent = '正在递归查找超大单文件...';

    try {
        const res = await fetch(`${API_BASE}/api/scan/large-files?scope=${scope}&minSizeMB=100&limit=50`);
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || '查找失败');

        state.largeFiles = data.files || [];
        dom.largeFilesMeta.textContent = `共找到 ${data.totalFound} 个 >= 100 MB 文件，展示 Top ${data.count}（合计 ${data.totalGB} GB · ${(data.durationMs / 1000).toFixed(1)}s）`;

        if (state.largeFiles.length === 0) {
            dom.largeFilesList.innerHTML = '<div class="empty-state"><h3>未发现 >= 100 MB 的单文件</h3></div>';
            return;
        }

        dom.largeFilesList.innerHTML = state.largeFiles.map(f => {
            const checked = isPathSelected(f.path);
            const cat = getCategoryMeta(f.category);
            return `
                <div class="item-card ${checked ? 'item-selected' : ''}">
                    <div class="item-check">
                        <label class="custom-checkbox">
                            <input type="checkbox" class="generic-path-check" data-path="${escapeHtml(f.path)}" data-name="${escapeHtml(f.name)}" data-bytes="${f.sizeBytes}" data-gb="${f.sizeGB}" ${checked ? 'checked' : ''}>
                            <span class="checkmark"></span>
                        </label>
                    </div>
                    <span class="item-cat-dot" style="background-color: ${getCssVar(cat.cssVar)};"></span>
                    <div class="item-main">
                        <div class="item-title-row">
                            <span class="item-drive-label">${escapeHtml(f.drive)}:</span>
                            <span class="item-name" title="${escapeHtml(f.name)}">${escapeHtml(f.name)}</span>
                        </div>
                        <div class="item-path" title="${escapeHtml(f.path)}">${escapeHtml(f.path)}</div>
                    </div>
                    <div class="item-cat">${escapeHtml(f.ext || '文件')}</div>
                    <div class="item-size-box">
                        <span class="item-size-gb">${formatSize(f.sizeBytes, f.sizeGB, f.sizeMB)}</span>
                        <span class="item-date">${escapeHtml((f.lastModified || '').split(' ')[0])}</span>
                    </div>
                    <div class="item-ai-box">
                        <span class="ai-status-word" style="color: var(--ink-2);">${cat.label}</span>
                        <p class="ai-reason-text">单个大文件</p>
                    </div>
                    <div class="item-row-actions">
                        <button type="button" class="item-reveal-btn generic-reveal-btn" data-path="${escapeHtml(f.path)}" title="在资源管理器中打开">
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14L21 3"/></svg>
                        </button>
                    </div>
                </div>
            `;
        }).join('');
        bindGenericListHandlers(dom.largeFilesList);
    } catch (e) {
        dom.largeFilesMeta.textContent = `查找失败：${e.message}`;
    } finally {
        dom.btnScanLargeC.disabled = false;
        dom.btnScanLargeAll.disabled = false;
    }
}

async function loadDuplicates() {
    dom.btnScanDuplicates.disabled = true;
    dom.duplicatesMeta.textContent = '正在执行三阶段 SHA-256 重复文件检测...';
    const includeAppData = dom.checkDupAppData.checked;

    try {
        const res = await fetch(`${API_BASE}/api/scan/duplicates?minSizeMB=5&includeAppData=${includeAppData}`);
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || '查重失败');

        state.duplicateGroups = data.groups || [];
        dom.btnDupSelectExtra.disabled = state.duplicateGroups.length === 0;
        dom.duplicatesMeta.textContent = `扫描 ${data.scannedFiles} 个文件 · 发现 ${data.groupCount} 组重复（可释放 ${data.totalReclaimGB} GB · ${(data.durationMs / 1000).toFixed(1)}s）`;

        if (state.duplicateGroups.length === 0) {
            dom.duplicatesList.innerHTML = '<div class="empty-state"><h3>未发现重复文件</h3><p>当前范围内未检测到内容完全相同的 >= 5 MB 文件。</p></div>';
            return;
        }

        dom.duplicatesList.innerHTML = state.duplicateGroups.map(g => `
            <div class="dup-group">
                <div class="dup-group-head">
                    <strong>SHA-256 ${escapeHtml(g.hashShort)} · ${g.files.length} 份</strong>
                    <span class="val-release">可释放 ${formatSize(g.reclaimBytes, g.reclaimGB, g.reclaimMB)}</span>
                </div>
                ${g.files.map(f => {
                    const checked = isPathSelected(f.path);
                    return `
                        <div class="dup-file-row">
                            <label class="custom-checkbox">
                                <input type="checkbox" class="generic-path-check" data-path="${escapeHtml(f.path)}" data-name="${escapeHtml(f.name)}" data-bytes="${g.sizeBytes}" data-gb="${g.sizeGB}" ${checked ? 'checked' : ''}>
                                <span class="checkmark"></span>
                            </label>
                            <span class="dup-file-path" title="${escapeHtml(f.path)}">${escapeHtml(f.path)}</span>
                            ${f.keepSuggested ? '<span class="dup-keep-tag">建议保留</span>' : `<span class="row-sub">${escapeHtml(f.lastModified)}</span>`}
                            <button type="button" class="item-reveal-btn generic-reveal-btn" data-path="${escapeHtml(f.path)}" title="打开位置">
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14L21 3"/></svg>
                            </button>
                        </div>
                    `;
                }).join('')}
            </div>
        `).join('');
        bindGenericListHandlers(dom.duplicatesList);
    } catch (e) {
        dom.duplicatesMeta.textContent = `查重失败：${e.message}`;
    } finally {
        dom.btnScanDuplicates.disabled = false;
    }
}

async function loadOrphans() {
    dom.btnScanOrphans.disabled = true;
    dom.orphansMeta.textContent = '正在读取 Windows 注册表与 AppData 比对...';

    try {
        const res = await fetch(`${API_BASE}/api/scan/orphans?minSizeMB=20`);
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || '检测失败');

        state.orphans = data.items || [];
        dom.orphansMeta.textContent = `比对已安装程序 ${data.installedCount} 项 · 疑似残留 ${data.count} 项（共 ${data.totalGB} GB，低置信度请人工确认）`;

        if (state.orphans.length === 0) {
            dom.orphansList.innerHTML = '<div class="empty-state"><h3>未检测到明显 AppData 残留</h3></div>';
            return;
        }

        dom.orphansList.innerHTML = state.orphans.map(o => {
            const checked = isPathSelected(o.path);
            return `
                <div class="item-card ${checked ? 'item-selected' : ''}">
                    <div class="item-check">
                        <label class="custom-checkbox">
                            <input type="checkbox" class="generic-path-check" data-path="${escapeHtml(o.path)}" data-name="${escapeHtml(o.name)}" data-bytes="${o.sizeBytes}" data-gb="${o.sizeGB}" ${checked ? 'checked' : ''}>
                            <span class="checkmark"></span>
                        </label>
                    </div>
                    <span class="item-cat-dot" style="background-color: var(--orange);"></span>
                    <div class="item-main">
                        <div class="item-title-row">
                            <span class="item-name" title="${escapeHtml(o.name)}">${escapeHtml(o.name)}</span>
                        </div>
                        <div class="item-path" title="${escapeHtml(o.path)}">${escapeHtml(o.path)}</div>
                    </div>
                    <div class="item-cat">${escapeHtml(o.scopeLabel)}</div>
                    <div class="item-size-box">
                        <span class="item-size-gb">${formatSize(o.sizeBytes, o.sizeGB, o.sizeMB)}</span>
                        <span class="item-date">${escapeHtml((o.lastModified || '').split(' ')[0])}</span>
                    </div>
                    <div class="item-ai-box">
                        <span class="ai-status-word status-caution">疑似残留</span>
                        <p class="ai-reason-text" title="${escapeHtml(o.reason)}">${escapeHtml(o.reason)}</p>
                    </div>
                    <div class="item-row-actions">
                        <button type="button" class="item-reveal-btn generic-inspect-btn" data-path="${escapeHtml(o.path)}" title="钻取查看">
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 6l6 6-6 6"/></svg>
                        </button>
                        <button type="button" class="item-reveal-btn generic-reveal-btn" data-path="${escapeHtml(o.path)}" title="打开位置">
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14L21 3"/></svg>
                        </button>
                    </div>
                </div>
            `;
        }).join('');
        bindGenericListHandlers(dom.orphansList);
    } catch (e) {
        dom.orphansMeta.textContent = `检测失败：${e.message}`;
    } finally {
        dom.btnScanOrphans.disabled = false;
    }
}

async function loadHistory() {
    try {
        const res = await fetch(`${API_BASE}/api/clean/history`);
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || '读取失败');

        state.historyEntries = data.entries || [];
        state.quarantineGB = Number(data.quarantineGB) || 0;
        dom.historyMeta.textContent = `共 ${data.count} 条记录 · 隔离区可还原 ${data.quarantineCount} 项（${state.quarantineGB.toFixed(2)} GB）`;
        dom.btnPurgeAll.disabled = data.quarantineCount === 0;

        if (state.historyEntries.length === 0) {
            dom.historyList.innerHTML = '<div class="empty-state"><h3>暂无清理记录</h3><p>通过“移入隔离区”清理的项目会记录在这里，随时可一键还原。</p></div>';
            return;
        }

        const statusMap = { moved: '隔离中', restored: '已还原', purged: '已清空', recycled: '回收站', deleted: '已删除', missing: '备份缺失' };
        dom.historyList.innerHTML = state.historyEntries.map(h => {
            const canRestore = h.mode === 'quarantine' && h.status === 'moved' && h.backupExists;
            const timeStr = h.timestamp ? h.timestamp.slice(0, 16).replace('T', ' ') : '';
            return `
                <div class="history-row">
                    <div class="history-main">
                        <span class="history-path" title="${escapeHtml(h.sourcePath)}">${escapeHtml(h.sourcePath)}</span>
                        <span class="history-meta">${escapeHtml(timeStr)} · ${escapeHtml(h.mode)}</span>
                    </div>
                    <span class="history-size">${formatSize(h.sizeBytes, h.sizeGB, h.sizeMB)}</span>
                    <div class="inline-actions">
                        <span class="history-status ${h.status === 'restored' ? 'status-ok' : ''}">${statusMap[h.status] || h.status}</span>
                        ${canRestore ? `<button type="button" class="btn-subtle btn-xs btn-restore-item" data-id="${escapeHtml(h.id)}">还原</button>` : ''}
                    </div>
                </div>
            `;
        }).join('');

        dom.historyList.querySelectorAll('.btn-restore-item').forEach(btn => {
            btn.addEventListener('click', async () => {
                btn.disabled = true;
                btn.textContent = '还原中...';
                try {
                    const r = await fetch(`${API_BASE}/api/clean/restore`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ ids: [btn.getAttribute('data-id')] })
                    });
                    const d = await r.json();
                    if (!r.ok || !d.success) throw new Error(d.message || '还原失败');
                    loadHistory();
                    fetchDiskStatus();
                } catch (e) {
                    alert(`还原失败：${e.message}`);
                    btn.disabled = false;
                    btn.textContent = '还原';
                }
            });
        });
    } catch (e) {
        dom.historyMeta.textContent = `加载失败：${e.message}`;
    }
}

function bindGenericListHandlers(container) {
    container.querySelectorAll('.generic-path-check').forEach(box => {
        box.addEventListener('change', (e) => {
            setPathSelected({
                path: e.target.getAttribute('data-path'),
                name: e.target.getAttribute('data-name'),
                sizeBytes: Number(e.target.getAttribute('data-bytes')),
                sizeGB: Number(e.target.getAttribute('data-gb'))
            }, e.target.checked);
            const row = e.target.closest('.item-card');
            if (row) row.classList.toggle('item-selected', e.target.checked);
        });
    });
    container.querySelectorAll('.generic-reveal-btn').forEach(btn => {
        btn.addEventListener('click', () => revealInExplorer(btn.getAttribute('data-path')));
    });
    container.querySelectorAll('.generic-inspect-btn').forEach(btn => {
        btn.addEventListener('click', () => openInspect(btn.getAttribute('data-path')));
    });
}

// ================== 目录清单筛选与渲染 ==================
function getFilteredItems() {
    return state.items.filter(item => {
        const dec = state.decisions[item.id];
        if (state.activeFilter === 'all') return true;
        if (state.activeFilter === 'appdata') return String(item.scope || '').startsWith('appdata');
        if (state.activeFilter === 'user') return item.scope === 'user';
        if (state.activeFilter === 'temp') return item.category === 'system_temp' || item.category === 'dev_cache' || item.scope === 'system_temp';
        if (state.activeFilter === 'recommend-delete') return dec && dec.recommend === 'DELETE';
        if (state.activeFilter === 'protected') return dec && dec.recommend === 'KEEP';
        if (state.activeFilter === 'game') return item.category === 'game';
        if (state.activeFilter === 'dev') return item.category === 'dev' || item.category === 'dev_cache';
        if (state.activeFilter === 'media') return item.category === 'media';
        return true;
    });
}

function getDecisionLabel(dec) {
    if (!dec) return '未裁决';
    if (dec.badge) return String(dec.badge).replace(/^\[|\]$/g, '').trim() || (dec.recommend === 'DELETE' ? '建议清理' : dec.recommend === 'KEEP' ? '已保护' : '谨慎确认');
    return dec.recommend === 'DELETE' ? '建议清理' : dec.recommend === 'KEEP' ? '已保护' : '谨慎确认';
}

function renderItemsList() {
    const visible = getFilteredItems();
    if (state.items.length === 0) {
        dom.emptyState.classList.remove('hidden');
        dom.scanItemsList.innerHTML = '';
        return;
    }
    dom.emptyState.classList.add('hidden');
    if (visible.length === 0) {
        dom.scanItemsList.innerHTML = '<div class="empty-state" style="padding: 36px 24px;"><p>当前筛选分类下没有匹配项目。</p></div>';
        return;
    }

    dom.scanItemsList.innerHTML = visible.map(item => {
        const isChecked = isPathSelected(item.path);
        const catMeta = getCategoryMeta(item.category);
        const dec = state.decisions[item.id];
        const hasDecision = Boolean(dec);
        const statusClass = hasDecision ? (dec.recommend === 'DELETE' ? 'status-delete' : dec.recommend === 'KEEP' ? 'status-keep' : 'status-caution') : '';
        const statusText = hasDecision ? getDecisionLabel(dec) : '未裁决';
        const reasonText = hasDecision ? (dec.reason || '') : (item.truncated ? '目录体量极大，已截断统计' : `${item.fileCount ? item.fileCount + ' 个文件' : '真实扫描项'}`);

        return `
            <div class="item-card ${isChecked ? 'item-selected' : ''} ${hasDecision && dec.recommend === 'KEEP' ? 'item-protected' : ''}">
                <div class="item-check">
                    <label class="custom-checkbox">
                        <input type="checkbox" class="generic-path-check" data-path="${escapeHtml(item.path)}" data-name="${escapeHtml(item.name)}" data-bytes="${item.sizeBytes || 0}" data-gb="${item.sizeGB || 0}" ${isChecked ? 'checked' : ''} aria-label="选择 ${escapeHtml(item.name)}">
                        <span class="checkmark"></span>
                    </label>
                </div>
                <span class="item-cat-dot" style="background-color: ${getCssVar(catMeta.cssVar)};"></span>
                <div class="item-main">
                    <div class="item-title-row">
                        <span class="item-drive-label">${escapeHtml(item.drive)}:</span>
                        <span class="item-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</span>
                    </div>
                    <div class="item-path" title="${escapeHtml(item.path)}">${escapeHtml(item.path)}</div>
                </div>
                <div class="item-cat">${catMeta.label}</div>
                <div class="item-size-box">
                    <span class="item-size-gb">${formatSize(item.sizeBytes, item.sizeGB, item.sizeMB)}</span>
                    <span class="item-date">${escapeHtml((item.lastModified || '').split(' ')[0])}</span>
                </div>
                <div class="item-ai-box">
                    <span class="ai-status-word ${statusClass}" style="${hasDecision ? '' : 'color: var(--ink-3);'}">${escapeHtml(statusText)}</span>
                    <p class="ai-reason-text" title="${escapeHtml(reasonText)}">${escapeHtml(reasonText)}</p>
                </div>
                <div class="item-row-actions">
                    <button type="button" class="item-reveal-btn generic-inspect-btn" data-path="${escapeHtml(item.path)}" title="钻取查看子目录">
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M9 6l6 6-6 6"/></svg>
                    </button>
                    <button type="button" class="item-reveal-btn generic-reveal-btn" data-path="${escapeHtml(item.path)}" title="在资源管理器中打开">
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14L21 3"/></svg>
                    </button>
                </div>
            </div>
        `;
    }).join('');
    bindGenericListHandlers(dom.scanItemsList);
}

// ================== 安全 Markdown 渲染器（零依赖 · 防 XSS） ==================
function renderInlineMarkdown(escapedText) {
    const codeTokens = [];
    let out = escapedText.replace(/`([^`\n]+)`/g, (_m, code) => {
        const token = `\u0000IC${codeTokens.length}\u0000`;
        codeTokens.push(`<code>${code}</code>`);
        return token;
    });
    out = out.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/__([^_]+?)__/g, '<strong>$1</strong>');
    out = out.replace(/(^|[^\*])\*([^\s*][^*]*?)\*(?!\*)/g, '$1<em>$2</em>');
    out = out.replace(/~~([^~]+?)~~/g, '<del>$1</del>');
    out = out.replace(/\u0000IC(\d+)\u0000/g, (_m, idx) => codeTokens[Number(idx)] || '');
    return out;
}

function renderMarkdownSafe(raw) {
    const source = String(raw || '').replace(/\r\n/g, '\n');
    if (!source.trim()) return '';

    // 先抽出围栏代码块
    const codeBlocks = [];
    const withPlaceholders = source.replace(/```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g, (_m, lang, code) => {
        const idx = codeBlocks.length;
        const safeLang = escapeHtml((lang || 'text').trim());
        const safeCode = escapeHtml(String(code || '').replace(/\n$/, ''));
        codeBlocks.push(
            `<div class="ds-code-block"><div class="ds-code-head"><span>${safeLang}</span><button type="button" class="ds-code-copy">复制</button></div><pre><code>${safeCode}</code></pre></div>`
        );
        return `\n\u0000CB${idx}\u0000\n`;
    });

    const lines = withPlaceholders.split('\n');
    const html = [];
    let i = 0;

    while (i < lines.length) {
        const line = lines[i];
        const trimmed = line.trim();

        if (!trimmed) {
            i++;
            continue;
        }

        const cbMatch = trimmed.match(/^\u0000CB(\d+)\u0000$/);
        if (cbMatch) {
            html.push(codeBlocks[Number(cbMatch[1])] || '');
            i++;
            continue;
        }

        // 水平分割线
        if (/^(\*{3,}|-{3,}|_{3,})$/.test(trimmed)) {
            html.push('<hr>');
            i++;
            continue;
        }

        // 标题
        const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
        if (hMatch) {
            const level = hMatch[1].length;
            html.push(`<h${level}>${renderInlineMarkdown(escapeHtml(hMatch[2]))}</h${level}>`);
            i++;
            continue;
        }

        // 引用块
        if (trimmed.startsWith('>')) {
            const quoteLines = [];
            while (i < lines.length && lines[i].trim().startsWith('>')) {
                quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
                i++;
            }
            html.push(`<blockquote>${quoteLines.map(ql => renderInlineMarkdown(escapeHtml(ql))).join('<br>')}</blockquote>`);
            continue;
        }

        // 表格
        if (trimmed.includes('|') && i + 1 < lines.length && /^\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1].trim())) {
            const parseRow = (rowLine) => rowLine.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
            const headers = parseRow(lines[i]);
            i += 2;
            const bodyRows = [];
            while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
                bodyRows.push(parseRow(lines[i]));
                i++;
            }
            const thead = `<thead><tr>${headers.map(h => `<th>${renderInlineMarkdown(escapeHtml(h))}</th>`).join('')}</tr></thead>`;
            const isShortMetricCell = (val) => /^(?:约\s*)?[\d.,~≈+-]+\s*(?:TB|GB|MB|KB|B|项|个|份|%|s|ms)?$/i.test(String(val || '').replace(/\*\*/g, '').trim());
            const tbody = `<tbody>${bodyRows.map(r => `<tr>${r.map(c => `<td${isShortMetricCell(c) ? ' class="ds-td-nowrap"' : ''}>${renderInlineMarkdown(escapeHtml(c))}</td>`).join('')}</tr>`).join('')}</tbody>`;
            html.push(`<div class="ds-table-wrap"><table>${thead}${tbody}</table></div>`);
            continue;
        }

        // 无序列表
        if (/^[-*+]\s+/.test(trimmed)) {
            const items = [];
            while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
                items.push(lines[i].trim().replace(/^[-*+]\s+/, ''));
                i++;
            }
            html.push(`<ul>${items.map(it => `<li>${renderInlineMarkdown(escapeHtml(it))}</li>`).join('')}</ul>`);
            continue;
        }

        // 有序列表
        if (/^\d+\.\s+/.test(trimmed)) {
            const items = [];
            while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
                items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
                i++;
            }
            html.push(`<ol>${items.map(it => `<li>${renderInlineMarkdown(escapeHtml(it))}</li>`).join('')}</ol>`);
            continue;
        }

        // 普通段落（合并相邻非块级行）
        const paraLines = [];
        while (i < lines.length) {
            const next = lines[i].trim();
            if (!next
                || /^\u0000CB\d+\u0000$/.test(next)
                || /^(#{1,4})\s+/.test(next)
                || next.startsWith('>')
                || /^[-*+]\s+/.test(next)
                || /^\d+\.\s+/.test(next)
                || /^(\*{3,}|-{3,}|_{3,})$/.test(next)) {
                break;
            }
            if (next.includes('|') && i + 1 < lines.length && /^\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1].trim())) {
                break;
            }
            paraLines.push(next);
            i++;
        }
        if (paraLines.length > 0) {
            html.push(`<p>${paraLines.map(pl => renderInlineMarkdown(escapeHtml(pl))).join('<br>')}</p>`);
        } else {
            i++;
        }
    }

    return html.join('');
}

// ================== AI 副驾（DeepSeek 风格 · 流式思考 + 工具轨迹） ==================
function setChatWelcomeVisible(showWelcome) {
    if (dom.chatEmptyState) dom.chatEmptyState.classList.toggle('hidden', !showWelcome);
    if (dom.chatStream) dom.chatStream.classList.toggle('hidden', showWelcome);
}

function autoResizeChatInput() {
    const el = dom.chatInput;
    if (!el) return;
    if (!el.value) {
        el.style.height = '28px';
    } else {
        el.style.height = 'auto';
        el.style.height = `${Math.min(180, Math.max(28, el.scrollHeight))}px`;
    }
    if (!state.isChatting && dom.btnChatSend) {
        dom.btnChatSend.disabled = !el.value.trim();
    }
}

function isChatNearBottom() {
    const c = dom.chatScrollContainer;
    if (!c) return true;
    return c.scrollHeight - c.scrollTop - c.clientHeight < 110;
}

function scrollChatToBottom(force = false) {
    const c = dom.chatScrollContainer;
    if (!c) return;
    if (force || isChatNearBottom()) {
        c.scrollTop = c.scrollHeight;
        if (dom.btnChatScrollBottom) dom.btnChatScrollBottom.classList.add('hidden');
    }
}

function syncScrollBottomBtn() {
    if (!dom.btnChatScrollBottom) return;
    const hide = !dom.chatStream || dom.chatStream.classList.contains('hidden') || isChatNearBottom();
    dom.btnChatScrollBottom.classList.toggle('hidden', hide);
}

function setChatStreamingUI(active) {
    state.isChatting = active;
    if (dom.btnChatSend) {
        dom.btnChatSend.classList.toggle('hidden', active);
        if (!active) dom.btnChatSend.disabled = !dom.chatInput.value.trim();
    }
    if (dom.btnChatStop) dom.btnChatStop.classList.toggle('hidden', !active);
}

function appendUserTurn(text) {
    setChatWelcomeVisible(false);
    const turn = document.createElement('div');
    turn.className = 'ds-turn user';
    turn.innerHTML = `<div class="ds-user-bubble">${escapeHtml(text)}</div>`;
    dom.chatStream.appendChild(turn);
    scrollChatToBottom(true);
}

function createAssistantTurn() {
    setChatWelcomeVisible(false);
    const turn = document.createElement('div');
    turn.className = 'ds-turn assistant';
    turn.innerHTML = `
        <div class="ds-assistant-row">
            <div class="ds-avatar" aria-hidden="true">
                <img src="images/sift-icon.png" alt="Sift">
            </div>
            <div class="ds-assistant-body">
                <div class="ds-thinking-box hidden">
                    <button type="button" class="ds-thinking-toggle" aria-expanded="true">
                        <span class="ds-thinking-dot" aria-hidden="true"></span>
                        <span class="ds-thinking-label">深度思考中...</span>
                        <svg class="ds-thinking-chevron" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
                    </button>
                    <div class="ds-thinking-content"></div>
                </div>
                <div class="ds-tools-wrap hidden"></div>
                <div class="ds-wait-line"><span class="btn-spinner" aria-hidden="true"></span><span>正在连接模型并分析...</span></div>
                <div class="ds-markdown hidden"></div>
                <div class="ds-proposed-slot"></div>
                <div class="ds-error-slot"></div>
                <div class="ds-msg-actions hidden">
                    <button type="button" class="ds-action-btn ds-btn-copy-reply" title="复制回复">
                        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                        <span>复制</span>
                    </button>
                    <button type="button" class="ds-action-btn ds-btn-retry-reply" title="重新生成">
                        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>
                        <span>重新生成</span>
                    </button>
                    <span class="ds-msg-meta"></span>
                </div>
            </div>
        </div>
    `;

    const thinkingBox = turn.querySelector('.ds-thinking-box');
    const thinkingToggle = turn.querySelector('.ds-thinking-toggle');
    thinkingToggle.addEventListener('click', () => {
        const collapsed = thinkingBox.classList.toggle('is-collapsed');
        thinkingToggle.setAttribute('aria-expanded', String(!collapsed));
    });

    dom.chatStream.appendChild(turn);
    scrollChatToBottom(true);

    return {
        turn,
        thinkingBox,
        thinkingLabel: turn.querySelector('.ds-thinking-label'),
        thinkingContent: turn.querySelector('.ds-thinking-content'),
        toolsWrap: turn.querySelector('.ds-tools-wrap'),
        waitLine: turn.querySelector('.ds-wait-line'),
        markdownEl: turn.querySelector('.ds-markdown'),
        proposedSlot: turn.querySelector('.ds-proposed-slot'),
        errorSlot: turn.querySelector('.ds-error-slot'),
        actionsEl: turn.querySelector('.ds-msg-actions'),
        copyBtn: turn.querySelector('.ds-btn-copy-reply'),
        retryBtn: turn.querySelector('.ds-btn-retry-reply'),
        metaEl: turn.querySelector('.ds-msg-meta')
    };
}

function renderProposedCard(slot, paths, reason) {
    if (!slot || !Array.isArray(paths) || paths.length === 0) return;
    slot.innerHTML = `
        <div class="ds-proposed-card">
            <div class="ds-proposed-info">
                <strong>AI 推荐 ${paths.length} 个候选路径待你核对</strong>
                <span>${escapeHtml(reason || '点击右侧按钮将自动勾选并跳转至「清理清单」，仍需你亲自确认。')}</span>
            </div>
            <button type="button" class="btn-primary btn-xs btn-apply-proposed">勾选并前往清单</button>
        </div>
    `;
    const btn = slot.querySelector('.btn-apply-proposed');
    btn.addEventListener('click', () => {
        paths.forEach(p => {
            const match = state.items.find(it => normKey(it.path) === normKey(p));
            setPathSelected(match || { path: p, name: p, sizeBytes: 0, sizeGB: 0 }, true);
        });
        renderItemsList();
        switchSubview('dirs');
        switchView('workspace');
    });
}

function parseSseBlock(rawBlock) {
    const lines = rawBlock.split(/\r?\n/);
    let eventName = 'message';
    const dataLines = [];
    for (const line of lines) {
        if (!line || line.startsWith(':')) continue;
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
    }
    if (!dataLines.length) return null;
    try {
        return { event: eventName, data: JSON.parse(dataLines.join('\n')) };
    } catch {
        return null;
    }
}

async function sendChatMessage(text, options = {}) {
    const userMsg = String(text || '').trim();
    if (state.isChatting || !userMsg) return;

    const historySnapshot = options.isRetry ? state.chatHistory.slice() : state.chatHistory.slice();
    state.lastUserMessage = userMsg;

    setChatStreamingUI(true);
    if (!options.isRetry) {
        appendUserTurn(userMsg);
    }
    dom.chatInput.value = '';
    autoResizeChatInput();

    const ui = createAssistantTurn();
    const controller = new AbortController();
    state.chatAbortController = controller;

    let reasoningText = '';
    let contentText = '';
    let interimContent = '';
    let reasoningTimer = null;
    let reasoningStartedAt = 0;
    let totalReasoningMs = 0;
    let latestProposedPaths = [];
    let latestProposedReason = '';
    let finishedSuccessfully = false;
    const toolEls = new Map();

    const startThinkTimer = () => {
        if (reasoningTimer) return;
        if (!reasoningStartedAt) reasoningStartedAt = Date.now();
        ui.thinkingBox.classList.remove('hidden', 'is-collapsed');
        ui.thinkingBox.classList.add('is-live');
        reasoningTimer = setInterval(() => {
            const sec = ((totalReasoningMs + (Date.now() - reasoningStartedAt)) / 1000).toFixed(1);
            ui.thinkingLabel.textContent = `深度思考中 (${sec}s)...`;
        }, 120);
    };

    const stopThinkTimer = (finalMs) => {
        if (reasoningTimer) {
            clearInterval(reasoningTimer);
            reasoningTimer = null;
        }
        if (typeof finalMs === 'number' && finalMs > 0) {
            totalReasoningMs = Math.max(totalReasoningMs, finalMs);
        } else if (reasoningStartedAt) {
            totalReasoningMs += Date.now() - reasoningStartedAt;
        }
        reasoningStartedAt = 0;
        ui.thinkingBox.classList.remove('is-live');
        if (reasoningText.trim()) {
            const sec = (totalReasoningMs / 1000).toFixed(1);
            ui.thinkingLabel.textContent = `已深度思考（用时 ${sec}s）`;
        }
    };

    let renderPending = false;
    const scheduleMarkdownRender = (withCursor = true) => {
        if (renderPending) return;
        renderPending = true;
        requestAnimationFrame(() => {
            renderPending = false;
            const full = interimContent && contentText
                ? `${interimContent}\n\n${contentText}`
                : (contentText || interimContent);
            if (!full) return;
            ui.waitLine.classList.add('hidden');
            ui.markdownEl.classList.remove('hidden');
            ui.markdownEl.innerHTML = renderMarkdownSafe(full);
            ui.markdownEl.classList.toggle('ds-streaming-cursor', withCursor);
            scrollChatToBottom(false);
        });
    };

    const handleSseEvent = (evt, data) => {
        if (evt === 'reasoning_start') {
            ui.waitLine.classList.add('hidden');
            startThinkTimer();
            scrollChatToBottom(false);
        } else if (evt === 'reasoning_delta') {
            ui.waitLine.classList.add('hidden');
            if (!reasoningTimer) startThinkTimer();
            if (reasoningText && data.turn > 0 && !reasoningText.endsWith('\n\n') && ui.thinkingContent.dataset.lastTurn !== String(data.turn)) {
                reasoningText += '\n\n';
            }
            ui.thinkingContent.dataset.lastTurn = String(data.turn || 0);
            reasoningText += data.delta || '';
            ui.thinkingContent.textContent = reasoningText;
            ui.thinkingContent.scrollTop = ui.thinkingContent.scrollHeight;
            scrollChatToBottom(false);
        } else if (evt === 'reasoning_done') {
            stopThinkTimer(totalReasoningMs + (data.durationMs || 0));
        } else if (evt === 'content_delta') {
            contentText += data.delta || '';
            scheduleMarkdownRender(true);
        } else if (evt === 'content_reset_turn') {
            if (contentText.trim()) {
                interimContent += (interimContent ? '\n\n' : '') + contentText.trim();
                contentText = '';
            }
        } else if (evt === 'tool_start') {
            ui.waitLine.classList.add('hidden');
            ui.toolsWrap.classList.remove('hidden');
            const step = document.createElement('div');
            step.className = 'ds-tool-step is-running';
            step.innerHTML = `
                <button type="button" class="ds-tool-head">
                    <span class="ds-tool-status"><span class="btn-spinner" aria-hidden="true"></span></span>
                    <span class="ds-tool-label">${escapeHtml(data.label || data.name)}</span>
                    <span class="ds-tool-code-name">${escapeHtml(data.name)}</span>
                    <span class="ds-tool-summary">正在执行...</span>
                    <span class="ds-tool-dur"></span>
                </button>
                <div class="ds-tool-args hidden">${escapeHtml(JSON.stringify(data.args || {}, null, 2))}</div>
            `;
            step.querySelector('.ds-tool-head').addEventListener('click', () => {
                step.querySelector('.ds-tool-args').classList.toggle('hidden');
            });
            ui.toolsWrap.appendChild(step);
            toolEls.set(data.id || `${data.name}_${toolEls.size}`, step);
            scrollChatToBottom(false);
        } else if (evt === 'tool_done') {
            const step = toolEls.get(data.id);
            if (step) {
                step.classList.remove('is-running');
                step.classList.toggle('is-err', Boolean(data.isError));
                const icon = data.isError
                    ? '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6L6 18"/><path d="M6 6l12 12"/></svg>'
                    : '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>';
                step.querySelector('.ds-tool-status').innerHTML = icon;
                step.querySelector('.ds-tool-summary').textContent = data.summary || '完成';
                step.querySelector('.ds-tool-dur').textContent = `${data.durationMs}ms`;
            }
            scrollChatToBottom(false);
        } else if (evt === 'proposed') {
            latestProposedPaths = Array.isArray(data.paths) ? data.paths : [];
            latestProposedReason = data.reason || '';
            renderProposedCard(ui.proposedSlot, latestProposedPaths, latestProposedReason);
            scrollChatToBottom(false);
        } else if (evt === 'aborted') {
            stopThinkTimer();
            ui.waitLine.classList.add('hidden');
            ui.markdownEl.classList.remove('ds-streaming-cursor');
            if (!contentText.trim() && !interimContent.trim()) {
                ui.errorSlot.innerHTML = '<div class="ds-error-card" style="background:var(--control-bg);border-color:var(--sep);">已停止生成。</div>';
            }
        } else if (evt === 'error') {
            stopThinkTimer();
            ui.waitLine.classList.add('hidden');
            ui.markdownEl.classList.remove('ds-streaming-cursor');
            ui.errorSlot.innerHTML = `<div class="ds-error-card">未完成回复：${escapeHtml(data.message || '未知错误')}（零模拟兜底，请确认 API Key 与模型设置有效）</div>`;
        } else if (evt === 'done') {
            finishedSuccessfully = true;
            stopThinkTimer(data.reasoningDurationMs || totalReasoningMs);
            ui.waitLine.classList.add('hidden');
            const finalReply = (data.reply || contentText || interimContent || '').trim();
            ui.markdownEl.classList.remove('hidden', 'ds-streaming-cursor');
            ui.markdownEl.innerHTML = renderMarkdownSafe(finalReply);
            if (!reasoningText && data.reasoning) {
                reasoningText = data.reasoning;
                ui.thinkingBox.classList.remove('hidden', 'is-collapsed');
                ui.thinkingContent.textContent = reasoningText;
                ui.thinkingLabel.textContent = '已深度思考';
            }
            if (Array.isArray(data.proposedPaths) && data.proposedPaths.length > 0 && latestProposedPaths.length === 0) {
                renderProposedCard(ui.proposedSlot, data.proposedPaths, data.proposedReason);
            }
            state.chatHistory.push({ role: 'user', content: userMsg }, { role: 'assistant', content: finalReply });
            ui.metaEl.textContent = `${data.model || ''} · ${((data.latencyMs || 0) / 1000).toFixed(1)}s`;
            ui.actionsEl.classList.remove('hidden');
            ui.copyBtn.addEventListener('click', async () => {
                try {
                    await navigator.clipboard.writeText(finalReply);
                    const span = ui.copyBtn.querySelector('span');
                    span.textContent = '已复制';
                    setTimeout(() => { span.textContent = '复制'; }, 1600);
                } catch {}
            });
            ui.retryBtn.addEventListener('click', () => {
                if (state.isChatting) return;
                sendChatMessage(userMsg, { isRetry: true });
            });
            scrollChatToBottom(false);
        }
    };

    try {
        const res = await fetch(`${API_BASE}/api/ai/chat/stream`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
                message: userMsg,
                history: historySnapshot,
                protocol: dom.selectProtocol.value,
                baseUrl: dom.inputBaseUrl.value.trim(),
                apiKey: dom.inputApiKey.value.trim(),
                model: dom.inputModel.value.trim(),
                userProfession: dom.inputProfession.value.trim(),
                customPrompt: dom.inputCustomPrompt.value.trim()
            })
        });

        if (!res.ok || !res.body) {
            const errText = await res.text();
            throw new Error(`HTTP ${res.status}: ${errText.slice(0, 240)}`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let sepIdx;
            while ((sepIdx = buffer.search(/\r?\n\r?\n/)) !== -1) {
                const match = buffer.match(/\r?\n\r?\n/);
                const sepLen = match ? match[0].length : 2;
                const rawBlock = buffer.slice(0, sepIdx);
                buffer = buffer.slice(sepIdx + sepLen);
                const parsed = parseSseBlock(rawBlock);
                if (parsed) handleSseEvent(parsed.event, parsed.data);
            }
        }
        buffer += decoder.decode();
        if (buffer.trim()) {
            const parsed = parseSseBlock(buffer);
            if (parsed) handleSseEvent(parsed.event, parsed.data);
        }
        if (!finishedSuccessfully) {
            stopThinkTimer();
            ui.waitLine.classList.add('hidden');
            ui.markdownEl.classList.remove('ds-streaming-cursor');
        }
    } catch (e) {
        stopThinkTimer();
        ui.waitLine.classList.add('hidden');
        ui.markdownEl.classList.remove('ds-streaming-cursor');
        if (e && e.name === 'AbortError') {
            if (!contentText.trim() && !interimContent.trim()) {
                ui.errorSlot.innerHTML = '<div class="ds-error-card" style="background:var(--control-bg);border-color:var(--sep);">已停止生成。</div>';
            }
        } else {
            ui.errorSlot.innerHTML = `<div class="ds-error-card">请求失败：${escapeHtml(e.message || String(e))}</div>`;
        }
    } finally {
        stopThinkTimer();
        state.chatAbortController = null;
        setChatStreamingUI(false);
        syncScrollBottomBtn();
    }
}

// ================== 物理/安全清理执行 ==================
async function executeCleaning() {
    const selected = Array.from(state.selectedPaths.values());
    const paths = selected.map(it => it.path);
    const checkedMode = document.querySelector('input[name="clean-mode"]:checked');
    const mode = checkedMode ? checkedMode.value : 'recycle';

    dom.btnConfirmDelete.disabled = true;
    dom.btnConfirmDelete.textContent = '执行中...';

    try {
        const res = await fetch(`${API_BASE}/api/clean/execute`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ paths, mode })
        });
        const data = await res.json();
        closeModal(dom.confirmModal);

        if (!res.ok || !data.success) {
            alert(`操作失败：${data.message}`);
            return;
        }

        dom.resultSummaryTitle.textContent = data.summary;
        dom.resultLogContent.innerHTML = (data.log || []).map(l => `
            <div class="${l.status === 'SUCCESS' ? 'result-row-ok' : 'result-row-fail'}">
                ${l.status === 'SUCCESS' ? '成功' : '跳过/失败'}：${escapeHtml(l.path)} (${escapeHtml(l.message)})
            </div>
        `).join('');
        openModal(dom.resultModal);

        if (data.updatedDisks) renderDisks(data.updatedDisks);
        else fetchDiskStatus();

        const succeededKeys = new Set((data.log || []).filter(l => l.status === 'SUCCESS').map(l => normKey(l.path)));
        state.items = state.items.filter(it => !succeededKeys.has(normKey(it.path)));
        succeededKeys.forEach(k => state.selectedPaths.delete(k));

        dom.navCleanCount.textContent = String(state.items.length);
        dom.navCleanCount.classList.toggle('hidden', state.items.length === 0);
        renderSpaceLens();
        renderCategoryDistribution();
        renderItemsList();
        updateSelectionSummary();
        loadHistory();
    } catch (e) {
        alert(`网络异常：${e.message}`);
    } finally {
        dom.btnConfirmDelete.disabled = false;
        dom.btnConfirmDelete.textContent = '确认执行';
    }
}

async function revealInExplorer(targetPath) {
    try {
        await fetch(`${API_BASE}/api/system/reveal`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: targetPath })
        });
    } catch {}
}

async function loadMcpConfig() {
    try {
        const res = await fetch(`${API_BASE}/api/mcp/config`);
        const data = await res.json();
        if (data.success && data.configJson) {
            dom.mcpConfigCode.textContent = data.configJson;
        }
    } catch {
        dom.mcpConfigCode.textContent = '加载 MCP 配置失败';
    }
}

// ================== 系统数据与配置 ==================
async function fetchSystemVitals() {
    await Promise.all([fetchDiskStatus(), fetchRamStatus()]);
}

async function fetchDiskStatus() {
    try {
        const res = await fetch(`${API_BASE}/api/system/disks`);
        const data = await res.json();
        if (data.success && data.disks) {
            state.disks = data.disks;
            renderDisks(data.disks);
        }
    } catch {}
}

function renderDisks(disks) {
    const c = disks.find(d => d.Name.toUpperCase() === 'C');
    const d = disks.find(d => d.Name.toUpperCase() === 'D');
    if (c) {
        dom.ovCMeta.textContent = `${c.FreeGB} GB 可用 · ${c.UsedPercent}% 已用`;
        dom.ovBarC.style.width = `${Math.max(0, Math.min(100, Number(c.UsedPercent) || 0))}%`;
    }
    if (d) {
        dom.ovDMeta.textContent = `${d.FreeGB} GB 可用 · ${d.UsedPercent}% 已用`;
        dom.ovBarD.style.width = `${Math.max(0, Math.min(100, Number(d.UsedPercent) || 0))}%`;
    }
    renderSpaceLens();
}

async function fetchRamStatus(silent = false) {
    try {
        const res = await fetch(`${API_BASE}/api/system/ram`);
        const data = await res.json();
        if (data.success && data.ram) {
            state.ram = data.ram;
            renderRam(data.ram);
        }
    } catch (e) {
        if (!silent) console.error(e);
    }
}

function renderRam(ram) {
    const pct = Math.max(0, Math.min(100, Number(ram.UsedPercent) || 0));
    dom.ovRamMeta.textContent = `${ram.FreeGB} GB 空闲 · ${pct}% 已用`;
    dom.ovBarRam.style.width = `${pct}%`;
    dom.tileRamValue.textContent = `${ram.FreeGB} GB 空闲`;
    dom.tileRamSub.textContent = `当前负荷 ${pct}%，点击查看进程`;
    dom.ramFree.textContent = `${ram.FreeGB} GB 空闲`;
    dom.ramFreeDetail.textContent = `${ram.FreeGB} GB`;
    dom.ramUsed.textContent = `${ram.UsedGB} GB`;
    dom.ramTotal.textContent = `${ram.TotalGB} GB`;
    dom.ramPercent.textContent = `${pct}%`;
    if (dom.memRingBar) {
        const c = 2 * Math.PI * 96;
        dom.memRingBar.style.strokeDashoffset = (c - (pct / 100) * c).toFixed(2);
    }
    if (ram.TopProcesses && ram.TopProcesses.length) {
        const maxMem = Math.max(...ram.TopProcesses.map(p => Number(p.MemMB) || 1), 1);
        dom.procListContainer.innerHTML = ram.TopProcesses.map(p => {
            const mem = Number(p.MemMB) || 0;
            return `<div class="proc-item"><div class="proc-row-top"><span class="proc-name" title="${escapeHtml(p.ProcessName)}">${escapeHtml(p.ProcessName)}</span><span class="proc-mem">${mem} MB</span></div><div class="proc-bar-track"><div class="proc-bar-fill" style="width: ${Math.max(4, Math.min(100, (mem / maxMem) * 100)).toFixed(1)}%;"></div></div></div>`;
        }).join('');
    }
    if (state.activeLens === 'ram') renderSpaceLens();
}

async function optimizeRam() {
    if (state.isOptimizingRam) return;
    state.isOptimizingRam = true;
    dom.btnRamOptimize.disabled = true;
    dom.btnOverviewMemory.disabled = true;
    dom.btnRamOptimize.textContent = '释放中...';
    dom.btnOverviewMemory.textContent = '释放中...';
    try {
        const res = await fetch(`${API_BASE}/api/system/ram/optimize`, { method: 'POST' });
        const data = await res.json();
        if (data.success && data.result) {
            renderRam(data.result);
            const msg = `已释放 ${data.result.FreedMB} MB`;
            dom.btnRamOptimize.textContent = msg;
            dom.btnOverviewMemory.textContent = msg;
        }
    } catch {
        dom.btnRamOptimize.textContent = '释放失败';
        dom.btnOverviewMemory.textContent = '释放失败';
    } finally {
        setTimeout(() => {
            dom.btnRamOptimize.textContent = '释放闲置内存';
            dom.btnOverviewMemory.textContent = '释放内存';
            dom.btnRamOptimize.disabled = false;
            dom.btnOverviewMemory.disabled = false;
            state.isOptimizingRam = false;
        }, 2200);
    }
}

function setAiLiveStatus(type, message) {
    dom.aiLiveMonitor.className = `ai-live-monitor ${type === 'default' ? '' : type}`.trim();
    dom.monitorText.textContent = message;
}

function syncAiStatusBadge() {
    const model = dom.inputModel.value.trim() || '未选模型';
    const hasKey = dom.inputApiKey.value.trim().length > 0 || dom.selectProvider.value === 'ollama';
    dom.aiStatusText.textContent = hasKey ? model : `${model} (待填密钥)`;
    dom.aiStatusDot.classList.toggle('ready', hasKey);
    dom.aiStatusDot.classList.toggle('pending', !hasKey);
    dom.tileAiValue.textContent = hasKey ? model : '待配置';
    if (dom.copilotModelLabel) dom.copilotModelLabel.textContent = model;
    if (dom.copilotModelDot) dom.copilotModelDot.classList.toggle('ready', hasKey);
}

let autoSaveTimer = null;
function triggerAutoSave() {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => saveConfigToServer(true), 600);
}

function highlightMiniModel(modelName) {
    document.querySelectorAll('.pill-mini-model').forEach(btn => btn.classList.toggle('active', btn.getAttribute('data-model') === modelName));
}

function updateApiKeyStatus(cfg, mode = 'saved') {
    if (!dom.apiKeyStatusText) return;
    if (mode === 'saving') {
        dom.apiKeyStatusText.className = 'key-persist-tip is-dirty';
        dom.apiKeyStatusText.textContent = '正在保存到本机配置...';
        return;
    }
    if (mode === 'dirty') {
        dom.apiKeyStatusText.className = 'key-persist-tip is-dirty';
        dom.apiKeyStatusText.textContent = '检测到新密钥，正在自动保存...';
        return;
    }
    if (cfg && cfg.hasApiKey) {
        dom.apiKeyStatusText.className = 'key-persist-tip is-saved';
        dom.apiKeyStatusText.textContent = '已保存至本机';
        if (dom.btnClearApiKey) dom.btnClearApiKey.classList.remove('hidden');
    } else {
        dom.apiKeyStatusText.className = 'key-persist-tip';
        dom.apiKeyStatusText.textContent = '尚未保存密钥（输入后将自动保存至本机 config.json）';
        if (dom.btnClearApiKey) dom.btnClearApiKey.classList.add('hidden');
    }
}

async function loadSystemConfig() {
    try {
        const res = await fetch(`${API_BASE}/api/config`);
        const cfg = await res.json();
        state.config = cfg;
        if (cfg.protocol) dom.selectProtocol.value = cfg.protocol;
        if (cfg.provider) dom.selectProvider.value = cfg.provider;
        if (cfg.model) { dom.inputModel.value = cfg.model; highlightMiniModel(cfg.model); }
        if (cfg.baseUrl) dom.inputBaseUrl.value = cfg.baseUrl;
        if (cfg.userProfession) dom.inputProfession.value = cfg.userProfession;
        if (cfg.customPrompt) dom.inputCustomPrompt.value = cfg.customPrompt;
        if (cfg.hasApiKey) {
            dom.inputApiKey.value = cfg.maskedApiKey;
            dom.inputApiKey.type = 'password';
            dom.btnToggleKeyView.textContent = '显示';
        } else {
            dom.inputApiKey.value = '';
        }
        updateApiKeyStatus(cfg, 'saved');
        syncAiStatusBadge();
        setAiLiveStatus('default', `当前配置：${(cfg.protocol || 'openai').toUpperCase()} · ${cfg.baseUrl || ''} · ${cfg.model || ''}`);
    } catch {}
}

async function saveConfigToServer(silent = false, options = {}) {
    const rawKey = dom.inputApiKey.value.trim();
    const payload = {
        protocol: dom.selectProtocol.value,
        provider: dom.selectProvider.value,
        apiKey: rawKey,
        clearApiKey: Boolean(options.clearApiKey),
        model: dom.inputModel.value.trim(),
        baseUrl: dom.inputBaseUrl.value.trim(),
        userProfession: dom.inputProfession.value.trim(),
        customPrompt: dom.inputCustomPrompt.value.trim()
    };
    if (!silent) dom.saveStatusTip.textContent = '正在保存...';
    if (rawKey && !rawKey.includes('••••')) updateApiKeyStatus(state.config, 'saving');
    try {
        const res = await fetch(`${API_BASE}/api/config`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data.success) {
            if (data.config) {
                state.config = data.config;
                if (options.clearApiKey) {
                    dom.inputApiKey.value = '';
                    dom.inputApiKey.type = 'password';
                    dom.btnToggleKeyView.textContent = '显示';
                }
                updateApiKeyStatus(data.config, 'saved');
            }
            syncAiStatusBadge();
            if (!silent) {
                dom.saveStatusTip.textContent = '已保存（重启自动保留）';
                setAiLiveStatus('success', `配置已保存：${payload.model}`);
                setTimeout(() => { dom.saveStatusTip.textContent = '自定义规则始终优先于 AI 建议'; }, 2400);
            }
        }
    } catch (e) {
        if (!silent) dom.saveStatusTip.textContent = `保存失败：${e.message}`;
        if (dom.apiKeyStatusText) {
            dom.apiKeyStatusText.className = 'key-persist-tip is-dirty';
            dom.apiKeyStatusText.textContent = `保存失败：${e.message}`;
        }
    }
}

async function testAiConnection() {
    const apiKey = dom.inputApiKey.value.trim();
    const provider = dom.selectProvider.value;
    if (!apiKey && !(state.config && state.config.hasApiKey) && provider !== 'ollama') {
        setAiLiveStatus('error', '请先填写 API 密钥后再测试连接。');
        return;
    }
    dom.btnTestAi.disabled = true;
    dom.btnTestAi.textContent = '测试中...';
    try {
        const res = await fetch(`${API_BASE}/api/ai/test`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                protocol: dom.selectProtocol.value,
                provider,
                apiKey,
                model: dom.inputModel.value.trim(),
                baseUrl: dom.inputBaseUrl.value.trim()
            })
        });
        const data = await res.json();
        if (data.success) setAiLiveStatus('success', `连接成功 · ${data.latency}ms · ${data.model}`);
        else setAiLiveStatus('error', `连接失败：${data.message}`);
    } catch (e) {
        setAiLiveStatus('error', `请求失败：${e.message}`);
    } finally {
        dom.btnTestAi.disabled = false;
        dom.btnTestAi.textContent = '测试连接';
    }
}

// ================== 事件绑定与启动 ==================
function initEvents() {
    dom.btnThemeLight.addEventListener('click', () => applyTheme('light', true, false));
    dom.btnThemeDark.addEventListener('click', () => applyTheme('dark', true, false));
    dom.brandLink.addEventListener('click', (e) => { e.preventDefault(); switchView('overview'); });
    document.querySelectorAll('.side-nav-item').forEach(btn => btn.addEventListener('click', () => switchView(btn.getAttribute('data-view'))));
    dom.btnAiIndicator.addEventListener('click', () => switchView('settings'));

    dom.tileOpenClean.addEventListener('click', () => switchView('workspace'));
    dom.tileOpenCopilot.addEventListener('click', () => switchView('copilot'));
    dom.tileOpenMemory.addEventListener('click', () => switchView('memory'));
    dom.tileOpenRules.addEventListener('click', () => switchView('settings'));

    // 扫描范围切换（仅 C 盘 / 全盘）
    document.querySelectorAll('.scope-tab').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.scope-tab').forEach(b => {
                b.classList.remove('active');
                b.setAttribute('aria-checked', 'false');
            });
            btn.classList.add('active');
            btn.setAttribute('aria-checked', 'true');
            state.scanMode = btn.getAttribute('data-scope');
            const ctrl = springControllers.get('scope-segmented');
            if (ctrl) ctrl.moveToActive(false);
        });
    });

    // 空间透镜切换
    document.querySelectorAll('.lens-tab').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.lens-tab').forEach(b => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
            btn.classList.add('active'); btn.setAttribute('aria-selected', 'true');
            state.activeLens = btn.getAttribute('data-lens');
            const ctrl = springControllers.get('lens-segmented');
            if (ctrl) ctrl.moveToActive(false);
            renderSpaceLens();
        });
    });

    // 子模块切换
    document.querySelectorAll('.subview-tab').forEach(btn => {
        btn.addEventListener('click', () => switchSubview(btn.getAttribute('data-subview')));
    });

    // 刷新
    const handleRefresh = async (btn) => {
        const icon = btn.querySelector('.icon-refresh');
        btn.disabled = true;
        if (icon) icon.classList.add('is-spinning');
        await Promise.all([fetchSystemVitals(), loadSystemConfig()]);
        syncAiStatusBadge();
        setTimeout(() => { if (icon) icon.classList.remove('is-spinning'); btn.disabled = false; }, 420);
    };
    dom.btnRefreshVitals.addEventListener('click', () => handleRefresh(dom.btnRefreshVitals));
    dom.btnRefreshMobile.addEventListener('click', () => handleRefresh(dom.btnRefreshMobile));

    dom.btnOverviewScan.addEventListener('click', startDiskScan);
    dom.btnOverviewMemory.addEventListener('click', optimizeRam);
    dom.btnStartScan.addEventListener('click', startDiskScan);
    dom.btnStartAi.addEventListener('click', startAiAnalysis);
    dom.btnRamOptimize.addEventListener('click', optimizeRam);

    // 大文件 / 重复 / 残留 / 历史
    dom.btnScanLargeC.addEventListener('click', () => loadLargeFiles('c_focus'));
    dom.btnScanLargeAll.addEventListener('click', () => loadLargeFiles('all'));
    dom.btnScanDuplicates.addEventListener('click', loadDuplicates);
    dom.btnDupSelectExtra.addEventListener('click', () => {
        state.duplicateGroups.forEach(g => {
            g.files.forEach(f => {
                if (!f.keepSuggested) setPathSelected({ path: f.path, name: f.name, sizeBytes: g.sizeBytes, sizeGB: g.sizeGB }, true);
            });
        });
        loadDuplicatesRenderChecked();
    });
    dom.btnScanOrphans.addEventListener('click', loadOrphans);
    dom.btnRefreshHistory.addEventListener('click', loadHistory);
    dom.btnPurgeAll.addEventListener('click', async () => {
        if (!confirm(`确定要彻底清空隔离区全部 ${state.quarantineGB.toFixed(2)} GB 文件吗？此操作无法撤销。`)) return;
        dom.btnPurgeAll.disabled = true;
        try {
            const r = await fetch(`${API_BASE}/api/clean/purge`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
            const d = await r.json();
            alert(d.summary || '已清空');
            loadHistory();
            fetchDiskStatus();
        } catch (e) {
            alert(`清空失败：${e.message}`);
        }
    });

    // 筛选
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.tab-btn').forEach(b => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
            btn.classList.add('active'); btn.setAttribute('aria-selected', 'true');
            state.activeFilter = btn.getAttribute('data-filter');
            const ctrl = springControllers.get('filter-segmented');
            if (ctrl) ctrl.moveToActive(false);
            renderItemsList();
            updateSelectionSummary();
        });
    });

    dom.checkSelectAll.addEventListener('change', (e) => {
        getFilteredItems().forEach(it => setPathSelected(it, e.target.checked));
        renderItemsList();
    });
    dom.btnSelectRecommended.addEventListener('click', () => {
        state.selectedPaths.clear();
        state.items.forEach(it => {
            const dec = state.decisions[it.id];
            if (dec && dec.recommend === 'DELETE') setPathSelected(it, true);
        });
        renderItemsList();
        updateSelectionSummary();
    });
    dom.btnClearSelection.addEventListener('click', () => {
        state.selectedPaths.clear();
        renderItemsList();
        updateSelectionSummary();
    });

    // 清理确认弹窗
    dom.btnExecuteClean.addEventListener('click', () => {
        if (state.selectedPaths.size === 0) return;
        const selected = Array.from(state.selectedPaths.values());
        const totalGB = selected.reduce((acc, it) => acc + (Number(it.sizeBytes) || 0), 0) / (1024 ** 3);
        dom.modalItemCount.textContent = selected.length;
        dom.modalItemSize.textContent = `${totalGB.toFixed(2)} GB`;
        dom.modalPathsPreview.innerHTML = selected.map(it => `<div class="modal-path-row"><span>${escapeHtml(it.path)}</span><span class="modal-path-size">${formatSize(it.sizeBytes, it.sizeGB)}</span></div>`).join('');
        openModal(dom.confirmModal);
    });
    dom.btnCloseModal.addEventListener('click', () => closeModal(dom.confirmModal));
    dom.btnCancelModal.addEventListener('click', () => closeModal(dom.confirmModal));
    dom.btnConfirmDelete.addEventListener('click', executeCleaning);
    dom.btnCloseResultModal.addEventListener('click', () => closeModal(dom.resultModal));
    dom.btnFinishResult.addEventListener('click', () => closeModal(dom.resultModal));

    // 目录钻取弹窗
    dom.btnCloseInspect.addEventListener('click', () => closeModal(dom.inspectModal));
    dom.btnInspectUp.addEventListener('click', () => {
        if (state.inspectParentPath) openInspect(state.inspectParentPath);
    });
    dom.btnInspectReveal.addEventListener('click', () => {
        if (state.inspectCurrentPath) revealInExplorer(state.inspectCurrentPath);
    });

    [dom.confirmModal, dom.resultModal, dom.inspectModal].forEach(ov => {
        ov.addEventListener('click', (e) => { if (e.target === ov) closeModal(ov); });
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeModal(dom.confirmModal);
            closeModal(dom.resultModal);
            closeModal(dom.inspectModal);
        }
    });

    // AI 副驾（DeepSeek 风格）
    dom.chatForm.addEventListener('submit', (e) => {
        e.preventDefault();
        sendChatMessage(dom.chatInput.value);
    });
    dom.chatInput.addEventListener('input', autoResizeChatInput);
    dom.chatInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendChatMessage(dom.chatInput.value);
        }
    });
    if (dom.btnChatStop) {
        dom.btnChatStop.addEventListener('click', () => {
            if (state.chatAbortController) state.chatAbortController.abort();
        });
    }
    if (dom.btnCopilotModel) {
        dom.btnCopilotModel.addEventListener('click', () => switchView('settings'));
    }
    if (dom.btnChatScrollBottom) {
        dom.btnChatScrollBottom.addEventListener('click', () => scrollChatToBottom(true));
    }
    if (dom.chatScrollContainer) {
        dom.chatScrollContainer.addEventListener('scroll', syncScrollBottomBtn, { passive: true });
    }
    // 代码块复制按钮事件委托
    dom.chatStream.addEventListener('click', async (e) => {
        const copyBtn = e.target.closest('.ds-code-copy');
        if (!copyBtn) return;
        const codeEl = copyBtn.closest('.ds-code-block')?.querySelector('pre code');
        if (!codeEl) return;
        try {
            await navigator.clipboard.writeText(codeEl.textContent);
            copyBtn.textContent = '已复制';
            setTimeout(() => { copyBtn.textContent = '复制'; }, 1500);
        } catch {}
    });
    document.querySelectorAll('.prompt-chip').forEach(btn => {
        btn.addEventListener('click', () => sendChatMessage(btn.getAttribute('data-prompt')));
    });
    dom.btnClearChat.addEventListener('click', () => {
        if (state.chatAbortController) state.chatAbortController.abort();
        state.chatHistory = [];
        dom.chatStream.innerHTML = '';
        setChatWelcomeVisible(true);
        dom.chatInput.value = '';
        autoResizeChatInput();
        syncScrollBottomBtn();
    });
    autoResizeChatInput();

    // 设置页
    dom.selectProtocol.addEventListener('change', () => { syncAiStatusBadge(); triggerAutoSave(); });
    dom.selectProvider.addEventListener('change', (e) => {
        const d = PROVIDER_DEFAULTS[e.target.value];
        if (d) {
            dom.selectProtocol.value = d.protocol;
            dom.inputModel.value = d.model;
            dom.inputBaseUrl.value = d.baseUrl;
            highlightMiniModel(d.model);
            syncAiStatusBadge();
            triggerAutoSave();
        }
    });
    dom.inputModel.addEventListener('input', () => { highlightMiniModel(dom.inputModel.value.trim()); syncAiStatusBadge(); triggerAutoSave(); });
    dom.inputBaseUrl.addEventListener('input', () => triggerAutoSave());
    dom.inputApiKey.addEventListener('focus', () => {
        // 如果当前显示的是脱敏占位，聚焦时自动全选方便直接粘贴新密钥覆盖
        if (dom.inputApiKey.value.includes('••••')) {
            dom.inputApiKey.select();
        }
    });
    dom.inputApiKey.addEventListener('input', () => {
        const val = dom.inputApiKey.value.trim();
        syncAiStatusBadge();
        if (val && !val.includes('••••')) {
            updateApiKeyStatus(state.config, 'dirty');
            triggerAutoSave();
        }
    });
    dom.inputApiKey.addEventListener('blur', () => {
        const val = dom.inputApiKey.value.trim();
        if (val && !val.includes('••••')) {
            clearTimeout(autoSaveTimer);
            saveConfigToServer(true);
        }
    });
    dom.inputProfession.addEventListener('input', () => triggerAutoSave());
    dom.inputCustomPrompt.addEventListener('input', () => triggerAutoSave());
    let revealedKeyCache = '';
    dom.btnToggleKeyView.addEventListener('click', async () => {
        const show = dom.inputApiKey.type === 'password';
        if (show) {
            // 若当前输入框是掩码占位，向本机接口按需取回真实密钥避免误以为被截断
            if (dom.inputApiKey.value.includes('••••') && state.config && state.config.hasApiKey) {
                try {
                    const r = await fetch(`${API_BASE}/api/config/reveal-key`);
                    const d = await r.json();
                    if (d.success && d.apiKey) {
                        revealedKeyCache = d.apiKey;
                        dom.inputApiKey.value = d.apiKey;
                    }
                } catch {}
            }
            dom.inputApiKey.type = 'text';
            dom.btnToggleKeyView.textContent = '隐藏';
        } else {
            dom.inputApiKey.type = 'password';
            dom.btnToggleKeyView.textContent = '显示';
            if (state.config && state.config.hasApiKey && state.config.maskedApiKey) {
                const cur = dom.inputApiKey.value.trim();
                if (revealedKeyCache && cur === revealedKeyCache) {
                    dom.inputApiKey.value = state.config.maskedApiKey;
                }
            }
            revealedKeyCache = '';
        }
    });
    if (dom.btnClearApiKey) {
        dom.btnClearApiKey.addEventListener('click', () => {
            if (!confirm('确定清除已保存在本机的 API 密钥吗？')) return;
            saveConfigToServer(false, { clearApiKey: true });
        });
    }
    document.querySelectorAll('.pill-mini-model').forEach(b => b.addEventListener('click', () => {
        dom.inputModel.value = b.getAttribute('data-model'); highlightMiniModel(dom.inputModel.value); syncAiStatusBadge(); triggerAutoSave();
    }));
    document.querySelectorAll('.pill-url-btn').forEach(b => b.addEventListener('click', () => {
        dom.selectProtocol.value = b.getAttribute('data-proto'); dom.inputBaseUrl.value = b.getAttribute('data-url'); dom.inputModel.value = b.getAttribute('data-model');
        highlightMiniModel(dom.inputModel.value); syncAiStatusBadge(); triggerAutoSave();
    }));
    document.querySelectorAll('.pill-tag').forEach(b => b.addEventListener('click', () => { dom.inputProfession.value = b.getAttribute('data-role'); triggerAutoSave(); }));
    document.querySelectorAll('.pill-rule-btn').forEach(b => b.addEventListener('click', () => { dom.inputCustomPrompt.value = b.getAttribute('data-rule'); triggerAutoSave(); }));
    dom.btnSaveConfig.addEventListener('click', () => saveConfigToServer(false));
    dom.btnTestAi.addEventListener('click', testAiConnection);

    // 复制 MCP 配置
    dom.btnCopyMcp.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(dom.mcpConfigCode.textContent);
            dom.mcpCopyTip.textContent = '已复制到剪贴板';
            setTimeout(() => { dom.mcpCopyTip.textContent = ''; }, 2000);
        } catch {
            dom.mcpCopyTip.textContent = '复制失败，请手动选中文本复制';
        }
    });
}

function loadDuplicatesRenderChecked() {
    dom.duplicatesList.querySelectorAll('.generic-path-check').forEach(box => {
        box.checked = isPathSelected(box.getAttribute('data-path'));
    });
    updateSelectionSummary();
}

document.addEventListener('DOMContentLoaded', () => {
    createSegmentedSpring('theme-segmented');
    createSegmentedSpring('scope-segmented');
    createSegmentedSpring('lens-segmented');
    createSegmentedSpring('subview-segmented');
    createSegmentedSpring('filter-segmented');

    initTheme();
    initEvents();
    loadSystemConfig();
    fetchSystemVitals();
    loadMcpConfig();

    requestAnimationFrame(() => updateAllSprings(true));
    window.addEventListener('resize', () => updateAllSprings(true));
    window.addEventListener('scroll', syncScrollEdge, { passive: true });
    setInterval(() => fetchRamStatus(true), 8000);
});
