import { esc, icon, dot, statusText } from './util.js';
import { assignColor, barSegments, initials, stateCounts, stateSummary, statusPill } from './colors.js';

// --- Ports ---

function portChips(ports) {
  return ports
    .map((port) => port.url
      ? `<a class="chip" href="${esc(port.url)}" target="_blank" rel="noopener" title="container port ${port.containerPort}">:${port.hostPort}</a>`
      : `<span class="chip muted" title="${esc(port.proto)} → ${port.containerPort}">:${port.hostPort}/${esc(port.proto)}</span>`)
    .join('');
}

function publishedPorts(containers) {
  const seen = new Set();
  const ports = [];
  containers.forEach((container) => container.ports.forEach((port) => {
    if (seen.has(port.hostPort)) return;
    seen.add(port.hostPort);
    ports.push(port);
  }));
  return ports;
}

function inlinePorts(containers) {
  const ports = publishedPorts(containers);
  if (!ports.length) return '';
  const extra = ports.length > 3 ? `<span class="chip app-chip more" title="${ports.length - 3} more published ports">+${ports.length - 3}</span>` : '';
  const shown = ports.slice(0, 3).map((port) => port.url
    ? `<a class="chip app-chip" href="${esc(port.url)}" target="_blank" rel="noopener" title="container port ${port.containerPort}">:${port.hostPort}</a>`
    : `<span class="chip app-chip" title="${esc(port.proto)} → ${port.containerPort}">:${port.hostPort}</span>`).join('');
  return `<div class="app-ports">${shown}${extra}</div>`;
}

// --- Container rows ---

function containerActions(container) {
  const running = container.state === 'running';
  const button = (action, name, title) =>
    `<button class="icon-btn" data-act="container" data-id="${esc(container.id)}" data-name="${esc(container.name)}" data-action="${action}" title="${title}" aria-label="${title} ${esc(container.name)}">${icon(name)}</button>`;
  return `<div class="row-actions">
    ${running ? '' : button('start', 'play', 'Start')}
    ${running ? button('stop', 'stop', 'Stop') + button('restart', 'restart', 'Restart') : ''}
    <button class="icon-btn" data-act="logs" data-id="${esc(container.id)}" data-name="${esc(container.name)}" title="Logs" aria-label="Logs ${esc(container.name)}">${icon('logs')}</button>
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

function containerTable(group) {
  if (!group.containers.length) return '<div class="empty">Not created</div>';
  return `<table class="containers"><colgroup><col class="c-name"><col class="c-image"><col class="c-status"><col class="c-ports"><col class="c-actions"></colgroup><thead><tr><th>Name</th><th>Image</th><th>Status</th><th>Ports</th><th></th></tr></thead>
    <tbody>${group.containers.map(containerRow).join('')}</tbody></table>`;
}

// --- Header parts ---

export function stateBar(containers) {
  const counts = stateCounts(containers);
  const summary = stateSummary(counts);
  const segments = barSegments(counts).map((segment) => `<i class="seg-${segment.kind}" style="width:${segment.percent}%"></i>`).join('');
  return `<span class="state-bar" role="img" aria-label="${esc(summary)}" title="${esc(summary)}">${segments}</span>`;
}

function avatar(group) {
  const body = group.standalone ? icon('box') : esc(initials(group.name));
  return `<span class="avatar" aria-hidden="true">${body}</span>`;
}

function pill(containers) {
  const status = statusPill(containers);
  return `<span class="pill ${status.kind}">${icon(status.icon)}${esc(status.label)}</span>`;
}

function colorStyle(group) {
  const color = assignColor(group);
  return color ? `style="--app-h:${color.hue}"` : '';
}

// --- Actions ---

function projectActions(group, full) {
  if (!group.registered) return '<span class="muted small">not in registry</span>';
  const kind = statusPill(full.containers).kind;
  const name = esc(group.name);
  const button = (action, label, iconName, cls) =>
    `<button class="btn ${cls}" data-act="project" data-name="${name}" data-action="${action}">${icon(iconName)}${label}</button>`;
  const buttons = kind === 'running'
    ? button('stop', 'Stop', 'stop', 'outline') + button('restart', 'Restart', 'restart', 'outline')
    : button('up', 'Up', 'play', '') + (full.running > 0 ? button('restart', 'Restart', 'restart', 'outline') : '');
  const extras = group.extra
    .map((label) => `<button data-act="project-extra" data-name="${name}" data-extra="${esc(label)}">${esc(label)}</button>`)
    .join('');
  const stop = kind !== 'running' && full.running > 0 ? `<button data-act="project" data-name="${name}" data-action="stop">Stop</button>` : '';
  return `<div class="card-actions">
    ${buttons}
    <div class="menu-wrap">
      <button class="btn outline icon-only" data-act="menu" title="More actions" aria-label="More actions for ${name}">${icon('more')}</button>
      <div class="menu" hidden>
        ${stop}${extras}
        <button class="danger" data-act="project" data-name="${name}" data-action="down">Down</button>
      </div>
    </div>
  </div>`;
}

// --- List card ---

export function projectCard(group, full, open) {
  const dir = group.dir || '';
  return `<section class="card app-card ${open ? 'open' : ''} ${assignColor(group) ? '' : 'neutral'}" ${colorStyle(group)}>
    <div class="card-header">
      <button class="toggle" data-act="toggle" data-name="${esc(group.name)}" aria-expanded="${open}">
        <span class="chevron">${icon('chevron')}</span>
        ${avatar(group)}
        <span class="title-block">
          <span class="title-line"><span class="title">${esc(group.name)}</span>${pill(full.containers)}</span>
          <span class="muted small truncate path" title="${esc(dir)}">${esc(dir || (group.standalone ? 'Containers outside any compose project' : ''))}</span>
        </span>
      </button>
      ${open ? '' : inlinePorts(full.containers)}
      ${stateBar(full.containers)}
      ${projectActions(group, full)}
    </div>
    ${open ? `<div class="card-body">${containerTable(group)}</div>` : ''}
  </section>`;
}

// --- Grid card ---

export function gridCard(group, full) {
  const dir = group.dir || '';
  return `<section class="card app-card grid-card ${assignColor(group) ? '' : 'neutral'}" ${colorStyle(group)}>
    <div class="grid-top">
      ${avatar(group)}
      <span class="title-block">
        <span class="title truncate" title="${esc(group.name)}">${esc(group.name)}</span>
        <span class="muted small truncate path" title="${esc(dir)}">${esc(dir || (group.standalone ? 'No compose project' : ''))}</span>
      </span>
    </div>
    <div class="grid-meta">${pill(full.containers)}${stateBar(full.containers)}</div>
    ${inlinePorts(full.containers) || '<div class="app-ports"></div>'}
    <div class="grid-actions">
      ${projectActions(group, full)}
      <button class="btn outline" data-act="details" data-name="${esc(group.name)}">${icon('list')}Details</button>
    </div>
  </section>`;
}
