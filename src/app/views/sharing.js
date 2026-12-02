import { esc, toast } from '../ui.js';

// Dialog that shows a share link (or explains why there isn't one) with a copy button.
export function shareDialog(url, message = '') {
  const dlg = document.getElementById('dialog');
  dlg.innerHTML = `<form method="dialog" class="dlg"><h2>${url ? 'Share link ready' : 'Sharing needs an account'}</h2>
    ${url ? `<p>Anyone with this link can view the report. No login needed, nothing editable. Turn it off any time from the report.</p>
      <input id="share-url" readonly value="${esc(url)}" aria-label="Share link">
      <div class="row"><button class="btn btn-primary" type="button" id="copy-share">Copy link</button><button class="btn" value="close">Done</button></div>`
    : `<p>${esc(message)}</p><div class="row"><a class="btn btn-primary" href="#account">Create a free account</a><button class="btn" value="close">Close</button></div>`}
  </form>`;
  dlg.showModal();
  dlg.querySelector('#copy-share')?.addEventListener('click', () => {
    const input = dlg.querySelector('#share-url');
    navigator.clipboard?.writeText(input.value).then(() => toast('Link copied'), () => { input.select(); toast('Selected — press Ctrl/⌘+C', 'warn'); });
  });
}
