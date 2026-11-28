import Split from 'split.js';

const STORE = 'stagecut.workspace.panes.v1';
const GAP = 8;

function loadPreferences() {
  try { return JSON.parse(localStorage.getItem(STORE)) || {}; }
  catch { return {}; }
}

// Split.js 用百分比保存边界；不把窗口的像素尺寸写进工程，换屏幕后仍可用。
function mountSplit({elements, direction, minSize, defaults, key, preferences, names}) {
  const horizontal = direction === 'horizontal';
  const dimension = horizontal ? 'clientWidth' : 'clientHeight';
  const panes = elements[0].parentElement;
  const stored = preferences[key];
  const valid = Array.isArray(stored) && stored.length === elements.length &&
    stored.every(n => Number.isFinite(n) && n > 0) &&
    Math.abs(stored.reduce((sum, n) => sum + n, 0) - 100) < 0.1;
  const handles = [];
  let split;
  const save = () => {
    preferences[key] = split.getSizes();
    try { localStorage.setItem(STORE, JSON.stringify(preferences)); } catch {}
  };
  function announce() {
    const sizes = split.getSizes();
    handles.forEach((handle, i) => {
      const value = Math.round(sizes.slice(0, i + 1).reduce((a, b) => a + b, 0));
      handle.setAttribute('aria-valuenow', String(value));
      handle.setAttribute('aria-valuetext', names[i] + '，边界位于 ' + value + '%');
    });
  }
  function reset() {
    split.setSizes(defaults);
    delete preferences[key];
    try { localStorage.setItem(STORE, JSON.stringify(preferences)); } catch {}
    announce();
  }
  function gutter(i) {
    const handle = document.createElement('div');
    handle.className = 'deskDivider ' + (horizontal ? 'deskColDivider' : 'deskRowDivider');
    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-orientation', horizontal ? 'vertical' : 'horizontal');
    handle.setAttribute('aria-label', names[i - 1]);
    handle.setAttribute('aria-valuemin', '0');
    handle.setAttribute('aria-valuemax', '100');
    handle.tabIndex = 0;
    handle.title = names[i - 1] + ' · 拖动或用方向键调整，双击还原';
    handle.addEventListener('dblclick', reset);
    handle.addEventListener('keydown', event => {
      if (event.key === 'Home' || event.key === 'Enter') {
        event.preventDefault(); reset(); return;
      }
      const keys = horizontal ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
      if (!keys.includes(event.key)) return;
      event.preventDefault();
      const sizes = split.getSizes();
      const length = panes[dimension];
      const step = (event.shiftKey ? 48 : 12) * (event.key === keys[0] ? -1 : 1);
      // 键盘和鼠标共用两侧最小尺寸，防止把属性栏或监视器挤没。
      const previousRoom = elements[i - 1][dimension] - minSize[i - 1];
      const nextRoom = elements[i][dimension] - minSize[i];
      const offset = Math.min(Math.max(0, nextRoom), Math.max(-Math.max(0, previousRoom), step)) * 100 / length;
      sizes[i - 1] += offset;
      sizes[i] -= offset;
      split.setSizes(sizes);
      announce(); save();
    });
    handles.push(handle);
    return handle;
  }
  split = Split(elements, {
    sizes: valid ? stored : defaults, direction, minSize, gutterSize: GAP, snapOffset: 0,
    gutter, onDrag: announce, onDragEnd: () => { announce(); save(); }
  });
  announce();
  return split;
}

export function initWorkspaceLayout() {
  const page = document.getElementById('stagePage');
  const workspace = page?.querySelector('.workspace');
  if (!workspace || workspace.classList.contains('splitDesk')) return;
  const monitor = workspace.querySelector('.monitor');
  const timeline = workspace.querySelector('.timeline');
  const settings = document.getElementById('shotSettings');
  const index = document.getElementById('shotIndex');
  const voices = document.getElementById('voiceTrack');
  const upper = document.createElement('div');
  upper.className = 'deskUpper';
  workspace.prepend(upper);
  upper.append(index, monitor, settings);
  workspace.classList.add('splitDesk');
  const preferences = loadPreferences();
  let signature = '', columnSplit, rowSplit, timer;
  function arrange() {
    const width = workspace.clientWidth, height = workspace.clientHeight;
    if (!width || !height) return;
    const wide = window.matchMedia('(min-width: 721px)').matches;
    const expanded = page.classList.contains('previewExpanded');
    const indexOpen = window.matchMedia('(min-width: 1200px)').matches &&
      page.classList.contains('showIndex') && !expanded;
    const mode = !wide || expanded ? 'single' : indexOpen ? 'index' : 'pair';
    const folded = voices.hidden;
    const next = [width, height, mode, folded].join('/');
    if (next === signature) return;
    signature = next;
    columnSplit?.destroy();
    rowSplit?.destroy();
    columnSplit = null;
    upper.dataset.mode = mode;
    if (mode !== 'single') {
      const inspector = Math.min(362, Math.max(254, width * 0.245)) * 100 / width;
      const catalog = Math.min(192, width * 0.13) * 100 / width;
      const withIndex = mode === 'index';
      columnSplit = mountSplit({
        elements: withIndex ? [index, monitor, settings] : [monitor, settings],
        direction: 'horizontal', minSize: withIndex ? [136, 330, 246] : [320, 246],
        defaults: withIndex ? [catalog, 100 - catalog - inspector, inspector] : [100 - inspector, inspector],
        preferences, key: mode, names: withIndex ? ['调整镜头目录宽度', '调整属性栏宽度'] : ['调整属性栏宽度']
      });
    }
    // 音轨收起时采用独立高度；再次展开恢复原来给多轨对白留下的空间。
    const preferredTimeline = (folded ? 148 : 218) + (wide ? 0 : 40);
    const timelinePixels = Math.min(height * 0.45, preferredTimeline);
    const lower = timelinePixels * 100 / height;
    rowSplit = mountSplit({
      elements: [upper, timeline], direction: 'vertical',
      minSize: [Math.min(170, height * 0.37), Math.min(folded ? 110 : 145, height * 0.37)],
      defaults: [100 - lower, lower], preferences,
      key: ['rows', wide ? 'desktop' : 'compact', folded ? 'folded' : 'open'].join('-'),
      names: ['调整时间线高度']
    });
  }
  const schedule = () => {
    cancelAnimationFrame(timer);
    timer = requestAnimationFrame(arrange);
  };
  new ResizeObserver(schedule).observe(workspace);
  new MutationObserver(schedule).observe(page, {attributes:true, attributeFilter:['class','hidden']});
  new MutationObserver(schedule).observe(voices, {attributes:true, attributeFilter:['hidden']});
  window.addEventListener('resize', schedule);
  // 拉高下方区域后，把多出的高度分给对白行，同一屏可看到更多角色。
  new ResizeObserver(() => {
    const extra = Math.max(0, timeline.clientHeight - (window.innerWidth > 720 ? 218 : 258));
    timeline.style.setProperty('--extra-lanes', extra + 'px');
  }).observe(timeline);
  arrange();
}
