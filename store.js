// Small key/value box shared by the page and the notification worker.
self.box = (() => {
  const open = () => new Promise((ok, no) => { const r = indexedDB.open('farm', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const run = async (mode, fn) => { const d = await open(); try { return await new Promise((ok, no) => { const r = fn(d.transaction('kv', mode).objectStore('kv')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); } finally { d.close(); } };
  return { get: k => run('readonly', s => s.get(k)), set: (k, v) => run('readwrite', s => s.put(v, k)), del: k => run('readwrite', s => s.delete(k)) };
})();
self.farmApi = async (action, data) => {
  if (!self.FARM_API) throw Object.assign(new Error('The app isn\'t connected to its server yet.'), { code: 'no_server' });
  let r;
  // Plain text keeps the browser from sending a pre-check that Apps Script can't answer.
  try { r = await (await fetch(self.FARM_API, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ action, token: await self.box.get('token') }, data)) })).json(); }
  catch (e) { throw Object.assign(new Error('No connection. Check your signal and try again.'), { code: 'offline' }); }
  if (!r.ok) throw Object.assign(new Error(r.message || 'Something went wrong.'), { code: r.code });
  return r.result;
};
