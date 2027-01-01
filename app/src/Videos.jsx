// La lista de pizarras, el estado de cada vídeo y la ventana para convertir una idea en vídeo.
import { useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { abrePizarra, actual, canal, carta, creaCarpeta, creaVideo, lista, publica, video } from './estado.js';
import { Ventana } from './Ventanas.jsx';

export const ventanaLista = signal(false), nuevoVideo = signal(null); // { de, k } de la idea, o {} si ya está grabado y no sale de ninguna
const ESTADOS = ['idea', 'guion', 'grabado', 'montado', 'publicado'], DICE = { idea: 'Idea', guion: 'Guion', grabado: 'Grabado', montado: 'Montado', publicado: 'Publicado' };
const Chapa = ({ e }) => <span class={`estado v-${e}`}>{DICE[e]}</span>;

export function Titulo() {
  return <h1><button class="cual" aria-haspopup="dialog" onClick={() => { ventanaLista.value = true; }}>{canal.value.nombre} · {video.value?.nombre || (actual.value === 'shorts' ? 'Shorts' : 'Ideas')}</button></h1>;
}
export function Estado() {
  if (!video.value) return null;
  const v = lista.value?.videos.find(v => v.id === actual.value); if (!v) return null;
  const n = ESTADOS.indexOf(v.estado);
  return <div class="marcha"><ol aria-label={`Estado: ${DICE[v.estado]}`}>{ESTADOS.map((e, i) => <li key={e} class={i < n ? 'hecho' : i === n ? 'ahora' : ''} aria-current={i === n ? 'step' : undefined}>{DICE[e]}</li>)}</ol>
    {v.estado === 'publicado' ? <button class="lig" onClick={() => publica(false)}>No está publicado</button> : <button onClick={() => publica(true)}>Marcar publicado</button>}
    {!lista.value.disco ? <span class="sin-disco" title={lista.value.raiz}>Sin el disco de vídeos</span> : v.carpeta ? null : <button onClick={creaCarpeta}>Crear la carpeta</button>}</div>;
}

export function Lista() {
  const [mal, ponMal] = useState(null), l = lista.value; if (!ventanaLista.value) return null;
  const cierra = () => { ventanaLista.value = false; ponMal(null); }, ve = async id => { if (await abrePizarra(id)) cierra(); };
  const fila = (id, nombre, e) => <button key={id} aria-current={id === actual.value ? 'page' : undefined} onClick={() => ve(id)}><strong>{nombre}</strong>{e ? <Chapa e={e} /> : null}</button>;
  return <Ventana cierra={cierra} nombre="Tus pizarras">{() => <>
    <h2>Tus pizarras</h2>{mal ? <p class="mal" role="alert">{mal}</p> : null}
    <div class="lista pizarras"><section><h3>{canal.value.nombre}</h3>{fila('ideas', 'Ideas')}{fila('shorts', 'Shorts')}{l?.videos.map(v => fila(v.id, v.nombre, v.estado))}{l && !l.videos.length ? <p>Aún no hay vídeos. Aprueba una idea y pulsa «Convertir en vídeo», o pulsa «Nuevo vídeo» si ya lo has grabado.</p> : null}</section>
      {l?.sueltas.length ? <section><h3>Carpetas de vídeo sin pizarra</h3>{l.sueltas.map(s => <div class="suelta" key={s.nombre}><span>{s.nombre}</span>{s.estado === 'idea' ? null : <Chapa e={s.estado} />}<button onClick={() => creaVideo({ nombre: s.nombre }).then(cierra, e => ponMal(e.message))}>Crear pizarra</button></div>)}</section> : null}
      {l && !l.disco ? <p>No encuentro el disco de los vídeos ({l.raiz}). Los estados son los de la última vez.</p> : null}</div>
    <div class="acc"><button onClick={() => { cierra(); nuevoVideo.value = {}; }}>Nuevo vídeo</button><button onClick={cierra}>Cerrar</button></div></>}</Ventana>;
}

export const NuevoVideo = () => (nuevoVideo.value ? <Nuevo i={nuevoVideo.value} /> : null);
function Nuevo({ i }) {
  const deIdea = !!i.de, titulo = deIdea ? carta(i.de)?.ideas[i.k].titulo || '' : '', nombre = deIdea ? 'Convertir en vídeo' : 'Nuevo vídeo', d = new Date(), [mes, ponMes] = useState(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`), [tema, ponTema] = useState(titulo.split(/[:?¿…]/).find(t => t.trim())?.trim().slice(0, 50) || ''), [mal, ponMal] = useState(null), [ocupado, ponOcupado] = useState(false);
  const cierra = () => { nuevoVideo.value = null; }, crea = async e => { e.preventDefault(); ponOcupado(true); try { await creaVideo({ nombre: `${mes} ${tema.trim()}`, ...(deIdea ? { idea: i } : { nuevo: true }) }); cierra(); } catch (x) { ponMal(x.message); ponOcupado(false); } };
  return <Ventana cierra={cierra} nombre={nombre}>{() => <form onSubmit={crea}><h2>{nombre}</h2><p>{deIdea ? titulo : 'Para un vídeo que ya has grabado. Si su carpeta ya existe, la uso como está.'}</p>
    {mal ? <p class="mal" role="alert">{mal}</p> : null}
    <div class="dos"><label>{deIdea ? 'Mes' : 'Mes de grabación'}<input type="month" required value={mes} onInput={e => ponMes(e.target.value)} /></label><label>Tema<input required maxLength={70} value={tema} onInput={e => ponTema(e.target.value)} autoFocus /></label></div>
    <p>Se llamará <strong>{mes} {tema.trim()}</strong>. Crearé su pizarra, su nota y su carpeta en {lista.value?.raiz || 'el disco de los vídeos'}.</p>
    <div class="acc"><button class="pri" disabled={ocupado || !mes || !tema.trim()}>{ocupado ? 'Creando…' : 'Crear el vídeo'}</button><button type="button" onClick={cierra}>Cerrar</button></div></form>}</Ventana>;
}
