// --- Skeleton blocks ---

function bar(width, height = 12) {
  return `<span class="sk" style="width:${width};height:${height}px"></span>`;
}

function tileSkeleton() {
  return `<div class="tile sk-tile">${bar('50%', 12)}<div class="sk-gap"></div>${bar('40%', 24)}<div class="sk-gap"></div>${bar('70%', 12)}</div>`;
}

function rowSkeleton(widths) {
  return `<tr>${widths.map((width) => `<td>${bar(width)}</td>`).join('')}</tr>`;
}

function cardSkeleton() {
  const rows = [0, 1, 2].map(() => rowSkeleton(['60%', '70%', '50%', '40%', '30%'])).join('');
  return `<section class="card">
    <div class="card-header">${bar('18px', 18)}${bar('160px', 16)}${bar('90px', 12)}<span class="grow"></span>${bar('150px', 28)}</div>
    <div class="card-body"><table class="containers"><colgroup><col class="c-name"><col class="c-image"><col class="c-status"><col class="c-ports"><col class="c-actions"></colgroup>
      <tbody>${rows}</tbody></table></div>
  </section>`;
}

// --- Page skeletons ---

export function projectsSkeleton() {
  return `<div class="page-header"><div><h2>Projects</h2><p class="muted">Compose projects and standalone containers on the native engine.</p></div></div>
    <div class="tiles" aria-busy="true">${[0, 1, 2, 3].map(tileSkeleton).join('')}</div>
    ${[0, 1, 2].map(cardSkeleton).join('')}`;
}

export function resourcesSkeleton() {
  const statRows = [0, 1, 2, 3, 4].map(() => rowSkeleton(['40%', '55%', '65%'])).join('');
  const diskRows = [0, 1, 2, 3].map(() => rowSkeleton(['30%', '40%', '30%', '30%', '60%'])).join('');
  return `<div class="page-header"><div><h2>Resources</h2><p class="muted">Live CPU and memory per running container, and engine disk usage.</p></div></div>
    <section class="card" aria-busy="true"><div class="card-title-row">Running containers</div>
      <table><thead><tr><th>Container</th><th>CPU</th><th>Memory (used / limit)</th></tr></thead><tbody>${statRows}</tbody></table></section>
    <section class="card"><div class="card-title-row split">Disk usage<span class="sk" style="width:64px;height:28px"></span></div>
      <table><thead><tr><th>Type</th><th>Count</th><th>Size</th><th>Reclaimable</th><th></th></tr></thead><tbody>${diskRows}</tbody></table></section>`;
}

export function alertsSkeleton() {
  const rows = [0, 1, 2, 3, 4].map(() => rowSkeleton(['120px', '60%', '50%', '80%'])).join('');
  return `<div class="page-header"><div><h2>Alerts</h2><p class="muted">Crashes and unhealthy compose service containers (last 50). One-off <code>docker run</code> containers are ignored. Desktop notifications are sent as they happen.</p></div></div>
    <section class="card" aria-busy="true"><table><thead><tr><th>Time</th><th>Container</th><th>Reason</th><th>Message</th></tr></thead><tbody>${rows}</tbody></table></section>`;
}

export function logsSkeleton() {
  const widths = ['92%', '78%', '85%', '60%', '95%', '70%', '88%', '45%', '80%', '66%', '90%', '55%'];
  return widths.map((width) => `<span class="sk sk-line" style="width:${width}"></span>`).join('');
}
