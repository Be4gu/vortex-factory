// La pizarra de shorts sueltos: cuántos faltan hasta el siguiente vídeo largo y en qué redes está cada uno.
import { useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { REDES, cuenta, huecos, malCiclo, suma } from '../comun/shorts.mjs';
import { actual, ciclo, grabados, hoy, marcaRed, pideShorts, pizarra, ponCiclo, ventanaGrabado } from './estado.js';
import { Ventana } from './Ventanas.jsx';

export const ventanaFechas = signal(false);
const DIA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
export const corta = f => { const [a, m, d] = f.split('-').map(Number); return `${DIA[new Date(Date.UTC(a, m - 1, d)).getUTCDay()]} ${d}-${m}`; };
const junta = l => l.map(corta).join(', ').replace(/, ([^,]*)$/, ' y $1');

export function Franja() {
  if (actual.value !== 'shorts') return null;
  const c = ciclo.value, fechas = <button class={c ? 'lig' : 'pri'} onClick={() => { ventanaFechas.value = true; }}>{c ? 'Cambiar fechas' : 'Poner fechas'}</button>;
  const grabado = (faltan, dias) => (grabados.value.some(n => n.hayVoz) ? <button onClick={() => { ventanaGrabado.value = { faltan, dias }; }}>De lo ya grabado</button> : null);
  if (!c) return <div class="franja"><p>Dime cuándo salen tus vídeos largos y te digo cuántos shorts sueltos te faltan.</p>{grabado()}{fechas}</div>;
  const n = cuenta(c, pizarra.value, hoy());
  if (n.acabado) return <div class="franja"><p>Ya ha llegado el {corta(c.siguiente)}, el día del siguiente vídeo largo. Pon las fechas del próximo.</p><button class="pri" onClick={() => { ventanaFechas.value = true; }}>Poner las siguientes</button></div>;
  return <div class="franja"><p>Del {corta(c.ultimo)} al {corta(c.siguiente)} caben {n.dias.length} shorts: {c.deVideo} del vídeo y {n.propios} {n.propios === 1 ? 'suelto listo' : 'sueltos listos'}. <strong>{n.faltan ? `${n.faltan === 1 ? 'Falta 1 suelto' : `Faltan ${n.faltan} sueltos`}: ${junta(n.para)}.` : 'No te falta ninguno.'}</strong></p>
    {n.faltan ? <button class="pri" onClick={() => pideShorts(n.faltan, junta(n.para))}>Pedir ideas</button> : null}{grabado(n.faltan, n.faltan ? junta(n.para) : '')}{fechas}</div>;
}

export const Fechas = () => (ventanaFechas.value ? <Pide /> : null);
function Pide() {
  const c = ciclo.value, sigue = c && hoy() >= c.siguiente, largo = c ? (Date.parse(c.siguiente) - Date.parse(c.ultimo)) / 864e5 : 14;
  const [ultimo, ponUltimo] = useState(sigue ? c.siguiente : c?.ultimo || ''), [siguiente, ponSiguiente] = useState(sigue ? suma(c.siguiente, largo) : c?.siguiente || ''), [de, ponDe] = useState(String(c?.deVideo ?? 3)), [mal, ponMal] = useState(null);
  const nuevo = { ultimo, siguiente, deVideo: de.trim() === '' ? NaN : Number(de) }, pega = ultimo && siguiente ? malCiclo(nuevo) : 'faltan', dias = pega ? [] : huecos(nuevo), cierra = () => { ventanaFechas.value = false; };
  const guarda = async e => { e.preventDefault(); try { await ponCiclo(nuevo); cierra(); } catch (x) { ponMal(x.message); } };
  return <Ventana cierra={cierra} nombre="Fechas de los vídeos largos">{() => <form onSubmit={guarda}><h2>Fechas de los vídeos largos</h2>
    {mal ? <p class="mal" role="alert">{mal}</p> : null}
    <div class="tres"><label>Último vídeo largo<input type="date" required value={ultimo} onInput={e => ponUltimo(e.target.value)} autoFocus /></label><label>Siguiente<input type="date" required value={siguiente} onInput={e => ponSiguiente(e.target.value)} /></label><label>Shorts del vídeo<input type="number" required min="0" max="40" value={de} onInput={e => ponDe(e.target.value)} /></label></div>
    <p>{dias.length ? `Con un short cada dos días caben ${dias.length}: ${junta(dias)}.` : pega && pega !== 'faltan' ? pega : 'Pon las dos fechas y te digo cuántos shorts caben.'}</p>
    <p class="ayuda">En «Shorts del vídeo» cuenta los que piden ir al vídeo largo. Esos salen primero y solo en YouTube.</p>
    <div class="acc"><button class="pri" disabled={!!pega}>Guardar</button><button type="button" onClick={cierra}>Cerrar</button></div></form>}</Ventana>;
}

export function Redes({ c }) {
  if (c.tipo !== 'short' || c.estado !== 'ok') return null;
  return <div class="redes" role="group" aria-label="Publicado en"><span>Publicado en</span>{Object.entries(REDES).map(([k, n]) => { const f = c.publicado?.[k]; return <button key={k} aria-pressed={!!f} title={f ? `Publicado el ${corta(f)}. Pulsa para quitarlo.` : `Marcar que ya está en ${n}`} onClick={() => marcaRed(c.id, k)}>{n}{f ? ` · ${corta(f)}` : ''}</button>; })}</div>;
}
