import { containerCategory } from './filters.js';

// --- Palette ---

export const PALETTE = {
  blue: 250,
  violet: 290,
  pink: 345,
  orange: 45,
  teal: 185,
  indigo: 270,
  cyan: 215,
  brown: 65,
};

const NAMES = Object.keys(PALETTE);

function hashName(name) {
  let hash = 2166136261;
  for (const ch of String(name)) {
    hash ^= ch.codePointAt(0);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash;
}

export function assignColor(group) {
  if (group.standalone) return null;
  const chosen = PALETTE[group.appColor] !== undefined ? group.appColor : NAMES[hashName(group.name) % NAMES.length];
  return { name: chosen, hue: PALETTE[chosen] };
}

// --- Avatar ---

export function initials(name) {
  const parts = String(name).split(/[-_\s]+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : String(name).replace(/[^a-zA-Z0-9]/g, '').slice(0, 2);
  return letters.toUpperCase();
}

// --- State summary ---

export function stateCounts(containers) {
  const counts = { running: 0, stopped: 0, error: 0, total: containers.length };
  containers.forEach((container) => {
    const category = containerCategory(container);
    if (category === 'running') counts.running++;
    else if (category === 'stopped') counts.stopped++;
    else counts.error++;
  });
  return counts;
}

export function statusPill(containers) {
  const counts = stateCounts(containers);
  if (counts.total === 0) return { kind: 'notcreated', label: 'Not created', icon: 'dashed' };
  if (counts.error > 0) return { kind: 'errors', label: `Errors ${counts.error}`, icon: 'alert' };
  if (counts.running === counts.total) return { kind: 'running', label: `Running ${counts.running}/${counts.total}`, icon: 'check-circle' };
  if (counts.running > 0) return { kind: 'partial', label: `Partial ${counts.running}/${counts.total}`, icon: 'half' };
  return { kind: 'stopped', label: 'Stopped', icon: 'pause' };
}

export function barSegments(counts) {
  if (counts.total === 0) return [];
  return [
    { kind: 'running', count: counts.running },
    { kind: 'stopped', count: counts.stopped },
    { kind: 'error', count: counts.error },
  ].filter((segment) => segment.count > 0).map((segment) => ({ ...segment, percent: (segment.count / counts.total) * 100 }));
}

export function stateSummary(counts) {
  return `${counts.running} running, ${counts.stopped} stopped, ${counts.error} with errors`;
}
