import { useEffect, useRef, useState } from 'preact/hooks';
import { NumInput } from './NumInput.jsx';

/* ---------- campos de los paneles (Preact) ----------
   Convención: cada campo edita o[k]. `on(commit, rebuild)` es el aviso al módulo:
   commit=false mientras se escribe o se arrastra (solo redibujar), commit=true al confirmar. */

/* memoria de secciones abiertas/cerradas para la selección actual (se conserva al cambiar de pestaña del inspector) */
let secMemory = new Map();
function resetSectionMemory() { secMemory = new Map(); }

/** sección plegable; recuerda si está abierta mientras siga la misma selección (sin keepOpen) */
function Section({ title, open = false, children }) {
  const [isOpen, setOpen] = useState(() => (secMemory.has(title) ? secMemory.get(title) : open));
  return (
    <details class="sec" open={isOpen} onToggle={e => { const v = e.currentTarget.open; secMemory.set(title, v); setOpen(v); }}>
      <summary>{title}</summary>
      <div class="secbody">{children}</div>
    </details>
  );
}
const Field = ({ label, title = undefined, children }) => <label class="field" title={title}><span class="flabel">{label}</span>{children}</label>;
const Row = ({ cols = 2, children }) => <div class="row" style={`--cols:${cols}`}>{children}</div>;

function Text({ o, k, id, on, multiline = false, placeholder = undefined, 'aria-label': ariaLabel = undefined }) {
  const props = { id, 'aria-label': ariaLabel, value: o[k] ?? '', placeholder, onInput: e => { o[k] = e.currentTarget.value; on(false); }, onChange: () => on(true) };
  return multiline ? <textarea rows={3} {...props} /> : <input type="text" {...props} />;
}
function Num({ o, k, id, on, min = -1e9, max = 1e9, unit = '', step = 1, 'aria-label': ariaLabel = undefined }) {
  return <NumInput id={id} ariaLabel={ariaLabel} value={o[k]} unit={unit} min={min} max={max} step={step} onInput={v => { o[k] = v; on(false); }} onCommit={b => on(true, false, b === true)} />;
}
function Color({ o, k, id, on, 'aria-label': ariaLabel = undefined }) {
  return <input type="color" id={id} aria-label={ariaLabel} value={o[k] || '#ffffff'} onInput={e => { o[k] = e.currentTarget.value; on(false); }} onChange={() => on(true)} />;
}
/** list = [[valor, texto], …] */
function Select({ o, k, id, list, on, numeric = false, 'aria-label': ariaLabel = undefined }) {
  return (
    <select id={id} aria-label={ariaLabel} value={String(o[k])} onChange={e => { o[k] = numeric ? parseFloat(e.currentTarget.value) : e.currentTarget.value; on(true, true); }}>
      {list.map(([v, l]) => <option value={String(v)}>{l}</option>)}
    </select>
  );
}
function Check({ o, k, id, label, on, rebuild = false, title = undefined, ...rest }) {
  return (
    <label class="check" title={title}>
      <input type="checkbox" id={id} checked={!!o[k]} aria-label={rest['aria-label'] || (typeof label === 'string' ? label : undefined)} onChange={e => { o[k] = e.currentTarget.checked; on(true, rebuild); }} />
      {label}
    </label>
  );
}
/** deslizador con el valor a la derecha (fmt da el texto) */
function Range({ o, k, id, min, max, step, fmt, on, 'aria-label': ariaLabel = undefined }) {
  const [v, setV] = useState(o[k]);
  const teclado = useRef(false); // el último cambio vino de una flecha: las seguidas cuentan como un solo paso de deshacer
  useEffect(() => setV(o[k]), [o[k]]);
  return (
    <div class="rangeval">
      <input type="range" id={id} aria-label={ariaLabel} onKeyDown={() => { teclado.current = true; }} onPointerDown={() => { teclado.current = false; }} min={min} max={max} step={step} value={v} style={{ "--p": (max > min ? Math.min(1, Math.max(0, (v - min) / (max - min))) : 0) }}
        onInput={e => { o[k] = parseFloat(e.currentTarget.value); setV(o[k]); on(false); }} onChange={() => on(true, false, teclado.current)} />
      <output>{fmt(v)}</output>
    </div>
  );
}

/* selector de archivo con el estilo de la app (L.7): el <input type="file"> nativo queda transparente encima de un botón normal */
const FileBtn = ({ id, accept, label = 'Elegir archivo…', ariaLabel = undefined, onChange }) => (
  <span class="btn filebtn"><input type="file" id={id} accept={accept} aria-label={ariaLabel} onChange={onChange} />{label}</span>
);
export { Section, resetSectionMemory, Field, Row, Text, Num, Color, Select, Check, Range, FileBtn };
