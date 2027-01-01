import { dec } from '../../core/base.js';
import { FONT_LIST } from '../../engine/fonts.js';
import { ICON_LIST } from '../../engine/icons.js';
import { NODE_SHAPES, pctOf } from '../../engine/templates.js';
import { Check, Color, Field, Num, Range, Row, Section, Select, Text } from '../components/fields.jsx';

/* ============================================================
   CAMPOS DE DATOS Y ANIMACIÓN DE «FASES» Y «TABLA DE EJERCICIOS» (I2.1)
   Componentes reutilizables en el inspector (pestañas Capa y Animación)
   y en Gráficos guiados hasta su retirada en I2.3.
   ============================================================ */

function FasesDataSections({ k, p, on, onMark = null, onTitle = null, openTitle = false }) {
  const addPhase = () => {
    const last = k.phases[k.phases.length - 1], n = k.phases.length + 1;
    k.phases.push({
      label: 'FASE ' + String(n).padStart(2, '0'),
      name: 'NUEVA FASE',
      detail: '',
      color: ['#7C8CFF', '#8BE36B', '#22D3C5', '#FFB020', '#FF4D6D'][n % 5],
      shape: last?.shape || 'esfera',
      icon: 'montana',
      start: (Number.isFinite(last?.start) ? last.start : 1) + .75,
    });
    on(true, true);
  };
  const swap = (i, j) => { const a = k.phases; [a[i], a[j]] = [a[j], a[i]]; on(true, true); };
  return (
    <>
      <Section key="f-titulo" title="Título" open={openTitle}>
        <Check o={k} k="showTitle" id={p + 'st'} label="Mostrar título" on={on} />
        <Field label="Título"><Text o={k} k="title" id={p + 'title'} on={(c, r) => { on(c, r); onTitle?.(); }} /></Field>
        <Field label="Subtítulo"><Text o={k} k="subtitle" id={p + 'sub'} on={on} /></Field>
        <Check o={k} k="highlightLast" id={p + 'hl'} label="Color final" title="Última palabra con los colores de las fases" aria-label="Última palabra con los colores de las fases" on={on} />
        <Field label="Tipografía" title="Tipografía de títulos"><Select o={k} k="font" id={p + 'font'} list={FONT_LIST} on={on} aria-label="Tipografía de títulos" /></Field>
      </Section>
      <Section key="f-fases" title={`Fases (${k.phases.length})`} open>
        {k.phases.map((ph, i) => (
          <div class="item">
            <div class="itemhead">
              <strong><span class="dot" style={`background:${ph.color}`} />{ph.name || 'Fase'}</strong>
              <div class="btnrow tight">
                <button class="btn small" type="button" disabled={i === 0} title="Subir fase" aria-label="Subir fase" onClick={() => swap(i, i - 1)}>↑</button>
                <button class="btn small" type="button" disabled={i === k.phases.length - 1} title="Bajar fase" aria-label="Bajar fase" onClick={() => swap(i, i + 1)}>↓</button>
                <button class="btn danger" type="button" disabled={k.phases.length <= 1} onClick={() => { k.phases.splice(i, 1); on(true, true); }}>Eliminar</button>
              </div>
            </div>
            <Row cols={2}>
              <Field label="Etiqueta"><Text o={ph} k="label" id={`${p}${i}-label`} on={on} /></Field>
              <Field label="Nombre"><Text o={ph} k="name" id={`${p}${i}-name`} on={on} /></Field>
            </Row>
            <Field label="Detalle" title="Detalle (opcional)"><Text o={ph} k="detail" id={`${p}${i}-detail`} on={on} /></Field>
            <Row cols={3}>
              <Field label="Color"><Color o={ph} k="color" id={`${p}${i}-color`} on={on} /></Field>
              <Field label="Forma"><Select o={ph} k="shape" id={`${p}${i}-shape`} list={NODE_SHAPES} on={on} /></Field>
              <Field label="Icono"><Select o={ph} k="icon" id={`${p}${i}-icon`} list={ICON_LIST} on={on} /></Field>
            </Row>
            <Row cols={2}><Field label="Aparece"><Num o={ph} k="start" id={`${p}${i}-start`} on={c => on(c, c)} min={0} unit="s" step={.1} /></Field><div /></Row>
          </div>
        ))}
        <div class="btnrow">
          <button class="btn" type="button" disabled={k.phases.length >= 5} onClick={addPhase}>Añadir fase</button>
          <button class="btn" type="button" title="Repartir cada 0,75 s" onClick={() => { k.phases.forEach((ph, i) => { ph.start = Math.round((1 + i * .75) * 100) / 100; }); on(true, true); }}>Repartir cada 0,75 s</button>
          {onMark && <button class="btn" type="button" title="«Marcar tiempos» reproduce la animación y saca cada fase cuando pulsas Espacio" onClick={onMark}>Marcar tiempos en directo</button>}
        </div>
      </Section>
    </>
  );
}

function FasesAnimFields({ k, p, on }) {
  return (
    <>
      <Field label="Velocidad" title="Velocidad de entrada"><Range o={k} k="speed" id={p + 'speed'} min={.5} max={2} step={.05} fmt={v => dec(v, 2) + '×'} on={on} aria-label="Velocidad de entrada" /></Field>
      <Field label="Permanencia" title="Tiempo en pantalla antes de salir"><Range o={k} k="hold" id={p + 'hold'} min={1} max={15} step={.5} fmt={v => dec(v, 1) + ' s'} on={on} aria-label="Tiempo en pantalla antes de salir" /></Field>
      <Row cols={2}>
        <Check o={k} k="orbit" id={p + 'orbit'} label="Órbita 3D" title="Órbita 3D alrededor de las esferas" aria-label="Órbita 3D alrededor de las esferas" on={on} />
        <Check o={k} k="outro" id={p + 'outro'} label="Salida final" title="Animación de salida al final" aria-label="Animación de salida al final" on={on} />
      </Row>
    </>
  );
}

function TablaDataSections({ k, p, on, onMark = null, onTitle = null, openTitle = false }) {
  const addRow = () => {
    const last = k.rows[k.rows.length - 1];
    k.rows.push({ name: 'Nuevo ejercicio', a: 100, b: 90, pct: 90, start: (Number.isFinite(last?.start) ? last.start : 1) + 3 });
    on(true, true);
  };
  const swap = (i, j) => { const a = k.rows; [a[i], a[j]] = [a[j], a[i]]; on(true, true); };
  const recalcRow = (r, i, commit) => {
    r.pct = r.a > 0 ? Math.round(r.b / r.a * 100) : 0;
    const pctEl = /** @type {HTMLInputElement | null} */ (document.getElementById(`${p}${i}-pct`));
    if (pctEl && document.activeElement !== pctEl) pctEl.value = String(r.pct);
    on(commit, commit);
  };
  return (
    <>
      <Section key="t-textos" title="Textos y colores" open={openTitle}>
        <Field label="Título"><Text o={k} k="title" id={p + 'title'} on={(c, r) => { on(c, r); onTitle?.(); }} /></Field>
        <Field label="Subtítulo"><Text o={k} k="subtitle" id={p + 'sub'} on={on} /></Field>
        <Row cols={2}><Field label="Columna sana"><Text o={k} k="colA" id={p + 'ca'} on={on} /></Field><Field label="Columna operada"><Text o={k} k="colB" id={p + 'cb'} on={on} /></Field></Row>
        <Row cols={2}><Field label="Color sana"><Color o={k} k="colorA" id={p + 'cla'} on={on} /></Field><Field label="Color operada"><Color o={k} k="colorB" id={p + 'clb'} on={on} /></Field></Row>
        <Row cols={2}><Field label="Color «llega»"><Color o={k} k="colorOk" id={p + 'clok'} on={on} /></Field><Field label="Color «no llega»"><Color o={k} k="colorBad" id={p + 'clbad'} on={on} /></Field></Row>
        <Row cols={2}><Field label="Unidad"><Text o={k} k="unit" id={p + 'unit'} on={on} /></Field><Field label="Objetivo"><Num o={k} k="threshold" id={p + 'thr'} on={on} min={0} max={200} unit="%" /></Field></Row>
        <Field label="Tipografía" title="Tipografía de títulos"><Select o={k} k="font" id={p + 'font'} list={FONT_LIST} on={on} aria-label="Tipografía de títulos" /></Field>
      </Section>
      <Section key="t-filas" title={`Filas (${k.rows.length})`} open>
        {k.rows.map((r, i) => (
          <div class="item">
            <div class="itemhead">
              <strong><span class="dot" style={`background:${pctOf(r) >= k.threshold ? k.colorOk : k.colorBad}`} />{r.name || 'Fila'}</strong>
              <div class="btnrow tight">
                <button class="btn small" type="button" disabled={i === 0} title="Subir fila" aria-label="Subir fila" onClick={() => swap(i, i - 1)}>↑</button>
                <button class="btn small" type="button" disabled={i === k.rows.length - 1} title="Bajar fila" aria-label="Bajar fila" onClick={() => swap(i, i + 1)}>↓</button>
                <button class="btn danger" type="button" disabled={k.rows.length <= 1} onClick={() => { k.rows.splice(i, 1); on(true, true); }}>Eliminar</button>
              </div>
            </div>
            <Field label="Ejercicio"><Text o={r} k="name" id={`${p}${i}-name`} on={on} /></Field>
            <Row cols={3}>
              <Field label="A"><Num o={r} k="a" id={`${p}${i}-a`} on={c => recalcRow(r, i, c)} min={0} unit={k.unit} /></Field>
              <Field label="B"><Num o={r} k="b" id={`${p}${i}-b`} on={c => recalcRow(r, i, c)} min={0} unit={k.unit} /></Field>
              <Field label="B / A"><Num o={r} k="pct" id={`${p}${i}-pct`} on={c => on(c, c)} min={0} unit="%" /></Field>
            </Row>
            <Row cols={2}><Field label="Aparece"><Num o={r} k="start" id={`${p}${i}-start`} on={c => on(c, c)} min={0} unit="s" step={.1} /></Field><div /></Row>
          </div>
        ))}
        <div class="btnrow">
          <button class="btn" type="button" disabled={k.rows.length >= 8} onClick={addRow}>Añadir fila</button>
          <button class="btn" type="button" title="Calcular % automático" onClick={() => { k.rows.forEach(r => { r.pct = r.a > 0 ? Math.round(r.b / r.a * 100) : 0; }); on(true, true); }}>Calcular % automático</button>
          <button class="btn" type="button" title="Repartir cada 3 s" onClick={() => { k.rows.forEach((r, i) => { r.start = Math.round((1.2 + i * 3) * 100) / 100; }); on(true, true); }}>Repartir cada 3 s</button>
          {onMark && <button class="btn" type="button" title="Con «Marcar tiempos» pones tu audio y pulsas Espacio justo cuando empiezas a hablar de cada ejercicio" onClick={onMark}>Marcar tiempos en directo</button>}
        </div>
      </Section>
    </>
  );
}

function TablaAnimFields({ k, p, on }) {
  return (
    <>
      <Row cols={2}>
        <Check o={k} k="focus" id={p + 'focus'} label="Resaltar fila" title="Resaltar la fila de la que estás hablando" aria-label="Resaltar la fila de la que estás hablando" on={on} />
        <Check o={k} k="summary" id={p + 'sum'} label="Resumen final" title="Resumen final (cuántos llegan al objetivo)" aria-label="Resumen final (cuántos llegan al objetivo)" on={on} />
      </Row>
      <Row cols={2}>
        <Field label="Permanencia" title="Tiempo en pantalla al final"><Range o={k} k="hold" id={p + 'hold'} min={1} max={15} step={.5} fmt={v => dec(v, 1) + ' s'} on={on} aria-label="Tiempo en pantalla al final" /></Field>
        <Check o={k} k="outro" id={p + 'outro'} label="Salida final" title="Animación de salida al final" aria-label="Animación de salida al final" on={on} />
      </Row>
    </>
  );
}

export { FasesDataSections, FasesAnimFields, TablaDataSections, TablaAnimFields };
