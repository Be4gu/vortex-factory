import { h } from 'preact';
import { useState } from 'preact/hooks';
import { KITS_LISTA, editablesDe, hayCambios, kit, kitActivo, kitDeDoc, kitJson, reiniciarKit, setKit } from '../../model/marca.js';
import { Field } from '../components/fields.jsx';

/* «Archivo > Kit de marca…» (Fase G.1 y H.1): el kit del proyecto (si el proyecto lleva otro), sus colores editables y el @usuario del canal, guardados en este navegador por kit.
   Elegir otro kit cambia el kit del proyecto abierto y el activo. Lo que se cree después (estilos rápidos, texto nuevo, plantillas de miniatura, piezas de marca, subtítulos) sale con estos valores;
   lo que ya está en un proyecto no cambia. */
/* kits que ya no se ofrecen (29/12/2026): solo salen si el proyecto abierto ya los lleva */
const KITS_RETIRADOS = new Set(['burbujas']);
const USUARIO = /^@[\w.]{1,30}$/;

/** @param {{ ed?: any, onClose: () => void }} props */
function KitMarca({ ed, onClose }) {
  const [id, setId] = useState(() => (ed && ed.motion ? kitDeDoc(ed.doc) : kitActivo())), [k, setK] = useState(() => kit(id)), [, otra] = useState(0);
  const cambiar = (clave, valor) => { setKit({ [clave]: valor }, id); setK(kit(id)); otra(n => n + 1); };
  const elegir = nuevo => { if (ed) ed.setKitProyecto(nuevo); else setKit({}, nuevo); setId(nuevo); setK(kit(nuevo)); };
  const usuarioOk = USUARIO.test(k.usuario);
  return (
    <div class="camposform kitmarca">
      <Field label="Kit de marca">
        <select id="kit-elegir" value={id} onChange={e => elegir(e.currentTarget.value)}>
          {KITS_LISTA.filter(o => o.id === id || !KITS_RETIRADOS.has(o.id)).map(o => <option value={o.id}>{o.nombre}</option>)}
        </select>
      </Field>
      <p class="hint">Los colores y el usuario de {kitJson(id).nombre}. Lo que crees a partir de ahora (texto, formas, plantillas de miniatura, elementos rápidos, piezas de marca y subtítulos) saldrá con ellos. Lo que ya está en un proyecto no cambia.</p>
      {editablesDe(id).map(([clave, nombre]) => (
        <Field label={nombre}>
          <span class="btnrow"><input type="color" id={'kit-' + clave} value={k[clave]} onInput={e => cambiar(clave, e.currentTarget.value)} /><code>{k[clave]}</code></span>
        </Field>
      ))}
      <Field label="Usuario">
        <input type="text" id="kit-usuario" value={k.usuario} onInput={e => { const v = e.currentTarget.value.trim(); setK(o => ({ ...o, usuario: v })); if (USUARIO.test(v)) { setKit({ usuario: v }, id); otra(n => n + 1); } }} aria-invalid={!usuarioOk} />
        {!usuarioOk && <small class="hint">Empieza por @ y lleva letras, números, puntos o guiones bajos.</small>}
      </Field>
      <div class="btnrow">
        <button class="btn" type="button" id="kit-reiniciar" disabled={!hayCambios(id)} onClick={() => { reiniciarKit(id); setK(kit(id)); otra(n => n + 1); }}>Volver a los valores del kit</button>
        <button class="btn primary" type="button" onClick={onClose}>Listo</button>
      </div>
    </div>
  );
}

/** abre el diálogo en un editor (el que se ve) */
function abrirKitMarca(ed) { ed.showVModal('Kit de marca', h(KitMarca, { ed, onClose: () => ed.closeModal() })); }

export { KitMarca, abrirKitMarca };
