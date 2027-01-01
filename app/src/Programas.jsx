// Los programas que usa la app: cuáles hay, cuáles faltan y el botón que los prepara. Sale sola la primera vez que falta alguno.
import { useEffect, useState } from 'preact/hooks';
import { api, avisa, canal, programas, ventanaProgramas } from './estado.js';
import { Ventana } from './Ventanas.jsx';

const peso = b => (b < 1e6 ? 'menos de 1 MB' : b < 1e9 ? `${Math.round(b / 1e6)} MB` : `${(b / 1e9).toFixed(1).replace('.', ',')} GB`), MODELOS = [['ligero', 'Ligero: rápido, se equivoca más'], ['preciso', 'Preciso: el mejor, pero tarda más']];
const pide = lista => api('programas', 'POST', { lista }).catch(e => avisa(e.message));

function Uno({ p, modelo, ponModelo, grafica, ponGrafica, hayGrafica }) {
  const escuchar = p.id === 'escuchar', total = escuchar ? p.pesos[modelo] + (grafica ? p.pesos.grafica : 0) : p.bytes, k = p.va ? Math.min(100, Math.round(100 * p.va.hecho / p.va.total)) : 0;
  return <li class={p.hay ? 'hay' : ''}><div class="que"><strong>{p.nombre}</strong>{p.opcional ? <small> · opcional</small> : null}<p>{p.para}</p><small>Con {p.de}, de su página oficial.</small></div>
    <div class="estado">{p.hay && !p.va ? <span class="listo">Listo</span> : p.va ? <><progress max="100" value={k} aria-label={`${p.nombre}: ${p.va.que}`} /><small>{p.va.que === 'Bajando' ? `${peso(p.va.hecho)} de ${peso(p.va.total)}` : `${p.va.que}…`}</small></> : p.espera ? <small>En cola</small> : <button onClick={() => pide([{ id: p.id, modelo, grafica }])} aria-label={`Preparar: ${p.nombre}`}>Preparar ({peso(total)})</button>}</div>
    {escuchar && !p.hay && !p.va && !p.espera ? <fieldset><legend>Qué modelo</legend>{MODELOS.map(([v, t]) => <label key={v}><input type="radio" name="modelo" checked={modelo === v} onChange={() => ponModelo(v)} />{t} ({peso(p.pesos[v])})</label>)}{hayGrafica ? <label><input type="checkbox" checked={grafica} onChange={e => ponGrafica(e.target.checked)} />Usar mi tarjeta NVIDIA, que va mucho más deprisa ({peso(p.pesos.grafica)} más)</label> : null}</fieldset> : null}
    {p.mal ? <p class="mal" role="alert">{p.mal}</p> : null}</li>;
}
function Lista({ cierra }) {
  const [modelo, ponModelo] = useState('ligero'), [grafica, ponGrafica] = useState(false), e = programas.value;
  useEffect(() => { api('programas').then(r => { programas.value = r; }, x => avisa(x.message)); }, []);
  if (!e) return <><h2>Programas que usa</h2><p>Mirando qué hay en tu ordenador…</p></>;
  const falta = e.lista.filter(p => !p.hay && !p.opcional && !p.va && !p.espera), total = falta.reduce((s, p) => s + (p.id === 'escuchar' ? p.pesos[modelo] + (grafica ? p.pesos.grafica : 0) : p.bytes), 0), va = e.lista.some(p => p.va);
  return <div class="programas"><h2>Programas que usa</h2><p>{falta.length || va ? 'La app los necesita para trabajar con tus vídeos. Se bajan una sola vez y puedes seguir usándola mientras tanto.' : 'Está todo listo.'}</p>
    <div class="acc">{falta.length > 1 ? <button class="pri" onClick={() => pide(falta.map(p => ({ id: p.id, modelo, grafica })))}>Preparar todo ({peso(total)})</button> : null}{va ? <button onClick={() => api('programas/para', 'POST', {})}>Parar</button> : null}<button onClick={cierra}>{falta.length || va ? 'Seguir sin esperar' : 'Cerrar'}</button></div>
    <ul><li class={e.claude ? 'hay' : ''}><div class="que"><strong>Claude Code</strong><p>Escribe los guiones contigo y monta los vídeos.</p><small>Es de Anthropic. Se instala aparte y hace falta una cuenta de pago de Claude o una clave de API.</small></div><div class="estado">{e.claude ? <span class="listo">Listo</span> : <a class="boton" href="https://code.claude.com/docs/en/setup" target="_blank" rel="noreferrer">Cómo instalarlo</a>}</div></li>
      {e.lista.map(p => <Uno key={p.id} {...{ p, modelo, ponModelo, grafica, ponGrafica, hayGrafica: e.grafica }} />)}</ul>
    {e.windows && e.lista.some(p => p.id === 'escuchar' && !p.hay) ? <p class="nota">Para la transcripción, Windows te pedirá permiso para instalar un componente de Microsoft.</p> : null}</div>;
}
export function Programas() {
  if (!canal.value || !ventanaProgramas.value) return null; const cierra = () => { ventanaProgramas.value = false; try { localStorage.setItem('programas-visto', '1'); } catch { /* nada */ } };
  return <Ventana cierra={cierra} nombre="Programas que usa">{() => <Lista cierra={cierra} />}</Ventana>;
}
/** arriba, mientras se prepara algo o si falta lo imprescindible */
export function FaltaAlgo() {
  const e = programas.value; if (!e || e.sinBeagu) return null; const p = e.lista.find(x => x.va), faltan = e.lista.filter(x => !x.hay && !x.opcional).length; if (!p && !faltan && e.claude) return null;
  return <button class="falta-algo" onClick={() => { ventanaProgramas.value = true; }}>{p ? `Preparando: ${Math.round(100 * p.va.hecho / p.va.total)} %` : faltan ? `Faltan programas` : 'Falta Claude Code'}</button>;
}
