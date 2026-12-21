import { esc } from './util.js';

export function toast(message, isError = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (isError ? ' error' : '');
  el.textContent = message;
  document.getElementById('toasts').appendChild(el);
  setTimeout(() => el.remove(), isError ? 8000 : 4000);
}

export function reportError(context, err) {
  console.error(`${context} failed:`, err);
  toast(`${context}: ${err.message}`, true);
}

export function confirmDialog({ title, text, confirmLabel, destructive = true }) {
  const dialog = document.getElementById('confirm');
  dialog.innerHTML = `
    <h3>${esc(title)}</h3>
    <p class="muted">${esc(text)}</p>
    <div class="buttons">
      <button class="btn outline" value="cancel">Cancel</button>
      <button class="btn ${destructive ? 'destructive' : ''}" value="ok">${esc(confirmLabel)}</button>
    </div>`;
  return new Promise((resolve) => {
    dialog.onclick = (event) => {
      const value = event.target.closest('button')?.value;
      if (!value) return;
      dialog.close();
      resolve(value === 'ok');
    };
    dialog.oncancel = () => resolve(false);
    dialog.showModal();
  });
}
