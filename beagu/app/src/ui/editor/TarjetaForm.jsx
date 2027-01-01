import { useState } from 'preact/hooks';
import { ESQUINAS, TARJETA_DEFECTO } from '../../model/motion-elements.js';
import { servidorUltimo } from '../../services/servidor.js';
import { Field } from '../components/fields.jsx';
import { SfxPicker } from './SfxPicker.jsx';

/* Formulario de «Tarjeta vídeo anterior» (P.7): título, miniatura (una foto de Medios), esquina y colores.
   Se muestra al insertarla; con «Insertar» devuelve los valores y quien llama construye las capas. */
function TarjetaForm({ ed, sfx = null, onAccept, onCancel }) {
  const fotos = ((ed.doc && ed.doc.media) || []).filter(m => m.kind === 'image');
  const [v, setV] = useState({ ...TARJETA_DEFECTO, sonido: sfx ? sfx.archivo : null });
  const set = (k, x) => setV(o => ({ ...o, [k]: x }));
  return (
    <form class="camposform" onSubmit={e => { e.preventDefault(); onAccept({ ...v, miniatura: v.miniatura || null }); }}>
      <Field label="Título"><input type="text" id="tj-titulo" data-autofocus="" value={v.titulo} onInput={e => set('titulo', e.currentTarget.value)} /></Field>
      <Field label="Miniatura" title={fotos.length ? undefined : 'Importa antes la foto en el panel Medios'}>
        <select id="tj-miniatura" value={v.miniatura || ''} onChange={e => set('miniatura', e.currentTarget.value)}>
          <option value="">{fotos.length ? 'Sin foto (hueco para ponerla)' : 'Sin fotos en Medios (hueco para ponerla)'}</option>
          {fotos.map(m => <option value={m.id}>{m.name}</option>)}
        </select>
      </Field>
      <Field label="Esquina">
        <select id="tj-esquina" value={v.esquina} onChange={e => set('esquina', e.currentTarget.value)}>
          {ESQUINAS.map(([k, l]) => <option value={k}>{l}</option>)}
        </select>
      </Field>
      <Field label="Color de la tarjeta"><input type="color" id="tj-color-tarjeta" value={v.colorTarjeta} onInput={e => set('colorTarjeta', e.currentTarget.value)} /></Field>
      <Field label="Color de acento"><input type="color" id="tj-color-acento" value={v.colorAcento} onInput={e => set('colorAcento', e.currentTarget.value)} /></Field>
      <Field label="Color del texto"><input type="color" id="tj-color-texto" value={v.colorTexto} onInput={e => set('colorTexto', e.currentTarget.value)} /></Field>
      {servidorUltimo() && <div class="field"><span class="flabel">Sonido</span><SfxPicker id="tj-sfx" valor={v.sonido} onPick={f => set("sonido", f)} /></div>}
      <div class="btnrow">
        <button class="btn primary" type="submit">Insertar</button>
        <button class="btn" type="button" onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}

export { TarjetaForm };
