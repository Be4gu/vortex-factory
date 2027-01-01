import { h } from 'preact';
import { dec } from '../../core/base.js';
import { useEffect, useRef, useState } from 'preact/hooks';
import { editoresDeCopias, leerCopia, listarCopias, restaurar } from '../../services/copias.js';
import { ConfirmButton } from '../components/ConfirmButton.jsx';

/* «Archivo > Restaurar copia…» (Fase K.6): las copias de seguridad automáticas de app/copias/ (services/copias.js).
   Se elige una copia y se restaura de dos maneras: «Restaurar como copias» añade sus proyectos sin pisar ninguno de los que ya hay,
   y «Reemplazar todo» (con confirmación) deja los proyectos tal como estaban en la copia. */
const peso = b => (b >= 1073741824 ? dec(b / 1073741824, 1) + ' GB' : b >= 1048576 ? dec(b / 1048576, 1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB').replace('.', ',');
const cuando = f => new Date(f).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' });
const proyectos = n => `${n} ${n === 1 ? 'proyecto' : 'proyectos'}`;

/** @param {{ ed: any, onClose: () => void }} props */
function RestaurarCopia({ ed, onClose }) {
  const [lista, setLista] = useState(/** @type {any} */ (null)); // null: buscando · false: sin servidor · lista de copias
  const [sel, setSel] = useState(''), [detalle, setDetalle] = useState(/** @type {any} */ (null));
  const [trabajando, setTrabajando] = useState(false), [res, setRes] = useState(/** @type {any} */ (null));
  const elegida = useRef(''), enCurso = useRef(false);
  useEffect(() => { listarCopias().then(i => setLista(i ? i.copias : false)); }, []);
  const elegir = async c => {
    elegida.current = c.nombre; setSel(c.nombre); setDetalle(null); setRes(null);
    let d;
    try { const j = await leerCopia(c.nombre); d = { proyectos: j.proyectos.map(p => ({ name: p.name, kind: p.kind })) }; }
    catch (e) { d = { error: e.message || String(e) }; }
    if (elegida.current === c.nombre) setDetalle(d); // si mientras tanto se ha elegido otra, esta ya no cuenta
  };
  const hacer = async modo => {
    if (enCurso.current) return; enCurso.current = true;
    setTrabajando(true); setRes(null);
    try { const eds = editoresDeCopias(); setRes({ modo, ...(await restaurar(sel, modo, { editores: eds.length ? eds : [ed] })) }); }
    catch (e) { setRes({ error: e.message || String(e) }); }
    finally { setTrabajando(false); enCurso.current = false; }
  };
  const resumen = r => {
    if (r.error) return r.error;
    const faltan = r.faltan.length ? ` No se han podido traer ${r.faltan.length} ${r.faltan.length === 1 ? 'imagen' : 'imágenes'}.` : '';
    if (r.modo === 'reemplazar') return `Listo: ahora tienes ${proyectos(r.nuevos)}, los de la copia. Lo que tenías antes está en la copia más reciente.${faltan}`;
    const partes = [];
    if (r.nuevos) partes.push(`${r.nuevos} ${r.nuevos === 1 ? 'proyecto que faltaba' : 'proyectos que faltaban'}`);
    if (r.copias) partes.push(`${r.copias} como ${r.copias === 1 ? 'copia nueva' : 'copias nuevas'} (acaban en «restaurado»)`);
    if (r.iguales) partes.push(`${r.iguales} que ${r.iguales === 1 ? 'ya estaba' : 'ya estaban'} igual`);
    return `Listo: ${partes.join(', ') || 'no había nada que añadir'}.${faltan}`;
  };
  return (
    <div class="copias">
      {lista === null && <p class="hint" role="status">Buscando copias…</p>}
      {lista === false && <p role="status">No hay copias automáticas: abre Beagu Studio con su icono (su servidor de Node) para tenerlas.</p>}
      {Array.isArray(lista) && !lista.length && <p role="status">Todavía no hay ninguna copia. La primera se hace unos minutos después del próximo cambio.</p>}
      {Array.isArray(lista) && lista.length > 0 && (
        <ol class="qlist" aria-label="Copias de seguridad">
          {lista.map(c => (
            <li key={c.nombre} data-nombre={c.nombre} data-sel={c.nombre === sel ? 'true' : undefined}>
              <span class="qname"><b>{cuando(c.fecha)}</b><small>{proyectos(c.proyectos)} · {peso(c.bytes)}{c.dañada ? ' · dañada' : ''}</small></span>
              <button class="btn small" type="button" aria-pressed={c.nombre === sel ? 'true' : 'false'} disabled={trabajando} onClick={() => elegir(c)}>{c.nombre === sel ? 'Elegida' : 'Elegir'}</button>
            </li>
          ))}
        </ol>
      )}
      {sel && !detalle && <p class="hint" role="status">Leyendo la copia…</p>}
      {detalle && detalle.error && <p role="alert">{detalle.error}</p>}
      {detalle && detalle.proyectos && (
        <div class="copia-detalle">
          <p class="hint" data-testid="copia-proyectos">{detalle.proyectos.slice(0, 8).map(p => p.name || 'Sin nombre').join(' · ')}{detalle.proyectos.length > 8 ? ` · y ${detalle.proyectos.length - 8} más` : ''}</p>
          <div class="btnrow">
            <button class="btn primary" type="button" disabled={trabajando} onClick={() => hacer('anadir')} title="Añade los proyectos de la copia sin tocar ninguno de los que tienes">Restaurar como copias</button>
            <ConfirmButton class="btn danger" label="Reemplazar todo" confirmLabel="¿Reemplazar todo?" timeout={4000} onConfirm={() => hacer('reemplazar')} />
          </div>
        </div>
      )}
      {res && <p role="status" data-testid="copia-resultado">{resumen(res)}</p>}
      {res && !res.error && (
        <div class="btnrow">
          <button class="btn" type="button" onClick={() => { onClose(); ed.openProjects(); }}>Ver proyectos</button>
          <button class="btn" type="button" onClick={onClose}>Cerrar</button>
        </div>
      )}
    </div>
  );
}

/** abre el diálogo en un editor (el que se ve) */
function abrirRestaurarCopia(ed) { ed.showVModal('Restaurar copia', h(RestaurarCopia, { ed, onClose: () => ed.closeModal() })); }

export { RestaurarCopia, abrirRestaurarCopia };
