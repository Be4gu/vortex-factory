// Aprender de vídeos: los de otros, de YouTube, o los propios, desde sus proyectos de DaVinci.
import { useEffect, useState } from 'preact/hooks';
import { api, canal, estudiaMios, estudiaVideos, ventanaEstudio } from './estado.js';
import { Ventana } from './Ventanas.jsx';
import { MAX_VIDEOS, enlaces } from '../comun/estudio.mjs';

const cierra = () => { ventanaEstudio.value = false; }, Fijate = ({ valor, pon, ej }) => <label>En qué me fijo, si quieres algo concreto<input value={valor} onInput={e => pon(e.target.value)} placeholder={ej} /></label>;
export const Estudio = () => (ventanaEstudio.value ? <Pide /> : null);
function Pide() {
  const [mios, ponMios] = useState(false);
  return <Ventana cierra={cierra} nombre="Aprender de vídeos">{() => <><h2>Aprender de vídeos</h2>
    <div class="acc" role="group" aria-label="De quién"><button aria-pressed={!mios} class={mios ? '' : 'pri'} onClick={() => ponMios(false)}>De otros, en YouTube</button><button aria-pressed={mios} class={mios ? 'pri' : ''} onClick={() => ponMios(true)}>De los míos</button></div>
    {mios ? <Mios /> : <Otros />}</>}</Ventana>;
}
function Otros() {
  const [t, ponT] = useState(''), [fijate, ponFijate] = useState(''), n = enlaces(t).length;
  const mal = !t.trim() ? null : !n ? 'No veo ningún enlace de un vídeo de YouTube. Abre el vídeo y copia su dirección.' : n > MAX_VIDEOS ? `Como mucho ${MAX_VIDEOS} vídeos cada vez.` : null;
  return <form onSubmit={e => { e.preventDefault(); if (n && !mal) { cierra(); estudiaVideos(t, fijate); } }}>
    <p>Los bajo a baja calidad, miro cómo están montados, te dejo un informe y los borro. Dos o tres del mismo canal funcionan mejor que uno.</p>
    <label>Enlaces de YouTube<textarea rows="4" value={t} onInput={e => ponT(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" autoFocus /></label>
    <Fijate valor={fijate} pon={ponFijate} ej="Cómo empieza y cuándo deja de hablar" />
    {mal ? <p class="mal" role="alert">{mal}</p> : null}
    <div class="acc"><button class="pri" disabled={!n || !!mal}>{n > 1 && !mal ? `Estudiar ${n} vídeos` : 'Estudiar'}</button><button type="button" onClick={cierra}>Cerrar</button></div></form>;
}
const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
function Mios() {
  const [l, ponL] = useState(null), [si, ponSi] = useState(new Set()), [mal, ponMal] = useState(null), [fijate, ponFijate] = useState(''), clave = v => `${v.proyecto}|${v.linea}`;
  useEffect(() => { api('mios/' + canal.value.id).then(x => { ponL(x); ponSi(new Set(x.filter(v => !v.deBeagu).slice(0, MAX_VIDEOS).map(clave))); }, e => { ponL([]); ponMal(e.message); }); }, []);
  const elige = v => { const s = new Set(si), k = clave(v); if (!s.delete(k)) s.add(k); ponSi(s); }, n = si.size, tope = n > MAX_VIDEOS ? `Como mucho ${MAX_VIDEOS} vídeos cada vez.` : null;
  return <form onSubmit={e => { e.preventDefault(); cierra(); estudiaMios(l.filter(v => si.has(clave(v))), fijate); }}>
    <p>Leo tus proyectos de DaVinci, sin cambiar nada: dónde cortas, qué transición pones, cuándo acercas la imagen y qué estabas diciendo. También cuento lo que me has pedido cambiar en los montajes. Cuando termines un vídeo nuevo, vuelve aquí y lo sumo a lo que ya sé.</p>
    {mal || tope ? <p class="mal" role="alert">{mal || tope}</p> : null}
    {l === null ? <p>Buscando tus vídeos…</p> : !l.length && !mal ? <p>No encuentro ningún vídeo terminado que tenga su proyecto de DaVinci en este ordenador.</p> : <div class="lista mios">{l.map(v => <label key={clave(v)}><input type="checkbox" checked={si.has(clave(v))} onChange={() => elige(v)} /><span><strong>{v.video}</strong><span>{cuantos(v.cortes, 'corte', 'cortes')}, {cuantos(v.transiciones, 'transición', 'transiciones')} y {cuantos(v.zooms, 'acercamiento', 'acercamientos')}{v.deBeagu ? '. Lo montó Beagu Studio y tú lo retocaste' : ''}</span></span></label>)}</div>}
    <Fijate valor={fijate} pon={ponFijate} ej="Cuándo pongo cada transición" />
    <div class="acc"><button class="pri" disabled={!n || !!tope}>{n > 1 && !tope ? `Aprender de ${n} vídeos` : 'Aprender'}</button><button type="button" onClick={cierra}>Cerrar</button></div></form>;
}
