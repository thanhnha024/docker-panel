// --- Phrases and impact text ---

export const ENGINE_PHRASE = 'restart engine';

export const IMPACT = {
  containers: 'Containers are deleted. Their named volumes are kept, but the containers must be recreated with Up. This cannot be undone.',
  images: 'Untagged images are deleted; they may need to be rebuilt or pulled again. This cannot be undone.',
  builder: 'Next builds will be slower because every layer is rebuilt. This cannot be undone.',
  engine: 'Every running container stops and restarts; dev servers and tunnels drop for a moment.',
};

export function downImpact(name) {
  return `All containers and the network of ${name} are removed. Named volumes are kept.`;
}

// --- Matching ---

export function phraseMatches(input, phrase) {
  return phrase !== '' && input === phrase;
}

export function defaultChecked(item) {
  return !item.inRegistry;
}

export function canConfirm({ input, phrase, needsSelection, checkedCount }) {
  if (!phraseMatches(input, phrase)) return false;
  return !needsSelection || checkedCount > 0;
}

export function containersTitle(count) {
  return `Remove ${count} stopped container${count === 1 ? '' : 's'}?`;
}

export function imagesTitle(count) {
  return `Remove ${count} dangling image${count === 1 ? '' : 's'}?`;
}
