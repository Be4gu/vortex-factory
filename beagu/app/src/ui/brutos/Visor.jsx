import { useEffect, useRef, useState } from 'preact/hooks';
import { urlClip } from '../../services/brutos.js';
import { Icon } from '../components/Icon.jsx';

/* Visor de la pestaña Brutos: reproduce los trozos de una lista, uno detrás de otro, directamente de los brutos.
   Dos <video> se turnan (mientras uno se ve, el otro ya está cargado en el trozo siguiente) y un tercero, sin sonido, pone los recursos encima. */
/** @typedef {{ clip: string, de: number, a: number, encima?: { clip: string, de: number, dur: number, en: number }[], rotulo?: string }} Trozo */

/** los tramos de un guion como lista de trozos seguidos (cada recurso, colocado en el trozo en que empieza y en los que siga)
 * @returns {Trozo[]} */
function trozosDe(tramos) {
  return tramos.flatMap(t => {
    let u = 0;
    return t.trozos.map(([de, a]) => {
      const d = a - de, ini = u; u += d;
      const encima = (t.encima || []).filter(e => e.en < ini + d && e.en + e.dur > ini).map(e => { const corte = Math.max(0, ini - e.en); return { clip: e.clip, de: e.de + corte, dur: e.dur - corte, en: Math.max(0, e.en - ini) }; });
      return { clip: t.clip, de, a, ...(encima.length ? { encima } : {}), ...(t.rotulo ? { rotulo: t.rotulo } : {}) };
    });
  });
}
const mmss = t => { const n = Math.max(0, Math.round(t)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };

/** @param {{ ficha: string, lista: Trozo[], clave: string, auto?: boolean, mando?: any, onTiempo?: (t: number) => void }} props  `clave`: cambia cuando se quiere ver otra cosa */
function Visor({ ficha, lista, clave, auto = false, mando = null, onTiempo = null }) {
  const caja = useRef(/** @type {HTMLDivElement | null} */ (null)), S = useRef({ i: 0, turno: 0, sonando: false, raf: 0 }).current;
  const [sonando, setSonando] = useState(false), [pos, setPos] = useState(0), [rotulo, setRotulo] = useState(''), [error, setError] = useState('');
  const total = lista.reduce((s, x) => s + x.a - x.de, 0), antes = i => lista.slice(0, i).reduce((s, x) => s + x.a - x.de, 0);
  const vs = () => /** @type {HTMLVideoElement[]} */ ([...(caja.current?.querySelectorAll('video') || [])]);
  const preparar = (v, clip, t) => { const u = urlClip(ficha, clip); if (v.dataset.u !== u) { v.dataset.u = u; v.src = u; } if (Math.abs(v.currentTime - t) > .04) v.currentTime = t; };
  const mostrar = () => vs().forEach((v, k) => { if (k < 2) v.style.visibility = k === S.turno ? 'visible' : 'hidden'; });
  const poner = (i, t = null) => { // el trozo i en el vídeo de turno y el siguiente, preparado en el otro
    const v = vs(); if (!v.length || !lista[i]) return; S.i = i;
    preparar(v[S.turno], lista[i].clip, t === null ? lista[i].de : t); mostrar();
    if (lista[i + 1]) { v[1 - S.turno].pause(); preparar(v[1 - S.turno], lista[i + 1].clip, lista[i + 1].de); }
    const e = lista[i].encima && lista[i].encima[0]; if (e) preparar(v[2], e.clip, e.de);
    setRotulo(lista[i].rotulo || '');
  };
  const parar = () => { S.sonando = false; setSonando(false); cancelAnimationFrame(S.raf); vs().forEach(v => v.pause()); };
  const tocar = () => {
    if (!lista.length) return; if (S.i >= lista.length - 1 && vs()[S.turno] && vs()[S.turno].currentTime >= lista[S.i].a - .05) { S.turno = 0; poner(0); }
    S.sonando = true; setSonando(true); setError(''); vs()[S.turno].play().catch(e => { if (e.name !== 'AbortError') { parar(); setError('El navegador no puede reproducir este vídeo.'); } });
    cancelAnimationFrame(S.raf); S.raf = requestAnimationFrame(paso);
  };
  const paso = () => {
    if (!S.sonando || !caja.current) return;
    const v = vs(), x = lista[S.i], a = v[S.turno], t = a.currentTime;
    if (x && t >= x.a - .02 && !a.seeking) {
      if (S.i >= lista.length - 1) { parar(); setPos(total); return; }
      a.pause(); S.turno = 1 - S.turno; poner(S.i + 1); vs()[S.turno].play().catch(() => {});
    } else if (x) {
      const rel = t - x.de, e = (x.encima || []).find(q => rel >= q.en && rel < q.en + q.dur), o = v[2];
      if (e) { const debe = e.de + rel - e.en; preparar(o, e.clip, Math.abs(o.currentTime - debe) > .35 || !o.dataset.u ? debe : o.currentTime); if (o.paused) o.play().catch(() => {}); } else if (!o.paused) o.pause();
      o.style.visibility = e ? 'visible' : 'hidden'; setPos(antes(S.i) + Math.max(0, rel)); if (onTiempo) onTiempo(t);
    }
    S.raf = requestAnimationFrame(paso);
  };
  /** ir a un segundo de la lista */
  const ir = p => { let i = 0, u = 0; while (i < lista.length - 1 && p >= u + lista[i].a - lista[i].de) { u += lista[i].a - lista[i].de; i++; } if (!lista[i]) return; const s = S.sonando; poner(i, lista[i].de + p - u); setPos(p); if (onTiempo) onTiempo(lista[i].de + p - u); if (s) vs()[S.turno].play().catch(() => {}); };
  useEffect(() => { parar(); S.turno = 0; setPos(0); setError(''); vs()[2].style.visibility = 'hidden'; poner(0); if (auto) tocar(); return parar; }, [clave, ficha]);
  if (mando) mando.current = { alternar: () => (S.sonando ? parar() : tocar()), parar, ir, irA: t => { const i = lista.findIndex(x => t >= x.de - .01 && t < x.a); if (i >= 0) { ir(antes(i) + t - lista[i].de); if (!S.sonando) tocar(); } } };
  return (
    <div class="br-visor">
      <div class="br-pantalla" ref={caja} onClick={() => mando && mando.current.alternar()}>
        <video preload="auto" playsInline /><video preload="auto" playsInline /><video preload="auto" playsInline muted style="visibility:hidden" />
        {rotulo && <div class="br-rotulo">{rotulo}</div>}
        {error && <div class="br-verror" role="alert">{error}</div>}
      </div>
      <div class="br-mandos">
        <button type="button" class="btn tool" aria-label={sonando ? 'Pausar' : 'Reproducir'} title={(sonando ? 'Pausar' : 'Reproducir') + ' (Espacio)'} disabled={!lista.length} onClick={() => (S.sonando ? parar() : tocar())}><Icon name={sonando ? 'pause' : 'play'} /></button>
        <input type="range" min="0" max={total || 1} step=".05" value={Math.min(pos, total)} style={`--p:${total ? Math.min(1, pos / total) : 0}`} aria-label="Posición" disabled={!lista.length} onInput={e => ir(+e.currentTarget.value)} />
        <span class="br-tiempo">{mmss(pos)} / {mmss(total)}</span>
      </div>
    </div>
  );
}

export { Visor, trozosDe, mmss };
