import { useState } from 'preact/hooks';
import { uid } from '../../core/base.js';
import { canvasFromSource, registerCanvas } from '../../services/images.js';
import { Field, FileBtn } from '../components/fields.jsx';

/* Formulario corto de un grupo de la biblioteca con campos editables (J.4).
   Se muestra al insertarlo; con «Insertar» devuelve { id: valor } y quien llama aplica los valores a las capas. */
async function photoId(file) {
  const bmp = await createImageBitmap(file), cv = canvasFromSource(bmp); bmp.close && bmp.close();
  return registerCanvas(cv, 'lib-foto-' + uid()); // el prefijo «lib-» es el que dejan pasar las capas de elementos
}
function CamposForm({ g, onAccept, onCancel }) {
  const [vals, setVals] = useState(() => Object.fromEntries(g.campos.map(c => [c.id, c.tipo === 'imagen' ? '' : c.valor])));
  const [names, setNames] = useState({});
  const set = (id, v) => setVals(o => ({ ...o, [id]: v }));
  const accept = () => onAccept(Object.fromEntries(Object.entries(vals).filter(([, v]) => v !== '')));
  return (
    <form class="camposform" onSubmit={e => { e.preventDefault(); accept(); }}>
      {g.campos.map((c, i) => (
        <Field label={c.etiqueta}>
          {c.tipo === 'texto' && <input type="text" id={'cmp-' + c.id} data-autofocus={i === 0 ? '' : undefined} value={vals[c.id]} onInput={e => set(c.id, e.currentTarget.value)} />}
          {c.tipo === 'color' && <input type="color" id={'cmp-' + c.id} value={vals[c.id]} onInput={e => set(c.id, e.currentTarget.value)} />}
          {c.tipo === 'imagen' && (
            <div class="btnrow">
              <FileBtn id={'cmp-' + c.id} accept="image/*" label="Elegir foto…" onChange={async e => {
                const f = e.currentTarget.files && e.currentTarget.files[0]; if (!f) return;
                try { set(c.id, await photoId(f)); setNames(o => ({ ...o, [c.id]: f.name })); } catch (err) { setNames(o => ({ ...o, [c.id]: 'No se ha podido abrir esa foto' })); }
              }} />
              <span class="hint">{names[c.id] || 'Se queda la foto del elemento'}</span>
            </div>
          )}
        </Field>
      ))}
      <div class="btnrow">
        <button class="btn primary" type="submit">Insertar</button>
        <button class="btn" type="button" onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}

export { CamposForm };
