import { render } from 'preact';
import { DENTRO, abierta, canal, actual, aviso, buscador, deshacer, elegida, eligeArranque, empieza, error, guardado, pasado, pizarra, quita, ventanaAjustes, ventanaEstudio, ventanaGrabado, ventanaProgramas } from './estado.js';
import { Pizarra } from './Pizarra.jsx';
import { Chat } from './Chat.jsx';
import { Estado, Lista, NuevoVideo, Titulo, nuevoVideo, ventanaLista } from './Videos.jsx';
import { Buscador, Ficha } from './Ventanas.jsx';
import { Fechas, Franja, ventanaFechas } from './Shorts.jsx';
import { DeLoGrabado, FranjaVideo } from './Beagu.jsx';
import { Arranques } from './Montado.jsx';
import { Estudio } from './Estudio.jsx';
import { Ajustes } from './Ajustes.jsx';
import { FaltaAlgo, Programas } from './Programas.jsx';
import './estilos.css';

const GUARDADO = { si: 'Guardado', no: 'Guardando…', fallo: 'No se ha podido guardar. Lo sigo intentando.' };

function App() {
  if (error.value) return <div class="inicio" role="alert"><h1>No he podido abrir la pizarra</h1><p>{error.value}</p><button class="pri" onClick={() => location.reload()}>Probar otra vez</button></div>;
  if (!canal.value && ventanaAjustes.value) return <Ajustes />;
  if (!pizarra.value) return <div class="inicio"><p>Abriendo la pizarra…</p></div>;
  return <>
    <header><Titulo /><Estado /><span class="hueco" />
      {guardado.value === 'conflicto' ? <span class="guardado fallo" role="alert">Has cambiado esta pizarra en otra ventana. <button onClick={() => location.reload()}>Ver la última</button></span> : <span class={`guardado ${guardado.value}`} role="status">{GUARDADO[guardado.value]}</span>}
      <button onClick={deshacer} disabled={!pasado.value.length}>Deshacer</button><FaltaAlgo /><button onClick={() => { ventanaAjustes.value = true; }}>Ajustes</button></header>
    <Franja /><FranjaVideo /><div class="cuerpo"><Chat key={`c-${actual.value}`} /><Pizarra key={actual.value} /></div><Ficha /><Buscador /><Lista /><NuevoVideo /><Fechas /><DeLoGrabado /><Arranques /><Estudio /><Ajustes /><Programas />
    {aviso.value ? <div class="aviso" role="status"><span>{aviso.value.texto}</span>{aviso.value.deshacer ? <button onClick={deshacer}>Deshacer</button> : null}</div> : null}
  </>;
}
addEventListener('keydown', e => {
  if (abierta.value || buscador.value || ventanaLista.value || nuevoVideo.value || ventanaFechas.value || ventanaGrabado.value || eligeArranque.value || ventanaEstudio.value || ventanaAjustes.value || ventanaProgramas.value || e.target.closest?.('input,textarea,video,select')) return;
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); deshacer(); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && elegida.value) quita(elegida.value);
  else if (e.key === 'Escape') elegida.value = null;
});
// al irse a otra pestaña de Vortex Factory, los vídeos sueltan su conexión (el navegador solo abre 6); al volver, siguen donde estaban
const sueltos = new Map();
if (DENTRO) addEventListener('message', e => {
  if (e.origin !== location.origin || e.source !== parent) return;
  if (e.data?.vortex === 'oculta') for (const v of document.querySelectorAll('video[src]')) { sueltos.set(v, [v.getAttribute('src'), v.currentTime]); v.pause(); v.removeAttribute('src'); v.load(); }
  else if (e.data?.vortex === 'visible') { for (const [v, [src, t]] of sueltos) if (v.isConnected && !v.getAttribute('src')) { v.src = src; if (t) v.addEventListener('loadedmetadata', () => { v.currentTime = t; }, { once: true }); } sueltos.clear(); }
});
render(<App />, document.getElementById('app'));
empieza();
