// El lienzo: mover, acercar, unir y elegir tarjetas.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { abierta, altos, buscador, cambia, carta, charla, como, corrigeGuion, decide, dejaAsi, esGuion, guionDe, hazGuion, manda, revisaGuion, veLoDe, elegida, flechas, mueveSinGuardar, notaDe, notas, pizarra, ponEncargo, ponVista, quita, suelta, tituloDe, une, vista } from './estado.js';
import { ultimo } from '../comun/base.mjs';
import { abrePizarra, actual, videoDe } from './estado.js';
import { nuevoVideo } from './Videos.jsx';
import { esLargo, hechoCon, llevaSuelto, pideMontaje } from './estado.js';
import { esGrabado } from '../comun/beagu.mjs';
import { Fotos, Pasar } from './Beagu.jsx';
import { Redes } from './Shorts.jsx';
import { montaDesde, montadoDe, ve, ventanaEstudio } from './estado.js';
import { ChapaMontado, Montado } from './Montado.jsx';

export const CLASES = { material: 'Material', receta: 'Receta', encargo: 'Encargo', resultado: 'Resultado', montado: 'Vídeo montado' };
const claseDe = c => (esGrabado(c.nota) ? 'Lo grabado' : CLASES[c.clase]);
const ESTADO = { espera: ['Por aprobar', 'e-espera'], ok: ['Aprobado', 'e-ok'], no: ['Descartado', 'e-no'] };
const fecha = f => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(f || ''); return m ? `${+m[3]}-${+m[2]}-${m[1]}` : ''; };
const ALTO = 200; // mientras no se ha medido

/* ---------- tarjetas ---------- */
function Chapa({ c }) {
  if (c.clase === 'montado') return <ChapaMontado c={c} />;
  if (c.clase === 'encargo') return charla.value?.trabajo?.encargo === c.id ? <span class="estado e-espera">Trabajando…</span> : ultimo(pizarra.value, c.id) ? null : <span class="estado e-espera">Pendiente</span>;
  if (c.clase !== 'resultado') return null;
  const s = como.value.get(c.id); if (s?.desfasado) return <span class="estado e-mal">Desfasado</span>; if (s?.anterior) return <span class="estado e-no">Versión anterior</span>;
  const k = c.ideas?.filter(i => i.estado === 'ok').length, [t, e] = k ? [k === 1 ? '1 aprobada' : `${k} aprobadas`, 'e-ok'] : ESTADO[c.estado];
  return <span class={`estado ${e}`}>{t}</span>;
}
/** lo que se puede hacer con una idea aprobada */
function Sigue({ c, k }) {
  const v = actual.value === 'ideas' && videoDe(c.id, k), g = guionDe(c.id, k), hace = f => () => { abierta.value = null; f(); };
  if (v) return <button onClick={hace(() => abrePizarra(v.id))}>Abrir su vídeo</button>;
  return <>{g ? <button onClick={hace(() => veLoDe(g.id))}>Ver guion</button> : <button onClick={hace(() => hazGuion(c, k))}>Hacer guion</button>}{actual.value === 'ideas' ? <button onClick={hace(() => { nuevoVideo.value = { de: c.id, k }; })}>Convertir en vídeo</button> : null}</>;
}
export function Ideas({ c }) {
  return c.ideas.map((i, k) => <div class={`idea ${i.estado}`} key={k}><span class="tx">{k + 1}. {i.titulo}</span>
    {i.estado === 'espera' ? <><button onClick={() => decide(c.id, 'ok', k)}>Aprobar</button><button class="lig" onClick={() => decide(c.id, 'no', k)}>Descartar</button></>
      : <><span class={`estado ${ESTADO[i.estado][1]}`}>{i.estado === 'ok' ? 'Aprobada' : 'Descartada'}</span>{i.estado === 'ok' ? <Sigue c={c} k={k} /> : null}<button class="lig" onClick={() => decide(c.id, 'espera', k)} aria-label={`Volver a decidir la idea ${k + 1}`}>Cambiar</button></>}</div>);
}
export function Desfase({ c }) {
  const m = c.clase === 'resultado' && como.value.get(c.id)?.desfasado; if (!m) return null;
  return <div class="desfase"><p>{m.join('. ')}.</p><div class="acc"><button class="pri" disabled={!!charla.value?.trabajo} onClick={() => { abierta.value = null; manda('mira', { encargo: c.encargo }); }}>Rehacer</button><button onClick={() => dejaAsi(c.id)}>Dejarlo como está</button></div></div>;
}
export function Decidir({ c }) {
  if (c.clase !== 'resultado' || c.ideas) return null;
  const sigue = hace => () => { abierta.value = null; hace(c); }, listo = c.estado === 'ok' && !como.value.get(c.id)?.desfasado;
  const brutos = c.tipo === 'repaso' && listo && pizarra.value.flechas.filter(f => f[1] === c.encargo).map(f => carta(f[0])).find(t => t && esGrabado(t.nota));
  const monta = listo && ['short', 'montaje'].includes(c.tipo) && !como.value.get(c.id)?.anterior, peli = monta && montadoDe(c);
  return <><Redes c={c} />{c.tipo === 'estudio' && c.estado === 'ok' ? <p class="fecha">En uso: lo sigo en tus guiones, tus shorts y tus montajes. Para quitar una regla, abre la nota y bórrala.</p> : null}<div class="acc">{peli ? <button onClick={sigue(() => ve(peli.id))}>Ver el vídeo montado</button> : monta ? <button class="pri" disabled={!!charla.value?.trabajo} onClick={sigue(() => montaDesde(c))}>{c.tipo === 'short' ? 'Montar el short' : 'Montar el vídeo'}</button> : null}{c.tipo === 'montaje' && c.estado === 'ok' ? <Pasar c={c} listo={listo && !como.value.get(c.id)?.anterior} /> : null}{brutos ? (hechoCon('montaje') ? <button onClick={sigue(() => veLoDe(hechoCon('montaje').id))}>Ver el guion de montaje</button> : <button onClick={sigue(() => pideMontaje(brutos.nota))}>Hacer el guion de montaje</button>) : null}{listo && esGuion(c) ? <button onClick={sigue(revisaGuion)}>Pasar al espectador impaciente</button> : null}{listo && esLargo(c) ? <button onClick={sigue(llevaSuelto)}>Llevar su short suelto a Shorts</button> : null}{listo && c.tipo === 'revision' ? <button onClick={sigue(corrigeGuion)}>Corregir el guion</button> : null}{c.estado === 'espera' ? <><button class="pri" onClick={() => decide(c.id, 'ok')}>Aprobar</button><button onClick={() => decide(c.id, 'no')}>Descartar</button></> : <button class="lig" onClick={() => decide(c.id, 'espera')}>Volver a decidir</button>}</div></>;
}
function Tarjeta({ c, destino }) {
  const el = useRef(), grab = esGrabado(c.nota), sinNota = c.clase === 'encargo' || c.clase === 'montado', n = sinNota ? null : notaDe(c), falta = !sinNota && notas.value.size > 0 && !n, sel = elegida.value === c.id;
  useLayoutEffect(() => {
    const o = new ResizeObserver(() => { const h = el.current?.offsetHeight; if (h && altos.peek().get(c.id) !== h) altos.value = new Map(altos.peek()).set(c.id, h); });
    o.observe(el.current); return () => o.disconnect();
  }, [c.id]);
  return <article ref={el} class={`tarjeta t-${c.clase}${sel ? ' sel' : ''}${destino ? ' destino' : ''}`} data-id={c.id} style={{ left: c.x, top: c.y, width: c.w }} aria-label={`${claseDe(c)}: ${tituloDe(c)}`}>
    <div class="cab"><span class="clase">{claseDe(c)}</span><Chapa c={c} /></div>
    <div class="dentro"><h3>{tituloDe(c)}</h3>
      {grab ? <Fotos n={n} /> : null}
      {falta && grab ? <p class="falta">No encuentro lo grabado de este vídeo en Brutos.</p> : falta ? <><p class="falta">No encuentro esta nota en su carpeta. Puede que la hayas movido o cambiado de nombre.</p><div class="acc"><button onClick={() => { buscador.value = { clase: c.clase, para: c.id }; }}>Buscarla</button></div></>
        : c.clase === 'montado' ? <Montado c={c} /> : c.ideas ? <Ideas c={c} /> : <p>{c.clase === 'encargo' ? c.texto : n?.resumen}</p>}
      {n?.fecha && c.clase === 'material' ? <p class="fecha">{grab ? 'Grabado' : 'Actualizada'} el {fecha(n.fecha) || n.fecha}</p> : null}
      {falta ? null : <><Desfase c={c} /><Decidir c={c} /></>}
      {sel ? <div class="acc">{c.clase === 'encargo' && !charla.value?.trabajo ? <button class="pri" onClick={() => manda('mira', { encargo: c.id })}>Pedírselo a Claude</button> : null}{falta || c.clase === 'montado' ? null : <button onClick={() => { abierta.value = c.id; }}>{c.clase === 'encargo' ? 'Cambiar' : 'Abrir'}</button>}<button class="lig" onClick={() => quita(c.id)}>Quitar</button></div> : null}
    </div>
    {sinNota ? null : <button class="asa" data-asa={c.id} tabIndex={-1} title="Arrastra hasta un encargo" aria-label={`Unir ${tituloDe(c)} con un encargo`} />}
  </article>;
}

/* ---------- flechas ---------- */
const lado = (x1, y1, x2, y2) => { const k = Math.max(50, Math.abs(x2 - x1) / 2); return `M${x1} ${y1}C${x1 + k} ${y1} ${x2 - k} ${y2} ${x2} ${y2}`; };
function trazo(a, b, h) {
  const ha = h.get(a.id) || ALTO, hb = h.get(b.id) || ALTO, cruza = a.x < b.x + b.w && b.x < a.x + a.w;
  if (cruza && (b.y >= a.y + ha || a.y >= b.y + hb)) { // una encima de la otra
    const s = b.y >= a.y + ha ? 1 : -1, x1 = a.x + a.w / 2, y1 = s > 0 ? a.y + ha + 8 : a.y - 8, x2 = b.x + b.w / 2, y2 = s > 0 ? b.y - 6 : b.y + hb + 6, m = (y2 - 12 * s - y1) / 2;
    return [`M${x1} ${y1}C${x1} ${y1 + m} ${x2} ${y2 - 12 * s - m} ${x2} ${y2 - 12 * s}`, `M${x2 - 8} ${y2 - 13 * s}L${x2} ${y2}L${x2 + 8} ${y2 - 13 * s}Z`];
  }
  const s = b.x + b.w / 2 >= a.x + a.w / 2 ? 1 : -1, x1 = s > 0 ? a.x + a.w + 14 : a.x - 8, x2 = s > 0 ? b.x - 6 : b.x + b.w + 6, y2 = b.y + hb / 2;
  return [s > 0 ? lado(x1, a.y + ha / 2, x2 - 12, y2) : lado(x2 + 12, y2, x1, a.y + ha / 2), `M${x2 - 13 * s} ${y2 - 8}L${x2} ${y2}L${x2 - 13 * s} ${y2 + 8}Z`];
}
function Flechas({ tirando }) {
  const de = new Map(pizarra.value.tarjetas.map(t => [t.id, t])), h = altos.value, o = tirando && de.get(tirando.id);
  return <svg aria-hidden="true">{flechas.value.map(f => { const a = de.get(f.a), b = de.get(f.b); if (!a || !b) return null; const [d, p] = trazo(a, b, h);
    return <g key={f.a + f.b}>{f.fija ? null : <path class="toca" d={d} onClick={() => suelta(f.a, f.b)}><title>Pulsa para quitar esta flecha</title></path>}<path class="senda" d={d} /><path class="punta" d={p} /></g>; })}
    {o ? <path class="senda" d={lado(o.x + o.w + 14, o.y + (h.get(o.id) || ALTO) / 2, tirando.x, tirando.y)} /> : null}</svg>;
}

/* ---------- lienzo ---------- */
export function Pizarra() {
  const caja = useRef(), g = useRef(null), ultimo = useRef({}), [tirando, ponTirando] = useState(null), [mueve, ponMueve] = useState(false), v = vista.value;
  const zoom = (f, cx, cy) => { const a = vista.value, z = Math.min(2, Math.max(.15, a.z * f)), k = z / a.z; ponVista({ x: cx - (cx - a.x) * k, y: cy - (cy - a.y) * k, z }); };
  const centro = f => zoom(f, caja.current.clientWidth / 2, caja.current.clientHeight / 2);
  const verTodo = () => {
    const t = pizarra.value.tarjetas, r = caja.current; if (!t.length) return ponVista({ x: 60, y: 100, z: 1 });
    const x0 = Math.min(...t.map(c => c.x)), y0 = Math.min(...t.map(c => c.y)), x1 = Math.max(...t.map(c => c.x + c.w)), y1 = Math.max(...t.map(c => c.y + (altos.value.get(c.id) || ALTO)));
    const z = Math.min(1.1, Math.max(.15, Math.min((r.clientWidth - 90) / (x1 - x0), (r.clientHeight - 150) / (y1 - y0)))); ponVista({ x: (r.clientWidth - (x1 - x0) * z) / 2 - x0 * z, y: 84 - y0 * z, z });
  };
  useEffect(() => { if (pizarra.value.sinVista) requestAnimationFrame(() => requestAnimationFrame(verTodo)); }, []);
  useEffect(() => { // la rueda tiene que poder frenar el desplazamiento de la página
    const r = caja.current, rueda = e => { e.preventDefault(); const b = r.getBoundingClientRect(); zoom(Math.exp(-e.deltaY * (e.deltaMode ? 30 : 1) * .0012), e.clientX - b.left, e.clientY - b.top); };
    r.addEventListener('wheel', rueda, { passive: false }); return () => r.removeEventListener('wheel', rueda);
  }, []);
  const bajo = e => document.elementFromPoint(e.clientX, e.clientY)?.closest('.tarjeta')?.dataset.id;
  const baja = e => {
    if (e.button || e.target.closest('.barra,.zoom')) return;
    const asa = e.target.closest('.asa'), t = e.target.closest('.tarjeta');
    if (asa) g.current = { tipo: 'une', id: asa.dataset.asa };
    else if (e.target.closest('button,.toca,video,textarea,select')) return;
    else if (t) { const c = carta(t.dataset.id); g.current = { tipo: 'tarjeta', id: c.id, x: e.clientX, y: e.clientY, x0: c.x, y0: c.y, antes: pizarra.value }; }
    else { g.current = { tipo: 'fondo', x: e.clientX, y: e.clientY, v: vista.value }; ponMueve(true); }
    caja.current.setPointerCapture(e.pointerId);
  };
  const arrastra = e => {
    const a = g.current; if (!a) return; const dx = e.clientX - a.x, dy = e.clientY - a.y;
    if (a.tipo === 'une') { const b = caja.current.getBoundingClientRect(), z = vista.value; ponTirando({ id: a.id, x: (e.clientX - b.left - z.x) / z.z, y: (e.clientY - b.top - z.y) / z.z, sobre: bajo(e) }); return; }
    if (!a.mov && Math.hypot(dx, dy) < 5) return; a.mov = true;
    if (a.tipo === 'fondo') ponVista({ ...a.v, x: a.v.x + dx, y: a.v.y + dy }); else mueveSinGuardar(a.id, a.x0 + dx / vista.value.z, a.y0 + dy / vista.value.z);
  };
  const suelta_ = e => {
    const a = g.current; if (!a) return; g.current = null; ponMueve(false); ponTirando(null);
    if (a.tipo === 'une') { const id = bajo(e); if (id) une(a.id, id); }
    else if (a.tipo === 'fondo') { if (!a.mov) elegida.value = null; }
    else if (a.mov) cambia(() => {}, { antes: a.antes });
    else { const doble = ultimo.current.id === a.id && e.timeStamp - ultimo.current.t < 450; ultimo.current = doble ? {} : { id: a.id, t: e.timeStamp }; elegida.value = a.id; const c = carta(a.id); if (doble && (c.clase === 'encargo' || notaDe(c))) abierta.value = a.id; }
  };
  const cancela = () => { const a = g.current; if (!a) return; g.current = null; ponMueve(false); ponTirando(null); if (a.tipo === 'tarjeta' && a.mov) pizarra.value = a.antes; };
  const p = 26 * v.z;
  return <main ref={caja} class={`pizarra${mueve ? ' mueve' : ''}`} style={{ backgroundSize: `${p}px ${p}px`, backgroundPosition: `${v.x}px ${v.y}px` }} onPointerDown={baja} onPointerMove={arrastra} onPointerUp={suelta_} onPointerCancel={cancela}>
    <div class="mundo" style={{ transform: `translate(${v.x}px,${v.y}px) scale(${v.z})` }}><Flechas tirando={tirando} />{pizarra.value.tarjetas.map(c => <Tarjeta key={c.id} c={c} destino={tirando?.sobre === c.id && c.clase === 'encargo'} />)}</div>
    {pizarra.value.tarjetas.length ? null : <p class="vacia">La pizarra está vacía. Añade un encargo y une a él lo que quieras que use.</p>}
    <div class="barra"><button onClick={() => { buscador.value = { clase: 'material' }; }}>+ Material</button><button onClick={() => { buscador.value = { clase: 'receta' }; }}>+ Receta</button><button onClick={ponEncargo}>+ Encargo</button><button onClick={() => { ventanaEstudio.value = true; }}>Aprender de vídeos</button></div>
    <div class="zoom"><button onClick={() => centro(1 / 1.2)} aria-label="Alejar">−</button><button onClick={verTodo}>Ver todo</button><button onClick={() => centro(1.2)} aria-label="Acercar">+</button></div>
  </main>;
}
