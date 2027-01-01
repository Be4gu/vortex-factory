import { h, render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Dialog } from './components/Dialog.jsx';

/* Ayuda y atajos: un único modal para toda la app (botón «i» de la barra superior o tecla «?»).
   Los atajos están agrupados por contexto y salen de los manejadores de teclado reales. */

/** [contexto, [[teclas, qué hace], ...]] */
/** @type {[string, string[][]][]} */
const ATAJOS = [
  ['General', [
    ['?', 'Abrir esta ayuda'], ['Ctrl+E', 'Exportar'], ['Ctrl+Z', 'Deshacer'], ['Ctrl+Y / Ctrl+Mayús+Z', 'Rehacer'],
    ['Esc', 'Cerrar un diálogo o menú; en el editor, quitar la selección'], ['Intro / Esc (en el nombre del proyecto)', 'Aceptar / descartar el cambio de nombre'],
  ]],
  ['Capas y lienzo', [
    ['Ctrl+D', 'Duplicar la selección'], ['Supr / Retroceso', 'Eliminar la selección'], ['Ctrl+A', 'Seleccionar todo'],
    ['Ctrl+G / Ctrl+Mayús+G', 'Agrupar / desagrupar'], ['Flechas', 'Mover la capa 1 px (Mayús: 10 px)'],
    ['Mayús + clic', 'Añadir o quitar una capa de la selección'], ['Alt + clic', 'Seleccionar la capa de debajo'],
    ['Clic derecho', 'Elegir entre las capas bajo el puntero'], ['Doble clic en un texto', 'Escribirlo sobre el lienzo'],
    ['Mayús al arrastrar', 'Sin imán al centro ni ángulos fijos al girar'], ['Alt+↑ / Alt+↓ (lista de capas)', 'Cambiar el orden de la capa'],
    ['↑ / ↓ (lista de capas)', 'Pasar a la capa anterior o siguiente (Supr la elimina)'], ['Capa bloqueada', 'No se mueve, no se gira ni se borra hasta que se desbloquea'],
    ['Ctrl+V', 'Pegar una imagen del portapapeles'],
  ]],
  ['Editor de animación', [
    ['Espacio', 'Reproducir o pausar (al marcar tiempos, fija el siguiente)'], ['J / K / L', 'Atrás / pausa / adelante (repetir J o L dobla la velocidad, hasta 4×)'],
    [', / .', 'Un fotograma atrás / adelante (Mayús: un segundo; sin capa seleccionada, también ← →)'],
    ['I / O / X', 'Marcar entrada y salida del tramo; X lo quita'], ['M', 'Poner una marca en el cabezal'],
    ['Ctrl+Alt+L', 'Vincular o desvincular audio y vídeo'],
  ]],
  ['Línea de tiempo', [
    ['Q / W', 'Recortar el principio / el final de la capa hasta el cabezal'], ['C', 'Cortar la capa en el cabezal'], ['T', 'Poner una transición en el corte más cercano'],
    ['Arrastrar un clip', 'Moverlo en el tiempo y entre pistas'], ['Mayús al arrastrar una barra', 'Sin imán a otras barras ni al cabezal'],
    ['Ctrl + rueda', 'Acercar o alejar la línea de tiempo'], ['+ / -', 'Acercar / alejar la línea de tiempo (en torno al cabezal)'],
    ['Mayús+Z', 'Ajustar: toda la animación a lo ancho'], ['Arrastrar en la regla', 'Moverse por la animación'],
    ['Clic derecho en un clip o una pista', 'Menú con más acciones'],
    ['Tab (en la línea de tiempo)', 'Entrar en los clips: ← → pasan al de al lado, ↑ ↓ cambian de pista'], ['Intro (en un clip)', 'Seleccionarlo (Mayús: sumarlo a la selección)'],
    ['V', 'Ver lo cortado: el material del original fuera de cada clip, rayado y con su onda; entre dos cortes seguidos, lo que se quitó'],
    ['Arrastrar un borde hacia lo rayado', 'Recuperar material del original (o quitar más)'], ['Alt + arrastrar la unión de dos clips del mismo archivo', 'Mover el corte de los dos a la vez sin cambiar la duración (roll)'],
    ['Botón Ripple', 'Al alargar o acortar un clip por un borde, los de detrás se desplazan'],
    ['Alt+← / Alt+→ (en un clip)', 'Moverlo un fotograma (Mayús: un segundo)'], ['← / → (en el cabezal)', 'Un fotograma atrás o adelante (Mayús: un segundo)'],
    ['← → Inicio Fin (en una pestaña)', 'Pasar a la pestaña de al lado'],
  ]],
  ['Brutos', [
    ['Flechas', 'Pasar de un plano a otro'], ['Espacio', 'Ver o pausar el plano'], ['1 a 5', 'Cambiar el plano de grupo'], ['F / X', 'Favorito / descartar'],
  ]],
  ['Miniatura', [
    ['Ctrl + rueda', 'Acercar o alejar el lienzo'], ['Rueda (con zoom)', 'Mover la vista (Mayús: en horizontal)'],
    ['Espacio + arrastrar / rueda pulsada', 'Mover la vista'],
  ]],
  ['Menús y campos', [
    ['↑ ↓ ← →', 'Moverse por las opciones de un menú'], ['Inicio / Fin', 'Primera / última opción'], ['Intro', 'Elegir la opción'],
    ['↑ / ↓ (en un campo numérico)', 'Cambiar el valor (Mayús: de 10 en 10)'], ['Flechas, Inicio, Fin (en un separador de paneles)', 'Cambiar el tamaño del panel'],
  ]],
];

/** @type {[string, string[]][]} */
const COMO = [
  ['Brutos', [
    'Elige el vídeo y pulsa «Separar los brutos»: la app parte cada vídeo en planos y los agrupa. Los originales no se tocan.',
    'Marca como favoritos los planos que tienen que salir. Después pídele a Claude los tres ganchos y el guion: aparecen en «Gancho y guion», donde los ves y eliges uno.',
  ]],
  ['Miniaturas', [
    'Arrastra o pega (Ctrl+V) fotos en el lienzo; si hay un hueco punteado, la foto va a él.',
    'La vista pequeña de debajo del lienzo es cómo se verá en la página de inicio de YouTube. «Revisar la miniatura» la muestra en varios tamaños y da avisos de lo que suele fallar: son consejos, decides tú.',
    'Puedes tener hasta 3 variantes (A, B y C) para «Probar y comparar» de YouTube. Expórtalas juntas desde «Exportar» y súbelas a esa herramienta.',
    'YouTube acepta miniaturas de hasta 2 MB. Si el PNG pesa más, usa JPG.',
    '«Empezar desde plantilla» crea una miniatura nueva; la actual queda guardada en «Mis miniaturas».',
    'Al quitar el fondo de una foto, lo que se pinta en rojo es lo que se elimina. Si sale al revés (se quita a la persona y se deja el fondo), pulsa «Invertir».',
  ]],
  ['Animaciones', [
    '«Empezar desde plantilla» crea una animación nueva con un gráfico guiado; la actual queda guardada en «Mis animaciones».',
    'Con fondo transparente, exporta el WebM con transparencia o la secuencia PNG (sin fondo) para conservar la transparencia en DaVinci. Con fondo croma, aplica «3D Keyer» o «Delta Keyer» sobre el verde.',
    'Una imagen de fondo se guarda en este navegador y se conserva al recargar.',
  ]],
  ['Exportar', [
    'El vídeo se genera más rápido que el tiempo real cuando el navegador lo permite, y puedes cambiar de pestaña mientras tanto; si no, se graba en tiempo real.',
    'La secuencia PNG sale fotograma a fotograma y, sin fondo, conserva la transparencia: en DaVinci impórtala desde el Media Pool y entra como un solo clip. El WebM con transparencia es un solo archivo: arrástralo al Media Pool o a Premiere.',
    'La cola de exportación permite añadir cada variante con los ajustes de arriba (formato, tamaño, fps, tramo y fondo); se exportan una detrás de otra y entre una y otra puedes cambiar de formato o de proyecto.',
    'En 4K el vídeo tarda más y la secuencia PNG pesa mucho.',
  ]],
  ['Medios y capas', [
    'Importa tus vídeos, audios y fotos (o suéltalos en la ventana) y arrástralos al lienzo o a la línea de tiempo.',
    'Un audio y un vídeo vinculados se mueven, recortan, cortan y borran juntos.',
    'Para unir dos vídeos con una transición, pégalos en la misma pista y pulsa el «+» que sale en el corte (o la tecla T). No cambia los tiempos ni el sonido.',
    'El tramo I/O se repite al reproducir y se puede exportar solo.',
    'En «Medios» y «Capas», mientras no haya nada, solo verás «Sin medios» o «Sin capas»: añade un texto, una imagen o una forma desde la barra de arriba, o importa tus archivos.',
  ]],
];

/** minúsculas y sin tildes, para buscar sin fijarse en ellas */
const plano = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function Ayuda({ onClose }) {
  const [q, setQ] = useState(''), caja = useRef(null);
  // «/» salta al buscador, como en otras webs (si no se está ya escribiendo en un campo)
  useEffect(() => {
    const f = e => { if (e.key === '/' && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); caja.current?.focus(); } };
    document.addEventListener('keydown', f); return () => document.removeEventListener('keydown', f);
  }, []);
  const n = plano(q).trim(), ok = (...t) => !n || plano(t.join(' ')).includes(n);
  const atajos = ATAJOS.map(([ctx, filas]) => /** @type {[string, string[][]]} */ ([ctx, ok(ctx) ? filas : filas.filter(([k, d]) => ok(k, d))])).filter(([, f]) => f.length);
  const como = COMO.map(([sec, items]) => /** @type {[string, string[]]} */ ([sec, ok(sec) ? items : items.filter(t => ok(t))])).filter(([, i]) => i.length);
  return (
    <Dialog title="Ayuda y atajos" onClose={onClose}>
      <input ref={caja} class="helpsearch" type="search" data-autofocus aria-label="Buscar en la ayuda" placeholder="Buscar un atajo o una explicación…  ( / )" value={q} onInput={e => setQ(e.currentTarget.value)} />
      <div class="helpbody">
        {!atajos.length && !como.length && <p class="hint">Nada coincide con «{q}».</p>}
        {atajos.length > 0 && <section aria-labelledby="help-atajos">
          <h3 id="help-atajos">Atajos de teclado</h3>
          <div class="helpcols">
            {atajos.map(([ctx, filas]) => (
              <div class="helpgroup" key={ctx}>
                <h4>{ctx}</h4>
                <table class="shortcuts"><tbody>
                  {filas.map(([k, d]) => <tr key={k}><th scope="row"><kbd>{k}</kbd></th><td>{d}</td></tr>)}
                </tbody></table>
              </div>
            ))}
          </div>
        </section>}
        {como.length > 0 && <section aria-labelledby="help-como">
          <h3 id="help-como">Cómo funciona</h3>
          <div class="helpcols">
            {como.map(([sec, items]) => (
              <div class="helpgroup" key={sec}>
                <h4>{sec}</h4>
                <ul>{items.map(t => <li key={t}>{t}</li>)}</ul>
              </div>
            ))}
          </div>
        </section>}
      </div>
    </Dialog>
  );
}

let host = null;
function closeHelp() { if (host) render(null, host); }
/** abre el modal de ayuda (si ya está abierto, no hace nada) */
function openHelp() {
  if (!host) { host = document.createElement('div'); host.className = 'dialoghost'; document.body.append(host); }
  if (host.querySelector('dialog[open]')) return;
  render(<Ayuda onClose={closeHelp} />, host);
}

export { openHelp, closeHelp };
