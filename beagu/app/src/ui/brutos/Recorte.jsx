import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Visor } from './Visor.jsx';

/* Elegir un trozo de un bruto: se ve el vídeo entero y se marca dónde empieza y dónde acaba, con I y O, arrastrando los bordes o con las flechas.
   Lo que se guarda sale siempre en el vídeo; el resto de ese plano deja de usarse. */
const MIN = .5;
/** 75,34 -> «1:15,3» */
const mmssd = t => { const d = Math.max(0, Math.round(t * 10)); return `${Math.floor(d / 600)}:${String(Math.floor(d / 10) % 60).padStart(2, '0')},${d % 10}`; };
const s1 = t => (Math.round(t * 10) / 10).toFixed(1).replace('.', ',');

/** @param {{ ficha: import('../../services/brutos.js').Ficha, clip: import('../../services/brutos.js').ClipBruto, r: { id?: string, de: number, a: number, acorta: boolean }, mando: any, tiempo: { current: number }, guardando: boolean, onCambio: (r: any) => void, onGuardar: () => void, onCancelar: () => void }} props */
function Recorte({ ficha, clip, r, mando, tiempo, guardando, onCambio, onGuardar, onCancelar }) {
  const barra = useRef(/** @type {HTMLDivElement | null} */ (null)), hasta = useRef(/** @type {number | null} */ (null)), [t, setT] = useState(r.de);
  const lista = useMemo(() => [{ clip: clip.nombre, de: 0, a: clip.dur }], [clip]), pct = v => `${Math.min(100, Math.max(0, v / clip.dur * 100))}%`;
  const tira = useMemo(() => Array.from({ length: Math.min(10, clip.minis.length) }, (_, i, n = Math.min(10, clip.minis.length)) => clip.minis[Math.floor((i + .5) * clip.minis.length / n)][0]), [clip]);
  const anda = v => { tiempo.current = v; setT(v); if (hasta.current !== null && v >= hasta.current) { hasta.current = null; mando.current?.parar(); } };
  const ir = v => { hasta.current = null; mando.current?.parar(); mando.current?.ir(v); tiempo.current = v; setT(v); };
  useEffect(() => { ir(r.de); }, [clip.nombre]);
  const poner = (k, v) => { const x = Math.round((k === 'de' ? Math.min(Math.max(0, v), r.a - MIN) : Math.max(Math.min(clip.dur, v), r.de + MIN)) * 100) / 100; onCambio({ ...r, [k]: x }); return x; };
  const coger = k => e => {
    e.preventDefault(); const b = /** @type {HTMLElement} */ (e.currentTarget); b.focus(); b.setPointerCapture(e.pointerId);
    b.onpointermove = m => { const q = barra.current?.getBoundingClientRect(); if (q) ir(poner(k, (m.clientX - q.left) / q.width * clip.dur)); };
    b.onpointerup = b.onpointercancel = () => { b.onpointermove = null; };
  };
  const tecla = k => e => { const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); ir(poner(k, r[k] + d * (e.shiftKey ? 1 : .1))); };
  const Borde = ({ k, nombre }) => <button type="button" role="slider" class={'br-borde ' + k} style={`left:${pct(r[k])}`} aria-label={nombre} aria-valuemin={0} aria-valuemax={clip.dur} aria-valuenow={r[k]} aria-valuetext={mmssd(r[k])} title={`${nombre}: arrástralo o usa las flechas`} onPointerDown={coger(k)} onKeyDown={tecla(k)} />;
  return (
    <div class="br-detalle br-recorte" onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancelar(); } }}>
      <Visor ficha={ficha.id} clave={`recorte|${clip.nombre}`} lista={lista} mando={mando} onTiempo={anda} />
      <div class="br-tira" ref={barra} onPointerDown={e => { if (/** @type {HTMLElement} */ (e.target).closest('.br-borde')) return; const q = e.currentTarget.getBoundingClientRect(); ir((e.clientX - q.left) / q.width * clip.dur); }}>
        <div class="br-tfotos" aria-hidden="true">{tira.map((n, i) => <img key={i} src={`${clip.min}${n}.jpg`} alt="" draggable={false} />)}</div>
        <div class="br-tfuera" style={`left:0;width:${pct(r.de)}`} /><div class="br-tfuera" style={`left:${pct(r.a)};right:0`} />
        <div class="br-tdentro" style={`left:${pct(r.de)};width:${pct(r.a - r.de)}`} />
        <i class="br-tahora" style={`left:${pct(t)}`} />
        {Borde({ k: 'de', nombre: 'Empieza' })}{Borde({ k: 'a', nombre: 'Acaba' })}
      </div>
      <p class="br-info">Vídeo {clip.corto} · de {mmssd(r.de)} a {mmssd(r.a)} · <b>{s1(r.a - r.de)} s</b></p>
      <div class="btnrow">
        <button type="button" class="btn" title="Tecla I" onClick={() => poner('de', tiempo.current)}>Empieza aquí (I)</button>
        <button type="button" class="btn" title="Tecla O" onClick={() => poner('a', tiempo.current)}>Acaba aquí (O)</button>
        <button type="button" class="btn" onClick={() => { ir(r.de); hasta.current = r.a - .03; mando.current?.alternar(); }}>Ver el trozo</button>
      </div>
      <label class="br-acorta"><input type="checkbox" checked={r.acorta} onChange={e => onCambio({ ...r, acorta: e.currentTarget.checked })} /> Se puede acortar</label>
      <p class="hint">Este trozo saldrá siempre en el vídeo{r.acorta ? ', aunque quizá no entero' : ', entero'}. El resto del plano no se usa. Si un borde cae a mitad de una palabra, se mueve unas décimas.</p>
      <div class="btnrow"><button type="button" class="btn primary" disabled={guardando} onClick={onGuardar}>Guardar el trozo</button><button type="button" class="btn" onClick={onCancelar}>Cancelar</button></div>
    </div>
  );
}

export { Recorte, mmssd };
