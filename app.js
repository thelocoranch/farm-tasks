// The phone app's frame: sign-in, notifications and settings around the same Farm Tasks screens.
(() => {
'use strict';
const box = self.box, api = self.farmApi, $ = document.getElementById('fs');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CLAUDE_URL = 'https://claude.ai/artifact/YWbzqNkStU3mVU2sQoE4Gd';
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
let info = null, install = null, note = '', people = null, email = '', started = false;
const reg = 'serviceWorker' in navigator ? navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).catch(() => null) : Promise.resolve(null);
addEventListener('beforeinstallprompt', e => { e.preventDefault(); install = e; if (info) settings(); });
addEventListener('appinstalled', () => { install = null; if (info) settings(); });
if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', e => { if (e.data && 'task' in e.data) show(e.data.task); });

/* ---------- sign-in ---------- */
function signIn(step, err) {
  document.getElementById('fs-app').innerHTML = '';
  $.innerHTML = '<h1>Farm Tasks</h1><form class="box">' + (step === 'code'
    ? '<label for="fs-in">Type the 6-digit code we emailed to ' + esc(email) + '</label><input id="fs-in" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required>'
    : '<label for="fs-in">Your email</label><input id="fs-in" type="email" autocomplete="email" value="' + esc(email) + '" required>') +
    (err ? '<p class="err" role="alert">' + esc(err) + '</p>' : '') + '<button class="go">' + (step === 'code' ? 'Sign in' : 'Email me a code') + '</button>' +
    (step === 'code' ? '<button type="button" data-fs="again">Use another email or get a new code</button>' : '<p class="muted">Only emails on the farm\'s list get a code.</p>') + '</form>';
  $.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const v = document.getElementById('fs-in').value.trim(), b = $.querySelector('.go'); b.disabled = true; b.textContent = 'One moment…';
    try {
      if (step === 'code') { const r = await api('signIn', { email, code: v, device: /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android phone' : 'Computer' }); await box.set('token', r.token); start(); }
      else { email = v; await api('requestCode', { email }); signIn('code'); }
    } catch (x) { signIn(step, x.message); }
  };
  document.getElementById('fs-in').focus();
}

/* ---------- what the screens expect from the page around them ---------- */
const code = e => { if (e.code === 'signed_out') { box.del('token'); signIn('email', 'Please sign in again.'); } return Object.assign(new Error(e.message), { code: e.code === 'not_available' ? 'no_mcp' : e.code === 'rate_limited' ? 'rate_limited' : undefined }); };
const mcp = { callTool: (server, tool, input) => api('call', { server, tool, input }).then(payload => ({ payload }), e => { throw code(e); }) };
async function jpeg(blob) {
  const b = await createImageBitmap(blob), k = Math.min(1, 1568 / Math.max(b.width, b.height)), c = document.createElement('canvas');
  c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .85).split(',')[1];
}
const sample = {
  limits: async () => ({ images: true }),
  json: async (prompt, o = {}) => {
    const r = await api('ai', { prompt, tier: o.modelTier, images: await Promise.all((o.images || []).map(jpeg)) }).catch(e => { throw code(e); });
    const t = r.text, a = t.search(/[{[]/), z = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']')); return JSON.parse(t.slice(a, z + 1));
  }
};
// Voice. Phones end speech recognition at every short pause, so it is started again until the person taps Done.
// A panel shows the words as they come; the screens get the whole text so far each time.
function dictation() {
  const R = self.SpeechRecognition || self.webkitSpeechRecognition; if (!R) return null;
  const QUIET = 60000, android = /Android/.test(navigator.userAgent), on = {}; let run = null;
  const join = (a, b) => (a && b ? a + ' ' : a) + b;
  // Android repeats the whole phrase in each new result ("feed", "feed the", ...), computers send only the new part.
  const phrase = list => { let out = ''; for (const x of list) { const t = x[0].transcript.trim(); const a = out.toLowerCase(), b = t.toLowerCase(); out = android && b.startsWith(a) ? t : android && a.startsWith(b) ? out : join(out, t); } return out; };
  function start() {
    return new Promise((ok, no) => {
      if (run) return ok();
      const me = run = { kept: '', now: '', want: true, fails: 0, heard: Date.now(), rec: null, over: false };
      const text = () => join(me.kept, me.now);
      const ui = voicePanel(() => { me.tapped = true; stop(); }, () => { me.kept = me.now = ''; me.cancel = true; finish(); });
      const finish = msg => {
        if (me.over) return; me.over = true; me.want = false; run = null; clearInterval(me.timer); document.removeEventListener('visibilitychange', hide);
        me.rec.onresult = me.rec.onend = me.rec.onerror = null; try { me.rec.abort(); } catch (e) {}
        if (me.cancel) on.p && on.p({ text: '' }); else if (text()) on.f && on.f({ text: text(), done: !!me.tapped });
        on.s && on.s({ state: 'idle' }); ui.close(msg);
      };
      me.finish = finish;
      const hide = () => { if (document.hidden) finish(); };
      const listen = () => {
        const r = me.rec = new R(), began = Date.now();
        r.lang = navigator.language || 'en-US'; r.interimResults = true; r.continuous = true;
        r.onstart = () => { ui.ready(); on.s && on.s({ state: 'listening' }); ok(); };
        r.onresult = e => { me.now = phrase(e.results); me.heard = Date.now(); me.fails = 0; ui.show(text()); on.p && on.p({ text: text() }); };
        r.onerror = e => {
          if (/not-allowed|service/.test(e.error)) { finish('The microphone is blocked. In your phone\'s Settings, open Apps, Chrome, Permissions, and allow the microphone.'); no(Object.assign(new Error(e.error), { code: 'blocked' })); }
          else if (e.error === 'network') { finish('Voice needs a signal. What you said so far is saved in the box.'); ok(); }
          else if (e.error === 'audio-capture') { finish('The microphone is busy or missing.'); ok(); }
        };
        r.onend = () => {
          me.kept = text(); me.now = '';
          if (!me.want) return finish();
          if (Date.now() - began < 400 && ++me.fails > 5) return finish('The microphone keeps stopping. What you said so far is saved in the box.');
          setTimeout(() => { if (me.want) listen(); }, me.fails ? 300 : 0);
        };
        try { r.start(); } catch (e) { finish('Voice couldn\'t start. Try again.'); ok(); }
      };
      me.timer = setInterval(() => { if (Date.now() - me.heard > QUIET) stop(); }, 1000);
      document.addEventListener('visibilitychange', hide); listen();
    });
  }
  async function stop() { const me = run; if (!me || !me.want) return; me.want = false; try { me.rec.stop(); } catch (e) {} setTimeout(() => me.finish(), 1200); }
  return { onPartial: f => { on.p = f; }, onFinal: f => { on.f = f; }, onState: f => { on.s = f; }, start, stop };
}
function voicePanel(done, cancel) {
  document.getElementById('fs-voice')?.remove();
  const d = document.createElement('div'); d.id = 'fs-voice'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Voice');
  d.innerHTML = '<div class="v-in"><p class="v-top"><i></i><span role="status">Starting…</span></p><p class="v-text"></p><div class="v-row"><button type="button" class="v-no">Cancel</button><button type="button" class="v-ok">Done</button></div></div>';
  document.body.appendChild(d);
  const top = d.querySelector('.v-top span'), box = d.querySelector('.v-text'), no = d.querySelector('.v-no'), ok = d.querySelector('.v-ok');
  no.onclick = cancel; ok.onclick = () => { ok.disabled = true; top.textContent = 'Finishing…'; done(); }; ok.focus({ preventScroll: true });
  return { ready: () => { if (!ok.disabled) { top.textContent = 'Listening. Take your time, pauses are fine.'; d.classList.add('on'); } },
    show: t => { box.textContent = t; box.scrollTop = box.scrollHeight; },
    close: msg => { if (!msg) return d.remove(); d.classList.remove('on'); top.textContent = msg; no.remove(); ok.disabled = false; ok.textContent = 'OK'; ok.onclick = () => d.remove(); } };
}
const db = { doc: () => ({ set: entry => api('history', { entry }) }),
  collection: () => ({ orderBy: () => ({ limit: () => ({ get: async () => ({ docs: ((info && info.history) || []).map(h => ({ data: () => h })) }) }) }) }) };
self.claude = { use: async n => { await ready; return n === 'mcp' ? mcp : n === 'sample' ? (info && info.ai ? sample : null) : n === 'dictation' ? dictation() : n === 'db' ? db : null; } };

/* ---------- opening the screens ---------- */
let isReady; const ready = new Promise(r => { isReady = r; });
function mount(html) {
  started = true;
  const d = new DOMParser().parseFromString(html.split(CLAUDE_URL).join(location.origin + location.pathname), 'text/html'), root = document.getElementById('fs-app');
  d.querySelectorAll('head style, head link[rel=stylesheet]').forEach(n => document.head.appendChild(document.importNode(n, true)));
  const scripts = [...d.querySelectorAll('script')]; scripts.forEach(s => s.remove());
  root.replaceChildren(...[...d.body.childNodes].map(n => document.importNode(n, true)));
  scripts.forEach(s => { const x = document.createElement('script'); x.textContent = s.textContent; root.appendChild(x); });
}
async function start() {
  if (!await box.get('token')) return signIn('email');
  $.innerHTML = '<p class="muted">Opening…</p>';
  const saved = await box.get('screens'); if (saved) mount(saved.html);        // opens at once, even with no signal
  try {
    info = await api('boot', { version: saved && saved.version });
    if (info.html) { await box.set('screens', { version: info.version, html: info.html }); if (!started) mount(info.html); else note = 'A newer version is ready. Close and reopen the app to get it.'; }
    await resubscribe();
  } catch (e) {
    if (e.code === 'signed_out') { await box.del('token'); return signIn('email', 'Please sign in again.'); }
    if (!started) { $.innerHTML = '<h1>Farm Tasks</h1><div class="box"><p class="err">' + esc(e.message) + '</p><button data-fs="retry" class="go">Try again</button></div>'; return; }
    note = e.message;
  }
  isReady(); settings();
  const q = new URLSearchParams(location.search).get('task'); if (q) { history.replaceState(null, '', './'); show(q); }
}
// A tapped notification opens All tasks, already searched down to that one task.
function show(id) {
  if (!id || !started) return;
  let title = ''; try { title = (JSON.parse(localStorage.getItem('farm.rows')).values.find(r => r[14] === id) || [])[0] || ''; } catch (e) {}
  const b = document.createElement('button'); b.dataset.act = 'all'; b.hidden = true; document.getElementById('fs-app').appendChild(b); b.click(); b.remove();
  const f = document.getElementById('f-allq'); if (f && title) { f.value = title; f.dispatchEvent(new Event('input', { bubbles: true })); }
}

/* ---------- notifications and settings, under the screens ---------- */
const canPush = () => 'PushManager' in self && 'Notification' in self;
async function sub() { const r = await reg; return r && r.pushManager ? r.pushManager.getSubscription() : null; }
const keyBytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function resubscribe() { if (canPush() && Notification.permission === 'granted' && info.subscribed) { const s = await sub() || await (await reg).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(info.vapid) }); await api('subscribe', { sub: s.toJSON() }); } }
function settings() {
  if (!info) { $.innerHTML = note ? '<p class="muted">' + esc(note) + '</p>' : ''; return; }
  const on = info.subscribed && canPush() && Notification.permission === 'granted';
  let h = note ? '<p role="status" style="font-weight:600">' + esc(note) + '</p>' : '';
  if (!standalone) h += '<div class="box"><h2>Put it on your home screen</h2>' + (install ? '<button class="go" data-fs="install">Install the app</button>' : '<p class="muted">' + (/iPhone|iPad/.test(navigator.userAgent) ? 'In Safari, tap Share, then Add to Home Screen. Open it from the new icon to turn on notifications.' : 'In Chrome, tap the ⋮ menu, then Add to home screen, then Install.') + '</p>') + '</div>';
  h += '<div class="box"><h2>Notifications on this phone</h2>' + (on
    ? '<label class="sw"><input type="checkbox" data-pref="due"' + (info.prefs.due ? ' checked' : '') + '>When a task is due (9 AM if it has no time)</label><label class="sw"><input type="checkbox" data-pref="morning"' + (info.prefs.morning ? ' checked' : '') + '>Morning reminder, just before 7 AM</label><button data-fs="test">Send a test</button><button data-fs="off">Turn off</button>'
    : !canPush() ? '<p class="muted">Install the app first, then open it from its icon to turn these on.</p>' : Notification.permission === 'denied' ? '<p class="muted">They\'re blocked. In your phone\'s Settings, open Apps, Farm Tasks (or Chrome), Notifications, and allow them.</p>' : '<button class="go" data-fs="on">Turn on notifications</button>') + '</div>';
  if (info.owner) h += '<details class="box"><summary style="font-weight:600;min-height:32px;cursor:pointer">Who can open this app</summary><p class="muted" style="margin:8px 0">Anyone added here gets the whole app, money page included. Workers get their own smaller app instead.</p><label class="sw"><input type="checkbox" data-workers' + (info.workers ? ' checked' : '') + '>Worker app is open</label>' +
    (people ? people.map(p => '<div class="line"><span>' + esc(p) + '</span><button data-fs="drop" data-who="' + esc(p) + '">Remove</button></div>').join('') + '<form data-add style="display:flex;flex-direction:column;gap:10px;margin-top:8px"><input type="email" placeholder="Their email" aria-label="Email to add" required><button>Add this person</button></form>' : '<button data-fs="people">Show the list</button>') + '</details>';
  if (info.owner && info.aiSetup) h += '<details class="box" data-ai><summary style="font-weight:600;min-height:32px;cursor:pointer">Claude in this app: ' + (info.ai ? 'connected' : 'not connected') + '</summary>' + (info.ai
    ? '<p class="muted" style="margin:8px 0">Claude reads what you say or type and sorts it. It uses your own Claude account, up to 200 messages a day.</p><button data-fs="aiOff">Disconnect</button>'
    : '<p class="muted" style="margin:8px 0">Make a key at <a href="https://platform.claude.com/keys/api-keys" target="_blank" rel="noopener">platform.claude.com</a>, copy it, and paste it here. It is kept on your private server and never shown again.</p><form data-aikey style="display:flex;flex-direction:column;gap:10px"><input type="password" autocomplete="off" placeholder="Starts with sk-ant-" aria-label="Claude key" required><button class="go">Connect Claude</button></form>') + '</details>';
  h += '<p class="muted" style="text-align:center">Signed in as ' + esc(info.email) + ' <button data-fs="out" style="border:0;background:none;color:#1E5FB4">Sign out</button></p>';
  // Setup sits on top until it's done, then moves to the bottom.
  const app = document.getElementById('fs-app'), top = !standalone || (canPush() && Notification.permission === 'default');
  if (top !== ($.nextElementSibling === app)) app[top ? 'before' : 'after']($);
  const open = [...$.querySelectorAll('details')].map(d => [d.matches('[data-ai]'), d.open]); $.innerHTML = h;
  $.querySelectorAll('details').forEach(d => { d.open = open.some(o => o[0] === d.matches('[data-ai]') && o[1]); });
}
const say = t => { note = t; settings(); };
$.addEventListener('click', async e => {
  const b = e.target.closest('[data-fs]'); if (!b) return; const a = b.dataset.fs; b.disabled = true; note = '';
  try {
    if (a === 'again') return signIn('email');
    if (a === 'retry') return start();
    if (a === 'install' && install) { install.prompt(); await install.userChoice; install = null; return settings(); }
    if (a === 'on') {
      if (await Notification.requestPermission() !== 'granted') return say('Notifications stay off until you allow them.');
      const r = await reg, s = await r.pushManager.getSubscription() || await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(info.vapid) });
      await api('subscribe', { sub: s.toJSON() }); info.subscribed = true; await api('test'); return say('Notifications are on. A test is on its way to this phone.');
    }
    if (a === 'test') { await api('test'); return say('Test sent. It should ring in a few seconds.'); }
    if (a === 'off') { const s = await sub(); if (s) await s.unsubscribe(); await api('subscribe', { sub: null }); info.subscribed = false; return say('Notifications are off on this phone.'); }
    if (a === 'aiOff') { if (b.textContent === 'Disconnect') { b.disabled = false; b.textContent = 'Tap again to disconnect'; return; } await api('aiKey', { key: '' }); return location.reload(); }
    if (a === 'people') { people = await api('people'); return settings(); }
    if (a === 'drop') { if (b.textContent === 'Remove') { b.disabled = false; b.textContent = 'Tap again to remove'; return; } people = await api('people', { remove: b.dataset.who }); return settings(); }
    if (a === 'out') { const s = await sub(); if (s) await s.unsubscribe(); await api('signOut').catch(() => {}); await box.del('token'); await box.del('screens'); Object.keys(localStorage).filter(k => /^farm\./.test(k)).forEach(k => localStorage.removeItem(k)); location.reload(); }
  } catch (x) { say(x.message); }
});
$.addEventListener('change', async e => { if ('workers' in e.target.dataset) { try { info.workers = await api('workers', { on: e.target.checked }); } catch (x) { say(x.message); } return; }
  const k = e.target.dataset.pref; if (!k) return; info.prefs[k] = e.target.checked; try { info.prefs = await api('prefs', { prefs: info.prefs }); } catch (x) { info.prefs[k] = !info.prefs[k]; say(x.message); } });
$.addEventListener('submit', async e => { if (!e.target.matches('[data-aikey]')) return; e.preventDefault();
  const i = e.target.querySelector('input'), b = e.target.querySelector('button'); b.disabled = true; b.textContent = 'Checking…';
  try { await api('aiKey', { key: i.value.trim() }); i.value = ''; location.reload(); } catch (x) { say(x.message); } });
$.addEventListener('submit', async e => { if (!e.target.matches('[data-add]')) return; e.preventDefault(); try { people = await api('people', { add: e.target.querySelector('input').value }); note = ''; settings(); } catch (x) { say(x.message); } });
start();
})();
