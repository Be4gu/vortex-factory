import { useLayoutEffect, useRef } from 'preact/hooks';
import { AUD, estadoSonido } from '../../services/audio.js';
import { POSTER, mediaMissing, mediaUses } from '../../services/media.js';
import { servidorUltimo } from '../../services/servidor.js';
import { canalesDe } from '../../services/canales.js';
import { tomasDe } from '../../services/transcripcion.js';
import { Icon } from '../components/Icon.jsx';

/* ============================================================
   MEDIOS DEL PROYECTO (Lienzo libre): las fotos, vídeos y audios importados.
   Una tarjeta por medio (vista previa con el tipo y la duración, y el nombre). Arrastrarla al lienzo o a la línea
   de tiempo lo pone ahí; «+» lo pone en el cabezal y «×» lo quita del panel si no se usa.
   También se pueden soltar archivos encima para importarlos sin ponerlos en la escena.
   ============================================================ */
/* N.1: el sonido de un vídeo — cargando, sin sonido (no es un fallo) o con sonido que no se ha podido leer (sí lo es) */
const SONIDO = { cargando: ['Cargando audio…', 'La onda ya está; el sonido se está leyendo en segundo plano'], sin: ['Sin audio', 'Este vídeo no tiene pista de sonido'], error: ['No se pudo leer el audio', 'El vídeo tiene sonido pero el navegador no ha podido leerlo: suena sin él. Vuelve a importarlo o conviértelo a MP4.'] };
const KIND_LABEL = { image: 'Foto', video: 'Vídeo', audio: 'Audio' };
const mmss = s => { const t = Math.round(s || 0), m = Math.floor(t / 60); return `${m}:${String(t % 60).padStart(2, '0')}`; };

/* vista previa: el fotograma del vídeo o la foto (recortados para llenar), o la forma de onda del audio */
function Thumb({ m }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const cv = ref.current, c = cv.getContext('2d'), W = cv.width, H = cv.height;
    c.clearRect(0, 0, W, H);
    const src = POSTER.get(m.id);
    if (src) { const s = Math.max(W / src.width, H / src.height), w = src.width * s, h = src.height * s; c.drawImage(src, (W - w) / 2, (H - h) / 2, w, h); return; }
    const a = m.kind === 'audio' && AUD.get(m.id); if (!a) return;
    c.fillStyle = 'rgba(126,200,227,.85)';
    const per = a.peaks.length / W;
    for (let x = 0; x < W; x++) { let v = 0; for (let i = Math.floor(x * per); i < Math.min(a.peaks.length, Math.floor((x + 1) * per) + 1); i++) v = Math.max(v, a.peaks[i]); const h = Math.max(1, v * (H - 6)); c.fillRect(x, (H - h) / 2, 1, h); }
  });
  return (
    <span class={'mthumb k-' + m.kind}>
      <canvas ref={ref} width={160} height={90} aria-hidden="true" />
      {!POSTER.has(m.id) && m.kind !== 'audio' && <Icon name={m.kind} size={18} />}
      <span class="mkind"><Icon name={m.kind} size={11} />{m.dur ? mmss(m.dur) : ''}</span>
    </span>
  );
}

/* transcripción en marcha: se ve en cualquier pestaña de la columna izquierda, y se puede cancelar */
function TranscStatus({ ed }) {
  const tr = ed.transc, im = ed.imp;
  if (!tr && !im) return null;
  return (
    <>
    {im && (
      <div class="transc impstatus" role="status">
        <span class="transcline"><span class="transcmsg" title={im.msg}>{im.msg}</span><span class="transcpct"> · {Math.round(im.p * 100)} %</span></span>
        <button class="btn small" type="button" onClick={() => ed.cancelImport()}>Cancelar</button>
        <div class="progress" role="progressbar" aria-label="Progreso de la importación" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(im.p * 100)}><div style={'width:' + (im.p * 100).toFixed(1) + '%'} /></div>
      </div>
    )}
    {tr && <div class="transc" role="status">
      <span class="transcline"><span class="transcmsg" title={tr.msg}>{tr.etiqueta || `Transcribiendo «${tr.name}»`}</span><span class="transcpct"> · {Math.round(tr.p * 100)} %</span></span>
      <button class="btn small" type="button" onClick={() => ed.cancelTranscribe()}>Cancelar</button>
      <div class="progress" role="progressbar" aria-label="Progreso de la transcripción" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(tr.p * 100)}><div style={'width:' + (tr.p * 100).toFixed(1) + '%'} /></div>
    </div>}
    </>
  );
}

/* P.5: ¿se ofrece «Separar canales»? Solo si el audio del archivo (en medios/) es estéreo con L y R de fuentes distintas y aún no se ha separado */
function puedeSeparar(ed, m, items) {
  if (!m.file || m.canal || (m.kind !== 'video' && m.kind !== 'audio')) return false;
  const a = canalesDe(m.file, () => ed.renderPool());
  if (!a || !a.distintos) return false;
  const base = m.file.replace(/^medios\//, '').replace(/\.[^.]+$/, '').replace(/[^\w-]/g, '_').slice(0, 50);
  return !items.some(q => q.id === base + '-izq' || q.id === base + '-der');
}

/** @param {{ ed: any, rev?: number }} props */
function MediaPool({ ed }) {
  const items = (ed.doc && ed.doc.media) || [], srv = servidorUltimo(), tr = ed.transc;
  const isFiles = e => [...e.dataTransfer.types].includes('Files');
  return (
    <section class="mediapool" aria-label="Medios del proyecto"
      onDragOver={e => { if (isFiles(e)) { e.preventDefault(); e.currentTarget.classList.add('dropping'); } }}
      onDragLeave={e => e.currentTarget.classList.remove('dropping')}
      onDrop={e => { if (!isFiles(e)) return; e.preventDefault(); e.currentTarget.classList.remove('dropping'); ed.importFiles([...e.dataTransfer.files]); }}>
      <div class="propshead">
        <h2 class="colhead">Medios</h2>
        <button class="btn small" type="button" onClick={() => ed.pickImport()}><Icon name="plus" size={14} />Importar</button>
        {srv && items.some(m => m.kind !== 'image') && <button class="btn small" type="button" disabled={!!tr} title="Transcribe con Whisper, uno tras otro, los vídeos y audios que aún no tienen transcripción (sin poner subtítulos)" onClick={() => ed.transcribeAll()}><Icon name="captions" size={14} />Transcribir todos</button>}
      </div>
      {!items.length
        ? <p class="hint empty">Sin medios</p>
        : <ul class="medialist">{items.map(m => {
          const uses = mediaUses(ed.doc, m.id), meta = [KIND_LABEL[m.kind], m.dur ? mmss(m.dur) : '', m.w ? `${m.w}×${m.h}` : '', uses ? `en ${uses} ${uses === 1 ? 'capa' : 'capas'}` : 'sin usar'].filter(Boolean).join(' · ');
          const trans = (ed.doc.transcripciones || []).filter(t => t.medio === m.id), falta = mediaMissing(m.id);
          return [
            <li key={m.id} class={'media' + (uses ? ' used' : '') + (falta ? ' missing' : '')} draggable title={`${m.name}
${meta}${falta ? `
⚠ Falta el archivo: selecciona un clip suyo y usa «Buscar archivo…» en el inspector.` : ''}
Arrástralo al lienzo o a la línea de tiempo`}
              onDragStart={e => { e.dataTransfer.setData('text/x-media', m.id); e.dataTransfer.effectAllowed = 'copy'; }}>
              <Thumb m={m} />
              <span class="mname">{m.name}</span>
              {falta && <span class="mmiss" role="status"><Icon name="alert" size={11} />Falta el archivo</span>}
              {!falta && m.kind === 'video' && SONIDO[estadoSonido(m.id)] && <span class={'msnd ' + estadoSonido(m.id)} role="status" title={SONIDO[estadoSonido(m.id)][1]}>{estadoSonido(m.id) === 'error' && <Icon name="alert" size={11} />}{SONIDO[estadoSonido(m.id)][0]}</span>}
              {srv && m.kind !== 'image' && <button class="btn small mtrans" type="button" disabled={!!tr} aria-label={'Transcribir ' + m.name}
                title={trans.length ? 'Usa la transcripción guardada si es del mismo tramo (si no, transcribe con Whisper): crea los subtítulos en la línea de tiempo desde el cabezal' : 'Transcribir con Whisper (en este ordenador): crea los subtítulos en la línea de tiempo desde el cabezal'} onClick={() => ed.transcribe(m)}><Icon name="captions" size={12} />Transcribir</button>}
              {srv && puedeSeparar(ed, m, items) && <button class="btn small mcanales" type="button" aria-label={'Separar los canales de ' + m.name}
                title="Este audio tiene dos fuentes distintas en el canal izquierdo y el derecho (micro de doble canal). Crea dos audios mono en la carpeta de medios; al ponerlos en la línea de tiempo entran los dos, vinculados." onClick={() => ed.separarCanalesDe(m)}><Icon name="audio" size={12} />Separar canales</button>}
              <span class="mbtns">
                <button class="btn small" type="button" aria-label={'Añadir ' + m.name + ' en el cabezal'} title="Ponerlo en el cabezal" onClick={() => ed.placeMedia(m)}><Icon name="plus" size={14} /></button>
                <button class="btn small" type="button" aria-label={'Quitar ' + m.name + ' de los medios'} disabled={uses > 0}
                  title={uses ? 'Se usa en la escena: elimina antes sus capas' : 'Quitar de los medios'} onClick={() => ed.removeMedia(m.id)}><Icon name="close" size={14} /></button>
              </span>
            </li>,
            // las transcripciones guardadas del medio cuelgan de él (fase I)
            ...trans.flatMap(t => [
              <li key={'t' + t.id} class="mtr" draggable title={`Transcripción de ${m.name} (${mmss(t.desde)}–${mmss(t.desde + t.dur)}, ${t.palabras} palabras). Arrástrala a la línea de tiempo: pone los subtítulos sin volver a transcribir.`}
                onDragStart={e => { e.dataTransfer.setData('text/x-trans', t.id); e.dataTransfer.effectAllowed = 'copy'; }}>
                <Icon name="captions" size={12} />
                <span class="mtrname">{mmss(t.desde)}–{mmss(t.desde + t.dur)}</span>
                <span class="mtrmeta">{t.palabras} palabras</span>
                <span class="mtrbtns">
                  <button class="btn small" type="button" aria-label={'Añadir a la línea de tiempo la transcripción de ' + m.name} title="Añadir a la línea de tiempo, en el cabezal" onClick={() => ed.placeTranscripcion(t)}><Icon name="plus" size={12} /></button>
                  {srv && <button class="btn small" type="button" disabled={!!tr} aria-label={'Volver a transcribir ' + m.name} title="Volver a transcribir este tramo (sustituye la guardada)" onClick={() => ed.retranscribe(t)}><Icon name="restart" size={12} /></button>}
                  <button class="btn small" type="button" aria-label={'Quitar la transcripción de ' + m.name} title="Quitar la transcripción (borra el archivo guardado)" onClick={() => ed.askRemoveTranscripcion(t)}><Icon name="close" size={12} /></button>
                </span>
              </li>,
              // P.3: las tomas falsas y muletillas que se han detectado en esa transcripción (quedan en el bruto; en la línea de tiempo no se quitan solas)
              ...(srv && tomasDe(t.archivo, () => ed.renderPool()) ? [(tomasDe(t.archivo) || { tomas: 0, lista: [] }).tomas ? <li key={'k' + t.id} class="mtomas">
                <details><summary>{tomasDe(t.archivo).tomas} {tomasDe(t.archivo).tomas === 1 ? 'toma falsa detectada' : 'tomas falsas detectadas'}</summary>
                  <ul>{tomasDe(t.archivo).lista.slice(0, 40).map((x, k) => <li key={k}><b>{mmss(x.desde)}</b> {x.motivo} · <span>{x.texto}</span></li>)}</ul></details>
              </li> : null].filter(Boolean) : []),
            ]),
          ];
        })}</ul>}
    </section>
  );
}

export { MediaPool, TranscStatus };
