import { apiGet, apiPost } from './api.js';
import { esc, icon, clockTime } from './util.js';
import { dangerDialog, reportError, toast } from './dialogs.js';
import { ENGINE_PHRASE, IMPACT, containersTitle, downImpact, imagesTitle } from './danger.js';
import { closeDrawer, openJob, openLogs } from './drawers.js';
import { normalizeQuery, normalizeStatus, readFilterParams, writeFilterParams } from './filters.js';
import { renderAlerts, renderProjects, renderResources } from './views.js';

const POLL_MS = 5000;
const STATS_MS = 15000;
const SIDE_MS = 15000;
const DISK_MS = 120000;
const STATS_PAGES = new Set(['projects', 'resources']);
const PAGES = { projects: 'Projects', resources: 'Resources', alerts: 'Alerts' };

const state = {
  page: 'projects',
  overview: null,
  resources: null,
  resourcesAt: 0,
  statsAt: 0,
  sideAt: 0,
  alerts: null,
  skeleton: new URLSearchParams(location.search).has('skeleton'),
  engine: null,
  search: '',
  status: 'all',
  view: (new URLSearchParams(location.search).get('view') || localStorage.getItem('view')) === 'grid' ? 'grid' : 'list',
  overrides: new Map(),
  lastError: '',
};

let menuOpen = false;
const pageEl = document.getElementById('page');

// --- Rendering ---

function renderPage() {
  const views = { projects: renderProjects, resources: renderResources, alerts: renderAlerts };
  const scroll = pageEl.scrollTop;
  pageEl.innerHTML = views[state.page](state);
  pageEl.scrollTop = scroll;
  document.getElementById('top-title').textContent = PAGES[state.page];
  document.querySelectorAll('#nav a').forEach((link) => link.classList.toggle('active', link.dataset.page === state.page));
}

function renderEngine() {
  const engine = state.engine;
  const el = document.getElementById('engine');
  if (!engine) {
    el.innerHTML = '<div class="muted small">Checking engine…</div>';
    return;
  }
  const up = engine.service === 'active' && !engine.error;
  const label = up ? `Engine running · ${esc(engine.version)}` : `Engine ${esc(engine.service)}${engine.error ? ' · unreachable' : ''}`;
  el.innerHTML = `<div class="row" title="${esc(engine.error || '')}"><span class="dot ${up ? 'success' : 'destructive'}"></span><span>${label}</span></div>
    <button class="btn sm ghost" data-act="engine-restart">Restart engine</button>`;
}

function renderChrome() {
  document.getElementById('refreshed').textContent = state.overview ? `Updated ${clockTime(new Date(state.overview.generatedAt))}` : '';
  const count = document.getElementById('alert-count');
  const alertTotal = state.alerts?.length ?? 0;
  count.hidden = alertTotal === 0;
  count.textContent = alertTotal;
  document.querySelectorAll('[data-icon]').forEach((el) => { el.innerHTML = icon(el.dataset.icon); });
  const dark = document.documentElement.classList.contains('dark');
  document.getElementById('theme-toggle').innerHTML = icon(dark ? 'sun' : 'moon');
}

function renderAll() {
  if (!menuOpen) renderPage();
  renderEngine();
  renderChrome();
}

// --- Polling ---

function due(timestamp, interval) {
  return Date.now() - timestamp >= interval - 1000;
}

async function refreshOverview(withStats) {
  try {
    state.overview = await apiGet(withStats ? '/api/overview?stats=1' : '/api/overview');
    if (withStats) state.statsAt = Date.now();
    state.lastError = '';
  } catch (err) {
    if (state.lastError !== err.message) reportError('Refresh', err);
    state.lastError = err.message;
  }
}

async function refreshResources(refreshDisk = false) {
  try {
    state.resources = await apiGet(refreshDisk ? '/api/resources?refresh=1' : '/api/resources');
    state.resourcesAt = Date.now();
    state.statsAt = Date.now();
  } catch (err) {
    reportError('Resources', err);
  }
}

async function refreshSide() {
  state.sideAt = Date.now();
  try {
    state.engine = await apiGet('/api/engine');
  } catch (err) {
    state.engine = { service: 'unknown', version: '', error: err.message };
  }
  try {
    state.alerts = (await apiGet('/api/alerts')).alerts;
  } catch (err) {
    reportError('Alerts', err);
  }
}

async function tick(immediate = false) {
  const statsPage = STATS_PAGES.has(state.page);
  const withStats = statsPage && (immediate || due(state.statsAt, STATS_MS));
  const tasks = [refreshOverview(withStats)];
  if (immediate || due(state.sideAt, SIDE_MS) || !state.engine) tasks.push(refreshSide());
  const needResources = !state.resources || due(state.resourcesAt, DISK_MS) || (state.page === 'resources' && withStats);
  if (needResources) tasks.push(refreshResources());
  await Promise.all(tasks);
  renderAll();
}

// --- Actions ---

async function runJobRequest(request) {
  try {
    const job = await request();
    openJob(job, () => tick(true));
  } catch (err) {
    reportError('Action', err);
  }
}

async function projectAction(name, action, extra) {
  if (action === 'down') {
    const started = await dangerDialog({
      title: `Down ${name}?`,
      impact: downImpact(name),
      phrase: name,
      confirmLabel: 'Down',
      submit: async (confirm) => {
        const job = await apiPost(`/api/projects/${encodeURIComponent(name)}/actions`, { action, confirm });
        openJob(job, () => tick(true));
      },
    });
    return started;
  }
  const body = extra ? { extra } : { action };
  runJobRequest(() => apiPost(`/api/projects/${encodeURIComponent(name)}/actions`, body));
}

async function containerAction(id, name, action) {
  try {
    await apiPost(`/api/containers/${encodeURIComponent(id)}/${action}`);
    toast(`${name}: ${action} done`);
  } catch (err) {
    reportError(`${name}: ${action}`, err);
  }
  tick(true);
}

// --- Prune and engine ---

const PRUNE_LABELS = { containers: 'Remove stopped containers', images: 'Remove dangling images', builder: 'Clear build cache' };
const PRUNE_BUTTONS = { containers: 'Remove containers', images: 'Remove images', builder: 'Clear build cache' };

function pruneDialogOptions(kind, preview) {
  if (kind === 'containers') {
    const items = preview.containers.map((c) => ({ ...c, tag: c.inRegistry ? 'registry project' : '' }));
    return { title: containersTitle(items.length), items, summary: items.length ? '' : 'There are no stopped containers.' };
  }
  if (kind === 'images') {
    const count = preview.images.length;
    return { title: imagesTitle(count), summary: `${count} dangling image${count === 1 ? '' : 's'} · ${preview.totalSize || '0B'} to be freed.` };
  }
  return { title: 'Clear build cache?', summary: `${preview.totalSize || '0B'} of build cache is reclaimable.` };
}

async function prune(kind) {
  let preview;
  try {
    preview = await apiGet(`/api/prune/preview?kind=${encodeURIComponent(kind)}`);
  } catch (err) {
    reportError(PRUNE_LABELS[kind], err);
    return;
  }
  const options = pruneDialogOptions(kind, preview);
  const done = await dangerDialog({
    ...options,
    impact: IMPACT[kind],
    phrase: preview.phrase,
    confirmLabel: PRUNE_BUTTONS[kind],
    submit: async (confirm, selected) => {
      const result = await apiPost('/api/prune', { kind, confirm, ids: selected.map((item) => item.id) });
      const last = (result.output || '').trim().split('\n').pop();
      toast(last || 'Done');
    },
  });
  if (done) {
    await refreshResources(true);
    tick(true);
  }
}

async function restartEngine() {
  await dangerDialog({
    title: 'Restart Docker engine?',
    impact: IMPACT.engine,
    summary: 'A system password dialog will appear.',
    phrase: ENGINE_PHRASE,
    confirmLabel: 'Restart engine',
    submit: async (confirm) => {
      const job = await apiPost('/api/engine/restart', { confirm });
      openJob(job, () => tick(true));
    },
  });
}

// --- Events ---

function closeMenus() {
  document.querySelectorAll('.menu').forEach((menu) => { menu.hidden = true; });
  menuOpen = false;
}

const handlers = {
  toggle(el) {
    const name = el.dataset.name;
    const group = state.overview.groups.find((g) => g.name === name);
    const current = state.overrides.has(name) ? state.overrides.get(name) : group.running > 0;
    state.overrides.set(name, !current);
    renderPage();
  },
  project: (el) => projectAction(el.dataset.name, el.dataset.action),
  'project-extra': (el) => projectAction(el.dataset.name, null, el.dataset.extra),
  container: (el) => containerAction(el.dataset.id, el.dataset.name, el.dataset.action),
  logs: (el) => openLogs(el.dataset.id, el.dataset.name),
  prune: (el) => prune(el.dataset.kind),
  'engine-restart': restartEngine,
  async 'clear-alerts'() {
    try {
      await apiPost('/api/alerts/clear');
      state.alerts = [];
      renderAll();
    } catch (err) {
      reportError('Clear alerts', err);
    }
  },
  status(el) {
    state.status = normalizeStatus(state.page, el.dataset.status);
    syncFilterUrl();
    renderPage();
  },
  'clear-filters': clearFilters,
  view(el) {
    state.view = el.dataset.view === 'grid' ? 'grid' : 'list';
    localStorage.setItem('view', state.view);
    renderPage();
  },
  details(el) {
    state.view = 'list';
    localStorage.setItem('view', 'list');
    state.status = 'all';
    setSearch(el.dataset.name);
  },
  async 'refresh-disk'() {
    await refreshResources(true);
    renderAll();
  },
  menu(el) {
    const menu = el.parentElement.querySelector('.menu');
    const wasHidden = menu.hidden;
    closeMenus();
    menu.hidden = !wasHidden;
    menuOpen = wasHidden;
  },
};

document.addEventListener('click', (event) => {
  const el = event.target.closest('[data-act]');
  if (!el && !event.target.closest('.menu')) closeMenus();
  if (!el) return;
  if (el.dataset.act !== 'menu') closeMenus();
  handlers[el.dataset.act]?.(el);
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeDrawer();
});

// --- Search and filters ---

const searchEl = document.getElementById('search');
const searchClearEl = document.getElementById('search-clear');

function syncFilterUrl() {
  const query = writeFilterParams(state.search.trim(), state.status);
  history.replaceState(null, '', `${location.pathname}${query}${location.hash}`);
}

function applyFilters() {
  searchClearEl.hidden = !searchEl.value;
  syncFilterUrl();
  renderPage();
}

function setSearch(value) {
  searchEl.value = value;
  state.search = value;
  applyFilters();
}

function clearFilters() {
  state.status = 'all';
  setSearch('');
}

searchEl.addEventListener('input', () => {
  state.search = searchEl.value;
  applyFilters();
});

searchEl.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && searchEl.value) {
    event.preventDefault();
    setSearch('');
  }
});

searchClearEl.innerHTML = icon('close');
searchClearEl.addEventListener('click', () => {
  setSearch('');
  searchEl.focus();
});

document.addEventListener('keydown', (event) => {
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
  const target = event.target;
  if (target.closest?.('input, textarea, select, [contenteditable], dialog')) return;
  event.preventDefault();
  searchEl.focus();
  searchEl.select();
});

const initial = readFilterParams(location.search);
state.search = initial.q;
state.status = initial.status;
searchEl.value = initial.q;
searchClearEl.hidden = !initial.q;

document.getElementById('theme-toggle').addEventListener('click', () => {
  const dark = document.documentElement.classList.toggle('dark');
  localStorage.setItem('theme', dark ? 'dark' : 'light');
  renderChrome();
});

function applyRoute() {
  const page = location.hash.replace('#', '');
  state.page = PAGES[page] ? page : 'projects';
  if (state.page === 'resources') refreshResources().then(renderAll);
  renderAll();
}

const DIALOG_OPENERS = {
  'prune-containers': () => prune('containers'),
  'prune-images': () => prune('images'),
  'prune-builder': () => prune('builder'),
  'engine-restart': restartEngine,
};

window.addEventListener('hashchange', applyRoute);
DIALOG_OPENERS[new URLSearchParams(location.search).get('confirm')]?.();
applyRoute();
tick(true);
setInterval(() => {
  if (document.visibilityState !== 'hidden') tick();
}, POLL_MS);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') tick(true);
});
