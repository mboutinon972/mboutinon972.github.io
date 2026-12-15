/* Démo portfolio : simule l'ESP32 dans le navigateur.
   Lit data.json une fois, garde l'état dans sessionStorage,
   fait varier légèrement les capteurs et accepte les écritures (PUT) de l'IHM. */
(function () {
  const KEY = 'rheanova-demo-state';
  const realFetch = window.fetch.bind(window);
  const isData = u => String(u).split('?')[0].endsWith('data.json');
  const load = () => { try { return JSON.parse(sessionStorage.getItem(KEY)); } catch { return null; } };
  const save = s => { try { sessionStorage.setItem(KEY, JSON.stringify(s)); } catch {} };
  const r1 = (v, a, lo, hi, dec) => +Math.min(hi, Math.max(lo, v + (Math.random() - .5) * a)).toFixed(dec);
  function tick(s) {
    const st = s.status, now = new Date().toISOString();
    st.temperature = r1(st.temperature, .2, 23.8, 25.4, 1);
    st.ph = r1(st.ph, .04, 7.0, 7.5, 2);
    st.co2 = r1(st.co2, 1, 20, 32, 0);
    st.o2 = r1(st.o2, .1, 6.8, 8.0, 1);
    st.updatedAt = now;
    const e = s.energy;
    e.instantPower = r1(e.instantPower, 8, 110, 200, 0);
    e.updatedAt = now;
    // l'« ESP32 » acquitte les commandes de l'IHM
    const c = s.commands || {};
    Object.keys(s.modules || {}).forEach(id => {
      if (c[id] && c[id].updatedAt && !c[id].acquittedAt) {
        s.modules[id].on = c[id].on; c[id].acquittedAt = now; s.modules[id].updatedAt = now;
      }
    });
    s.meta.lastUpdatedByESP = now;
    return s;
  }
  window.fetch = async function (url, opt = {}) {
    if (!isData(url)) return realFetch(url, opt);
    let s = load();
    if (!s) { s = await (await realFetch('data.json')).json(); }
    if ((opt.method || 'GET').toUpperCase() === 'PUT') {
      s = JSON.parse(opt.body); save(s);
      return new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    s = tick(s); save(s);
    return new Response(JSON.stringify(s), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  document.addEventListener('DOMContentLoaded', () => {
    if (location.hash === '#shot') return;
    let en = false; try { en = localStorage.getItem('lang') === 'en'; } catch {}
    const b = document.createElement('div');
    b.setAttribute('role', 'note');
    b.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:9999;background:#0E1B3D;color:#fff;font:600 13px/1.3 system-ui,sans-serif;padding:8px 12px;display:flex;gap:12px;align-items:center;box-shadow:0 2px 8px rgba(0,0,0,.25)';
    b.innerHTML = (en ? 'Portfolio demo · simulated data, nothing is controlled' : 'Démo portfolio · données simulées, rien n\'est piloté') +
      ' <a href="../../rheanova.html#demos" style="color:#FF8A4C">' + (en ? '← Back to the case study' : '← Retour à l\'étude de cas') + '</a>' +
      ' <button type="button" style="all:unset;cursor:pointer;color:#AAB6DD" title="Reset">' + (en ? 'Reset' : 'Réinitialiser') + '</button>';
    b.querySelector('button').onclick = () => { sessionStorage.removeItem(KEY); location.reload(); };
    document.body.appendChild(b);
  });
})();
