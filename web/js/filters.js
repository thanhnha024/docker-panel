// --- Chip definitions ---

export const PROJECT_CHIPS = [
  { id: 'all', label: 'All' },
  { id: 'running', label: 'Running' },
  { id: 'stopped', label: 'Stopped' },
  { id: 'unhealthy', label: 'Unhealthy' },
  { id: 'errors', label: 'Errors' },
  { id: 'notcreated', label: 'Not created' },
];

export const ALERT_CHIPS = [
  { id: 'all', label: 'All' },
  { id: 'died', label: 'Died' },
  { id: 'unhealthy', label: 'Unhealthy' },
];

export function normalizeStatus(page, status) {
  const chips = page === 'alerts' ? ALERT_CHIPS : page === 'projects' ? PROJECT_CHIPS : [];
  return chips.some((chip) => chip.id === status) ? status : 'all';
}

// --- Container classification ---

function exitCodeOf(container) {
  if (Number.isInteger(container.exitCode) && container.exitCode >= 0) return container.exitCode;
  const parsed = /Exited \((\d+)\)/.exec(container.status || '');
  return parsed ? Number(parsed[1]) : 0;
}

export function containerCategory(container) {
  if (container.state === 'running') return container.health === 'unhealthy' ? 'unhealthy' : 'running';
  if ((container.state === 'exited' || container.state === 'dead') && exitCodeOf(container) !== 0) return 'errors';
  return 'stopped';
}

// --- Search ---

export function normalizeQuery(query) {
  return String(query || '').trim().toLowerCase();
}

function has(text, needle) {
  return String(text || '').toLowerCase().includes(needle);
}

function containerMatches(container, needle) {
  if (has(container.name, needle) || has(container.image, needle)) return true;
  return (container.ports || []).some((port) =>
    has(port.hostPort, needle) || has(port.containerPort, needle) || has(`:${port.hostPort}`, needle));
}

function groupNameMatches(group, needle) {
  return has(group.name, needle) || has(group.dir, needle);
}

export function searchGroups(groups, query) {
  const needle = normalizeQuery(query);
  if (!needle) return groups;
  return groups
    .map((group) => {
      if (groupNameMatches(group, needle)) return group;
      const containers = group.containers.filter((container) => containerMatches(container, needle));
      return containers.length ? { ...group, containers } : null;
    })
    .filter(Boolean);
}

// --- Status filter ---

function groupHasStatus(group, status) {
  if (status === 'all') return true;
  if (status === 'notcreated') return group.containers.length === 0;
  return group.containers.some((container) => containerCategory(container) === status);
}

export function statusGroups(groups, status) {
  if (status === 'all') return groups;
  return groups
    .filter((group) => groupHasStatus(group, status))
    .map((group) => (status === 'notcreated'
      ? group
      : { ...group, containers: group.containers.filter((container) => containerCategory(container) === status) }));
}

export function projectCounts(searchedGroups) {
  const counts = {};
  PROJECT_CHIPS.forEach((chip) => { counts[chip.id] = searchedGroups.filter((group) => groupHasStatus(group, chip.id)).length; });
  return counts;
}

export function filterProjects(groups, query, status) {
  const searched = searchGroups(groups, query);
  const visible = statusGroups(searched, status);
  return {
    groups: visible,
    counts: projectCounts(searched),
    containerCount: visible.reduce((sum, group) => sum + group.containers.length, 0),
  };
}

// --- Resources and alerts ---

export function filterStats(stats, query) {
  const needle = normalizeQuery(query);
  return needle ? stats.filter((stat) => has(stat.name, needle)) : stats;
}

export function filterAlerts(alerts, query, status) {
  const needle = normalizeQuery(query);
  const searched = needle ? alerts.filter((alert) => has(alert.container, needle) || has(alert.reason, needle)) : alerts;
  const counts = { all: searched.length };
  ALERT_CHIPS.slice(1).forEach((chip) => { counts[chip.id] = searched.filter((alert) => alert.reason === chip.id).length; });
  const visible = status === 'all' ? searched : searched.filter((alert) => alert.reason === status);
  return { alerts: visible, counts };
}

// --- URL state ---

export function readFilterParams(search) {
  const params = new URLSearchParams(search);
  return { q: params.get('q') || '', status: params.get('status') || 'all' };
}

export function writeFilterParams(q, status) {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (status && status !== 'all') params.set('status', status);
  const text = params.toString();
  return text ? `?${text}` : '';
}
