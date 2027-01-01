// Las ventanas que se abren encima: leer o cambiar una tarjeta, y buscar una nota.
import { useEffect, useRef, useState } from 'preact/hooks';
import { abierta, api, avisa, buscador, cambia, canal, cargaNotas, carta, notas, ponNota, tituloDe } from './estado.js';
import { CLASES, Decidir, Desfase, Ideas } from './Pizarra.jsx';
import { Markdown } from './Markdown.jsx';
import { esGrabado } from '../comun/beagu.mjs';
import { Fotos, Grabado } from './Beagu.jsx';

export function Ventana({ cierra, sinGuardar, children, nombre }) {
  const el = useRef(), [pregunta, ponPregunta] = useState(false);
  useEffect(() => { el.current.showModal(); }, []);
  const intenta = () => (sinGuardar?.() ? ponPregunta(true) : cierra());
  return <dialog ref={el} aria-label={nombre} onCancel={e => { e.preventDefault(); intenta(); }} onClick={e => { if (e.target === el.current && !sinGuardar) intenta(); }}>
    {children(intenta)}
    {pregunta ? <div class="pregunta" role="alert"><span>Tienes cambios sin guardar.</span><button onClick={cierra}>Salir sin guardar</button><button class="pri" onClick={() => ponPregunta(false)}>Seguir escribiendo</button></div> : null}
  </dialog>;
}

function Encargo({ c, cierra }) {
  const [titulo, ponTitulo] = useState(c.titulo), [texto, ponTexto] = useState(c.texto);
  const guarda = e => { e.preventDefault(); if (titulo.trim() !== c.titulo || texto !== c.texto) cambia(p => { Object.assign(p.tarjetas.find(t => t.id === c.id), { titulo: titulo.trim(), texto }); }); cierra(); };
  return <Ventana cierra={cierra} nombre="Encargo" sinGuardar={() => titulo !== c.titulo || texto !== c.texto}>{intenta => <form onSubmit={guarda}>
    <span class="clase c-encargo">Encargo</span>
    <label>Qué pides<input class="tit" value={titulo} onInput={e => ponTitulo(e.target.value)} placeholder="8 ideas para mi próximo vídeo largo" autoFocus /></label>
    <label>Detalles<textarea value={texto} onInput={e => ponTexto(e.target.value)} placeholder="Para grabar en enero, cerca de Madrid" /></label>
    <div class="acc"><button class="pri">Guardar</button><button type="button" onClick={intenta}>Cerrar</button></div></form>}</Ventana>;
}

function Nota({ c, cierra }) {
  const [n, ponN] = useState(null), [texto, ponTexto] = useState(null), [mal, ponMal] = useState(null), [ocupado, ponOcupado] = useState(false), ruta = `nota/${canal.value.id}?ruta=${encodeURIComponent(c.nota)}`;
  const lee = () => api(ruta).then(r => { ponN(r); ponMal(null); return r; }).catch(e => ponMal(e.message)), huella = notas.value.get(c.nota)?.huella;
  useEffect(() => { if (texto === null) lee(); }, [c.nota, huella]); // si cambia en Obsidian mientras se lee, se actualiza
  const guarda = async () => {
    ponOcupado(true);
    try { ponN(await api(ruta, 'PUT', { texto, huella: n.huella })); ponTexto(null); ponMal(null); await cargaNotas(); avisa(obsidian ? 'Nota guardada en Obsidian.' : 'Nota guardada.'); }
    catch (e) { ponMal(e.codigo === 409 ? e.message + ' No he guardado nada. Copia lo que quieras conservar y pulsa «Ver la de ahora».' : e.message); } finally { ponOcupado(false); }
  };
  const { obsidian } = canal.value, enObsidian = obsidian && `obsidian://open?vault=${encodeURIComponent(obsidian.vault)}&file=${encodeURIComponent(`${obsidian.carpeta ? obsidian.carpeta + '/' : ''}${c.nota}`)}`;
  return <Ventana cierra={cierra} nombre={tituloDe(c)} sinGuardar={texto === null ? null : () => texto !== n.texto}>{intenta => <>
    <span class={`clase c-${c.clase}`}>{CLASES[c.clase]}</span><h2>{tituloDe(c)}</h2>
    {mal ? <p class="mal" role="alert">{mal}</p> : null}
    {!n ? (mal ? null : <p>Abriendo…</p>) : texto === null ? <><Desfase c={c} />{c.ideas ? <div class="ideas"><Ideas c={c} /></div> : null}<Decidir c={c} /><div class="lectura"><Markdown texto={n.texto.replace(/^((?:\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n)?\s*)# .*\r?\n/, '$1')} /></div></>
      : <textarea class="alta" aria-label="Texto de la nota" value={texto} onInput={e => ponTexto(e.target.value)} />}
    <div class="acc pie">{texto === null ? <>{n ? <button onClick={() => ponTexto(n.texto.replace(/\r\n/g, '\n'))}>Cambiar la nota</button> : null}{obsidian ? <a class="boton" href={enObsidian}>Abrir en Obsidian</a> : <button onClick={() => api(`nota/${canal.value.id}/carpeta`, 'POST', { ruta: c.nota }).catch(e => avisa(e.message))}>Ver en su carpeta</button>}</>
      : <><button class="pri" disabled={ocupado} onClick={guarda}>{obsidian ? 'Guardar en Obsidian' : 'Guardar la nota'}</button>{mal ? <button onClick={() => { ponTexto(null); lee(); }}>Ver la de ahora</button> : null}</>}<button onClick={intenta}>Cerrar</button></div></>}</Ventana>;
}
export function Ficha() {
  const c = abierta.value && carta(abierta.value), cierra = () => { abierta.value = null; };
  return !c ? null : c.clase === 'encargo' ? <Encargo key={c.id} c={c} cierra={cierra} /> : esGrabado(c.nota) ? <Grabado key={c.id} c={c} cierra={cierra} /> : <Nota key={c.id} c={c} cierra={cierra} />;
}

const llano = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const Buscador = () => (buscador.value ? <Busca b={buscador.value} /> : null);
function Busca({ b }) {
  const [q, ponQ] = useState(''), [mal, ponMal] = useState(null);
  const cierra = () => { buscador.value = null; }, receta = b.clase === 'receta', ps = llano(q).split(/\s+/).filter(Boolean);
  const deBeagu = n => n.tipo === 'grabado', lista = [...notas.value.values()].filter(n => (b.clase === 'resultado' || (n.tipo === 'receta') === receta) && !(b.para && deBeagu(n)) && ps.every(p => llano((deBeagu(n) ? 'lo grabado ' : '') + n.ruta).includes(p))).sort((x, y) => deBeagu(y) - deBeagu(x));
  const elige = ruta => { cierra(); if (b.para) cambia(p => { p.tarjetas.find(t => t.id === b.para).nota = ruta; }); else ponNota(b.clase, ruta); };
  const crea = async () => { try { const n = await api('receta/' + canal.value.id, 'POST', { nombre: q }); await cargaNotas(); cierra(); abierta.value = ponNota('receta', n.ruta); } catch (e) { ponMal(e.message); } };
  const grupos = Map.groupBy(lista, n => (deBeagu(n) ? 'Lo grabado, en Brutos' : n.ruta.split('/').slice(0, -1).join(' › ') || 'Sin carpeta'));
  return <Ventana cierra={cierra} nombre="Elegir una nota">{() => <>
    <h2>{b.para ? 'Buscar la nota' : receta ? 'Añadir una receta' : 'Añadir material'}</h2>
    <input type="search" aria-label="Buscar entre tus notas" placeholder="Buscar entre tus notas" value={q} onInput={e => { ponQ(e.target.value); ponMal(null); }} autoFocus />
    {mal ? <p class="mal" role="alert">{mal}</p> : null}
    <div class="lista">{[...grupos].map(([g, ns]) => <section key={g}><h3>{g}</h3>{ns.map(n => <button key={n.ruta} class={deBeagu(n) ? 'fila' : ''} onClick={() => elige(n.ruta)}><Fotos n={n} /><strong>{n.titulo}</strong><span>{n.resumen.split('\n')[0]}</span></button>)}</section>)}{lista.length ? null : <p>No hay ninguna {receta ? 'receta' : 'nota'} con ese nombre.</p>}</div>
    <div class="acc">{receta && !b.para && q.trim() && !lista.some(n => llano(n.titulo) === llano(q.trim())) ? <button class="pri" onClick={crea}>Crear la receta «{q.trim()}»</button> : null}<button onClick={cierra}>Cerrar</button></div></>}</Ventana>;
}
