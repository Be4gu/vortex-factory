import { clone, uid } from '../core/base.js';
import { phaseTiming, tableTiming } from '../engine/templates.js';
import { editorDefaults } from './defaults.js';
import { normalizeScene } from './scene.js';
import { TPL_DEFAULTS } from './tpl-defaults.js';
import { DB, LS, SCHEMA_VERSION } from '../services/db.js';
import { PROJECTS_CHANGED } from '../services/projects.js';

export function buildFasesDoc(saved = null) {
  const kf = Object.assign(clone(TPL_DEFAULTS.fases), saved || {});
  const lf = Object.assign(editorDefaults.fases(), kf, {
    id: uid(),
    x: 960,
    y: 540,
    start: 0,
  });
  const td = phaseTiming(lf).dur;
  const dur = Math.min(120, Math.ceil(td * 10) / 10);
  lf.end = dur;
  const doc = {
    dur,
    fps: 30,
    bg: kf.bg || 'montana',
    dim: kf.dim ?? 0.1,
    bgColor: kf.bgColor || '#12232B',
    bgImageId: kf.bgImageId || undefined,
    layers: [lf],
  };
  return /** @type {any} */ (normalizeScene(doc, 'motion'));
}

export function buildTablaDoc(saved = null) {
  const kt = Object.assign(clone(TPL_DEFAULTS.tabla), saved || {});
  const lt = Object.assign(editorDefaults.tabla(), kt, {
    id: uid(),
    x: 960,
    y: 540,
    start: 0,
  });
  const td = tableTiming(lt).dur;
  const dur = Math.min(120, Math.ceil(td * 10) / 10);
  lt.end = dur;
  const doc = {
    dur,
    fps: 30,
    bg: kt.bg || 'topo',
    dim: kt.dim ?? 0.15,
    bgColor: kt.bgColor || '#12232B',
    bgImageId: kt.bgImageId || undefined,
    layers: [lt],
  };
  return /** @type {any} */ (normalizeScene(doc, 'motion'));
}

/** Motion ya no trae plantillas (29/12/2026): las que había no se usaban. Las de antes de octubre se siguen pasando a proyectos (migrateTemplates) */
export const MOTION_TEMPLATES = [];

/**
 * Migra una sola vez localStorage['beagu-studio-tpl'] a dos proyectos de Motion.
 * @param {import('../ui/editor/MotionEditor.jsx').MotionEditor} ed
 */
export async function migrateTemplates(ed) {
  if (LS.get('beagu-studio-tpl-migrado', false)) return;
  const raw = LS.get('beagu-studio-tpl', null);
  if (!raw || typeof raw !== 'object') return;

  const docF = buildFasesDoc(raw.fases);
  const docT = buildTablaDoc(raw.tabla);
  const now = Date.now();

  await DB.put('projects', {
    id: uid(),
    schemaVersion: SCHEMA_VERSION,
    kind: 'motion',
    name: 'Fases (de Gráficos guiados)',
    updated: now,
    doc: docF,
    thumb: ed ? ed.thumbOf(docF) : '',
  });

  await DB.put('projects', {
    id: uid(),
    schemaVersion: SCHEMA_VERSION,
    kind: 'motion',
    name: 'Tabla de ejercicios (de Gráficos guiados)',
    updated: now + 1,
    doc: docT,
    thumb: ed ? ed.thumbOf(docT) : '',
  });

  LS.set('beagu-studio-tpl-migrado', true);
  PROJECTS_CHANGED();
}
