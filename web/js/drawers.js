import { apiGet } from './api.js';
import { esc, icon } from './util.js';
import { logsSkeleton } from './skeleton.js';
import { reportError, toast } from './dialogs.js';

const MAX_LOG_LINES = 5000;
const drawer = () => document.getElementById('drawer');

let closeHandler = null;

export function closeDrawer() {
  if (closeHandler) closeHandler();
  closeHandler = null;
  drawer().hidden = true;
  drawer().innerHTML = '';
}

function openShell(html, onClose) {
  closeDrawer();
  drawer().innerHTML = html;
  drawer().hidden = false;
  closeHandler = onClose;
  drawer().querySelector('[data-close]').addEventListener('click', closeDrawer);
}

// --- Logs ---

export async function openLogs(containerId, containerName) {
  openShell(`
    <div class="drawer-head"><div class="title">Logs · ${esc(containerName)}</div>
      <button class="icon-btn" data-close title="Close">${icon('close')}</button></div>
    <div class="drawer-toolbar">
      <input class="input" id="log-filter" type="search" placeholder="Filter lines…" autocomplete="off">
      <label><input type="checkbox" id="log-follow"> Follow</label>
      <span class="muted small grow" id="log-info">Last 200 lines</span>
    </div>
    <pre class="log-surface" id="log-surface" aria-busy="true">${logsSkeleton()}</pre>`, () => stopFollow());

  const surface = document.getElementById('log-surface');
  const filterInput = document.getElementById('log-filter');
  const followBox = document.getElementById('log-follow');
  let lines = [];
  let source = null;

  const render = () => {
    const needle = filterInput.value.toLowerCase();
    const visible = needle ? lines.filter((line) => line.toLowerCase().includes(needle)) : lines;
    const nearBottom = surface.scrollHeight - surface.scrollTop - surface.clientHeight < 40;
    surface.textContent = visible.length ? visible.join('\n') : 'No lines';
    if (nearBottom) surface.scrollTop = surface.scrollHeight;
  };

  function stopFollow() {
    if (source) source.close();
    source = null;
  }

  filterInput.addEventListener('input', render);
  followBox.addEventListener('change', () => {
    stopFollow();
    if (!followBox.checked) return;
    source = new EventSource(`/api/containers/${encodeURIComponent(containerId)}/logs/stream`);
    source.onmessage = (event) => {
      lines.push(JSON.parse(event.data));
      if (lines.length > MAX_LOG_LINES) lines = lines.slice(-MAX_LOG_LINES);
      render();
    };
    source.addEventListener('end', () => {
      stopFollow();
      followBox.checked = false;
      toast('Log stream ended');
    });
    source.onerror = () => {
      stopFollow();
      followBox.checked = false;
      toast('Log stream disconnected', true);
    };
  });

  try {
    const text = await apiGet(`/api/containers/${encodeURIComponent(containerId)}/logs`);
    lines = text.split('\n').filter((line) => line !== '');
    render();
    surface.scrollTop = surface.scrollHeight;
  } catch (err) {
    surface.textContent = err.message;
    reportError('Load logs', err);
  }
}

// --- Job output ---

export function openJob(initial, onFinished) {
  let timer = null;
  openShell(`
    <div class="drawer-head"><div class="title" id="job-title"></div>
      <button class="icon-btn" data-close title="Close">${icon('close')}</button></div>
    <div class="job-meta"><div class="mono" id="job-command"></div><div id="job-status"></div></div>
    <pre class="log-surface" id="job-output"></pre>`, () => clearTimeout(timer));

  const paint = (job) => {
    document.getElementById('job-title').textContent = job.title;
    document.getElementById('job-command').textContent = '$ ' + job.command;
    const dotClass = { running: 'warning', success: 'success', failed: 'destructive' }[job.status];
    const exit = job.status === 'running' ? '' : ` · exit ${job.exitCode}`;
    document.getElementById('job-status').innerHTML = `<span class="status"><span class="dot ${dotClass}"></span>${esc(job.status)}${exit}</span>`;
    const output = document.getElementById('job-output');
    output.textContent = job.output.length ? job.output.join('\n') : (job.status === 'running' ? 'Waiting for output…' : 'No output');
    output.scrollTop = output.scrollHeight;
  };

  const poll = async (id) => {
    try {
      const job = await apiGet(`/api/jobs/${id}`);
      if (!document.getElementById('job-title')) return;
      paint(job);
      if (job.status === 'running') {
        timer = setTimeout(() => poll(id), 1000);
        return;
      }
      toast(`${job.title}: ${job.status}${job.status === 'failed' ? ` (exit ${job.exitCode})` : ''}`, job.status === 'failed');
      onFinished();
    } catch (err) {
      reportError('Job status', err);
    }
  };

  paint(initial);
  poll(initial.id);
}
