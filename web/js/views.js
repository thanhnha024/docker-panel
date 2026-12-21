import { esc, icon, dot, formatBytes, parseDfSize, statusText } from './util.js';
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

function renderTiles(overview, resources) {
  const totals = overview.totals;
  const diskSub = resources?.disk?.length ? 'images, containers, volumes, cache' : 'loading…';
  const diskValue = resources?.disk?.length ? formatBytes(diskUsedBytes(resources.disk)) : '—';
  return `<div class="tiles">
    ${tile('Running containers', `${totals.running} / ${totals.total}`, 'across all projects')}
    ${tile('CPU', `${totals.cpu.toFixed(1)}%`, 'sum of running containers')}
    ${tile('Memory', formatBytes(totals.memBytes), 'sum of running containers')}
    ${tile('Disk used', diskValue, diskSub)}
  </div>`;
}

function portChips(ports) {
  return ports
    .map((port) => port.url
      ? `<a class="chip" href="${esc(port.url)}" target="_blank" rel="noopener" title="container port ${port.containerPort}">:${port.hostPort}</a>`
      : `<span class="chip muted" title="${esc(port.proto)} → ${port.containerPort}">:${port.hostPort}/${esc(port.proto)}</span>`)
    .join('');
}

function containerActions(container) {
  const running = container.state === 'running';
  const button = (action, name, title) =>
    `<button class="icon-btn" data-act="container" data-id="${esc(container.id)}" data-name="${esc(container.name)}" data-action="${action}" title="${title}">${icon(name)}</button>`;
  return `<div class="row-actions">
    ${running ? '' : button('start', 'play', 'Start')}
    ${running ? button('stop', 'stop', 'Stop') + button('restart', 'restart', 'Restart') : ''}
    <button class="icon-btn" data-act="logs" data-id="${esc(container.id)}" data-name="${esc(container.name)}" title="Logs">${icon('logs')}</button>
  </div>`;
}

function containerRow(container) {
  return `<tr>
    <td class="truncate" title="${esc(container.name)}"><strong>${esc(container.name)}</strong></td>
    <td class="mono muted truncate" title="${esc(container.image)}">${esc(container.image)}</td>
    <td><span class="status">${dot(container.color)}${esc(statusText(container))}</span></td>
    <td>${portChips(container.ports)}</td>
    <td class="right">${containerActions(container)}</td>
  </tr>`;
}

function groupActions(group) {
  if (!group.registered) return '<span class="muted small">not in registry</span>';
  const projectButton = (action, label, cls) =>
    `<button class="btn sm ${cls}" data-act="project" data-name="${esc(group.name)}" data-action="${action}">${label}</button>`;
  const extras = group.extra
    .map((label) => `<button data-act="project-extra" data-name="${esc(group.name)}" data-extra="${esc(label)}">${esc(label)}</button>`)
    .join('');
  return `<div class="card-actions">
    ${projectButton('up', 'Up', '')}
    ${projectButton('stop', 'Stop', 'outline')}
    ${projectButton('restart', 'Restart', 'outline')}
    <div class="menu-wrap">
      <button class="btn sm outline icon-only" data-act="menu" title="More actions">${icon('more')}</button>
      <div class="menu" hidden>
        ${extras}
        <button class="danger" data-act="project" data-name="${esc(group.name)}" data-action="down">Down</button>
      </div>
    </div>
  </div>`;
}

function projectCard(group, open) {
  const table = group.containers.length
    ? `<table class="containers"><colgroup><col class="c-name"><col class="c-image"><col class="c-status"><col class="c-ports"><col class="c-actions"></colgroup><thead><tr><th>Name</th><th>Image</th><th>Status</th><th>Ports</th><th></th></tr></thead>
       <tbody>${group.containers.map(containerRow).join('')}</tbody></table>`
    : '<div class="empty">Not created</div>';
  return `<section class="card ${open ? 'open' : ''}">
    <div class="card-header">
      <button class="toggle" data-act="toggle" data-name="${esc(group.name)}">
        <span class="chevron">${icon('chevron')}</span>
        ${dot(group.color)}
        <span class="title">${esc(group.name)}</span>
        <span class="muted small">${esc(group.state)}</span>
        <span class="muted small truncate path" title="${esc(group.dir || '')}">${esc(group.dir || '')}</span>
      </button>
      ${groupActions(group)}
    </div>
    ${open ? `<div class="card-body">${table}</div>` : ''}
  </section>`;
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
  const cards = groups.length ? groups.map((g) => projectCard(g, isGroupOpen(g, overrides, filtering))).join('') : (filtering ? noMatches() : '<div class="empty">No projects</div>');
  return `<div class="page-header"><div><h2>Projects</h2><p class="muted">Compose projects and standalone containers on the native engine.</p></div></div>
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
  return `<div class="page-header"><div><h2>Alerts</h2><p class="muted">Crashes and unhealthy containers (last 50). Desktop notifications are sent as they happen.</p></div></div>
    ${chipRow(ALERT_CHIPS, result.counts, status)}
    ${filtering ? `<div class="result-line muted small">${plural(result.alerts.length, 'alert')}</div>` : ''}
    <section class="card">${body}</section>`;
}
