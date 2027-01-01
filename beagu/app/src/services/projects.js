import { layerRef } from '../model/scene.js';
import { trackById } from '../model/tracks.js';
import { anotarCambio } from './copias.js';
import { DB } from './db.js';
import { LOCAL } from './export.js';

/* ---------- lista de proyectos para el conector de Claude ----------
   El conector no puede leer la base de datos del navegador: la app le deja la lista en inbox/proyectos.json
   (servidor.ps1 acepta escribir solo ese archivo). Así Claude puede listar las animaciones y miniaturas.
   Solo en la versión del ordenador; si el servidor no lo admite (pruebas, desarrollo) no pasa nada. */
let timer = 0;
/* N.5: la lista vive en memoria (id -> entrada): al guardar un proyecto solo se rehace SU entrada y no se relee ninguno más; se lee todo una sola vez
   (o cuando algo cambia por fuera: se borran proyectos, se restaura una copia…) y no se vuelve a escribir inbox/proyectos.json si la lista no cambió */
/** @type {Map<string, { updated: number, item: any }> | null} */
let CACHE = null, ultimo = '';
/* órdenes de la bandeja que entiende esta versión de la app (además de crear escenas): así se sabe si ya se puede mandar una orden nueva,
   porque una versión antigua tomaría una orden que no conoce por una escena */
const ORDENES = ['borrar', 'editar', 'carpetas'];
const entrada = p => ({ tipo: p.kind === 'motion' ? 'animacion' : 'miniatura', nombre: p.name, deClaude: !!p.claude, actualizado: new Date(p.updated).toISOString(), ...(p.folder ? { carpeta: p.folder } : {}),
      // las de Claude, con sus capas: así puede nombrarlas al editarlas (editar_animacion)
      ...(p.claude ? { dur: p.doc.dur, capas: (p.doc.layers || []).map((L, i) => ({ i, tipo: L.type, nombre: layerRef(L), ...(p.kind === 'motion' ? { start: L.start, end: L.end, ...(trackById(p.doc, L.track) ? { pista: trackById(p.doc, L.track).name } : {}) } : {}) })) } : {}) });
async function publishProjects() {
  if (!CACHE) { const all = await DB.all('projects').catch(() => null); if (!all) return; CACHE = new Map(all.map(p => [p.id, { updated: p.updated, item: entrada(p) }])); }
  const lista = [...CACHE.values()].sort((a, b) => b.updated - a.updated).slice(0, 500).map(e => e.item);
  const huella = JSON.stringify(lista); if (huella === ultimo) return; // nada nuevo que publicar
  try { const r = await fetch('inbox/proyectos.json', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ actualizado: new Date().toISOString(), ordenes: ORDENES, proyectos: lista }) }); if (r.ok) ultimo = huella; } catch (e) {}
}
/** avisa de que han cambiado los proyectos: la lista se vuelve a publicar unos segundos después y se anota para la copia de seguridad (copias.js) */
/** `rec`: el proyecto que se acaba de guardar (con él basta para actualizar la lista); sin él, algo ha cambiado por fuera y se vuelve a leer todo */
function PROJECTS_CHANGED(rec = null) { if (!LOCAL) return; if (rec && rec.id && CACHE) CACHE.set(rec.id, { updated: rec.updated, item: entrada(rec) }); else CACHE = null; clearTimeout(timer); timer = setTimeout(publishProjects, 1500); anotarCambio(); }

export { PROJECTS_CHANGED, publishProjects };
