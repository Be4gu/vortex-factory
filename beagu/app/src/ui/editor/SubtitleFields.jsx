import { useState } from 'preact/hooks';
import { ajustarCuesAVoz, repartirPalabras } from '../../model/subtitles.js';
import { toast } from '../dom.js';
import { Color, Field, Num, Row, Section, Select, Text } from '../components/fields.jsx';

/* ============================================================
   INSPECTOR DE LA CAPA «SUBTÍTULOS» (Fase H.3)
   La lista de frases (texto, desde y hasta, en segundos desde el principio de la capa) y el resalte de la palabra que suena.
   La tipografía, el tamaño, los colores, la caja y la sombra son los de cualquier texto (TextProps).
   ============================================================ */
const PAGINA = 12; // frases por página: con cientos de ellas, mostrarlas todas haría lenta la lista
const HL_LIST = [['color', 'Cambia de color'], ['box', 'Caja detrás'], ['none', 'Sin resaltar']];
const r2 = v => Math.round(v * 100) / 100;

/* campos que, al cambiarse, mantienen las palabras de la frase dentro de sus tiempos */
const textoDe = c => ({ get v() { return c.texto; }, set v(x) { c.texto = x; c.palabras = repartirPalabras(x.replace(/\s+/g, ' ').trim(), c.desde, c.hasta); } });
const tiempoDe = (c, k) => ({
  get v() { return r2(c[k]); },
  set v(x) {
    const od = c.desde, oh = c.hasta, nd = k === 'desde' ? x : od, nh = k === 'hasta' ? x : oh;
    if (nh < nd + .05) return;
    const f = oh > od ? (nh - nd) / (oh - od) : 1; // las palabras se estiran con la frase
    c.palabras.forEach(w => { w.desde = r2(nd + (w.desde - od) * f); w.hasta = r2(nd + (w.hasta - od) * f); });
    c.desde = nd; c.hasta = nh;
  },
});

function CuesSection({ ed, L, p, on }) {
  const cues = L.cues || [];
  const aqui = Math.max(0, cues.findIndex(c => L.start + c.hasta > ed.T.t));
  const [desde, setDesde] = useState(Math.max(0, aqui - 1));
  const ini = Math.min(desde, Math.max(0, cues.length - 1)), fin = Math.min(cues.length, ini + PAGINA);
  const anyadir = () => {
    const t = Math.max(0, r2(ed.T.t - L.start)), sig = cues.find(c => c.desde > t), tope = sig ? sig.desde : t + 2, h = r2(Math.max(t + .3, Math.min(t + 2, tope)));
    const c = { desde: t, hasta: h, texto: 'Nueva frase', palabras: repartirPalabras('Nueva frase', t, h) };
    cues.push(c); cues.sort((a, b) => a.desde - b.desde); L.cues = cues; setDesde(Math.max(0, cues.indexOf(c) - 1)); on(true, true);
  };
  const ajustar = () => {
    const n = ajustarCuesAVoz(cues, L.voz || []);
    toast(n ? `Ajustadas a la voz ${n} ${n === 1 ? 'frase' : 'frases'}.` : 'Ya estaban ajustadas a la voz.', 4000);
    if (n) on(true, true);
  };
  return (
    <Section key="s-frases" title={`Frases (${cues.length})`} open>
      {L.fuente && (
        <div class="btnrow subfuente">
          <button class="btn small" type="button" disabled={!!ed.transc} title={`Vuelve a calcular las frases de la pista ${L.fuente.nombre || ''} con el montaje actual. Se conservan el estilo y las frases corregidas a mano.`} onClick={() => ed.updateSubtitles(L)}>Actualizar subtítulos ({L.fuente.nombre || 'pista'})</button>
        </div>
      )}
      {cues.slice(ini, fin).map((c, j) => {
        const i = ini + j, activa = ed.T.t >= L.start + c.desde && ed.T.t < L.start + c.hasta;
        return (
          <div class={'item' + (activa ? ' cue-on' : '')} key={i}>
            <div class="itemhead">
              <strong>{i + 1}.</strong>
              <div class="btnrow tight">
                <button class="btn small" type="button" title="Poner el cabezal al principio de esta frase" onClick={() => ed.seek(L.start + c.desde)}>Ir</button>
                <button class="btn danger" type="button" onClick={() => { cues.splice(i, 1); on(true, true); }}>Eliminar</button>
              </div>
            </div>
            <Field label="Texto"><Text o={textoDe(c)} k="v" id={`${p}c${i}-t`} on={(cm, r) => on(cm, r)} /></Field>
            <Row cols={2}>
              <Field label="Desde"><Num o={tiempoDe(c, 'desde')} k="v" id={`${p}c${i}-d`} on={(cm, r) => on(cm, r)} min={0} unit="s" step={.05} /></Field>
              <Field label="Hasta"><Num o={tiempoDe(c, 'hasta')} k="v" id={`${p}c${i}-h`} on={(cm, r) => on(cm, r)} min={0} unit="s" step={.05} /></Field>
            </Row>
          </div>
        );
      })}
      {cues.length > PAGINA && <div class="btnrow">
        <button class="btn small" type="button" disabled={ini === 0} onClick={() => setDesde(Math.max(0, ini - PAGINA))}>Anteriores</button>
        <span class="hint">{ini + 1}–{fin} de {cues.length}</span>
        <button class="btn small" type="button" disabled={fin >= cues.length} onClick={() => setDesde(fin)}>Siguientes</button>
      </div>}
      <div class="btnrow">
        <button class="btn" type="button" onClick={anyadir}>Añadir frase en el cabezal</button>
        <button class="btn" type="button" disabled={!(L.voz && L.voz.length)} title={L.voz && L.voz.length ? 'Acerca el principio y el final de cada frase a donde empieza y acaba la voz' : 'Esta capa no guarda dónde hay voz (solo las que crea «Transcribir»)'} onClick={ajustar}>Ajustar a la voz</button>
      </div>
    </Section>
  );
}

function HighlightSubtitles({ L, p, on }) {
  return (
    <Section key="s-resalte" title="Palabra que suena" open>
      <Row cols={2}>
        <Field label="Cómo"><Select o={{ get v() { return L.hlStyle || 'color'; }, set v(x) { L.hlStyle = x; if (x === 'box' && (!L.hlColor || L.hlColor === '#FFD400')) L.hlColor = '#E62117'; if (x === 'color' && L.hlColor === '#E62117') L.hlColor = '#FFD400'; } }} k="v" id={p + 'shl'} list={HL_LIST} on={on} /></Field>
        <Field label="Color"><Color o={{ get v() { return L.hlColor || '#FFD400'; }, set v(x) { L.hlColor = x; } }} k="v" id={p + 'shlc'} on={on} /></Field>
      </Row>
      <Field label="Partir líneas" title="Ancho antes de partir en líneas (px)"><Num o={{ get v() { return L.wrapW || 0; }, set v(x) { L.wrapW = x; } }} k="v" id={p + 'swrap'} on={on} min={0} max={4000} unit="px" step={10} aria-label="Ancho antes de partir en líneas (px)" /></Field>
    </Section>
  );
}

export { CuesSection, HighlightSubtitles };
