import { useLayoutEffect, useRef } from 'preact/hooks';

/* Menú contextual en la posición del puntero (clic derecho).
   items = [{ label, onSelect, current? }]. Flechas, Inicio/Fin, Escape, clic fuera o scroll lo cierran. */
function ContextMenu({ x, y, title, items, onClose }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const m = ref.current, r = m.getBoundingClientRect();
    // que no se salga de la ventana
    m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
    m.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
    (m.querySelector('[aria-current="true"]') || m.querySelector('button'))?.focus();
    const outside = e => { if (!m.contains(e.target)) onClose(false); };
    const scroll = () => onClose(false);
    document.addEventListener('pointerdown', outside, true); window.addEventListener('scroll', scroll, true);
    return () => { document.removeEventListener('pointerdown', outside, true); window.removeEventListener('scroll', scroll, true); };
  }, []);
  const onKeyDown = e => {
    const list = [...ref.current.querySelectorAll('button')], i = list.indexOf(document.activeElement);
    const go = j => { e.preventDefault(); e.stopPropagation(); list[(j + list.length) % list.length].focus(); };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(list.length - 1);
    else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); onClose(true); }
    else e.stopPropagation(); // Intro / Espacio: el clic del botón; que el editor no use la tecla
  };
  return (
    <div ref={ref} class="menu ctxmenu" role="menu" aria-label={title} style={`position:fixed;left:${x}px;top:${y}px`} onKeyDown={onKeyDown}>
      <p class="menuhead">{title}</p>
      {items.map(it => (
        <button type="button" role="menuitem" tabIndex={-1} aria-current={it.current ? 'true' : undefined}
          onClick={() => { onClose(false); it.onSelect(); }}>{it.label}{it.current ? ' · seleccionada' : ''}</button>
      ))}
    </div>
  );
}

export { ContextMenu };
