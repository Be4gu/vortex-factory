import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { clone, dec, uid } from '../../core/base.js';
import { IMG } from '../../engine/assets.js';
import { FONT_LIST, FONT_WEIGHTS, fontsReady } from '../../engine/fonts.js';
import { STICKER_ICONS } from '../../engine/icons.js';
import { BLEND_LIST, LOOK_LIST, SHAPE_LIST, drawLayer, isStroked, layerLabel } from '../../engine/layers.js';
import { LIBRARY, groupsFor, onLibraryChange } from '../../model/library.js';
import { QUICK_ELEMENTS, TRANSITIONS } from '../../model/motion-elements.js';
import { kitDeDoc, kitJson } from '../../model/marca.js';
import { BGR } from '../../services/bgremoval.js';
import { DOWNLOADS } from '../../services/export.js';
import { servidorUltimo } from '../../services/servidor.js';
import { capaDePista } from '../../model/subtitles-pista.js';
import { trackById } from '../../model/tracks.js';
import { Icon } from '../components/Icon.jsx';
import { Check, Color, Field, Num, Range, Row, Section, Select, Text, resetSectionMemory } from '../components/fields.jsx';
import { textStyles } from './catalog.js';
import { ALIGN, align, distribute, groupName, moveBlockAbove, rotateAround, scaleAround, stepBlock } from './selection.js';
import { IconGrid } from './IconGrid.jsx';
import { FasesDataSections, TablaDataSections } from './TemplateFields.jsx';
import { CuesSection, HighlightSubtitles } from './SubtitleFields.jsx';

const pct = v => Math.round(v * 100) + '%', px = v => v + ' px';
const MATTE_LIST = [['', 'Ninguna'], ['alpha', 'Verse solo dentro de la capa de abajo'], ['inverse', 'Verse solo fuera de la capa de abajo']];

/* ============================================================
   LISTA DE CAPAS (I7, I10): lista semántica; cada fila es un botón principal
   (seleccionar) y dos secundarios (bloquear, mostrar/ocultar) de 28×28.
   Alt+↑ / Alt+↓ cambian el orden sin ratón; también se puede arrastrar.
   Los grupos son carpetas: clic = seleccionar todas sus capas; flecha = plegar; doble clic en el nombre = cambiarlo.
   Arrastrar la carpeta mueve el grupo entero; soltar una capa sobre otra de un grupo la mete en él,
   y sacar una capa del grupo arrastrándola fuera la deja suelta.
   ============================================================ */
/** @param {{ ed: any, rev?: number }} props  rev cambia en cada repintado */
function LayerList({ ed }) {
  const d = ed.doc, list = [...d.layers].reverse();
  if (!list.length) return <p class="hint empty">Sin capas</p>;
  const refocus = sel => requestAnimationFrame(() => ed.layersEl.querySelector(sel)?.focus());
  const toggle = (L, k) => { L[k] = !L[k]; ed.commit(); ed.refresh(true); };
  const membersOf = g => d.layers.filter(L => L.group === g).map(L => L.id);
  /* soltar lo arrastrado (una capa o una carpeta) encima de la fila `target` */
  const drop = (e, target) => {
    e.preventDefault(); e.stopPropagation(); e.currentTarget.classList.remove('dropline'); // las filas de dentro de una carpeta no la avisan a ella
    const gid = e.dataTransfer.getData('text/x-group'), id = e.dataTransfer.getData('text/x-layer');
    if (gid) { if (target.group === gid) return; moveBlockAbove(d, membersOf(gid), target.id); }
    else if (id && id !== target.id) {
      const M = d.layers.find(L => L.id === id); if (!M) return;
      if (target.folder) { delete M.group; moveBlockAbove(d, [id], target.id); } // sobre la carpeta: queda encima, fuera del grupo
      else { if (target.group) M.group = target.group; else delete M.group; const a = d.layers; a.splice(a.indexOf(M), 1); a.splice(a.indexOf(d.layers.find(L => L.id === target.id)) + 1, 0, M); }
    } else return;
    ed.commit(); ed.refresh(true);
  };
  const dropProps = target => ({
    onDragOver: e => { const t = [...e.dataTransfer.types]; if (t.includes('text/x-layer') || t.includes('text/x-group')) { e.preventDefault(); e.stopPropagation(); e.currentTarget.classList.add('dropline'); } },
    onDragLeave: e => { e.stopPropagation(); e.currentTarget.classList.remove('dropline'); },
    onDrop: e => drop(e, target),
  });
  /* teclas de una fila de la lista (C-10): ↑/↓ pasan de fila en fila y Supr o Retroceso eliminan la selección (antes se elige la fila si aún no lo estaba) */
  const listaTecla = (e, elegir) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return false;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault(); e.stopPropagation();
      const filas = [...(e.currentTarget.closest('ul.layers:not(.sub)') || document).querySelectorAll('.lmain')], i = filas.indexOf(e.currentTarget), n = filas[i + (e.key === 'ArrowUp' ? -1 : 1)];
      if (n) n.focus();
      return true;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); elegir(); ed.removeSel(); return true; }
    return false;
  };
  const row = (L, child) => {
    const sel = ed.isSel(L.id);
    return (
      <li key={L.id} class={'layer' + (sel ? ' sel' : '') + (L.hidden ? ' off' : '') + (child ? ' child' : '') + (L.link ? ' linked' : '')} draggable
        onDragStart={e => { e.stopPropagation(); e.dataTransfer.setData('text/x-layer', L.id); e.dataTransfer.effectAllowed = 'move'; }}
        {...dropProps({ id: L.id, group: L.group })}>
        <button type="button" class="lmain" data-layer={L.id} aria-pressed={sel ? 'true' : 'false'}
          title={'Mayús + clic: añadir a la selección. Alt+↑ / Alt+↓: cambiar el orden' + (L.group ? '. Arrástrala fuera de la carpeta para sacarla del grupo' : '')}
          onClick={e => (child && !e.shiftKey ? (ed.sel = L.id, ed.onEditStart(), ed.refresh(false)) : ed.selectFromList(L.id, e.shiftKey))}
          onKeyDown={e => {
            if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); e.stopPropagation(); ed.move(L.id, e.key === 'ArrowUp' ? 1 : -1); refocus(`[data-layer="${L.id}"]`); }
            else if (listaTecla(e, () => { if (!ed.isSel(L.id)) ed.selectFromList(L.id); })) return;
            else if (e.key === 'Enter' || e.key.startsWith('Arrow')) e.stopPropagation(); // que el editor no use la tecla
          }}>
          <span class="lico"><Icon name={L.type} size={14} /></span>
          <span class="lname">{layerLabel(L)}</span>
          {L.link && <span class="llink" title="Vinculada: se mueve, se recorta, se corta y se borra junto con su audio o su vídeo"><Icon name="link" size={12} /></span>}
        </button>
        <button type="button" class={'eye lock' + (L.locked ? ' on' : '')} aria-pressed={L.locked ? 'true' : 'false'} aria-label={(L.locked ? 'Desbloquear ' : 'Bloquear ') + layerLabel(L)}
          title={L.locked ? 'Desbloquear' : 'Bloquear (no se selecciona en el lienzo)'} onClick={() => toggle(L, 'locked')}>
          <Icon name={L.locked ? 'lock' : 'unlock'} size={15} />
        </button>
        <button type="button" class="eye" aria-pressed={L.hidden ? 'true' : 'false'} aria-label={(L.hidden ? 'Mostrar ' : 'Ocultar ') + layerLabel(L)}
          title={L.hidden ? 'Mostrar' : 'Ocultar'} onClick={() => toggle(L, 'hidden')}>
          <Icon name={L.hidden ? 'eyeOff' : 'eye'} size={15} />
        </button>
      </li>
    );
  };
  const folder = g => {
    const ms = list.filter(L => L.group === g), name = groupName(d, g), closed = !!(d.groups && d.groups[g] && d.groups[g].closed);
    const sel = ms.every(L => ed.isSel(L.id)), hidden = ms.every(L => L.hidden), locked = ms.every(L => L.locked);
    return (
      <li key={'g-' + g} class={'layer folder' + (sel ? ' sel' : '') + (hidden ? ' off' : '')} draggable
        onDragStart={e => { e.dataTransfer.setData('text/x-group', g); e.dataTransfer.effectAllowed = 'move'; }}
        {...dropProps({ id: ms[0].id, group: g, folder: true })}>
        <button type="button" class="fold" aria-expanded={closed ? 'false' : 'true'} aria-label={(closed ? 'Abrir ' : 'Cerrar ') + name} onClick={() => ed.toggleFolder(g)}>
          <Icon name={closed ? 'next' : 'chevron'} size={14} />
        </button>
        <button type="button" class="lmain" data-group={g} aria-pressed={sel ? 'true' : 'false'}
          title="Clic: seleccionar el grupo entero. Doble clic: cambiar el nombre. Arrástrala para mover el grupo. Alt+↑ / Alt+↓: cambiar el orden"
          onClick={() => ed.selectGroup(g)} onDblClick={() => ed.renameGroup(g)}
          onKeyDown={e => {
            if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); e.stopPropagation(); stepBlock(d, membersOf(g), e.key === 'ArrowUp' ? 1 : -1); ed.commit(); ed.refresh(true); refocus(`[data-group="${g}"]`); }
            else if (listaTecla(e, () => { if (!ms.every(m => ed.isSel(m.id))) ed.selectGroup(g); })) return;
            else if (e.key === 'Enter' || e.key.startsWith('Arrow')) e.stopPropagation();
          }}>
          <span class="lico"><Icon name="folder" size={14} /></span>
          <span class="lname">{name}</span>
          <span class="lcount">{ms.length}</span>
        </button>
        <button type="button" class={'eye lock' + (locked ? ' on' : '')} aria-pressed={locked ? 'true' : 'false'} aria-label={(locked ? 'Desbloquear ' : 'Bloquear ') + name}
          title={locked ? 'Desbloquear el grupo' : 'Bloquear el grupo'} onClick={() => ed.setGroupFlag(g, 'locked')}>
          <Icon name={locked ? 'lock' : 'unlock'} size={15} />
        </button>
        <button type="button" class="eye" aria-pressed={hidden ? 'true' : 'false'} aria-label={(hidden ? 'Mostrar ' : 'Ocultar ') + name}
          title={hidden ? 'Mostrar el grupo' : 'Ocultar el grupo'} onClick={() => ed.setGroupFlag(g, 'hidden')}>
          <Icon name={hidden ? 'eyeOff' : 'eye'} size={15} />
        </button>
        {!closed && <ul class="layers sub" aria-label={'Capas de ' + name}>{ms.map(L => row(L, true))}</ul>}
      </li>
    );
  };
  const seen = new Set(), items = [];
  for (const L of list) {
    if (!L.group) items.push(row(L, false));
    else if (!seen.has(L.group)) { seen.add(L.group); items.push(folder(L.group)); }
  }
  return <ul class="layers" aria-label="Capas (la de arriba se ve delante)">{items}</ul>;
}

/* ============================================================
   PANEL DE PROPIEDADES (inspector con pestañas, I1.3):
   Cabecera fija encima de las pestañas (nombre de la capa con Duplicar/Eliminar,
   «N capas» o «Escena» si no hay nada seleccionado) y pestañas de 30 px:
   Capa · Animación (Motion) · Efectos · Escena.
   ============================================================ */
/** @param {{ ed: any, rev?: number }} props */
function PropsPanel({ ed }) {
  const selIds = ed.userSelIds(), hasSel = selIds.length > 0, multi = selIds.length > 1; // un vídeo y su audio vinculado cuentan como una sola capa
  const L = ed.selected(), ls = multi ? ed.selLayers() : [];
  const tabs = ed.motion
    ? [['capa', 'Capa'], ['anim', 'Animación'], ['efectos', 'Efectos'], ['escena', 'Escena']]
    : [['capa', 'Capa'], ['efectos', 'Efectos'], ['escena', 'Escena']];
  const validIds = tabs.map(([id]) => id);
  const isAudio = hasSel && !multi && L && L.type === 'audio';
  const isDim = id => {
    if (!hasSel) return id !== 'escena';
    if (multi) return id === 'efectos';
    return isAudio && (id === 'anim' || id === 'efectos');
  };
  const selKey = selIds.join(',');
  if (selKey !== ed._lastSelKey) {
    resetSectionMemory();
    ed._forceEscena = false;
    if (!hasSel) ed._emptyTab = 'escena';
    else {
      let cur = ed.panes?.getTab('right', 'capa') || 'capa';
      if (!validIds.includes(cur) || cur === 'escena') cur = 'capa';
      if (isAudio && (cur === 'anim' || cur === 'efectos')) cur = 'capa';
      ed.panes?.setTab('right', cur);
    }
    ed._lastSelKey = selKey;
  }
  let tab = !hasSel
    ? (ed._emptyTab || 'escena')
    : ed._forceEscena
      ? 'escena'
      : (ed.panes?.getTab('right', 'capa') || 'capa');
  if (!validIds.includes(tab)) tab = hasSel ? 'capa' : 'escena';
  if (isAudio && (tab === 'anim' || tab === 'efectos')) tab = 'capa';

  const pickTab = id => {
    if (!hasSel) ed._emptyTab = id;
    else if (id === 'escena') ed._forceEscena = true;
    else if (isAudio && (id === 'anim' || id === 'efectos')) { ed._forceEscena = false; ed.panes?.setTab('right', 'capa'); }
    else { ed._forceEscena = false; ed.panes?.setTab('right', id); }
    ed.buildProps();
  };

  const p = ed.kind + '-p-', on = ed.on;
  let body = null;
  if (tab === 'escena') body = ed.docProps();
  else if (!hasSel) body = <p class="hint empty">Selecciona una capa</p>;
  else if (tab === 'capa') body = multi ? <MultiProps ed={ed} ls={ls} /> : <LayerProps key={L.type} ed={ed} L={L} p={p} on={on} />;
  else if (tab === 'anim') body = multi ? ed.multiPropsExtra(ls) : ed.layerPropsFirst(L, p, on);
  else if (tab === 'efectos') body = multi ? <p class="hint empty">Selecciona una sola capa</p> : <LayerEffectsProps key={L.type} L={L} p={p} on={on} />;

  return (
    <>
      <div class="propsstick">
        <div class="propshead">
          <h2 class="colhead">{!hasSel ? 'Escena' : multi ? `${ls.length} capas` : layerLabel(L)}</h2>
          {hasSel && (
            <div class="btnrow tight">
              <button class="btn small" type="button" title="Ctrl+D" onClick={() => (multi ? ed.duplicateSel() : ed.duplicate(L.id))}>Duplicar</button>
              <button class="btn small danger" type="button" title="Supr" onClick={() => (multi ? ed.removeSel() : ed.remove(L.id))}>Eliminar</button>
            </div>
          )}
        </div>
        <div class="paneltabs" role="tablist" aria-label="Pestañas del inspector">
          {tabs.map(([id, label]) => (
            <button key={id} type="button" role="tab" class={'ptab' + (isDim(id) ? ' dim' : '')}
              aria-selected={tab === id ? 'true' : 'false'} aria-controls={ed.kind + '-tabpane'} onClick={() => pickTab(id)}>{label}</button>
          ))}
        </div>
      </div>
      <div class="tabpane" role="tabpanel" id={ed.kind + '-tabpane'}>{body}</div>
    </>
  );
}

/* varias capas (pestaña Capa): alinear y repartir entre ellas, girar/tamaño/opacidad y agrupar */
function MultiProps({ ed, ls }) {
  const n = ls.length, oneGroup = ls.every(L => L.group && L.group === ls[0].group);
  const act = fn => { fn(); ed.commit(); ed.refresh(true); };
  return (
    <>
      <Section key="align" title="Alinear" open>
        <div class="btnrow">{ALIGN.slice(0, 3).map(([v, l]) => <button class="btn small" type="button" onClick={() => act(() => align(ls, v))}>{l}</button>)}</div>
        <div class="btnrow">{ALIGN.slice(3).map(([v, l]) => <button class="btn small" type="button" onClick={() => act(() => align(ls, v))}>{l}</button>)}</div>
        {n >= 3 && <div class="btnrow">
          <button class="btn small" type="button" onClick={() => act(() => distribute(ls, 'x'))}>Repartir horizontal</button>
          <button class="btn small" type="button" onClick={() => act(() => distribute(ls, 'y'))}>Repartir vertical</button>
        </div>}
      </Section>
      <Section key="transform" title="Girar, tamaño y opacidad" open>
        <div class="btnrow">
          <button class="btn small" type="button" onClick={() => act(() => rotateAround(ls, -15))}>Girar −15°</button>
          <button class="btn small" type="button" onClick={() => act(() => rotateAround(ls, 15))}>Girar +15°</button>
          <button class="btn small" type="button" onClick={() => act(() => scaleAround(ls, 1 / 1.1))}>Más pequeño</button>
          <button class="btn small" type="button" onClick={() => act(() => scaleAround(ls, 1.1))}>Más grande</button>
        </div>
        <Field label="Opacidad" title="Opacidad (todas)"><Range o={{ get v() { return ls[0].opacity ?? 1; }, set v(x) { ls.forEach(L => { L.opacity = x; }); } }} k="v" id={ed.kind + '-p-mop'} min={0} max={1} step={.01} fmt={pct} on={ed.on} aria-label="Opacidad (todas)" /></Field>
      </Section>
      <Section key="group" title="Grupo" open>
        <div class="btnrow">
          {oneGroup
            ? <button class="btn small" type="button" title="Ctrl+Mayús+G" onClick={() => ed.ungroupSel()}>Desagrupar</button>
            : <button class="btn small" type="button" title="Ctrl+G" onClick={() => ed.groupSel()}>Agrupar</button>}
        </div>
      </Section>
    </>
  );
}

/* el archivo del medio de la capa ya no está (K.7): se avisa y se puede volver a buscar (mismo medio y mismos clips) o quitar */
function MissingNotice({ ed, L }) {
  const m = ed.mediaItem(L.src);
  return (
    <div class="missingbox" role="status">
      <p class="missingmsg"><Icon name="alert" size={14} />Falta el archivo{m ? ` de «${m.name}»` : ''}</p>
      <p class="hint">Se ha movido o borrado de la carpeta de medios. {m ? 'Elige el archivo para recuperarlo: los clips que lo usan siguen donde están.' : 'Elimina este clip o impórtalo de nuevo.'}</p>
      {m && <div class="btnrow">
        <button class="btn small" type="button" onClick={() => ed.pickRelink(m.id)}>Buscar archivo…</button>
        <button class="btn small danger" type="button" title="Quita el medio del panel y los clips que lo usan (se puede deshacer)" onClick={() => ed.removeMissingMedia(m.id)}>Quitar el medio</button>
      </div>}
    </div>
  );
}

/* una capa (pestaña Capa): las secciones propias del tipo y «Posición y orden» */
function LayerProps({ ed, L, p, on }) {
  return (
    <>
      {ed.isMissing && ed.isMissing(L) && <MissingNotice ed={ed} L={L} />}
      {(L.type === 'text' || L.type === 'subtitulos') && <TextProps ed={ed} L={L} p={p} on={on} />}
      {L.type === 'image' && <ImageProps key={L.id + '|' + (L.src || '')} ed={ed} L={L} p={p} on={on} />}
      {L.type === 'video' && <VideoProps ed={ed} L={L} p={p} on={on} />}
      {L.type === 'audio' && <AudioProps ed={ed} L={L} p={p} on={on} />}
      {L.type === 'shape' && <ShapeProps L={L} p={p} on={on} />}
      {L.type === 'sticker' && <StickerProps L={L} p={p} on={on} />}
      {L.type === 'fases' && <FasesDataSections k={L} p={p} on={on} onTitle={() => ed.buildLayers()} onMark={ed.startMarking ? () => ed.startMarking() : null} openTitle />}
      {L.type === 'tabla' && <TablaDataSections k={L} p={p} on={on} onTitle={() => ed.buildLayers()} onMark={ed.startMarking ? () => ed.startMarking() : null} openTitle />}
      {L.type !== 'audio' && <Section key="pos" title="Posición y orden" open={ed.positionOpen}>
        <Row cols={3}>
          <Field label="X"><Num o={L} k="x" id={p + 'x'} on={on} unit="px" /></Field>
          <Field label="Y"><Num o={L} k="y" id={p + 'y'} on={on} unit="px" /></Field>
          <Field label="Giro"><Num o={L} k="rot" id={p + 'rot'} on={on} min={-360} max={360} unit="°" /></Field>
        </Row>
        <Field label="Opacidad"><Range o={L} k="opacity" id={p + 'op'} min={0} max={1} step={.01} fmt={pct} on={on} /></Field>
        <div class="btnrow">
          <button class="btn small" type="button" title="Centrar en horizontal" onClick={() => { L.x = ed.DW / 2; on(true, true); }}>Centrar H</button>
          <button class="btn small" type="button" title="Centrar en vertical" onClick={() => { L.y = ed.DH / 2; on(true, true); }}>Centrar V</button>
        </div>
        <div class="btnrow">
          <button class="btn small" type="button" onClick={() => ed.move(L.id, 'top')}>Al frente</button>
          <button class="btn small" type="button" onClick={() => ed.move(L.id, 1)}>Subir</button>
          <button class="btn small" type="button" onClick={() => ed.move(L.id, -1)}>Bajar</button>
          <button class="btn small" type="button" onClick={() => ed.move(L.id, 'bottom')}>Al fondo</button>
        </div>
      </Section>}
    </>
  );
}

/* una capa (pestaña Efectos): Sombra, Contorno, Efectos del sujeto, Ajustes de imagen o de color, Fusión con lo de detrás y Máscara */
function LayerEffectsProps({ L, p, on }) {
  return (
    <>
      <ShadowSection L={L} p={p} on={on} />
      {L.type === 'image' && !L.frame && (
        <Section key="contorno" title="Contorno" open={!!L.cutFrom}>
          <Check o={L} k="outline" id={p + 'ol'} label="Contorno" title="Borde alrededor del recorte" aria-label="Borde alrededor del recorte" on={on} rebuild />
          {L.outline && <Row cols={2}>
            <Field label="Color"><Color o={L} k="outlineColor" id={p + 'olc'} on={on} /></Field>
            <Field label="Grosor"><Range o={L} k="outlineW" id={p + 'olw'} min={2} max={40} step={1} fmt={v => v} on={on} /></Field>
          </Row>}
          {L.outline && <Row cols={2}>
            <Field label="Segundo contorno"><Color o={{ get v() { return L.outline2Color || '#000000'; }, set v(x) { L.outline2Color = x; } }} k="v" id={p + 'ol2c'} on={on} /></Field>
            <Field label="Grosor"><Range o={{ get v() { return L.outline2W || 0; }, set v(x) { L.outline2W = x; } }} k="v" id={p + 'ol2w'} min={0} max={40} step={1} fmt={v => v || 'no'} on={on} /></Field>
          </Row>}
        </Section>
      )}
      {L.type === 'image' && L.src && (
        <Section key="efectos" title="Efectos del sujeto" open={!!(L.glow || L.cutFrom)}>
          <div class="btnrow">
            <button class="btn small" type="button" onClick={() => { Object.assign(L, { glow: true, glowColor: L.glowColor || '#22D3C5', glowSize: L.glowSize ?? 50 }); on(true, true); }}>Halo de color</button>
            <button class="btn small" type="button" onClick={() => { Object.assign(L, { shadow: true, shadowColor: '#000000', shadowA: .55, shadowBlur: 0, shadowX: 18, shadowY: 18 }); on(true, true); }}>Sombra larga</button>
            {!L.frame && L.outline && <button class="btn small" type="button" onClick={() => { Object.assign(L, { outline2W: 10, outline2Color: '#000000' }); on(true, true); }}>Contorno doble</button>}
          </div>
          <Check o={L} k="glow" id={p + 'glow'} label="Halo de color" title="Halo de color alrededor (rim light)" aria-label="Halo de color alrededor (rim light)" on={on} rebuild />
          {L.glow && <Row cols={2}>
            <Field label="Color halo"><Color o={L} k="glowColor" id={p + 'glc'} on={on} /></Field>
            <Field label="Tamaño"><Range o={{ get v() { return L.glowSize ?? 40; }, set v(x) { L.glowSize = x; } }} k="v" id={p + 'gls'} min={5} max={150} step={1} fmt={v => v} on={on} /></Field>
          </Row>}
        </Section>
      )}
      {L.type === 'image' && <AdjustSection L={L} p={p} on={on} />}
      {L.type === 'video' && <AdjustSection L={L} p={p} on={on} title="Ajustes de color" />}
      <Section key="fusion" title="Fusión y máscara" open>
        <Field label="Fusión" title="Fusión con lo de detrás"><Select o={{ get v() { return L.blend || 'normal'; }, set v(x) { L.blend = x; } }} k="v" id={p + 'blend'} list={BLEND_LIST} on={on} aria-label="Fusión con lo de detrás" /></Field>
        <Field label="Máscara"><Select o={{ get v() { return L.matte || ''; }, set v(x) { if (x) L.matte = x; else delete L.matte; } }} k="v" id={p + 'matte'} list={MATTE_LIST} on={on} /></Field>
      </Section>
    </>
  );
}

function ShadowSection({ L, p, on }) {
  return (
    <Section key="sombra" title="Sombra">
      <Check o={L} k="shadow" id={p + 'sh'} label="Sombra" title="Activar sombra" aria-label="Activar sombra" on={on} rebuild />
      {L.shadow && <>
        <Row cols={2}>
          <Field label="Color"><Color o={L} k="shadowColor" id={p + 'shc'} on={on} /></Field>
          <Field label="Intensidad"><Range o={L} k="shadowA" id={p + 'sha'} min={0} max={1} step={.05} fmt={pct} on={on} /></Field>
        </Row>
        <Field label="Desenfoque"><Range o={L} k="shadowBlur" id={p + 'shb'} min={0} max={80} step={1} fmt={px} on={on} /></Field>
        <Row cols={2}>
          <Field label="Desplazamiento X"><Num o={L} k="shadowX" id={p + 'shx'} on={on} unit="px" /></Field>
          <Field label="Desplazamiento Y"><Num o={L} k="shadowY" id={p + 'shy'} on={on} unit="px" /></Field>
        </Row>
        {L.type === 'shape' && <Field label="Expansión" title="Expansión (spread)"><Range o={{ get v() { return L.shadowSpread || 0; }, set v(x) { if (x) L.shadowSpread = x; else delete L.shadowSpread; } }} k="v" id={p + 'shs'} min={-40} max={80} step={1} fmt={px} on={on} aria-label="Expansión (como el spread de CSS)" /></Field>}
        <Check o={L} k="shadowEsc" id={p + 'shesc'} label="Escalar con capa" title="La sombra crece y se encoge con la capa" aria-label="La sombra crece y se encoge con la capa" on={on} />
      </>}
    </Section>
  );
}

/* vista previa de un estilo rápido de texto */
function StyleButton({ s, onPick }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const c = ref.current.getContext('2d');
    fontsReady.then(() => { const T = Object.assign({ type: 'text', text: 'Abc', x: 110, y: 35, size: 44, lh: 1, align: 'center' }, clone(s.p)); T.strokeW = (T.strokeW || 0) * .4; T.shadowX = (T.shadowX || 0) * .4; T.shadowY = (T.shadowY || 0) * .4; T.boxPad = (T.boxPad || 0) * .4; c.clearRect(0, 0, 220, 70); drawLayer(c, T); });
  }, []);
  return <button type="button" class="stylebtn" title={s.name} onClick={onPick}><canvas ref={ref} width={220} height={70} /><span>{s.name}</span></button>;
}

function TextProps({ ed, L, p, on }) {
  const applyStyle = s => { const k = L.size / 110; const q = clone(s.p); ['strokeW', 'boxPad', 'shadowX', 'shadowY'].forEach(n => { if (q[n] != null) q[n] *= Math.max(.3, k); }); Object.assign(L, q); on(true, true); };
  return (
    <>
      {L.type === 'subtitulos'
        ? <><CuesSection ed={ed} L={L} p={p} on={on} /><HighlightSubtitles L={L} p={p} on={on} /></>
        : <Field label="Texto"><Text o={L} k="text" id={p + 'text'} multiline on={(c, r) => { on(c, r); if (!c) ed.buildLayers(); }} /></Field>}
      <Section key="estilos" title="Estilos rápidos">
        <div class="stylegrid">{textStyles().map(s => <StyleButton s={s} onPick={() => applyStyle(s)} />)}</div>
      </Section>
      <Section key="letra" title="Letra" open>
        <Row cols={2}>
          <Field label="Tipografía"><Select o={L} k="font" id={p + 'font'} list={FONT_LIST} on={on} /></Field>
          <Field label="Tamaño"><Num o={L} k="size" id={p + 'size'} on={on} min={4} max={800} unit="px" /></Field>
        </Row>
        {FONT_WEIGHTS[L.font] && <Field label="Peso"><Select o={{ get v() { return String(L.weight || ''); }, set v(x) { if (x) L.weight = +x; else delete L.weight; } }} k="v" id={p + 'weight'} list={[['', 'El de la tipografía'], ...FONT_WEIGHTS[L.font].map(w => [String(w), String(w)])]} on={on} /></Field>}
        <Row cols={2}>
          <Check o={L} k="upper" id={p + 'up'} label="Mayúsculas" on={on} />
          <Check o={L} k="italic" id={p + 'it'} label="Cursiva" on={on} />
        </Row>
        <Row cols={2}>
          <Field label="Alineación"><Select o={L} k="align" id={p + 'al'} list={[['center', 'Centro'], ['left', 'Izquierda'], ['right', 'Derecha']]} on={on} /></Field>
          <Field label="Interlineado"><Range o={L} k="lh" id={p + 'lh'} min={.7} max={1.6} step={.01} fmt={v => dec(v, 2)} on={on} /></Field>
        </Row>
        <Field label="Espaciado" title="Espaciado entre letras"><Range o={L} k="spacing" id={p + 'spc'} min={-10} max={40} step={.5} fmt={px} on={on} aria-label="Espaciado entre letras" /></Field>
      </Section>
      <Section key="color" title="Color y contorno" open>
        <Row cols={2}>
          <Field label="Relleno"><Color o={L} k="fill" id={p + 'fill'} on={on} /></Field>
          <Field label="Contorno"><Color o={L} k="stroke" id={p + 'stroke'} on={on} /></Field>
        </Row>
        <Field label="Grosor trazo" title="Grosor del contorno"><Range o={L} k="strokeW" id={p + 'sw'} min={0} max={40} step={.5} fmt={px} on={on} aria-label="Grosor del contorno" /></Field>
        <Check o={L} k="grad" id={p + 'grad'} label="Degradado" title="Degradado de arriba a abajo" aria-label="Degradado de arriba a abajo" on={on} rebuild />
        {L.grad && <Field label="Color 2" title="Color de abajo"><Color o={L} k="fill2" id={p + 'fill2'} on={on} /></Field>}
      </Section>
      <Section key="caja" title="Caja de fondo">
        <Check o={L} k="box" id={p + 'box'} label="Caja de fondo" title="Poner una caja detrás" aria-label="Poner una caja detrás" on={on} rebuild />
        {L.box && <>
          <Row cols={2}>
            <Field label="Color"><Color o={L} k="boxColor" id={p + 'boxc'} on={on} /></Field>
            <Field label="Esquinas"><Range o={L} k="boxRadius" id={p + 'boxr'} min={0} max={80} step={1} fmt={px} on={on} /></Field>
          </Row>
          <Field label="Margen"><Range o={L} k="boxPad" id={p + 'boxp'} min={0} max={80} step={1} fmt={px} on={on} /></Field>
        </>}
      </Section>
    </>
  );
}

const edgeLabel = e => (Math.abs(e) < .01 ? 'Normal' : e > 0 ? 'Más ajustado' : 'Más amplio');
function ImageProps({ ed, L, p, on }) {
  const rec = IMG.get(L.src);
  const [status, setStatus] = useState(rec ? '' : 'Primero elige una foto.');
  const [prog, setProg] = useState(null); // null = sin barra (M9)
  const [busy, setBusy] = useState(BGR.busy);
  const [edge, setEdge] = useState(ed.review ? ed.review.edge : 0);
  const R = ed.review && ed.review.layerId === L.id ? ed.review : null;
  const quitarFondo = async () => {
    if (BGR.busy) return; BGR.busy = true; setBusy(true); setProg(0);
    setStatus(BGR.ready ? 'Analizando la foto…' : 'Cargando el modelo de recorte (solo la primera vez, unos 45 MB)…');
    try {
      const raw = await BGR.mask(rec.canvas, v => { setProg(v); if (v >= 1) setStatus('Analizando la foto…'); });
      BGR.busy = false; setBusy(false);
      ed.review = { layerId: L.id, orig: L.src, raw, edge: 0, invert: false, tempId: 'review-' + uid() };
      ed.updateReview(); ed.buildProps();
    } catch (e) { BGR.busy = false; setBusy(false); setProg(null); setStatus('No se ha podido analizar la foto: ' + (e.message || e)); }
  };
  const restore = () => { const o = IMG.get(L.cutFrom), c = IMG.get(L.src); if (o && c) L.w = L.w * o.w / c.w; L.src = L.cutFrom; L.cutFrom = null; ed.commit(); ed.refresh(true); };
  return (
    <>
      <div class="btnrow"><button class="btn" type="button" onClick={() => { ed._fileTarget = L.id; ed.fileIn.click(); }}>{L.src ? 'Cambiar foto' : 'Elegir foto'}</button></div>
      <Section key="recorte" title="Quitar fondo" open>
        {R ? (
          <div class="review">
            <Field label="Borde del recorte">
              <div class="rangeval">
                <input type="range" id={p + 'edge'} min={-.3} max={.3} step={.02} value={edge} style={{ '--p': (edge + .3) / .6 }}
                  onInput={e => { R.edge = parseFloat(e.currentTarget.value); setEdge(R.edge); clearTimeout(ed._rv); ed._rv = setTimeout(() => ed.updateReview(), 60); }} />
                <output>{edgeLabel(edge)}</output>
              </div>
            </Field>
            <div class="btnrow">
              <button class="btn primary" type="button" onClick={() => ed.applyReview()}>Aplicar recorte</button>
              <button class="btn" type="button" aria-pressed={R.invert ? 'true' : 'false'} onClick={() => { R.invert = !R.invert; ed.updateReview(); ed.buildProps(); }}>Invertir</button>
              <button class="btn" type="button" onClick={() => ed.cancelReview()}>Cancelar</button>
            </div>
          </div>
        ) : <>
          <div class="btnrow">
            <button class="btn primary" type="button" disabled={!rec || busy} onClick={quitarFondo}>{busy ? 'Analizando…' : 'Quitar fondo'}</button>
            {L.cutFrom && IMG.has(L.cutFrom) && <button class="btn" type="button" onClick={restore}>Recuperar el original</button>}
          </div>
          {prog !== null && <div class="progress" role="progressbar" aria-label="Progreso" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(prog * 100)}><div style={`width:${(prog * 100).toFixed(0)}%`} /></div>}
          <p class="status" role="status">{status}</p>
        </>}
      </Section>
      {L.frame && <FrameSection L={L} p={p} on={on} />}
    </>
  );
}

/* marco de una foto o un vídeo: la imagen se recorta a w×fh y se encuadra con zoom y desplazamiento */
function FrameSection({ L, p, on }) {
  return (
    <Section key="encuadre" title="Encuadre" open>
      <Field label="Zoom"><Range o={L} k="zoom" id={p + 'zm'} min={1} max={3} step={.01} fmt={v => dec(v, 2) + '×'} on={on} /></Field>
      <Row cols={2}>
        <Field label="Desplazar X" title="Mover a los lados"><Range o={L} k="ox" id={p + 'ox'} min={-1} max={1} step={.01} fmt={v => Math.round(v * 100)} on={on} aria-label="Mover a los lados" /></Field>
        <Field label="Desplazar Y" title="Mover arriba / abajo"><Range o={L} k="oy" id={p + 'oy'} min={-1} max={1} step={.01} fmt={v => Math.round(v * 100)} on={on} aria-label="Mover arriba / abajo" /></Field>
      </Row>
      <Row cols={2}>
        <Field label="Ancho marco" title="Ancho del marco"><Num o={L} k="w" id={p + 'fw'} on={on} min={10} unit="px" aria-label="Ancho del marco" /></Field>
        <Field label="Alto marco" title="Alto del marco"><Num o={L} k="fh" id={p + 'fhh'} on={on} min={10} unit="px" aria-label="Alto del marco" /></Field>
      </Row>
    </Section>
  );
}
/* shorts S3: fondo desenfocado y zonas «tapar» (x, y, ancho y alto en % del plano original del vídeo) */
function ShortSection({ L, p, on }) {
  const zonas = L.tapar || [];
  const campo = (z, i) => ({ get v() { return Math.round(z[i] * 1000) / 10; }, set v(x) { z[i] = Math.min(1, Math.max(0, x / 100)); } });
  return (
    <Section key="short" title="Fondo y tapar">
      <Check o={L} k="fondoBorroso" id={p + 'fb'} label="Fondo desenfocado" on={on} />
      {zonas.length > 0 && <div class="tapar-cab"><span>X</span><span>Y</span><span>Ancho</span><span>Alto</span><span /></div>}
      {zonas.map((z, n) => (
        <div class="tapar-fila" key={n}>
          {[0, 1, 2, 3].map(i => <Num o={campo(z, i)} k="v" id={`${p}tp${n}_${i}`} aria-label={`Zona ${n + 1}: ${['X', 'Y', 'ancho', 'alto'][i]}`} on={on} min={0} max={100} unit="%" step={1} />)}
          <button class="btn small" type="button" title="Eliminar zona" aria-label="Eliminar zona" onClick={() => { L.tapar = zonas.filter((_, j) => j !== n); if (!L.tapar.length) delete L.tapar; on(true, true); }}>×</button>
        </div>
      ))}
      <div class="btnrow"><button class="btn small" type="button" onClick={() => { L.tapar = [...zonas, [.05, .05, .3, .1]]; on(true, true); }}>+ Tapar zona</button></div>
    </Section>
  );
}
/* brillo, contraste, saturación, look, viñeta, ancho y voltear (fotos y vídeos) */
function AdjustSection({ L, p, on, title = 'Ajustes de imagen' }) {
  return (
    <Section key="ajustes" title={title}>
      <Row cols={2}>
        <Field label="Brillo"><Range o={L} k="bright" id={p + 'br'} min={40} max={180} step={1} fmt={v => v + '%'} on={on} /></Field>
        <Field label="Contraste"><Range o={L} k="contrast" id={p + 'ct'} min={40} max={180} step={1} fmt={v => v + '%'} on={on} /></Field>
      </Row>
      <Row cols={2}>
        <Field label="Saturación"><Range o={L} k="sat" id={p + 'sa'} min={0} max={220} step={1} fmt={v => v + '%'} on={on} /></Field>
        <Field label="Look" title="Color (look)"><Select o={{ get v() { return L.look || ''; }, set v(x) { if (x) L.look = x; else delete L.look; } }} k="v" id={p + 'look'} list={LOOK_LIST} on={on} aria-label="Color (look)" /></Field>
      </Row>
      <Row cols={2}>
        {(L.frame || L.type === 'video' || (!L.cutFrom && !L.outline))
          ? <Field label="Viñeta" title="Viñeta (bordes más oscuros)"><Range o={{ get v() { return L.vignette || 0; }, set v(x) { L.vignette = x; } }} k="v" id={p + 'vig'} min={0} max={1} step={.05} fmt={v => Math.round(v * 100) + '%'} on={on} aria-label="Viñeta (bordes más oscuros)" /></Field>
          : <div />}
        {L.frame ? <div /> : <Field label="Ancho"><Num o={L} k="w" id={p + 'w'} on={on} min={10} unit="px" /></Field>}
      </Row>
      <Check o={L} k="flip" id={p + 'flip'} label="Voltear" on={on} />
    </Section>
  );
}

/* 1:05,3 */
const clock = s => { s = Math.max(0, s || 0); const m = Math.floor(s / 60), r = s - m * 60; return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1).replace('.', ',')}`; };
/* trozo del archivo, volumen y silenciar (vídeo y audio). Al cambiar el inicio, el final no pasa del archivo */
function ClipFields({ ed, L, p, on, m }) {
  const dur = m && m.dur, quiet = L.type === 'video' && L.silent; // un vídeo cuyo sonido va en su capa de audio no tiene volumen propio
  const from = { get v() { return L.from || 0; }, set v(x) { ed.setClip(L, 'from', x); } };
  return <>
    {m && <p class="hint">{m.name} · {clock(dur)}</p>}
    <Row cols={quiet ? 1 : 2}>
      <Field label="Inicio clip" title="Empieza en el segundo del archivo"><Num o={from} k="v" id={p + 'from'} min={0} max={dur ? Math.max(0, dur - .1) : 36000} step={.1} unit="s" on={c => on(c, c)} aria-label="Empieza en el segundo" /></Field>
      {!quiet && <Field label="Volumen"><Range o={{ get v() { return L.vol ?? 1; }, set v(x) { L.vol = x; } }} k="v" id={p + 'vol'} min={0} max={1.5} step={.05} fmt={pct} on={on} /></Field>}
    </Row>
    {!quiet && <Check o={L} k="muted" id={p + 'mute'} label="Silenciar" title="Sin sonido" aria-label="Sin sonido" on={on} />}
  </>;
}
/* vídeo y audio vinculados: estado y botones (Ctrl+Alt+L). Un vídeo que suena por su cuenta (de un proyecto de antes) puede separar su audio */
function LinkRow({ ed, L }) {
  const mates = ed.linkMates(L), mate = mates[0];
  if (mate) return (
    <div class="linkrow">
      <span class="hint">Vinculado con «{layerLabel(mate)}»</span>
      <div class="btnrow"><button class="btn small" type="button" title={`Vinculado con «${layerLabel(mate)}» (${mate.type === 'audio' ? 'su audio' : 'su vídeo'}): se mueven y cortan juntos. Ctrl+Alt+L`} onClick={() => { ed.setSelection([L.id]); ed.unlinkSel(); }}>Desvincular audio y vídeo</button></div>
    </div>
  );
  if (L.type === 'video' && !L.silent) return (
    <div class="linkrow">
      <div class="btnrow"><button class="btn small" type="button" title="Separa el audio en una capa vinculada independiente" onClick={() => ed.separateAudio(L)}>Separar el audio</button></div>
    </div>
  );
  if (L.type === 'video') return (
    <div class="linkrow">
      <div class="btnrow"><button class="btn small" type="button" title="Devuelve el audio interno al vídeo" onClick={() => { delete L.silent; ed.commit(); ed.refresh(true); }}>Devolverle su sonido</button></div>
    </div>
  );
  return null;
}
/* «Transcribir» (solo con el servidor de Node): subtítulos con la palabra resaltada para lo que se oye en esta capa */
function TranscribeButton({ ed, L }) {
  const m = ed.mediaItem(L.src);
  if (!servidorUltimo() || !m) return null;
  return (
    <div class="btnrow">
      <button class="btn small" type="button" disabled={!!ed.transc} title={ed.transc ? 'Transcribiendo… mira el panel «Medios».' : 'Crea los subtítulos de lo que se oye en la línea de tiempo'} onClick={() => ed.transcribe(m, L)}><Icon name="captions" size={14} />Transcribir</button>
    </div>
  );
}
/* «Subtitular pista» (Fase I.2): los subtítulos de lo que suena en toda la pista del clip, siguiendo el montaje */
function SubtitleTrackButton({ ed, L }) {
  const t = trackById(ed.doc, L.track);
  if (!servidorUltimo() || !t) return null;
  const hay = !!capaDePista(ed.doc, t.id);
  return (
    <div class="btnrow">
      <button class="btn small" type="button" disabled={!!ed.transc} title="Subtitula todos los clips de esta pista, con los cortes del montaje (usa lo ya transcrito de cada medio)" onClick={() => ed.subtitleTrack(t, { actualizar: hay })}><Icon name="captions" size={14} />{hay ? 'Actualizar subtítulos de ' : 'Subtitular pista '}{t.name}</button>
    </div>
  );
}
function VideoProps({ ed, L, p, on }) {
  return (
    <>
      <Section key="video" title="Vídeo" open>
        <ClipFields ed={ed} L={L} p={p} on={on} m={ed.mediaItem(L.src)} />
        <div class="btnrow">
          <button class="btn small" type="button" onClick={() => ed.fitVideo(L, true)}>Llenar el lienzo</button>
          <button class="btn small" type="button" onClick={() => ed.fitVideo(L, false)}>Verlo entero</button>
        </div>
        <LinkRow ed={ed} L={L} />
        <TranscribeButton ed={ed} L={L} />
      </Section>
      {L.frame && <FrameSection L={L} p={p} on={on} />}
      <ShortSection L={L} p={p} on={on} />
    </>
  );
}
function AudioProps({ ed, L, p, on }) {
  const dur = ed.doc.dur;
  const start = { get v() { return L.start; }, set v(x) { ed.setClip(L, 'start', x); } }, end = { get v() { return L.end; }, set v(x) { ed.setClip(L, 'end', x); } };
  return (
    <Section key="audio" title="Audio" open>
      <ClipFields ed={ed} L={L} p={p} on={on} m={ed.mediaItem(L.src)} />
      {ed.motion && (
        <Row cols={2}>
          <Field label="Aparece"><Num o={start} k="v" id={p + 'start'} min={0} max={dur} unit="s" step={.1} on={c => on(c, c)} /></Field>
          <Field label="Desaparece"><Num o={end} k="v" id={p + 'end'} min={0} max={dur} unit="s" step={.1} on={c => on(c, c)} /></Field>
        </Row>
      )}
      <LinkRow ed={ed} L={L} />
      <TranscribeButton ed={ed} L={L} />
      <SubtitleTrackButton ed={ed} L={L} />
    </Section>
  );
}

/* tipos de forma: los de la app y los de la biblioteca (y el actual, aunque ya no esté en ella) */
function shapeList(cur) {
  const list = [...SHAPE_LIST, ...LIBRARY.shapes.map(s => [s.id, s.nombre + ' (Claude)'])];
  return cur && !list.some(([v]) => v === cur) ? [...list, [cur, cur + ' (no está en la biblioteca)']] : list;
}
function ShapeProps({ L, p, on }) {
  const stroked = isStroked(L.shape);
  return (
    <>
      <Section key="forma" title="Forma" open>
        <Field label="Tipo"><Select o={L} k="shape" id={p + 'shape'} list={shapeList(L.shape)} on={on} /></Field>
        <Row cols={2}>
          <Field label="Ancho"><Num o={L} k="w" id={p + 'w'} on={on} min={4} unit="px" /></Field>
          <Field label="Alto"><Num o={L} k="h" id={p + 'h'} on={on} min={4} unit="px" /></Field>
        </Row>
        <Row cols={2}>
          <Field label={stroked ? 'Color del trazo' : 'Relleno'}><Color o={L} k="fill" id={p + 'fill'} on={on} /></Field>
          {stroked
            ? <Field label="Grosor"><Range o={L} k="strokeW" id={p + 'sw'} min={2} max={60} step={1} fmt={px} on={on} /></Field>
            : <Field label="Borde"><Color o={L} k="stroke" id={p + 'stroke'} on={on} /></Field>}
        </Row>
        {!stroked && <>
          <Row cols={2}>
            <Check o={L} k="fade" id={p + 'fade'} label="Difuminar" title="Difuminar hacia arriba" aria-label="Difuminar hacia arriba" on={on} />
            <Field label="Grosor borde" title="Grosor del borde"><Range o={L} k="strokeW" id={p + 'sw'} min={0} max={30} step={.5} fmt={px} on={on} aria-label="Grosor del borde" /></Field>
          </Row>
          <Check o={L} k="grad" id={p + 'grad'} label="Degradado" title="Degradado de arriba a abajo" aria-label="Degradado de arriba a abajo" on={on} rebuild />
          {L.grad && <Field label="Color 2" title="Color de abajo"><Color o={L} k="fill2" id={p + 'fill2'} on={on} /></Field>}
          {L.shape === 'rect' && <Field label="Esquinas"><Range o={L} k="radius" id={p + 'rad'} min={0} max={200} step={1} fmt={px} on={on} /></Field>}
        </>}
      </Section>
    </>
  );
}

/* iconos del sticker: los animados y los de la biblioteca (y el actual, aunque ya no esté en ella) */
function stickerIconList(cur) {
  const list = [...STICKER_ICONS, ...LIBRARY.icons.map(ic => [ic.id, ic.nombre + ' (Claude)', ic.descripcion])];
  return cur && !list.some(([v]) => v === cur) ? [...list, [cur, cur + ' (no está en la biblioteca)']] : list;
}
function StickerProps({ L, p, on }) {
  return (
    <>
      <Section key="sticker" title="Sticker" open>
        {/* un sticker antiguo con emoji pasa a icono al elegir uno */}
        <IconGrid list={stickerIconList(L.icon)} fill={L.fill} current={L.icon} onPick={id => { L.icon = id; delete L.emoji; on(true, true); }} />
        <Row cols={2}>
          <Field label="Color fondo" title="Color del círculo"><Color o={L} k="fill" id={p + 'fill'} on={on} aria-label="Color del círculo" /></Field>
          <Field label="Tamaño"><Num o={L} k="size" id={p + 'size'} on={on} min={10} max={2000} unit="px" /></Field>
        </Row>
      </Section>
    </>
  );
}

/* ---------- proyecto: nombre, abrir otro, copia .json ---------- */
function ProjectSection({ ed }) {
  return (
    <Section key="proyecto" title="Proyecto">
      <Field label="Nombre" title="Nombre del proyecto">
        <input type="text" id={ed.kind + '-pname'} value={ed.pname} aria-label="Nombre del proyecto" onChange={e => ed.rename(e.currentTarget.value)} />
      </Field>
      <div class="btnrow">
        <button class="btn" type="button" onClick={() => ed.openProjects()}>Abrir otro</button>
        <button class="btn" type="button" disabled={!DOWNLOADS} onClick={() => ed.exportProject()}>Guardar copia (.json)</button>
        <button class="btn" type="button" onClick={() => ed.jsonIn.click()}>Importar copia</button>
      </div>
    </Section>
  );
}

const normSearch = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const matchName = (name, query) => {
  const nq = normSearch(query).trim();
  if (!nq) return true;
  const nn = normSearch(name);
  return nn.includes(nq) || nn.replace(/\bsuscr/g, 'subscr').includes(nq);
};

/* ============================================================
   PESTAÑA ELEMENTOS (columna izquierda, 2.3):
   Buscador por nombre (sin distinguir tildes ni mayúsculas) y apartados plegables:
   «Elementos rápidos» (Motion), «Formas», «Stickers» y «Creados por Claude».
   Clic inserta como en los menús; arrastrar al lienzo inserta donde se suelta.
   ============================================================ */
function ElementsPanel({ ed }) {
  const [q, setQ] = useState('');
  const [, setLibRev] = useState(0);
  useEffect(() => onLibraryChange(() => setLibRev(r => r + 1)), []);
  const startDrag = (e, spec) => {
    e.dataTransfer.setData('text/x-element', JSON.stringify(spec));
    e.dataTransfer.effectAllowed = 'copy';
  };
  const smarts = ed.motion ? [
    ['subtitulos', 'Subtítulos', 'Todos los subtítulos de un vídeo en una sola capa: la frase que se oye, con la palabra que suena resaltada'],
  ].filter(([, l]) => matchName(l, q)) : [];
  const quicks = ed.motion ? [...QUICK_ELEMENTS.filter(it => !it.marca), ...TRANSITIONS].filter(it => matchName(it.name, q)) : [];
  const kitId = ed.motion ? kitDeDoc(ed.doc) : '', marcas = ed.motion ? QUICK_ELEMENTS.filter(it => it.marca && it.kit === kitId && matchName(it.name, q)) : [];
  const shapes = SHAPE_LIST.filter(([, l]) => matchName(l, q));
  const cGroups = groupsFor(ed.kind).filter(g => matchName(g.nombre, q));
  const cShapes = LIBRARY.shapes.filter(s => matchName(s.nombre, q));
  const cIcons = LIBRARY.icons.filter(ic => matchName(ic.nombre, q)).map(ic => [ic.id, ic.nombre, ic.descripcion]);
  const hasClaude = groupsFor(ed.kind).length + LIBRARY.shapes.length + LIBRARY.icons.length > 0;
  const showClaude = hasClaude && (cGroups.length + cShapes.length + cIcons.length > 0);
  const anyMatch = smarts.length + marcas.length + quicks.length + shapes.length + cGroups.length + cShapes.length + cIcons.length > 0;

  return (
    <div class="tabpane elemspane">
      <input type="search" class="elemssearch" placeholder="Buscar elemento…" aria-label="Buscar elemento"
        value={q} onInput={e => setQ(e.currentTarget.value)} onKeyDown={e => e.stopPropagation()} />
      {!anyMatch && <p class="hint empty">Ningún elemento coincide con la búsqueda.</p>}
      {ed.motion && smarts.length > 0 && (
        <Section key="el-smart" title="Subtítulos" open>
          <div class="elemlist">
            {smarts.map(([type, label, desc]) => (
              <div key={type} class="elemwrap" draggable onDragStart={e => startDrag(e, { kind: 'smart', type })}>
                <button type="button" class="elemitem" title={desc} onClick={() => ed.addSmart(type)}>
                  {label}
                </button>
              </div>
            ))}
          </div>
        </Section>
      )}
      {ed.motion && marcas.length > 0 && (
        <Section key="el-marca" title={'Marca ' + kitJson(kitId).nombre} open>
          <div class="elemlist">
            {marcas.map(it => (
              <div key={it.name} class="elemwrap" draggable onDragStart={e => startDrag(e, { kind: 'quick', name: it.name })}>
                <button type="button" class="elemitem" title={it.desc || it.name} onClick={() => ed.addQuick(it)}>
                  {it.name}
                </button>
              </div>
            ))}
          </div>
        </Section>
      )}
      {ed.motion && quicks.length > 0 && (
        <Section key="el-quicks" title="Elementos rápidos" open>
          <div class="elemlist">
            {quicks.map(it => (
              <div key={it.name} class="elemwrap" draggable onDragStart={e => startDrag(e, { kind: 'quick', name: it.name })}>
                <button type="button" class="elemitem" title={it.desc || it.name} onClick={() => ed.addQuick(it)}>
                  {it.name}
                </button>
              </div>
            ))}
          </div>
        </Section>
      )}
      {shapes.length > 0 && (
        <Section key="el-shapes" title="Formas" open>
          <div class="elemlist">
            {shapes.map(([v, l]) => (
              <div key={v} class="elemwrap" draggable onDragStart={e => startDrag(e, { kind: 'shape', id: v })}>
                <button type="button" class="elemitem" title={l} onClick={() => ed.addShape(v)}>
                  {l}
                </button>
              </div>
            ))}
          </div>
        </Section>
      )}
      {showClaude && (
        <Section key="el-claude" title="Creados por Claude" open>
          {(cGroups.length > 0 || cShapes.length > 0) && (
            <div class="elemlist">
              {cGroups.map(g => (
                <div key={'g-' + g.id} class="elemwrap" draggable onDragStart={e => startDrag(e, { kind: 'group', id: g.id })}>
                  <button type="button" class="elemitem" title={g.descripcion || g.nombre} onClick={() => ed.addLibraryGroup(g)}>
                    {g.nombre}
                  </button>
                </div>
              ))}
              {cShapes.map(s => (
                <div key={'s-' + s.id} class="elemwrap" draggable onDragStart={e => startDrag(e, { kind: 'shape', id: s.id })}>
                  <button type="button" class="elemitem" title={s.descripcion || s.nombre} onClick={() => ed.addShape(s.id)}>
                    {s.nombre}
                  </button>
                </div>
              ))}
            </div>
          )}
          {cIcons.length > 0 && (
            <IconGrid list={cIcons} onPick={icon => ed.addSticker({ icon })}
              onDragStart={(e, icon) => startDrag(e, { kind: 'sticker', id: icon })} />
          )}
        </Section>
      )}
    </div>
  );
}

export { LayerList, PropsPanel, ProjectSection, ElementsPanel };
