import { esc, icon, formatBytes, parseDfSize } from './util.js';
import { gridCard, projectCard, stateBar } from './cards.js';
import { stateCounts } from './colors.js';
import { alertsSkeleton, projectsSkeleton, resourcesSkeleton } from './skeleton.js';
import { ALERT_CHIPS, PROJECT_CHIPS, filterAlerts, filterProjects, filterStats, normalizeQuery, normalizeStatus } from './filters.js';

// --- Filters ---

export function isGroupOpen(group, overrides, filtering = false) {
  if (overrides.has(group.name)) return overrides.get(group.name);
  return filtering || group.running > 0;
}

function chipRow(chips, counts, active) {
  return `<div class="segments" role="group" aria-label="Status filter">${chips.map((chip) =>
    `<button class="seg ${chip.id === active ? 'active' : ''}" data-act="status" data-status="${chip.id}" aria-pressed="${chip.id === active}">${esc(chip.label)}<span class="seg-count">${counts[chip.id] ?? 0}</span></button>`).join('')}</div>`;
}

function viewToggle(view) {
  const option = (id, label, iconName) =>
    `<button class="seg ${view === id ? 'active' : ''}" data-act="view" data-view="${id}" aria-pressed="${view === id}">${icon(iconName)}${label}</button>`;
  return `<div class="segments no-margin" role="group" aria-label="View">${option('list', 'List', 'list')}${option('grid', 'Grid', 'grid')}</div>`;
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function noMatches() {
  return `<div class="empty"><div>No matches</div><button class="btn sm outline" data-act="clear-filters">Clear filters</button></div>`;
}

// --- Projects ---

function tile(label, value, sub) {
  return `<div class="tile"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div><div class="tiny sub">${esc(sub)}</div></div>`;
}

function diskUsedBytes(disk) {
  return disk.reduce((sum, row) => sum + parseDfSize(row.size), 0);
}

function runningTile(overview) {
  const totals = overview.totals;
  const counts = stateCounts(overview.groups.flatMap((group) => group.containers));
  return `<div class="tile"><div class="label">Running containers</div><div class="value">${totals.running} / ${totals.total}</div>
    <div class="tiny sub tile-bar">${stateBar(overview.groups.flatMap((group) => group.containers))}<span>${counts.error ? `${counts.error} with errors` : 'across all projects'}</span></div></div>`;
}

function renderTiles(overview, resources) {
  const totals = overview.totals;
  const diskSub = resources?.disk?.length ? 'images, containers, volumes, cache' : 'loading…';
  const diskValue = resources?.disk?.length ? formatBytes(diskUsedBytes(resources.disk)) : '—';
  return `<div class="tiles">
    ${runningTile(overview)}
    ${tile('CPU', `${totals.cpu.toFixed(1)}%`, 'sum of running containers')}
    ${tile('Memory', formatBytes(totals.memBytes), 'sum of running containers')}
    ${tile('Disk used', diskValue, diskSub)}
  </div>`;
}

export function renderProjects(state) {
  const { overview, resources, search, overrides } = state;
  if (!overview || state.skeleton) return projectsSkeleton();
  const status = normalizeStatus('projects', state.status);
  const filtering = Boolean(normalizeQuery(search)) || status !== 'all';
  const result = filterProjects(overview.groups, search, status);
  const groups = result.groups.slice().sort((a, b) => (b.running > 0) - (a.running > 0));
  const banner = overview.statsError ? `<div class="banner">Stats unavailable: ${esc(overview.statsError)}</div>` : '';
  const summary = filtering ? `<div class="result-line muted small">${plural(result.containerCount, 'container')} in ${plural(groups.length, 'project')}</div>` : '';
  const fullByName = new Map(overview.groups.map((g) => [g.name, g]));
  const grid = state.view === 'grid';
  const renderCard = (g) => (grid ? gridCard(g, fullByName.get(g.name)) : projectCard(g, fullByName.get(g.name), isGroupOpen(g, overrides, filtering)));
  const list = groups.map(renderCard).join('');
  const cards = groups.length ? (grid ? `<div class="app-grid">${list}</div>` : list) : (filtering ? noMatches() : '<div class="empty">No projects</div>');
  return `<div class="page-header"><div><h2>Projects</h2><p class="muted">Compose projects and standalone containers on the native engine.</p></div>${viewToggle(state.view)}</div>
    ${banner}${renderTiles(overview, resources)}${chipRow(PROJECT_CHIPS, result.counts, status)}${summary}${cards}`;
}

// --- Resources ---

function bar(percent) {
  const width = Math.max(0, Math.min(100, percent));
  return `<span class="bar"><i style="width:${width}%"></i></span>`;
}

function diskRow(row, pruneKind, pruneLabel) {
  const prune = pruneKind
    ? `<button class="btn sm outline-destructive" data-act="prune" data-kind="${pruneKind}" data-label="${esc(pruneLabel)}">${esc(pruneLabel)}</button>`
    : '';
  return `<tr>
    <td><strong>${esc(row.type)}</strong></td>
    <td>${esc(row.total)} <span class="muted small">(${esc(row.active)} active)</span></td>
    <td>${esc(row.size)}</td>
    <td>${esc(row.reclaimable)}</td>
    <td class="right">${prune}</td>
  </tr>`;
}

const PRUNE_BY_TYPE = {
  Images: ['images', 'Remove dangling images…'],
  Containers: ['containers', 'Remove stopped containers…'],
  'Build Cache': ['builder', 'Clear build cache…'],
};

export function renderResources(state) {
  const { resources, search } = state;
  if (!resources || state.skeleton) return resourcesSkeleton();
  const stats = filterStats(resources.stats, search).slice().sort((a, b) => b.cpuPercent - a.cpuPercent);
  const rows = stats.map((s) => `<tr>
    <td><strong>${esc(s.name)}</strong></td>
    <td>${s.cpuPercent.toFixed(2)}%${bar(s.cpuPercent)}</td>
    <td>${esc(s.memUsage)}${bar(s.memPercent)}</td>
  </tr>`).join('');
  const statsBody = rows
    ? `<table><thead><tr><th>Container</th><th>CPU</th><th>Memory (used / limit)</th></tr></thead><tbody>${rows}</tbody></table>`
    : (normalizeQuery(search) ? noMatches() : '<div class="empty">No running containers</div>');
  const diskRows = resources.disk.map((row) => {
    const [kind, label] = PRUNE_BY_TYPE[row.type] || [];
    return diskRow(row, kind, label);
  }).join('');
  const errors = [resources.statsError && `Stats: ${resources.statsError}`, resources.diskError && `Disk: ${resources.diskError}`]
    .filter(Boolean).map((m) => `<div class="banner">${esc(m)}</div>`).join('');
  return `<div class="page-header"><div><h2>Resources</h2><p class="muted">Live CPU and memory per running container, and engine disk usage.</p></div></div>
    ${errors}
    <section class="card"><div class="card-title-row">Running containers</div>${statsBody}</section>
    <section class="card"><div class="card-title-row split">Disk usage<button class="btn sm outline" data-act="refresh-disk">Refresh</button></div>
      <table><thead><tr><th>Type</th><th>Count</th><th>Size</th><th>Reclaimable</th><th></th></tr></thead><tbody>${diskRows}</tbody></table>
    </section>`;
}

// --- Alerts ---

export function renderAlerts(state) {
  if (!state.alerts || state.skeleton) return alertsSkeleton();
  const status = normalizeStatus('alerts', state.status);
  const filtering = Boolean(normalizeQuery(state.search)) || status !== 'all';
  const result = filterAlerts(state.alerts, state.search, status);
  const rows = result.alerts.map((alert) => `<tr>
    <td class="muted">${esc(new Date(alert.time).toLocaleString())}</td>
    <td><strong>${esc(alert.container)}</strong></td>
    <td><span class="status"><span class="dot destructive"></span>${esc(alert.reason)}</span></td>
    <td class="muted">${esc(alert.message)}</td>
  </tr>`).join('');
  const body = rows
    ? `<table><thead><tr><th>Time</th><th>Container</th><th>Reason</th><th>Message</th></tr></thead><tbody>${rows}</tbody></table>`
    : (filtering ? noMatches() : '<div class="empty">No alerts</div>');
  return `<div class="page-header"><div><h2>Alerts</h2><p class="muted">Crashes and unhealthy compose service containers (last 50). One-off <code>docker run</code> containers are ignored. Desktop notifications are sent as they happen.</p></div>${state.alerts.length ? '<button class="btn sm outline" data-act="clear-alerts">Clear</button>' : ''}</div>
    ${chipRow(ALERT_CHIPS, result.counts, status)}
    ${filtering ? `<div class="result-line muted small">${plural(result.alerts.length, 'alert')}</div>` : ''}
    <section class="card">${body}</section>`;
}
