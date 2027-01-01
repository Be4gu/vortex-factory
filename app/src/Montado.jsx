// La tarjeta de un vídeo montado: se ve, se pide un cambio, se retoca fuera o se exporta.
import { useEffect, useRef, useState } from 'preact/hooks';
import { BASE, abreBeagu, canal, carta, charla, eligeArranque, exportaMontado, manda, montados, montaDesde, montar, notaDe, pasaDavinci, pideCambio, rehaz, retocaMontado, veVersion } from './estado.js';
import { TOPE_EXPORTA } from '../comun/beagu.mjs';
import { Ventana } from './Ventanas.jsx';

const mmss = t => `${Math.floor(Math.round(t) / 60)}:${String(Math.round(t) % 60).padStart(2, '0')}`;
const trabaja = c => charla.value?.trabajo?.montado === c.id;

export function ChapaMontado({ c }) {
  const m = montados.value.get(c.id), v = m?.versiones.find(x => x.n === m.vista); if (trabaja(c)) return <span class="estado e-espera">{charla.value.trabajo.fase === 'preparar' ? 'Preparando…' : 'Montando…'}</span>;
  return !v ? null : m.exportado?.n === v.n ? <span class="estado e-ok">Exportado</span> : <span class="estado e-espera">Borrador</span>;
}
/** lo que falta por hacer dentro de DaVinci: el montaje solo se puede lanzar desde su menú */
function EnDavinci({ r, cierra }) {
  const lleva = [[r.tramos, 'corte', 'cortes'], [r.recursos, 'plano encima', 'planos encima'], [r.transiciones, 'transición', 'transiciones'], [r.rotulos, 'rótulo', 'rótulos'], [r.mapas, 'mapa', 'mapas'], [r.circulos, 'círculo', 'círculos'], [r.canciones, 'canción', 'canciones'], [r.efectos, 'efecto', 'efectos']].filter(([n]) => n).map(([n, uno, varios]) => `${n} ${n === 1 ? uno : varios}`).join(', ').replace(/, (?=[^,]*$)/, ' y ');
  return <div class="ojo pasar davinci" role="status"><p><strong>Preparado para DaVinci:</strong> {lleva}.</p>
    {r.menu ? <ol>{r.nuevo ? <li>Si tenías DaVinci abierto, ciérralo y vuelve a abrirlo: es la primera vez.</li> : <li>Ve a DaVinci, o ábrelo si no se ha abierto solo.</li>}
      <li>Crea un proyecto nuevo y ábrelo.</li><li>Arriba, en el menú, pulsa <strong>Workspace › Scripts › {r.menu}</strong> y espera a que acabe.</li></ol> : <p>No encuentro DaVinci en este ordenador.</p>}
    <p>Los rótulos y el mapa están en «07 Overlays», en la carpeta del vídeo. No los borres mientras uses ese proyecto.</p>{r.avisos?.map(a => <p key={a}>{a}</p>)}<div class="acc"><button onClick={cierra}>Entendido</button></div></div>;
}
export function Montado({ c }) {
  const m = montados.value.get(c.id), v = m?.versiones.find(x => x.n === m.vista), r = carta(c.de), t = trabaja(c) && charla.value.trabajo, ocupado = !!charla.value?.trabajo;
  const [cambio, ponCambio] = useState(''), [pasos, ponPasos] = useState(false), [saliendo, ponSaliendo] = useState(false), peli = useRef(), antes = useRef();
  useEffect(() => { const k = v && `${v.n} ${v.davinci?.hecho || ''}`; if (k && antes.current?.split(' ')[0] === String(v.n) && antes.current !== k) ponPasos(true); else if (antes.current?.split(' ')[0] !== String(v?.n)) ponPasos(false); antes.current = k; }, [v?.n, v?.davinci?.hecho]); // recién preparado, se enseñan los pasos
  const viejo = v && r && m.huella && notaDe(r) && notaDe(r).huella !== m.huella, corto = m ? m.tipo === 'corto' : r?.tipo !== 'montaje', alli = m?.alli && v && m.alli.cuando > v.hecho ? v.ganchos?.find(h => h.titulo === m.alli.titulo) : null, otro = alli && alli.id !== v.arranque ? alli : null, src = v && `${BASE}api/montado/${canal.value.id}/${c.id}/v${v.n}.mp4`;
  const pide = async () => { const x = cambio.trim(); if (x && await pideCambio(c.id, x)) ponCambio(''); }, saca = async () => { ponSaliendo(true); await exportaMontado(c.id); ponSaliendo(false); };
  return <>
    {t ? <div class="montando" role="status"><span>{t.paso || 'Empezando…'}</span><button onClick={() => manda('para')}>Parar</button></div> : null}
    {v ? <video key={src} ref={peli} class={corto ? 'alto' : ''} src={src} controls preload="metadata" playsInline /> : t ? null : <p>{r ? 'Aún no está montado.' : 'Ya no encuentro el guion del que sale.'}</p>}
    {v ? <p class="fecha">{mmss(v.dur)}{v.pedido ? ` · cambiado: «${v.pedido.length > 60 ? v.pedido.slice(0, 57) + '…' : v.pedido}»` : ''}</p> : null}
    {m && m.versiones.length > 1 ? <div class="redes" role="group" aria-label="Versiones"><span>Versión</span>{m.versiones.map(x => <button key={x.n} aria-pressed={x.n === m.vista} disabled={ocupado} onClick={() => veVersion(c.id, x.n)}>{x.n}</button>)}</div> : null}
    {v?.musica?.length ? <p class="fecha">Suena: {v.musica.map(x => `${x.nombre} (${mmss(x.t)})`).join(', ')}</p> : null}
    {v?.avisos.map(a => <p class="ojo" key={a}>{a}</p>)}
    {v?.ganchos?.length > 1 ? <div class="redes" role="group" aria-label="Empieza con"><span>Empieza con</span>{v.ganchos.map(h => <button key={h.id} aria-pressed={h.id === v.arranque} disabled={ocupado} onClick={() => h.id !== v.arranque && rehaz(c.id, 'arranca', { arranque: h.id })}>{h.titulo}</button>)}</div> : null}
    {otro ? <div class="desfase"><p>En Brutos has elegido «{otro.titulo}».</p><div class="acc"><button disabled={ocupado} onClick={() => rehaz(c.id, 'arranca', { arranque: otro.id })}>Montarlo con ese</button></div></div> : null}
    {v?.favoritos?.faltan ? <div class="desfase"><p>{v.favoritos.faltan === v.favoritos.n ? (v.favoritos.n === 1 ? 'Tu plano favorito no sale' : `Ninguno de tus ${v.favoritos.n} planos favoritos sale`) : `De tus ${v.favoritos.n} planos favoritos, ${v.favoritos.faltan === 1 ? 'falta 1' : `faltan ${v.favoritos.faltan}`}`} en esta versión.</p><div class="acc"><button disabled={ocupado} onClick={() => rehaz(c.id, 'favoritos')}>{v.favoritos.faltan === 1 ? 'Meterlo' : 'Meterlos'}</button></div></div> : null}
    {viejo ? corto ? <div class="desfase"><p>Has cambiado el guion después de montarlo.</p><div class="acc"><button disabled={ocupado} onClick={() => montar(c.id, { video: m.video, arranque: v.arranque })}>Montarlo otra vez</button></div></div>
      : <div class="desfase"><p>Has cambiado la nota del guion después de montarlo.</p><div class="acc"><button disabled={ocupado} onClick={() => rehaz(c.id, 'nota')}>Aplicar lo que he cambiado</button></div></div> : null}
    {!v && r && !ocupado ? <div class="acc"><button class="pri" onClick={() => montaDesde(r, c.id)}>Montarlo</button></div> : null}
    {v ? <><div class="cambio"><textarea rows="2" aria-label="Qué cambiarías" placeholder={corto ? 'Qué cambiarías: «quita la última toma»…' : 'Qué cambiarías: «quita el mapa», «otra canción al final»…'} value={cambio} disabled={ocupado} onInput={e => ponCambio(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); pide(); } }} /><button disabled={ocupado || !cambio.trim()} onClick={pide}>Cambiar</button></div>
      <div class="acc"><button class="pri" disabled={saliendo || m.exportado?.n === v.n} onClick={saca}>{saliendo ? 'Exportando…' : m.exportado?.n === v.n ? 'Exportado' : 'Exportar'}</button>
        {v.enBeagu ? <button onClick={() => abreBeagu('motion')}>Abrir en el editor</button> : <button disabled={ocupado} onClick={() => retocaMontado(c.id, !corto)}>{corto ? 'Retocar en el editor' : 'Terminarlo en el editor'}</button>}
        {corto ? null : <button disabled={ocupado} onClick={() => pasaDavinci(c.id)}>Terminarlo en DaVinci</button>}</div>
      {v.enBeagu ? <p class="fecha">Esta versión está en el editor como «{m.titulo.slice(0, 60)} · v{v.n}{v.enBeagu > 1 ? ` (${v.enBeagu})` : ''}». <button class="lig" disabled={ocupado} onClick={() => retocaMontado(c.id, !corto)}>Crear otra copia allí</button></p> : null}
      {v.enBeagu && v.dur > TOPE_EXPORTA ? <p class="ojo">No he probado a exportar desde el editor vídeos de más de 20 minutos. Si falla, usa DaVinci.</p> : null}
      {v.davinci ? pasos ? <EnDavinci r={v.davinci} cierra={() => ponPasos(false)} /> : <p class="fecha">Esta versión está preparada para DaVinci. <button class="lig" onClick={() => ponPasos(true)}>Ver los pasos</button></p> : null}
      {m.exportado ? <p class="fecha">{m.exportado.n === v.n ? 'Guardado' : `La versión ${m.exportado.n} está guardada`} en {m.exportado.ruta}</p> : null}</> : null}
  </>;
}
export function Arranques() {
  const d = eligeArranque.value; if (!d) return null; const cierra = () => { eligeArranque.value = null; };
  return <Ventana cierra={cierra} nombre="Con qué arranque">{() => <><h2>¿Cómo empieza el vídeo?</h2><p>Elige un arranque y lo monto entero. Luego puedes cambiarlo.</p>
    <div class="lista">{d.ganchos.map(h => <button key={h.id} onClick={() => { cierra(); montar(d.id || d.r, { arranque: h.id }); }}><strong>{h.titulo} · {Math.round(h.dur)} s{h.id === d.elegido ? ' · el que elegiste en Brutos' : ''}</strong><span>{h.porque}</span></button>)}</div>
    <div class="acc"><button onClick={cierra}>Cerrar</button></div></>}</Ventana>;
}
