import { useLayoutEffect, useRef } from 'preact/hooks';
import { drawLayer } from '../../engine/layers.js';
import { sinMovimiento } from '../dom.js';

const S = 44; // diámetro del sticker de muestra, en px de pantalla

/* Un icono de sticker dibujado como en el lienzo (sobre su círculo de color).
   El nombre sale en un aviso al pasar el ratón o con el foco, y entonces el icono se anima. */
function IconSwatch({ id, label, fill, pressed, menuitem, onPick, onDragStart }) {
  const cv = useRef(null), anim = useRef({ raf: 0, t0: 0 });
  const paint = (t = 0) => {
    const c = cv.current; if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), n = Math.round(S * dpr);
    if (c.width !== n) c.width = c.height = n;
    const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, S, S);
    drawLayer(x, { type: 'sticker', icon: id, fill, size: S, x: S / 2, y: S / 2, shadow: false }, t);
  };
  const stop = () => { cancelAnimationFrame(anim.current.raf); anim.current.raf = 0; paint(0); };
  const start = () => {
    if (sinMovimiento() || anim.current.raf) return;
    anim.current.t0 = performance.now();
    const loop = now => { paint((now - anim.current.t0) / 1000); anim.current.raf = requestAnimationFrame(loop); };
    anim.current.raf = requestAnimationFrame(loop);
  };
  useLayoutEffect(() => { paint(0); return () => cancelAnimationFrame(anim.current.raf); }, [id, fill]);
  const btn = (
    <button type="button" data-tip={label} aria-label={label}
      {...(menuitem ? { role: 'menuitem', tabIndex: -1 } : { 'aria-pressed': pressed ? 'true' : 'false' })}
      onClick={onPick} onPointerEnter={start} onPointerLeave={stop} onFocus={start} onBlur={stop}>
      <canvas ref={cv} aria-hidden="true" style={`width:${S}px;height:${S}px`} />
    </button>
  );
  return onDragStart ? <span class="iconswatch" draggable onDragStart={e => onDragStart(e, id)}>{btn}</span> : btn;
}

/** Rejilla de iconos. list = [[id, nombre, descripción?]]; menuitem = dentro de un Menu (navegación con flechas). */
function IconGrid({ list, fill = '#22D3C5', current = null, menuitem = false, onPick, onDragStart = null }) {
  return (
    <div class="icongrid">
      {list.map(([id, label, desc]) => <IconSwatch key={id} id={id} label={desc ? `${label}: ${desc}` : label} fill={fill}
        pressed={id === current} menuitem={menuitem} onPick={() => onPick(id)} onDragStart={onDragStart} />)}
    </div>
  );
}

export { IconGrid };
