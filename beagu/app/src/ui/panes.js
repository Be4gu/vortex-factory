import { clamp } from '../core/base.js';
import { LS } from '../services/db.js';
import { el } from './dom.js';

/* ============================================================
   PANELES (armazón I1.1): divisores arrastrables entre las columnas y encima de la línea de tiempo.
   Las medidas se guardan en localStorage, en 'beagu-studio-paneles', con un objeto por módulo:
   { miniaturas: { left, right }, motion: { left, right, tl } } (px; sin valor = la medida por defecto).
   El CSS aplica los límites con clamp() (también al cambiar el tamaño de la ventana); aquí se limitan
   igual al arrastrar o con las flechas. Los divisores solo se ven a partir de 1280 px de ancho.
   ============================================================ */
const KEY = 'beagu-studio-paneles';
const STEP = 16; // px por pulsación de flecha

const readAll = () => { const v = LS.get(KEY, {}); return v && typeof v === 'object' ? v : {}; };
function loadPanes(mod) { const v = readAll()[mod]; return v && typeof v === 'object' ? { ...v } : {}; }
function savePanes(mod, v) { const all = readAll(); all[mod] = v; LS.set(KEY, all); }

/** alto útil de `host` (sin su relleno) */
function innerHeight(host) { const cs = getComputedStyle(host); return host.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom); }
/* el alto de la fila de la línea de tiempo (var(--tl-h)) se resuelve contra la suma de las pistas de la rejilla,
   que es innerHeight(host) menos los 6 px del propio divisor horizontal */
function gridHeight(host) { return Math.max(0, innerHeight(host) - 6); }

/* Medidas de cada divisor:
   - prop: variable CSS que lleva la medida (en .ed-main);
   - axis: 'x' (columna, se arrastra en horizontal) o 'y' (línea de tiempo, en vertical);
   - sign: +1 si al mover el divisor a la derecha / abajo crece el panel, -1 si encoge. */
const SPECS = {
  left: { prop: '--pane-left', axis: 'x', sign: 1, min: () => 200, max: () => 420, def: () => 260, label: 'Ancho de la columna izquierda' },
  right: { prop: '--pane-right', axis: 'x', sign: -1, min: () => 300, max: () => 520, def: () => 340, label: 'Ancho del inspector' },
  tl: { prop: '--pane-tl', axis: 'y', sign: -1, min: () => 140, max: h => Math.max(140, Math.round(h * .6)), def: h => Math.round(h * .32), label: 'Alto de la línea de tiempo' },
};

/**
 * Divisores de un módulo.
 * @param {{ mod: string, host: HTMLElement, targets: Record<string, HTMLElement>, onChange?: () => void }} o
 *   host = el contenedor con la rejilla (lleva las variables CSS); targets = el panel que mide cada divisor
 */
function makePanes({ mod, host, targets, onChange = () => {} }) {
  let vals = loadPanes(mod);
  const splitters = {};
  const isHidden = key => !!(vals.hidden && vals.hidden[key]);
  const size = key => { const r = targets[key].getBoundingClientRect(); return Math.round(SPECS[key].axis === 'x' ? r.width : r.height); };
  const limits = key => { const s = SPECS[key], h = gridHeight(host); return [s.min(h), s.max(h), s.def(h)]; };
  /* aria-valuenow, -min y -max con la medida que se ve */
  const announce = key => {
    const sp = splitters[key]; if (!sp) return;
    const [lo, hi] = limits(key);
    sp.setAttribute('aria-valuemin', String(lo)); sp.setAttribute('aria-valuemax', String(hi)); sp.setAttribute('aria-valuenow', String(size(key)));
  };
  const apply = () => {
    for (const key in SPECS) {
      if (vals[key] == null) host.style.removeProperty(SPECS[key].prop);
      else host.style.setProperty(SPECS[key].prop, vals[key] + 'px');
      host.classList.toggle('hide-' + key, isHidden(key));
    }
    onChange();
    for (const key in splitters) announce(key);
    requestAnimationFrame(() => { for (const key in splitters) announce(key); });
  };
  const set = (key, v, save = true) => {
    const [lo, hi] = limits(key);
    vals[key] = Math.round(clamp(v, lo, hi)); apply();
    if (save) savePanes(mod, vals);
  };
  const reset = key => { delete vals[key]; savePanes(mod, vals); apply(); };
  const toggleVisible = key => {
    const h = { ...(vals.hidden || {}) };
    if (h[key]) delete h[key]; else h[key] = true;
    if (Object.keys(h).length) vals.hidden = h; else delete vals.hidden;
    savePanes(mod, vals); apply();
  };
  const getTab = (group, def) => (vals.tabs && vals.tabs[group]) || def;
  const setTab = (group, val) => {
    vals.tabs = { ...(vals.tabs || {}), [group]: val };
    savePanes(mod, vals);
  };

  for (const key of Object.keys(targets)) {
    const s = SPECS[key];
    const sp = el('div', { class: 'splitter ' + (s.axis === 'x' ? 'sx' : 'sy'), 'data-pane': key, role: 'separator', tabindex: 0,
      'aria-orientation': s.axis === 'x' ? 'vertical' : 'horizontal', 'aria-label': s.label,
      title: 'Arrastra para cambiar el tamaño (o usa las flechas). Doble clic: medida por defecto' });
    sp.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault(); sp.setPointerCapture(e.pointerId); sp.classList.add('dragging');
      const p0 = s.axis === 'x' ? e.clientX : e.clientY, v0 = size(key);
      const mv = ev => set(key, v0 + s.sign * ((s.axis === 'x' ? ev.clientX : ev.clientY) - p0), false);
      const up = () => { sp.classList.remove('dragging'); sp.removeEventListener('pointermove', mv); sp.removeEventListener('pointerup', up); sp.removeEventListener('pointercancel', up); savePanes(mod, vals); };
      sp.addEventListener('pointermove', mv); sp.addEventListener('pointerup', up); sp.addEventListener('pointercancel', up);
    });
    sp.addEventListener('dblclick', () => reset(key));
    sp.addEventListener('keydown', e => {
      const fwd = s.axis === 'x' ? 'ArrowRight' : 'ArrowDown', back = s.axis === 'x' ? 'ArrowLeft' : 'ArrowUp';
      const [lo, hi] = limits(key);
      let v = null;
      if (e.key === fwd) v = size(key) + s.sign * STEP;
      else if (e.key === back) v = size(key) - s.sign * STEP;
      else if (e.key === 'Home') v = lo;
      else if (e.key === 'End') v = hi;
      if (v == null) return;
      e.preventDefault(); e.stopPropagation(); set(key, v);
    });
    sp.addEventListener('focus', () => announce(key));
    splitters[key] = sp;
  }
  window.addEventListener('resize', () => { for (const key in splitters) announce(key); });
  apply();
  return {
    splitters,
    isVisible: key => !isHidden(key),
    toggleVisible,
    getTab,
    setTab,
    /** todas las medidas, visibilidad y pestañas por defecto («Ver › Restablecer paneles») */
    resetAll() { vals = {}; savePanes(mod, vals); apply(); },
    get values() { return { ...vals }; },
  };
}

export { makePanes, loadPanes, KEY as PANES_KEY };
