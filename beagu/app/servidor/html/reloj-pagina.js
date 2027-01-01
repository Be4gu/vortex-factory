/* Reloj controlado de la página que se importa o se compara (se carga ANTES que los scripts del HTML):
   · setTimeout / setInterval (y sus clear) los lleva un planificador virtual: __avanzar(T) ejecuta los avisos que tocan hasta T segundos;
   · todas las animaciones y transiciones CSS (y las de element.animate) se pausan y se colocan en T − (instante en que nacieron);
   · Math.random es una secuencia con semilla; requestAnimationFrame no avanza (se cuentan las llamadas: el movimiento por JS no se puede traducir);
   · cada animación nueva se anota (__animaciones) con sus fotogramas, curvas, retardo y repeticiones, y sus instantes de corte (__cortes). */
(() => {
  let now = 0, seq = 0; const q = [], reg = [], vistas = new WeakSet(), cortes = new Set(), anims = [];
  let s = (window.__SEMILLA | 0) || 20261030;
  Math.random = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const aviso = { raf: 0, interval: 0, fecha: 0, claves: new Set() };
  window.__aviso = aviso;
  window.setTimeout = (fn, ms = 0, ...args) => { const id = ++seq; q.push({ id, t: now * 1000 + Math.max(0, +ms || 0), fn: typeof fn === 'function' ? () => fn(...args) : () => {}, src: String(fn).slice(0, 90) }); return id; };
  window.clearTimeout = id => { const i = q.findIndex(x => x.id === id); if (i >= 0) q.splice(i, 1); };
  window.setInterval = (fn, ms = 0, ...args) => {
    aviso.interval++; const id = ++seq, per = Math.max(4, +ms || 0);
    const tick = () => { fn(...args); const e = q.find(x => x.id === id); if (!e && !cancelados.has(id)) q.push({ id, t: now * 1000 + per, fn: tick, src: String(fn).slice(0, 90) }); };
    q.push({ id, t: now * 1000 + per, fn: tick, src: String(fn).slice(0, 90) }); return id;
  };
  const cancelados = new Set();
  window.clearInterval = id => { cancelados.add(id); window.clearTimeout(id); };
  window.requestAnimationFrame = () => { aviso.raf++; return 0; };
  window.cancelAnimationFrame = () => {};
  const fechaIni = Date.now(); Date.now = () => { aviso.fecha++; return fechaIni + Math.round(now * 1000); };
  const sel = el => {
    if (!el || el.nodeType !== 1) return '';
    if (el.id) return '#' + el.id;
    const parts = []; let e = el;
    while (e && e.nodeType === 1 && parts.length < 4 && e !== document.body) {
      let p = e.tagName.toLowerCase(); const cl = [...(e.classList || [])].slice(0, 2).join('.'); if (cl) p += '.' + cl;
      if (e.id) { parts.unshift('#' + e.id); break; }
      const par = e.parentElement; if (par && par.children.length > 1) p += ':nth-child(' + (Array.prototype.indexOf.call(par.children, e) + 1) + ')';
      parts.unshift(p); e = par;
    }
    return parts.join(' > ');
  };
  const MARCAS = ['offset', 'easing', 'composite', 'computedOffset'];
  const anota = (a, T) => {
    const ef = a.effect; if (!ef || !ef.getComputedTiming) return;
    const tm = ef.getComputedTiming(), tg = ef.target;
    let kf = []; try { kf = ef.getKeyframes(); } catch (e) {}
    const props = [...new Set(kf.flatMap(k => Object.keys(k).filter(p => !MARCAS.includes(p))))];
    const it = tm.iterations, fin = Number.isFinite(it), dur = +tm.duration || 0;
    const d = { sel: sel(tg) + (ef.pseudoElement ? ef.pseudoElement : ''), tipo: a.constructor.name, nombre: a.animationName || a.transitionProperty || '', t0: Math.round(T * 1e4) / 1e4, delay: tm.delay, dur, iter: fin ? it : -1, fill: tm.fill, dir: tm.direction, easing: tm.easing, props,
      kf: kf.map(k => ({ o: k.computedOffset, e: k.easing })), pseudo: !!ef.pseudoElement, enSvg: !!(tg && tg.closest && tg.tagName.toLowerCase() !== 'svg' && tg.closest('svg')) };
    anims.push(d);
    // instantes de corte: cada fotograma clave de cada vuelta, y el principio y el final
    const n = fin ? Math.min(it, 400) : Math.min(Math.ceil(60000 / Math.max(dur, 50)), 400);
    cortes.add(T + tm.delay / 1000); if (fin) cortes.add(T + tm.endTime / 1000);
    for (let i = 0; i < Math.ceil(n); i++) for (const k of kf) {
      const rev = tm.direction === 'reverse' || (tm.direction === 'alternate' && i % 2) || (tm.direction === 'alternate-reverse' && !(i % 2));
      const o = rev ? 1 - k.computedOffset : k.computedOffset; cortes.add(T + (tm.delay + (i + o) * dur) / 1000);
    }
  };
  const sync = T => {
    for (let i = reg.length - 1; i >= 0; i--) {
      const r = reg[i], a = r.a;
      if (a.playState === 'idle') { reg.splice(i, 1); continue; }
      const tl = a.effect.getComputedTiming(), ms = Math.max(0, (T - r.start) * 1000);
      if (a.constructor.name !== 'CSSAnimation' && a.constructor.name !== 'CSSTransition' && Number.isFinite(tl.endTime) && ms >= tl.endTime) { // animación del JS que acaba: como su onfinish
        if (!r.fin) { r.fin = true; a.currentTime = tl.endTime; if (typeof a.onfinish === 'function') { try { a.onfinish({ currentTime: tl.endTime, target: a }); } catch (e) {} } }
        continue;
      }
      if (a.constructor.name === 'CSSAnimation' && tl.fill === 'none' && Number.isFinite(tl.endTime) && ms >= tl.endTime) { a.cancel(); reg.splice(i, 1); continue; } // una animación sin relleno que ya acabó se cancela: así el HTML puede volver a lanzarla quitando y poniendo su clase
      a.pause(); a.currentTime = ms;
    }
    document.body.offsetWidth;
  };
  const registra = (T, solo) => {
    for (const a of document.getAnimations()) if (!vistas.has(a) && (!solo || a.animationName === solo)) {
      vistas.add(a); anota(a, T);
      reg.push({ a, start: T }); a.pause(); a.currentTime = 0;
    }
  };
  window.__avanzar = T => {
    for (;;) {
      q.sort((x, y) => x.t - y.t || x.id - y.id);
      if (!q.length || q[0].t > T * 1000 + 1e-6) break;
      const e = q.shift(); now = e.t / 1000; sync(now);
      try { e.fn(); } catch (err) { (window.__errores || (window.__errores = [])).push(String(err && err.message || err)); }
      (window.__log || (window.__log = [])).push({ t: now, fn: e.src });
      registra(now);
    }
    now = T; sync(T);
  };
  window.__ahora = () => now;
  window.__proximo = () => { q.sort((x, y) => x.t - y.t || x.id - y.id); return q.length ? q[0].t / 1000 : Infinity; };
  window.__pendientes = () => q.length;
  window.__vaciar = () => { q.length = 0; };
  window.__registra = registra;
  window.__cortes = () => [...cortes].sort((a, b) => a - b);
  window.__animaciones = () => anims;
  window.__finAnimaciones = () => Math.max(0, ...reg.map(r => { const t = r.a.effect.getComputedTiming().endTime; return Number.isFinite(t) ? r.start + t / 1000 : 0; }), ...anims.filter(d => d.iter >= 0).map(d => d.t0 + (d.delay + d.dur * d.iter) / 1000));
  window.__selector = sel;
})();
