import { useState } from 'preact/hooks';
import { defectoDe } from '../../model/marca-piezas.js';
import { Field } from '../components/fields.jsx';

/* Formulario de una pieza de marca (Fase G.2 y H.2: Mi canal o Burbujas): sus campos (título, dato, lista…) con el texto de ejemplo del kit.
   Se muestra al insertarla; con «Insertar» devuelve { id: valor } y quien llama construye las capas. */
function MarcaForm({ pieza, onAccept, onCancel }) {
  const [v, setV] = useState({ ...defectoDe(pieza) });
  const set = (k, x) => setV(o => ({ ...o, [k]: x }));
  return (
    <form class="camposform marcaform" onSubmit={e => { e.preventDefault(); onAccept({ ...v }); }}>
      <p class="hint">{pieza.desc}</p>
      {pieza.campos.map((c, i) => (
        <Field label={c.etiqueta} title={c.ayuda}>
          {c.area
            ? <textarea id={'mc-' + c.id} rows={3} data-autofocus={i === 0 ? '' : undefined} value={v[c.id]} onInput={e => set(c.id, e.currentTarget.value)} />
            : <input type="text" id={'mc-' + c.id} data-autofocus={i === 0 ? '' : undefined} value={v[c.id]} onInput={e => set(c.id, e.currentTarget.value)} />}
          {c.ayuda && <small class="hint">{c.ayuda}</small>}
        </Field>
      ))}
      <div class="btnrow">
        <button class="btn primary" type="submit">Insertar</button>
        <button class="btn" type="button" onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}

export { MarcaForm };
