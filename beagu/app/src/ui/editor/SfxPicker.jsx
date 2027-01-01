import { useEffect, useRef, useState } from 'preact/hooks';
import { listarSfx, urlSfx } from '../../services/sfx.js';
import { servidorUltimo } from '../../services/servidor.js';
import { Icon } from '../components/Icon.jsx';
import { Section } from '../components/fields.jsx';

/* Elegir un efecto de sonido (P.12): buscador sobre los nombres de los archivos de Epidemic Sound, escucharlo y elegirlo.
   valor = archivo elegido (o null); onPick(archivo | null). Sin servidor o sin la carpeta de efectos, lo explica. */
function SfxPicker({ valor, onPick, id = 'sfx' }) {
  const esActual = x => !!valor && (valor === x.archivo || valor === x.nombre); // valor: el archivo o el nombre del efecto
  const [q, setQ] = useState(''), [res, setRes] = useState(null), [suena, setSuena] = useState(null);
  const audio = useRef(null);
  useEffect(() => {
    const ctl = new AbortController(), t = setTimeout(() => listarSfx(q, ctl.signal).then(setRes), q ? 200 : 0);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q]);
  useEffect(() => () => { if (audio.current) audio.current.pause(); }, []);
  const oir = (e, archivo) => {
    e.preventDefault(); e.stopPropagation();
    if (audio.current) { audio.current.pause(); audio.current = null; }
    if (suena === archivo) { setSuena(null); return; }
    const a = new Audio(urlSfx(archivo)); audio.current = a; setSuena(archivo);
    a.onended = () => setSuena(s => (s === archivo ? null : s));
    a.play().catch(() => setSuena(null));
  };
  const lista = res ? res.efectos.slice(0, 60) : [];
  return (
    <div class="sfxpicker">
      <input type="search" id={id + '-q'} class="elemssearch" placeholder="Buscar efecto (pop, click, cámara…)" aria-label="Buscar efecto de sonido" value={q}
        onInput={e => setQ(e.currentTarget.value)} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.preventDefault(); }} />
      {res && !res.hay && <p class="hint">No encuentro tu carpeta de efectos. Dime cuál es en Pizarra › Ajustes.</p>}
      {res && res.hay && !lista.length && <p class="hint">Ningún efecto coincide.</p>}
      <ul class="sfxlist" aria-label="Efectos de sonido">
        <li><button type="button" class={'sfxitem' + (!valor ? ' on' : '')} aria-pressed={!valor} onClick={() => onPick(null)}>Sin sonido</button></li>
        {lista.map(x => (
          <li key={x.archivo}>
            <button type="button" class="btn small sfxplay" aria-label={(suena === x.archivo ? 'Parar ' : 'Escuchar ') + x.nombre} onClick={e => oir(e, x.archivo)}><Icon name={suena === x.archivo ? 'pause' : 'play'} size={12} /></button>
            <button type="button" class={'sfxitem' + (esActual(x) ? ' on' : '')} aria-pressed={esActual(x)} title={x.nombre} onClick={() => onPick(x.archivo)}>{x.nombre}</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** ¿es la capa de audio de un efecto de sonido de un elemento? (su medio se llama «sfx-…») */
const esSfx = L => !!L && L.type === 'audio' && typeof L.src === 'string' && L.src.startsWith('sfx-');

/* Inspector (Animación): el sonido del elemento al que pertenece la capa (su grupo): elegir, cambiar o quitar.
   Con un solo sonido se ve el buscador directamente; con varios, una lista (cada uno: escuchar, cambiar, quitar) y «Añadir sonido». */
function SfxSection({ ed, L }) {
  const [editando, setEditando] = useState(null); // id de la capa de audio que se cambia, 'nuevo' (añadir) o null
  const audio = useRef(null), [suena, setSuena] = useState(null);
  useEffect(() => () => { if (audio.current) audio.current.pause(); }, []);
  if (!servidorUltimo() || L.type === 'audio') return null;
  const mates = L.group ? ed.doc.layers.filter(x => x.group === L.group) : [L], sfx = mates.filter(esSfx), vis = mates.filter(x => x.type !== 'audio');
  const t0 = vis.length ? Math.min(...vis.map(x => x.start)) : 0;
  const medio = A => ed.mediaItem(A.src), nombreArchivo = A => { const m = medio(A); return m ? m.name.replace(/^Efecto · /, '') : A.src; };
  const etiqueta = A => A.name || nombreArchivo(A), seg = A => String(Math.round((A.start - t0) * 100) / 100).replace('.', ',');
  const oir = (e, A) => {
    e.preventDefault(); e.stopPropagation();
    if (audio.current) { audio.current.pause(); audio.current = null; }
    if (suena === A.id) { setSuena(null); return; }
    const m = medio(A); if (!m || !m.file) return;
    const a = new Audio(m.file); audio.current = a; setSuena(A.id);
    a.onended = () => setSuena(s => (s === A.id ? null : s));
    a.play().catch(() => setSuena(null));
  };
  if (sfx.length < 2 && editando !== 'nuevo') {
    const a = sfx[0], nombre = a ? nombreArchivo(a) : null;
    return (
      <Section key="sfx" title="Sonido del elemento">
        <p class="hint">{a ? 'Suena: ' + (nombre || a.src) + '. Es una capa de audio del mismo grupo: se mueve y se borra con el elemento.' : 'Sin sonido. Elige un efecto: se añade como audio en el mismo grupo.'}</p>
        <SfxPicker id={'sfx-' + L.id} valor={nombre} onPick={f => ed.setSfx(L, f)} />
        {a && <button type="button" class="btn small" onClick={() => setEditando('nuevo')}>Añadir sonido</button>}
      </Section>
    );
  }
  const cambiando = editando && editando !== 'nuevo' ? sfx.find(x => x.id === editando) : null;
  return (
    <Section key="sfx" title="Sonido del elemento">
      <p class="hint">{sfx.length === 1 ? '1 sonido' : sfx.length + ' sonidos'}, todos en el mismo grupo: se mueven y se borran con el elemento.</p>
      <ul class="sfxlist sfxmulti" aria-label="Sonidos del elemento">
        {sfx.map(A => (
          <li key={A.id} class="sfxrow">
            <button type="button" class="btn small sfxplay" aria-label={(suena === A.id ? 'Parar ' : 'Escuchar ') + etiqueta(A)} onClick={e => oir(e, A)}><Icon name={suena === A.id ? 'pause' : 'play'} size={12} /></button>
            <span class="sfxitem" title={nombreArchivo(A)}>{etiqueta(A)} <small>· {seg(A)} s</small></span>
            <button type="button" class="btn small" aria-label={'Cambiar ' + etiqueta(A)} onClick={() => setEditando(editando === A.id ? null : A.id)}>Cambiar</button>
            <button type="button" class="btn small" aria-label={'Quitar ' + etiqueta(A)} onClick={() => { setEditando(null); ed.setSfx(L, null, A); }}>Quitar</button>
          </li>
        ))}
      </ul>
      {cambiando && <SfxPicker id={'sfx-' + L.id} valor={null} onPick={f => { setEditando(null); if (f) ed.setSfx(L, f, cambiando); }} />}
      {editando === 'nuevo' ? <SfxPicker id={'sfx-n-' + L.id} valor={null} onPick={f => { setEditando(null); if (f) ed.addSfx(L, f); }} />
        : <button type="button" class="btn small" onClick={() => setEditando('nuevo')}>Añadir sonido</button>}
    </Section>
  );
}

export { SfxPicker, SfxSection, esSfx };
