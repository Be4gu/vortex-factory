// Lo que une la pizarra con Beagu Studio: por dónde va cada vídeo, lo grabado y el paso del guion de montaje.
import { useEffect, useState } from 'preact/hooks';
import { abreBeagu, actual, api, canal, grabados, hechoCon, lista, notas, pasaMontaje, pideMontaje, pideRepaso, shortsDe, tituloDe, veLoDe, ventanaGrabado, video } from './estado.js';
import { fase } from '../comun/beagu.mjs';
import { ultimo } from '../comun/base.mjs';
import { montaDesde, montadoDe, pizarra, ve } from './estado.js';
import { Ventana } from './Ventanas.jsx';

const Abre = ({ pri }) => <button class={pri ? 'pri' : 'lig'} onClick={abreBeagu}>Abrir Brutos</button>;
export const Fotos = ({ n }) => (n?.minis?.length ? <div class="fotos">{n.minis.map(m => <img key={m} src={m} alt="" loading="lazy" draggable={false} />)}</div> : null);

/** qué toca hacer con este vídeo */
export function FranjaVideo() {
  const v = video.value && lista.value?.videos.find(v => v.id === actual.value), f = v && fase(v); if (!f) return null;
  const { nota, hayVoz } = v.beagu, pide = f.paso === 'listo' || (f.paso === 'nuevos' && hayVoz), repaso = hechoCon('repaso'), montaje = hechoCon('montaje'), listo = montaje && ultimo(pizarra.value, montaje.id), aprobado = listo?.estado === 'ok', peli = listo && montadoDe(listo);
  return <div class="franja beagu" role="status"><p>{f.texto}</p>
    {pide ? <>{repaso ? <button onClick={() => veLoDe(repaso.id)}>Ver el repaso</button> : <button class={f.paso === 'listo' ? 'pri' : ''} onClick={() => pideRepaso(nota)}>Qué tengo y qué me falta</button>}
      {montaje ? null : <button class={repaso && f.paso === 'listo' ? 'pri' : ''} onClick={() => pideMontaje(nota)}>Hacer el guion de montaje</button>}</> : null}
    {peli ? <button class={pide || f.paso === 'elegir' ? 'pri' : ''} onClick={() => ve(peli.id)}>Ver el vídeo montado</button> : aprobado && (pide || ['elegir', 'montar'].includes(f.paso)) ? <button class="pri" onClick={() => montaDesde(listo)}>Montar el vídeo</button> : montaje && f.paso !== 'publicar' ? <button onClick={() => veLoDe(montaje.id)}>Ver el guion de montaje</button> : null}
    {['fallo', 'leyendo', 'subcarpetas', 'publicar'].includes(f.paso) ? null : <Abre pri={f.paso !== 'listo' && !aprobado} />}</div>;
}

/** el guion de montaje aprobado, camino de Beagu Studio */
export function Pasar({ c, listo }) {
  const [ya, ponYa] = useState(null), [ocupado, ponOcupado] = useState(false);
  const pasa = async s => { ponOcupado(true); ponYa(await pasaMontaje(c.id, s)); ponOcupado(false); };
  if (c.enBeagu) return <><span class="estado e-ok">En Brutos</span><button onClick={abreBeagu}>Abrir Brutos</button></>;
  if (!listo) return null;
  return ya ? <div class="ojo pasar" role="alert"><p>En Brutos ya hay otro guion de montaje de este vídeo: «{ya}». Si lo cambias, guardo una copia del de allí.</p><div class="acc"><button class="pri" disabled={ocupado} onClick={() => pasa(true)}>Cambiarlo por este</button><button onClick={() => ponYa(null)}>Dejar el de allí</button></div></div>
    : <button disabled={ocupado} onClick={() => pasa(false)}>{ocupado ? 'Pasándolo…' : 'Pasar a Brutos'}</button>;
}

const llano = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), mmss = t => `${Math.floor(Math.round(t) / 60)}:${String(Math.round(t) % 60).padStart(2, '0')}`;
/** la ventana de lo grabado: qué se ve y qué se dice en cada bruto */
export function Grabado({ c, cierra }) {
  const [g, ponG] = useState(null), [mal, ponMal] = useState(null), [q, ponQ] = useState(''), huella = notas.value.get(c.nota)?.huella;
  useEffect(() => { api(`beagu/${canal.value.id}/grabado?nota=${encodeURIComponent(c.nota)}`).then(r => { ponG(r); ponMal(null); }).catch(e => ponMal(e.message)); }, [c.nota, huella]);
  const b = llano(q.trim()), sale = p => !b || (p.frases || []).some(f => llano(f.t).includes(b)), brutos = (g?.brutos || []).map(x => ({ ...x, planos: x.planos.filter(sale) })).filter(x => x.planos.length);
  return <Ventana cierra={cierra} nombre={tituloDe(c)}>{() => <>
    <span class="clase">Lo grabado</span><h2>{tituloDe(c)}</h2>
    {mal ? <p class="mal" role="alert">{mal}</p> : !g ? <p>Abriendo…</p> : <><p class="ayuda">{g.resumen.replaceAll('\n', ' ')}</p>
      <input type="search" class="busca" aria-label="Buscar en lo que dices" placeholder="Buscar en lo que dices" value={q} onInput={e => ponQ(e.target.value)} />
      <div class="lectura brutos">{g.voces && !b ? <section><h3>Tu voz en off</h3>{g.voces.map(v => <p key={v.nombre}><strong>{v.nombre}</strong> {v.nuevo || v.sinOir ? 'Falta escucharlo en Brutos.' : v.texto || 'No se oye voz.'}</p>)}</section> : null}{brutos.map(x => <section key={x.corto}><h3>Bruto {x.corto} <small>{[x.hora && `a las ${x.hora}`, `dura ${mmss(x.dur)}`].filter(Boolean).join(', ')}</small></h3>
        {x.planos.map(p => <div class="plano" key={p.id}><img src={p.mini} alt="" loading="lazy" /><div><span class="cuando">{mmss(p.de)}–{mmss(p.a)} · {g.tipos[p.tipo]}{p.elegido ? ' · ✂ trozo elegido' : p.fav ? ' · ★ favorito' : ''}</span>
          {p.privado ? <p class="ojo">Puede ser algo privado. No se lo paso a Claude.</p> : p.sinVoz ? <p>Falta escucharlo.</p> : p.frases.length ? <p>{p.frases.map((f, i) => (f.falsa ? <s key={i} title="Lo repites después">{f.t} </s> : `${f.t} `))}</p> : null}</div></div>)}</section>)}
        {brutos.length ? null : <p>No lo dices en ningún bruto.</p>}</div></>}
    <div class="acc pie"><button onClick={abreBeagu}>Abrir Brutos</button><button onClick={cierra}>Cerrar</button></div></>}</Ventana>;
}

/** de qué vídeo se sacan los shorts */
export function DeLoGrabado() {
  const d = ventanaGrabado.value; if (!d) return null;
  const cierra = () => { ventanaGrabado.value = null; }, l = d.elige ? [...grabados.value.filter(n => n.corto), ...grabados.value.filter(n => n.hayVoz && !n.corto)] : grabados.value.filter(n => n.hayVoz); // para montar uno, primero las carpetas de los shorts sueltos
  return <Ventana cierra={cierra} nombre="De lo ya grabado">{() => <>
    <h2>{d.elige ? '¿De qué vídeo son los brutos?' : 'Shorts de lo ya grabado'}</h2><p>{d.elige ? 'Elige dónde está lo que has grabado para este short.' : 'Elige un vídeo y Claude busca en lo que ya grabaste.'} Salen los que ya has separado y escuchado en Brutos.{d.elige ? ' Si no está el tuyo, ábrelo y sepáralo allí.' : ''}</p>
    <div class="lista">{l.map(n => <button key={n.ruta} class="fila" onClick={() => { cierra(); if (d.elige) d.elige(n.ruta); else shortsDe(n.ruta, d.faltan, d.dias); }}><Fotos n={n} /><strong>{n.titulo}</strong><span>{n.resumen.split('\n')[0]}</span></button>)}</div>
    <div class="acc">{d.elige ? <button onClick={abreBeagu}>Abrir Brutos</button> : null}<button onClick={cierra}>Cerrar</button></div></>}</Ventana>;
}
