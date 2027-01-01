import { useLayoutEffect, useRef } from 'preact/hooks';
import { Icon } from './Icon.jsx';

let seq = 0;

/* Diálogo modal sobre <dialog> nativo (I9):
   - el resto de la página queda inerte y el foco no puede salir;
   - al abrirse, el foco va al primer elemento marcado con data-autofocus (o al primero que se pueda enfocar);
   - Escape, el botón Cerrar o un clic fuera llaman a onClose (el clic fuera solo cuenta si también se pulsó fuera: arrastrar una selección de texto hasta el fondo no cierra);
   - al cerrarse, el foco vuelve al elemento que lo abrió. */
/** @param {{ title: string, onClose: () => void, children?: any }} props */
function Dialog({ title, onClose, children }) {
  const ref = useRef(null), id = useRef('dlg-' + ++seq).current, pulsadoFuera = useRef(false);
  useLayoutEffect(() => {
    const d = ref.current, opener = document.activeElement;
    d.showModal();
    document.dispatchEvent(new CustomEvent('cs-dialog', { detail: { open: true } })); // la animación se pausa mientras haya un diálogo
    /** @type {HTMLElement | null} */
    const first = d.querySelector('[data-autofocus]') || d.querySelector('.modalcard > :not(.modalhead) button, .modalcard > :not(.modalhead) [tabindex], .modalcard input') || d.querySelector('button');
    first?.focus();
    return () => { document.dispatchEvent(new CustomEvent('cs-dialog', { detail: { open: false } })); if (d.open) d.close(); if (opener instanceof HTMLElement && opener.isConnected) opener.focus(); };
  }, []);
  return (
    <dialog ref={ref} class="dialog" aria-labelledby={id}
      onCancel={e => { e.preventDefault(); onClose(); }}
      onPointerDown={e => { pulsadoFuera.current = e.target === ref.current; }}
      onClick={e => { const fuera = e.target === ref.current && pulsadoFuera.current; pulsadoFuera.current = false; if (fuera) onClose(); }}>
      <div class="modalcard">
        <div class="modalhead">
          <h2 id={id}>{title}</h2>
          <button class="btn icon" type="button" aria-label="Cerrar" onClick={onClose}><Icon name="close" /></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export { Dialog };
