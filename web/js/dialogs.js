import { esc, icon } from './util.js';
import { canConfirm, defaultChecked } from './danger.js';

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

// --- Danger dialog ---

function itemRow(item, index) {
  const tag = item.tag ? `<span class="tag">${esc(item.tag)}</span>` : '';
  return `<label class="danger-item"><input type="checkbox" data-index="${index}" ${defaultChecked(item) ? 'checked' : ''}>
    <strong class="truncate" title="${esc(item.name)}">${esc(item.name)}</strong>
    <span class="muted small danger-project"><span class="truncate">${esc(item.project || '')}</span>${tag}</span>
    <span class="muted small truncate">${esc(item.status || '')}</span></label>`;
}

export function dangerDialog({ title, impact, summary = '', items = null, phrase, confirmLabel, submit }) {
  const dialog = document.getElementById('confirm');
  dialog.className = 'confirm danger';
  const list = items ? `<div class="danger-list">${items.map(itemRow).join('')}</div>` : '';
  dialog.innerHTML = `
    <div class="danger-head"><span class="danger-icon">${icon('warning')}</span><h3>${esc(title)}</h3></div>
    <p class="danger-impact">${esc(impact)}</p>
    ${summary ? `<p class="muted danger-summary">${esc(summary)}</p>` : ''}
    ${list}
    <label class="danger-confirm"><span>To confirm, type <code>${esc(phrase)}</code> below</span>
      <input type="text" class="input" id="danger-input" autocomplete="off" spellcheck="false"></label>
    <p class="danger-error" id="danger-error" hidden></p>
    <div class="buttons">
      <button class="btn outline" value="cancel" autofocus>Cancel</button>
      <button class="btn destructive" value="ok" id="danger-ok" disabled>${esc(confirmLabel)}</button>
    </div>`;
  const input = dialog.querySelector('#danger-input');
  const okButton = dialog.querySelector('#danger-ok');
  const errorEl = dialog.querySelector('#danger-error');
  const selected = () => (items ? [...dialog.querySelectorAll('.danger-item input:checked')].map((el) => items[Number(el.dataset.index)]) : []);
  const refresh = () => {
    okButton.disabled = !canConfirm({ input: input.value, phrase, needsSelection: Boolean(items), checkedCount: selected().length });
  };
  dialog.oninput = refresh;
  dialog.onchange = refresh;
  refresh();
  return new Promise((resolve) => {
    const finish = (value) => {
      dialog.className = 'confirm';
      resolve(value);
    };
    dialog.onclick = async (event) => {
      const value = event.target.closest('button')?.value;
      if (!value) return;
      if (value === 'cancel') {
        dialog.close();
        finish(false);
        return;
      }
      okButton.disabled = true;
      errorEl.hidden = true;
      try {
        await submit(input.value, selected());
        dialog.close();
        finish(true);
      } catch (err) {
        console.error(`${title} failed:`, err);
        errorEl.textContent = err.message;
        errorEl.hidden = false;
        refresh();
      }
    };
    dialog.oncancel = () => finish(false);
    dialog.showModal();
  });
}
