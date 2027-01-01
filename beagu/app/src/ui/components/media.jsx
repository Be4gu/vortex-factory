import { useEffect, useRef, useState } from 'preact/hooks';
import { H, W, clamp, newCanvas } from '../../core/base.js';
import { IMG } from '../../engine/assets.js';
import { BG_LIST } from '../../engine/backgrounds.js';
import { RES_LIST, aspectOf, docSize, exportSize } from '../../model/formats.js';
import { servidorNode } from '../../services/servidor.js';
import { DOWNLOADS, EXPORT_BUSY, WEBCODECS, WEBM_ALPHA, cleanName, pickMime, runExportJob, saveFile } from '../../services/export.js';
import { loadImageFile } from '../../services/images.js';
import { toast } from '../dom.js';
import { Color, Field, FileBtn, Range, Row, Section } from './fields.jsx';
import { CanalDestino } from './canal.jsx';

/* Fondo animado de una escena (Gráficos guiados y Lienzo libre).
   La imagen propia se guarda en IndexedDB y su id va en la escena (k.bgImageId), así sobrevive al recargar (I5).
   `images[imgKey]` es donde el módulo tiene la imagen ya decodificada para dibujarla. */
function BgPicker({ k, p, on, images, imgKey }) {
  const [status, setStatus] = useState('');
  return (
    <Section title="Fondo" open>
      <div class="bgs">
        {BG_LIST.map(([v, l]) => (
          <button type="button" title={l} aria-pressed={k.bg === v ? 'true' : 'false'} onClick={() => { k.bg = v; on(true, true); }}>
            <span class={'sw sw-' + v} style={v === 'solido' ? `--solid:${k.bgColor}` : ''} /><span class="bgl">{l}</span>
          </button>
        ))}
      </div>
      {k.bg === 'solido' && <Field label="Color de fondo"><Color o={k} k="bgColor" id={p + 'bgc'} on={on} /></Field>}
      {k.bg === 'imagen' && <>
        <Field label="Imagen (una foto de tu ruta, por ejemplo)">
          <FileBtn id={p + 'img'} accept="image/*" label="Elegir imagen…" onChange={async e => {
            const file = e.currentTarget.files[0]; if (!file) return;
            try { const id = await loadImageFile(file); k.bgImageId = id; images[imgKey] = IMG.get(id).canvas; setStatus(''); on(true, true); }
            catch (err) { setStatus('No se ha podido abrir esa imagen.'); }
          }} />
        </Field>
        {status && <p class="hint">{status}</p>}
      </>}
      {!['transparente', 'chroma'].includes(k.bg) && <Field label="Oscurecer fondo"><Range o={k} k="dim" id={p + 'dim'} min={0} max={.7} step={.05} fmt={v => Math.round(v * 100) + '%'} on={on} /></Field>}
    </Section>
  );
}

/* Exportación para DaVinci (Lienzo libre), con Cancelar y tiempo restante (I4).
   makeJob(kind, { filename, range, queued }) devuelve el trabajo (ver runExportJob en services/export.js): kind = 'mp4' | 'webm' | 'png';
   range = { a, b } (el tramo I/O) o null; queued = true si va a la cola (lleva su propia copia del documento y no usa el lienzo del editor).
   El MP4 sale con WebCodecs si el navegador puede (rápido) y si no, grabado en tiempo real; el botón dice cuál.
   El WebM (VP9) lleva canal alfa si no se incluye el fondo.
   frameAt() (opcional): instante del cabezal, para descargar ese fotograma en PNG.
   getRange() (opcional): el tramo I/O de la línea de tiempo ({ a, b }) o null.
   queue (opcional): la cola de exportación del editor (services/export-queue.js).
   onShow (opcional): abre este diálogo (el aviso de error con el diálogo cerrado lleva un botón «Ver»). */
const KIND = { mov: 'MOV con transparencia', mp4: 'MP4', webm: 'WebM', png: 'secuencia PNG' };
const sec = v => v.toFixed(v < 10 && v % 1 ? 1 : 0).replace('.', ',');
function ExportPanel({ k, p, makeJob, autoName, frameAt = null, getRange = () => null, queue = null, plain = false, onBusy = null, onProg = null, onShow = null, onChange = null }) {
  const [busy, setBusy] = useState(false), [status, setStatus] = useState(''), [prog, setProg] = useState(0);
  const [fast, setFast] = useState(false), [webm, setWebm] = useState(false), [onlyRange, setOnlyRange] = useState(false), [, bump] = useState(0);
  
  useEffect(() => { WEBCODECS.then(wc => setFast(!!wc)); WEBM_ALPHA.then(setWebm); }, []);
  useEffect(() => (queue ? queue.subscribe(() => bump(n => n + 1)) : undefined), [queue]);
  const cancel = useRef({ requested: false });
  const mime = pickMime(), vidExt = fast || mime.includes('mp4') ? 'MP4' : mime ? 'WebM' : '';
  const range = getRange(), useRange = onlyRange && !!range;
  const fileName = () => cleanName(k.file || autoName());
  /* ¿se ve este diálogo? Con una exportación en marcha se puede cerrar y seguir trabajando (queda la barra de arriba) */
  const dialogOpen = () => !!document.getElementById(p + 'file')?.closest('dialog[open]');
  const run = async (job, queued = false) => {
    if (EXPORT_BUSY) return;
    cancel.current = { requested: false }; setBusy(true); setProg(0); onBusy && onBusy(true); onProg && onProg(0);
    let ok = false, last = '', thrown = null;
    try { ok = !!(await job({ onStatus: s => { last = s; setStatus(s); }, onProgress: v => { const c = clamp(v); setProg(c); onProg && onProg(c); }, cancel: cancel.current })); }
    catch (e) { thrown = e; last = 'Error al exportar: ' + (e?.message || e); setStatus(last); }
    finally { setBusy(false); onBusy && onBusy(false); }
    // con el diálogo cerrado nadie ve el estado: un fallo (o el final de la cola) se dice con un aviso, que lleva a ver el diálogo
    const ver = onShow ? { label: 'Ver', fn: onShow } : null;
    const cerrado = !dialogOpen();
    if (thrown) toast(last, 10000, ver);
    else if (queued) { if (cerrado) toast(last || 'Cola terminada.', ok ? 8000 : 10000, ver); }
    else if (!ok && !cancel.current.requested && cerrado && /error|no se ha|no puede|no se pudo/i.test(last)) toast(last, 10000, ver); // si falló la descarga, ya lo dijo saveFile
  };
  const exportNow = kind => run(io => runExportJob(makeJob(kind, { filename: fileName(), range: useRange ? range : null }), io));
  /* en la cola, el nombre lleva el formato y el tamaño para que las variantes de un mismo proyecto no se pisen */
  const queueName = () => fileName() + (aspectOf(k) !== '16:9' ? '_' + aspectOf(k).replace(':', 'x') : '') + (k.outRes === '4k' ? '_4k' : '');
  const addToQueue = kind => {
    const job = makeJob(kind, { filename: queueName(), range: useRange ? range : null, queued: true });
    queue.add({ label: job.filename, detail: `${job.size[0]}×${job.size[1]} · ${job.fps} fps · ${KIND[kind]} · ${sec(job.to - job.from)} s`, job, doc: job.doc });
  };
  /* el fotograma del cabezal, con o sin fondo según la misma casilla que la secuencia PNG (y al tamaño elegido, 4K incluido) */
  const saveFrame = async () => {
    const t = frameAt(), job = makeJob('png', { filename: fileName(), range: null }), [w, h] = job.size, off = newCanvas(w, h), c = off.getContext('2d');
    if (job.prepare) await job.prepare(t);
    job.render(c, t, !k.pngWithBg, job.scale);
    const blob = await new Promise(r => off.toBlob(r, 'image/png'));
    await saveFile(`${fileName()}_${t.toFixed(2).replace('.', ',')}s.png`, blob);
  };
  const [ow, oh] = exportSize(k), [bw, bh] = docSize(k), items = queue ? queue.items : [];
  const len = useRange ? Math.min(range.b, k.dur) - range.a : k.dur;
  const body = (
    <>
      <Field label="Nombre del archivo"><input type="text" id={p + 'file'} value={k.file || ''} placeholder={autoName()} onInput={e => { k.file = e.currentTarget.value.trim(); }} onChange={() => onChange && onChange()} /></Field>
      <CanalDestino p={p} tipoDefecto={aspectOf(k) === '9:16' ? 'short' : 'overlay'} />
      <Row cols={2}>
        <Field label="Fotogramas por segundo">
          <select id={p + 'fps'} value={String(k.fps)} onChange={e => { k.fps = parseInt(e.currentTarget.value); bump(n => n + 1); onChange && onChange(); }}>
            {[25, 30, 50, 60].map(v => <option value={String(v)}>{v}</option>)}
          </select>
        </Field>
        <Field label="Tamaño de salida">
          <select id={p + 'res'} value={k.outRes === '4k' ? '4k' : 'hd'} onChange={e => { if (e.currentTarget.value === '4k') k.outRes = '4k'; else delete k.outRes; bump(n => n + 1); onChange && onChange(); }}>
            {RES_LIST.map(([v, l]) => <option value={v}>{l} · {v === '4k' ? bw * 2 + '×' + bh * 2 : bw + '×' + bh}</option>)}
          </select>
        </Field>
      </Row>
      <label class="check" title="El tramo que marcas con I (entrada) y O (salida) en la línea de tiempo"><input type="checkbox" id={p + 'range'} checked={useRange} disabled={!range} onChange={e => setOnlyRange(e.currentTarget.checked)} />
        Exportar solo el tramo I/O{range ? ` (${sec(range.a)} – ${sec(range.b)} s)` : ' (márcalo con I y O en la línea de tiempo)'}</label>
      <label class="check"><input type="checkbox" id={p + 'pngbg'} checked={!!k.pngWithBg} onChange={e => { k.pngWithBg = e.currentTarget.checked; bump(n => n + 1); onChange && onChange(); }} />Incluir el fondo en {frameAt ? 'los PNG y el WebM' : 'la secuencia PNG y el WebM'}</label>
      <p class="hint" data-testid="export-summary">Salida: {ow} × {oh} px · {k.fps} fps · {sec(Math.max(.05, len))} s{useRange ? ' (tramo I/O)' : ''}{k.outRes === '4k' ? '. En 4K el vídeo tarda más y la secuencia PNG pesa mucho.' : ''}</p>
      <div class="btnrow">
        {busy
          ? <button class="btn danger" type="button" onClick={() => { cancel.current.requested = true; }}>Cancelar exportación</button>
          : <>
            <button class="btn primary" type="button" disabled={!vidExt || !DOWNLOADS} onClick={() => exportNow('mp4')}
              title={fast ? 'Se genera fotograma a fotograma, más rápido que el tiempo real' : 'Se graba en tiempo real: no cambies de pestaña mientras tanto'}>
              Exportar vídeo {vidExt}{fast ? '' : ' (en tiempo real: no cambies de pestaña)'}
            </button>
            {webm && <button class="btn" type="button" disabled={!DOWNLOADS} onClick={() => exportNow('webm')}
              title="WebM VP9 en un solo archivo; sin fondo lleva canal alfa (DaVinci, Premiere y los navegadores lo abren)">
              {k.pngWithBg ? 'Vídeo WebM sin transparencia' : 'Vídeo WebM con transparencia'}
            </button>}
            <button class="btn" type="button" disabled={!DOWNLOADS} onClick={() => exportNow('png')}>Secuencia PNG (.zip)</button>
            {frameAt && <button class="btn" type="button" disabled={!DOWNLOADS} onClick={saveFrame} title="El fotograma donde está el cabezal">Fotograma actual (PNG)</button>}
          </>}
      </div>
      <div class="progress" role="progressbar" aria-label="Progreso de la exportación" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(prog * 100)}><div style={`width:${(prog * 100).toFixed(1)}%`} /></div>
      <p class="status" role="status">{status}</p>
      {queue && <div class="expqueue" role="group" aria-label="Cola de exportación">
        <h3>Cola de exportación</h3>
        <div class="btnrow">
          <button class="btn small" type="button" disabled={busy || !DOWNLOADS || !vidExt} onClick={() => addToQueue('mp4')}>Añadir MP4</button>
          {webm && <button class="btn small" type="button" disabled={busy || !DOWNLOADS} onClick={() => addToQueue('webm')}>Añadir WebM</button>}
          <button class="btn small" type="button" disabled={busy || !DOWNLOADS} onClick={() => addToQueue('png')}>Añadir secuencia PNG</button>
        </div>
        {items.length > 0 && <ol class="qlist">
          {items.map(it => <li key={it.id} data-state={it.state}>
            <span class="qname"><b>{it.label}</b><small>{it.detail}</small></span>
            <span class="qstate">{it.state}</span>
            <button class="btn small" type="button" disabled={busy || it.state === 'exportando'} aria-label={`Quitar «${it.label}» de la cola`} onClick={() => queue.remove(it.id)}>×</button>
          </li>)}
        </ol>}
        {items.length > 0 && <div class="btnrow">
          <button class="btn primary small" type="button" disabled={busy || !queue.pending || !DOWNLOADS} onClick={() => run(io => queue.run(io), true)}>Exportar la cola ({queue.pending})</button>
          <button class="btn small" type="button" disabled={busy} onClick={() => queue.clear(true)}>Vaciar la cola</button>
        </div>}
      </div>}
      {!DOWNLOADS && <p class="hint">Las descargas se activan al abrir esta página en claude.ai.</p>}
    </>
  );
  return plain ? <div class="secbody">{body}</div> : <Section title="Exportar para DaVinci" open>{body}</Section>;
}

export { BgPicker, ExportPanel };
