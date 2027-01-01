import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon } from './Icon.jsx';

/* Menú desplegable accesible (I8):
   - se abre con clic (o Intro / Espacio); ↓ desde el botón lo abre y entra en la primera opción;
   - ↑ ↓ ← → Inicio Fin recorren las opciones; Escape cierra y devuelve el foco al botón;
   - un clic fuera o Tab lo cierran.
   `items` = [{ label, onSelect?, kbd?, disabled?, checked?, items?, render?, wide?, title? } | { head }]
   (o una función que los devuelve al abrir; head = título de un apartado)
   o `render(close)` para un contenido propio con botones (p. ej. una rejilla).
   `iconOnly`: el botón solo enseña el icono y una flecha; `label` queda como nombre accesible y como `title`.
   `top`: botón de la barra de menús de arriba (34 px). */
function Menu({ label, icon = null, items = null, render = null, wide = false, iconOnly = false, top = false }) {
  const [open, setOpen] = useState(false);
  const [subIdx, setSubIdx] = useState(-1);
  const root = useRef(null), trigger = useRef(null), menu = useRef(null), focusFirst = useRef(false);
  const close = (refocus = false) => { setOpen(false); setSubIdx(-1); if (refocus) trigger.current.focus(); };
  const buttons = () => [...menu.current.querySelectorAll(':scope > button:not([disabled]), :scope > .menusubwrap > button:not([disabled]), :scope .icongrid button:not([disabled])')];

  // síncrono tras pintar: el clic fuera ya se detecta desde el primer instante en que el menú está abierto
  useLayoutEffect(() => {
    if (!open) return;
    if (focusFirst.current) { focusFirst.current = false; buttons()[0]?.focus(); }
    const outside = e => { if (!root.current.contains(e.target)) close(); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const onKeyDown = e => {
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); close(true); return; }
    if (e.target === trigger.current) {
      // Intro y Espacio ya abren con el clic nativo del botón; ↓ abre y entra en la primera opción
      if (!open && e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); focusFirst.current = true; setOpen(true); }
      else if (e.key === 'Enter') e.stopPropagation(); // Espacio ya abre con el clic nativo del botón al llegar con Tab
      else if (open && e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); buttons()[0]?.focus(); }
      return;
    }
    if (!open) return;
    // si el foco está dentro de un submenú, ← vuelve al botón padre y ↑/↓ recorren el submenú
    const subEl = document.activeElement?.closest('.menusub');
    if (subEl) {
      const subBtns = /** @type {HTMLElement[]} */ ([...subEl.querySelectorAll('button:not([disabled])')]), si = subBtns.indexOf(/** @type {HTMLElement} */ (document.activeElement));
      const goSub = j => { e.preventDefault(); e.stopPropagation(); subBtns[(j + subBtns.length) % subBtns.length]?.focus(); };
      if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); /** @type {HTMLElement | null} */ (subEl.closest('.menusubwrap')?.querySelector(':scope > button'))?.focus(); setSubIdx(-1); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { goSub(si + 1); return; }
      if (e.key === 'ArrowUp') { goSub(si - 1); return; }
      if (e.key === 'Home') { goSub(0); return; }
      if (e.key === 'End') { goSub(subBtns.length - 1); return; }
      if (e.key === 'Tab') { close(); return; }
      if (e.key === ' ' || e.key === 'Enter') e.stopPropagation();
      return;
    }
    const list = buttons(), i = list.indexOf(document.activeElement);
    const subWrap = /** @type {HTMLElement | null} */ (document.activeElement?.closest('.menusubwrap'));
    if (subWrap && e.key === 'ArrowRight') {
      e.preventDefault(); e.stopPropagation();
      const idx = Number(subWrap.dataset.subidx);
      setSubIdx(idx);
      requestAnimationFrame(() => /** @type {HTMLElement | null} */ (subWrap.querySelector('.menusub button:not([disabled])'))?.focus());
      return;
    }
    const go = j => { e.preventDefault(); e.stopPropagation(); list[(j + list.length) % list.length]?.focus(); };
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') go(i + 1);
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(list.length - 1);
    else if (e.key === 'Tab') close();
    else if (e.key === ' ' || e.key === 'Enter') e.stopPropagation(); // que el botón haga su clic sin que el editor use la tecla
  };

  const renderItem = (it, idx, onClose, inSub = false) => {
    if (it.head) return <p class="menuhead">{it.head}</p>;
    const hasSub = !!(it.items || it.render);
    if (hasSub) {
      const isSubOpen = subIdx === idx;
      const subItems = typeof it.items === 'function' ? (isSubOpen ? it.items() : []) : (it.items || []);
      return (
        <div class="menusubwrap" data-subidx={idx} onPointerEnter={() => !it.disabled && setSubIdx(idx)}>
          <button type="button" class="menuitem" role="menuitem" aria-haspopup="menu" aria-expanded={isSubOpen ? 'true' : 'false'} tabIndex={-1} disabled={!!it.disabled} title={it.title}
            onClick={() => !it.disabled && setSubIdx(idx)}>
            <span class="milabel">{it.label}</span>
            <Icon name="next" size={14} />
          </button>
          {isSubOpen && !it.disabled && (
            <div class={'menu menusub' + (it.wide ? ' wide' : '')} role="menu" aria-label={it.label}>
              {it.items
                ? subItems.map((sub, sidx) => renderItem(sub, sidx, onClose, true))
                : it.render(onClose)}
            </div>
          )}
        </div>
      );
    }
    return (
      <button type="button" class="menuitem" role={it.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'} aria-checked={it.checked !== undefined ? (it.checked ? 'true' : 'false') : undefined}
        tabIndex={-1} disabled={!!it.disabled} title={it.title} onPointerEnter={!inSub ? () => setSubIdx(-1) : undefined}
        onClick={() => { if (it.disabled) return; onClose(); it.onSelect && it.onSelect(); }}>
        <span class="milabel">
          {it.checked !== undefined && <span class={'micheck' + (it.checked ? ' on' : '')}><Icon name="check" size={13} /></span>}
          {it.label}
        </span>
        {it.kbd && <span class="mikbd">{it.kbd}</span>}
      </button>
    );
  };

  const list = open && items ? (typeof items === 'function' ? items() : items) : null;
  return (
    <div class="menuwrap" ref={root} onKeyDown={onKeyDown}>
      <button ref={trigger} class={'btn' + (iconOnly ? ' tool' : '') + (top ? ' menubtn' : '')} type="button" aria-haspopup="menu" aria-expanded={open ? 'true' : 'false'} aria-label={iconOnly ? label : undefined} title={iconOnly ? label : undefined} onClick={() => { setOpen(!open); setSubIdx(-1); }}>
        {icon && <Icon name={icon} />}{iconOnly ? <Icon name="chevron" size={12} /> : label}
      </button>
      {open && (
        <div ref={menu} class={'menu' + (wide ? ' wide' : '')} role="menu" aria-label={label}>
          {list
            ? list.map((it, idx) => renderItem(it, idx, () => close(true)))
            : render(() => close(true))}
        </div>
      )}
    </div>
  );
}

export { Menu };
