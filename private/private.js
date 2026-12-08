'use strict';
const form = document.querySelector('#unlock'), status = document.querySelector('#status');
const library = document.querySelector('#library'), list = document.querySelector('#files');
const note = document.querySelector('#note'), frame = document.querySelector('#html-note');
let urls = [], noteUrl = null;
const bytes = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
const escapeHtml = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
// Deliberately small Markdown subset; raw HTML and links are displayed as text.
function markdown(text) {
  let code = false, inList = false, out = [];
  for (const line of text.split(/\r?\n/)) {
    if (/^```/.test(line)) { if (inList) { out.push('</ul>'); inList = false; } out.push(code ? '</code></pre>' : '<pre><code>'); code = !code; continue; }
    if (code) { out.push(escapeHtml(line) + '\n'); continue; }
    const item = /^\s*[-*] (.*)$/.exec(line), heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (!item && inList) { out.push('</ul>'); inList = false; }
    const inline = s => escapeHtml(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*]+)\*/g, '<em>$1</em>');
    if (item) { if (!inList) { out.push('<ul>'); inList = true; } out.push('<li>' + inline(item[1]) + '</li>'); }
    else if (heading) out.push('<h' + heading[1].length + '>' + inline(heading[2]) + '</h' + heading[1].length + '>');
    else if (line.trim()) out.push('<p>' + inline(line) + '</p>');
  }
  if (inList) out.push('</ul>'); if (code) out.push('</code></pre>'); return out.join('\n');
}
function lock() {
  urls.forEach(URL.revokeObjectURL); urls = []; list.replaceChildren(); note.replaceChildren(); frame.removeAttribute('src'); frame.hidden = true;
  if (noteUrl) URL.revokeObjectURL(noteUrl); noteUrl = null; frame.removeAttribute('src');
  document.querySelector('#title').textContent = ''; library.hidden = true; form.hidden = false; form.reset(); status.textContent = '';
}
document.querySelector('#lock').addEventListener('click', lock);
form.addEventListener('submit', async event => {
  event.preventDefault(); status.textContent = 'Unlocking…';
  const password = document.querySelector('#password').value; document.querySelector('#password').value = '';
  try {
    const response = await fetch('content.json', { cache: 'no-store' }); if (!response.ok) throw new Error('Missing encrypted content');
    const data = await response.json(); if (data.version !== 1 || data.iterations !== 600000) throw new Error('Unsupported encrypted content');
    const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: bytes(data.salt), iterations: data.iterations, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(data.iv) }, key, bytes(data.ciphertext));
    const bundle = JSON.parse(new TextDecoder().decode(plaintext));
    let firstNote = null;
    for (const file of bundle.files) {
      const li = document.createElement('li'), link = document.createElement('a'); link.textContent = file.name;
      const content = bytes(file.data);
      if (/\.(md|html?)$/i.test(file.name)) {
        link.href = '#note'; if (!firstNote) firstNote = link; link.addEventListener('click', e => {
          e.preventDefault(); document.querySelector('#title').textContent = file.name; note.replaceChildren(); frame.hidden = true;
          if (noteUrl) URL.revokeObjectURL(noteUrl); noteUrl = null; frame.removeAttribute('src');
          const text = new TextDecoder().decode(content);
          if (/\.md$/i.test(file.name)) note.innerHTML = markdown(text);
          else {
            const html = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">' + text;
            noteUrl = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
            frame.src = noteUrl;
            frame.hidden = false;
          }
        });
      } else {
        const url = URL.createObjectURL(new Blob([content], { type: 'application/octet-stream' })); urls.push(url); link.href = url; link.download = file.name.split('/').pop();
      }
      li.append(link); list.append(li);
    }
    form.hidden = true; library.hidden = false; status.textContent = '';
    if (firstNote) firstNote.click();
  } catch (error) { status.textContent = 'Could not unlock the library. Check the password and that encrypted content has been published.'; }
});
