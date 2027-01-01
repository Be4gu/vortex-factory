import { FX_DEF, FX_LIST } from '../../engine/anim.js';
import { layerLabel } from '../../engine/layers.js';
import { BZ_DEFAULT } from '../../engine/keys.js';
import { uid } from '../../core/base.js';
import { Check, Field, Num, Range, Row, Section, Select } from '../components/fields.jsx';

/* ============================================================
   Pestaña Animación · «Movimiento avanzado»: lo que añaden las capacidades nuevas del motor
   pivote propio (transform-origin) · curva propia (cubic-bezier) de entrada y de salida · efectos puntuales (pulsar, campanilla, pop con giro, saltito)
   · contenedores de grupo (una forma que compone como un solo elemento las capas que están «dentro»)
   ============================================================ */
const pct = v => Math.round(v * 100) + '%';
/** campo que lee y escribe L[k] con un valor por defecto cuando la capa no lo tiene */
const fb = (L, k, d) => ({ get v() { return L[k] ?? d; }, set v(x) { L[k] = x; } });
/** una de las 4 cifras de una curva propia (L[k] = [x1, y1, x2, y2]) */
const bzNum = (L, k, i) => ({ get v() { return (Array.isArray(L[k]) ? L[k] : BZ_DEFAULT)[i]; }, set v(x) { const a = Array.isArray(L[k]) ? [...L[k]] : [...BZ_DEFAULT]; a[i] = x; L[k] = a; } });
/** campo de un efecto de la lista L.fx */
const fxNum = (f, k, d) => ({ get v() { return f[k] ?? d; }, set v(x) { f[k] = x; } });

function ExtraAnimSection({ ed, L, p, on }) {
  if (L.type === 'audio') return null;
  // en un texto sin nada avanzado se esconde (la pestaña Animación del texto se ve entera sin scroll); las demás capas y las que ya lo usan lo muestran
  if (L.type === 'text' && !(L.pivX != null || L.pivY != null || (L.fx && L.fx.length) || L.cont || L.en || L.inEase === 'bezier' || L.outEase === 'bezier')) return null;
  const layers = ed.doc.layers, conts = layers.filter(C => C.cont && C !== L);
  const fx = Array.isArray(L.fx) ? L.fx : [];
  const setFx = list => { if (list.length) L.fx = list; else delete L.fx; on(true, true); };
  const parent = { get v() { return L.en || ''; }, set v(x) { if (x) L.en = x; else delete L.en; } };
  const isCont = { get v() { return !!L.cont; }, set v(on_) { if (on_) { L.cont = 'g' + uid().slice(0, 4); L.px = L.x; L.py = L.y; } else { delete L.cont; delete L.px; delete L.py; } } };
  return (
    <Section key="avanzado" title="Movimiento avanzado">
      <Row cols={2}>
        <Field label="Pivote X" title="Pivote horizontal (50% = centro)"><Range o={fb(L, 'pivX', .5)} k="v" id={p + 'pvx'} min={0} max={1} step={.01} fmt={pct} on={on} /></Field>
        <Field label="Pivote Y" title="Pivote vertical (50% = centro)"><Range o={fb(L, 'pivY', .5)} k="v" id={p + 'pvy'} min={0} max={1} step={.01} fmt={pct} on={on} /></Field>
      </Row>
      {L.inEase === 'bezier' && <Field label="Curva entrada" title="Curva de entrada (cubic-bezier)">
        <Row cols={4}>{[0, 1, 2, 3].map(i => <Num o={bzNum(L, 'inBz', i)} k="v" id={p + 'inbz' + i} aria-label={'Curva de entrada: ' + ['x1', 'y1', 'x2', 'y2'][i]} min={i % 2 ? -2 : 0} max={i % 2 ? 3 : 1} step={.05} on={on} />)}</Row>
      </Field>}
      {L.outEase === 'bezier' && <Field label="Curva salida" title="Curva de salida (cubic-bezier)">
        <Row cols={4}>{[0, 1, 2, 3].map(i => <Num o={bzNum(L, 'outBz', i)} k="v" id={p + 'outbz' + i} aria-label={'Curva de salida: ' + ['x1', 'y1', 'x2', 'y2'][i]} min={i % 2 ? -2 : 0} max={i % 2 ? 3 : 1} step={.05} on={on} />)}</Row>
      </Field>}
      <div class="fxlist">
        {fx.map((f, i) => (
          <div class="fxrow" key={i}>
            <Row cols={2}>
              <Field label="Efecto"><Select o={f} k="tipo" id={p + 'fxt' + i} list={FX_LIST} on={on} /></Field>
              <Field label="Inicio" title="Empieza a los (s)"><Num o={fxNum(f, 'at', 0)} k="v" id={p + 'fxa' + i} min={0} max={3600} step={.05} unit="s" on={on} aria-label="Empieza a los (s)" /></Field>
            </Row>
            <Row cols={3}>
              <Field label="Duración" title="Dura (s)"><Num o={fxNum(f, 'dur', FX_DEF[f.tipo].dur)} k="v" id={p + 'fxd' + i} min={.05} max={120} step={.05} unit="s" on={on} aria-label="Dura (s)" /></Field>
              <Field label="Repeticiones" title="Veces (0 = sin fin)"><Num o={fxNum(f, 'rep', 1)} k="v" id={p + 'fxr' + i} min={0} max={1000} step={1} on={on} aria-label="Veces (0 = sin fin)" /></Field>
              <Field label="Intensidad"><Num o={fxNum(f, 'amt', FX_DEF[f.tipo].amt)} k="v" id={p + 'fxi' + i} min={-1000} max={1000} step={.05} on={on} /></Field>
            </Row>
            <button class="btn small" type="button" onClick={() => setFx(fx.filter((_, j) => j !== i))}>Eliminar efecto</button>
          </div>
        ))}
        <button class="btn small" type="button" id={p + 'fxadd'} onClick={() => setFx([...fx, { tipo: 'press', at: 0 }])}>+ Efecto puntual</button>
      </div>
      {L.type === 'shape' && <Check o={isCont} k="v" id={p + 'cont'} label="Contenedor de grupo" title="Es un contenedor de grupo (compone las capas de dentro como una sola)" aria-label="Es un contenedor de grupo (compone las capas de dentro como una sola)" on={on} rebuild />}
      {conts.length > 0 && !L.cont && <Field label="Grupo contenedor" title="Dentro del grupo"><Select o={parent} k="v" id={p + 'en'} list={[['', 'Ninguno'], ...conts.map(C => [C.cont, layerLabel(C)])]} on={on} aria-label="Dentro del grupo" /></Field>}
    </Section>
  );
}

export { ExtraAnimSection };
