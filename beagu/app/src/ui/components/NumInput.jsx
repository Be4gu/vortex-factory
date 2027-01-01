import { useRef } from 'preact/hooks';

const fmt = v => (Number.isFinite(v) ? String(Math.round(v * 100) / 100).replace('.', ',') : '');
const parse = s => parseFloat(String(s).replace(',', '.'));
const clampTo = (v, min, max) => Math.max(min, Math.min(max, v));
/* lo único que puede llevar un número escrito: cifras, coma, punto, signo y «e» */
const NO_NUM = /[^0-9.,+\-eE]/g;

/* Campo numérico (M16):
   - acepta coma o punto; muestra la unidad (px, s, °, %) dentro del campo;
   - ↑ / ↓ suman o restan `step`; con Mayús, 10 veces más;
   - lo que no sea número (letras, espacios…) se borra al teclearlo;
   - onInput(v) mientras se escribe (vista previa), onCommit() al confirmar (Intro, salir del campo o flechas);
   - al confirmar o salir, el texto se corrige: se limita a min/max y, si no es un número, vuelve al último valor;
   - Esc devuelve el valor que tenía al entrar en el campo;
   - role="spinbutton" con aria-valuenow/min/max.
   Es «no controlado»: el valor inicial se pone al montarlo y luego manda lo que escribe la persona
   (así el editor puede actualizarlo por id mientras se arrastra en el lienzo). */
function NumInput({ id, value, unit = '', min = -1e9, max = 1e9, step = 1, onInput, onCommit, ariaLabel = undefined }) {
  const ref = useRef(null);
  const start = useRef(NaN); // valor al entrar en el campo (para Esc)
  const last = useRef(NaN);  // último valor válido que llegó al modelo
  const decimals = (String(step).split('.')[1] || '').length;
  const showNow = (el, v) => { if (Number.isFinite(v)) el.setAttribute('aria-valuenow', String(v)); };
  /* deja en el campo un número bien escrito y dentro de los límites; devuelve ese número */
  const settle = el => {
    const v = parse(el.value), ok = Number.isFinite(v);
    const final = ok ? clampTo(v, min, max) : (Number.isFinite(last.current) ? last.current : parse(String(value)));
    const text = fmt(final);
    if (el.value !== text) el.value = text;
    showNow(el, final);
    return { final, ok };
  };
  return (
    <span class={'numfield' + (unit ? ' hasunit' : '')}>
      <input ref={ref} type="text" inputmode="decimal" id={id} aria-label={ariaLabel} value={fmt(value)} autocomplete="off"
        role="spinbutton" aria-valuemin={min > -1e9 ? min : undefined} aria-valuemax={max < 1e9 ? max : undefined} aria-valuenow={Number.isFinite(value) ? value : undefined}
        onFocus={e => { const v = parse(e.currentTarget.value); start.current = last.current = v; }}
        onInput={e => {
          const el = e.currentTarget, raw = el.value, clean = raw.replace(NO_NUM, '');
          if (clean !== raw) { // fuera lo que no sea número, sin mover el cursor
            const pos = el.selectionStart ?? raw.length, quitados = raw.slice(0, pos).length - raw.slice(0, pos).replace(NO_NUM, '').length;
            el.value = clean; try { el.setSelectionRange(pos - quitados, pos - quitados); } catch (err) { /* sin cursor */ }
          }
          const v = parse(clean);
          if (Number.isFinite(v)) { const c = clampTo(v, min, max); last.current = c; showNow(el, c); onInput(c); }
        }}
        onChange={e => { settle(e.currentTarget); onCommit(); }}
        onBlur={e => { settle(e.currentTarget); }}
        onKeyDown={e => {
          const el = e.currentTarget;
          if (e.key === 'Escape') { // devuelve el valor de antes de empezar a teclear
            if (!Number.isFinite(start.current) || parse(el.value) === start.current) return;
            e.preventDefault(); e.stopPropagation();
            el.value = fmt(start.current); last.current = start.current; showNow(el, start.current); onInput(start.current); onCommit();
            return;
          }
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
          e.preventDefault();
          const cur = parse(el.value);
          const k = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
          const v = clampTo(Number(((Number.isFinite(cur) ? cur : 0) + k).toFixed(Math.max(decimals, 2))), min, max);
          el.value = fmt(v); last.current = v; showNow(el, v); onInput(v); onCommit(true); // true: pulsación de ráfaga (se junta con las seguidas)
        }} />
      {unit && <span class="unit" aria-hidden="true">{unit}</span>}
    </span>
  );
}

export { NumInput };
