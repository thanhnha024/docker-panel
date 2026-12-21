import { apiGet, apiPost } from './api.js';
import { esc, icon, clockTime } from './util.js';
import { confirmDialog, reportError, toast } from './dialogs.js';
import { closeDrawer, openJob, openLogs } from './drawers.js';
import { normalizeQuery, normalizeStatus, readFilterParams, writeFilterParams } from './filters.js';
import { renderAlerts, renderProjects, renderResources } from './views.js';

const POLL_MS = 5000;
const DISK_REFRESH_MS = 30000;
const PAGES = { projects: 'Projects', resources: 'Resources', alerts: 'Alerts' };

const state = {
  page: 'projects',
  overview: null,
  resources: null,
  resourcesAt: 0,
  alerts: [],
  engine: null,
  search: '',
  status: 'all',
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
  count.hidden = state.alerts.length === 0;
  count.textContent = state.alerts.length;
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

async function refreshOverview() {
  try {
    state.overview = await apiGet('/api/overview');
    state.lastError = '';
  } catch (err) {
    if (state.lastError !== err.message) reportError('Refresh', err);
    state.lastError = err.message;
  }
}

async function refreshResources(force = false) {
  const stale = Date.now() - state.resourcesAt > DISK_REFRESH_MS;
  if (!force && state.page !== 'resources' && !stale && state.resources) return;
  try {
    state.resources = await apiGet('/api/resources');
    state.resourcesAt = Date.now();
  } catch (err) {
    reportError('Resources', err);
  }
}

async function refreshSide() {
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

async function tick() {
  await Promise.all([refreshOverview(), refreshSide(), refreshResources()]);
  renderAll();
}

// --- Actions ---

async function runJobRequest(request) {
  try {
    const job = await request();
    openJob(job, tick);
  } catch (err) {
    reportError('Action', err);
  }
}

async function projectAction(name, action, extra) {
  if (action === 'down') {
    const ok = await confirmDialog({ title: `Down ${name}?`, text: 'This stops and removes the containers and networks of this project. Volumes are kept.', confirmLabel: 'Down' });
    if (!ok) return;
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
  tick();
}

async function prune(kind, label) {
  const ok = await confirmDialog({ title: `${label}?`, text: 'This permanently deletes unused Docker data of this kind.', confirmLabel: 'Prune' });
  if (!ok) return;
  try {
    const result = await apiPost(`/api/prune/${kind}`);
    const last = (result.output || '').trim().split('\n').pop();
    toast(last || 'Prune done');
  } catch (err) {
    reportError(label, err);
  }
  await refreshResources(true);
  renderAll();
}

async function restartEngine() {
  const ok = await confirmDialog({ title: 'Restart Docker engine?', text: 'All running containers will be interrupted. A system password dialog will appear.', confirmLabel: 'Restart engine' });
  if (!ok) return;
  runJobRequest(() => apiPost('/api/engine/restart'));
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
  prune: (el) => prune(el.dataset.kind, el.dataset.label),
  'engine-restart': restartEngine,
  status(el) {
    state.status = normalizeStatus(state.page, el.dataset.status);
    syncFilterUrl();
    renderPage();
  },
  'clear-filters': clearFilters,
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
  if (state.page === 'resources') refreshResources(true).then(renderAll);
  renderAll();
}

window.addEventListener('hashchange', applyRoute);
applyRoute();
tick();
setInterval(tick, POLL_MS);
