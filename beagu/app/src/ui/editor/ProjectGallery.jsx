import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { clone, uid } from '../../core/base.js';
import { DB, LS } from '../../services/db.js';
import { PROJECTS_CHANGED } from '../../services/projects.js';
import { toast } from '../dom.js';
import { ConfirmButton } from '../components/ConfirmButton.jsx';
import { ContextMenu } from '../components/ContextMenu.jsx';
import { Icon } from '../components/Icon.jsx';

/* «Mis animaciones» / «Mis miniaturas»: la galería con carpetas y buscador.
   Una carpeta es solo un nombre: cada registro de 'projects' puede llevar `folder`. Las carpetas vacías recién creadas se recuerdan en localStorage. */
const sinTildes = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const limpiaNombre = s => String(s || '').trim().slice(0, 40).trim();
const cmpEs = (a, b) => a.localeCompare(b, 'es');

/** @param {{ ed: any }} props */
function ProjectGallery({ ed }) {
  const kind = ed.kind, claveCarpetas = 'beagu-studio-carpetas-' + kind, claveTab = 'beagu-studio-galeria-' + kind;
  const [recs, setRecs] = useState(/** @type {any[] | null} */ (null));
  const [vacias, setVacias] = useState(() => (LS.get(claveCarpetas, []) || []).filter(n => typeof n === 'string'));
  const [tab, setTab] = useState(() => String(LS.get(claveTab, 'todas')));
  const [q, setQ] = useState('');
  const [pedir, setPedir] = useState(/** @type {any} */ (null)); // { titulo, valor, hecho(nombre) }: campo en línea para el nombre de una carpeta
  const [menu, setMenu] = useState(/** @type {any} */ (null));
  const [encima, setEncima] = useState(/** @type {string | null} */ (null)); // pestaña sobre la que se arrastra
  const [thumbs, setThumbs] = useState(/** @type {Record<string, string>} */ ({}));
  const vivo = useRef(true), intentadas = useRef(new Set());
  useEffect(() => () => { vivo.current = false; }, []);
  // el campo del nombre de carpeta coge el foco solo al aparecer (antes lo robaba en cada repintado, también al buscador)
  const askRef = useRef(/** @type {HTMLInputElement | null} */ (null)), pidiendo = !!pedir;
  useEffect(() => { if (pidiendo) askRef.current?.focus(); }, [pidiendo]);

  const cargar = async () => {
    const todos = (await DB.all('projects').catch(() => [])).filter(p => p.kind === kind).sort((a, b) => b.updated - a.updated);
    if (vivo.current) setRecs(todos);
    return todos;
  };
  useEffect(() => { cargar(); }, []);

  // miniaturas de vídeo (proyectos de Claude): de una en una, para no abrir todos los vídeos a la vez
  useEffect(() => {
    if (!recs) return;
    const pend = recs.filter(pr => !pr.thumbVideo && pr.doc && (pr.doc.layers || []).some(L => L.type === 'video') && !intentadas.current.has(pr.id));
    pend.forEach(pr => intentadas.current.add(pr.id));
    (async () => {
      for (const pr of pend) {
        if (!vivo.current) break;
        const thumb = await ed.refrescarMiniatura(pr.id, pr.doc);
        if (thumb && vivo.current) setThumbs(t => ({ ...t, [pr.id]: thumb }));
      }
    })();
  }, [recs]);

  const lista = recs || [];
  const carpetas = [...new Set([...vacias, ...lista.map(p => p.folder).filter(Boolean)])].sort(cmpEs);
  const cuenta = f => lista.filter(p => (p.folder || '') === f).length;
  const sinCarpeta = lista.filter(p => !p.folder).length;
  const tabOk = tab === 'todas' || tab === 'sin' || (tab.startsWith('c:') && carpetas.includes(tab.slice(2))) ? tab : 'todas';
  const carpetaActual = tabOk.startsWith('c:') ? tabOk.slice(2) : null;
  const elegir = t => { setTab(t); LS.set(claveTab, t); };

  const buscando = q.trim() !== '';
  const nq = sinTildes(q.trim());
  const visibles = lista.filter(p => buscando ? sinTildes(p.name).includes(nq) : tabOk === 'todas' ? true : tabOk === 'sin' ? !p.folder : p.folder === carpetaActual);

  /* ---- carpetas ---- */
  const existente = nombre => carpetas.find(c => c.toLowerCase() === nombre.toLowerCase()) || null;
  const guardarVacias = arr => { setVacias(arr); LS.set(claveCarpetas, arr); };
  const crearCarpeta = nombreCrudo => {
    const nombre = limpiaNombre(nombreCrudo); if (!nombre) return null;
    const ya = existente(nombre); if (ya) return ya;
    guardarVacias([...vacias, nombre]); return nombre;
  };
  const ponerCarpeta = async (id, nombre) => { // sin tocar `updated`: mover no es editar
    const rec = await DB.get('projects', id).catch(() => null); if (!rec) return;
    if (nombre) rec.folder = nombre; else delete rec.folder;
    await DB.put('projects', rec);
    if (id === ed.pid) ed.pfolder = nombre || ''; // el siguiente guardado del abierto no lo devuelve a la carpeta antigua
  };
  const mover = async (id, nombre) => { await ponerCarpeta(id, nombre); PROJECTS_CHANGED(); await cargar(); };
  const nuevaCarpeta = (tras = null) => setPedir({ titulo: 'Nombre de la carpeta', valor: '', hecho: async v => {
    const n = crearCarpeta(v); if (!n) return;
    if (tras) await mover(tras, n); else elegir('c:' + n);
  } });
  const renombrar = () => setPedir({ titulo: 'Nuevo nombre de la carpeta', valor: carpetaActual, hecho: async v => {
    const nuevo = limpiaNombre(v); if (!nuevo || nuevo === carpetaActual) return;
    const ya = existente(nuevo); if (ya && ya.toLowerCase() !== carpetaActual.toLowerCase()) { toast('Ya hay una carpeta con ese nombre.'); return; }
    for (const p of lista.filter(r => r.folder === carpetaActual)) await ponerCarpeta(p.id, nuevo);
    guardarVacias(vacias.filter(n => n !== carpetaActual).concat(vacias.includes(carpetaActual) ? [nuevo] : []));
    PROJECTS_CHANGED(); await cargar(); elegir('c:' + nuevo);
  } });
  const borrarCarpeta = async () => {
    for (const p of lista.filter(r => r.folder === carpetaActual)) await ponerCarpeta(p.id, '');
    guardarVacias(vacias.filter(n => n !== carpetaActual));
    PROJECTS_CHANGED(); await cargar(); elegir('sin');
  };

  /* ---- tarjetas ---- */
  const abrir = async pr => { ed.closeModal(); if (ed.marking) ed.cancelMarking(); await ed.flushSave(); await ed.loadRecord(await DB.get('projects', pr.id)); };
  const eliminar = async pr => {
    if (pr.id === ed.pid) await ed.flushSave(); // lo pendiente, ya: un guardado tardío no debe resucitar el proyecto borrado
    await DB.del('projects', pr.id); PROJECTS_CHANGED();
    if (pr.id === ed.pid) { ed.closeModal(); await ed.newProject(ed.freshDoc(), 'Sin nombre'); } else await cargar();
  };
  const duplicar = async pr => {
    const copia = Object.assign(clone(pr), { id: uid(), name: pr.name + ' (copia)', updated: Date.now() }); delete copia.claude; // la copia es tuya: Claude no la sustituye ni la borra
    await DB.put('projects', copia); PROJECTS_CHANGED(); await cargar();
  };
  const abrirMenu = (ev, pr) => {
    ev.stopPropagation();
    const r = ev.currentTarget.getBoundingClientRect();
    setMenu({ x: r.left, y: r.bottom + 4, pr });
  };
  const itemsMenu = pr => [
    { label: 'Sin carpeta', current: !pr.folder, onSelect: () => mover(pr.id, '') },
    ...carpetas.map(c => ({ label: c, current: pr.folder === c, onSelect: () => mover(pr.id, c) })),
    { label: 'Nueva carpeta…', onSelect: () => nuevaCarpeta(pr.id) },
  ];
  const nueva = () => { ed.closeModal(); ed._carpetaNueva = carpetaActual || ''; ed.newFromProjects(); };

  /* una función, no un componente: si fuera un componente definido aquí dentro, cada repintado (p. ej. al resaltar
     la pestaña mientras se arrastra) la volvería a crear desde cero y el «soltar» podía caer en un botón ya quitado */
  const pestana = ({ id, texto, destino = undefined }) => (
    <button key={id} type="button" role="tab" aria-selected={tabOk === id && !buscando} class={'gtab' + (tabOk === id && !buscando ? ' on' : '') + (encima === id ? ' over' : '')} data-tab={id}
      onClick={() => elegir(id)}
      onDragOver={destino === undefined ? undefined : e => { e.preventDefault(); if (encima !== id) setEncima(id); }}
      onDragLeave={destino === undefined ? undefined : () => setEncima(e => (e === id ? null : e))}
      onDrop={destino === undefined ? undefined : e => { e.preventDefault(); setEncima(null); const pid = e.dataTransfer.getData('text/plain'); if (pid) mover(pid, destino); }}>{texto}</button>
  );

  return (
    <div class="projgallery">
      <div class="projbar">
        <input type="search" class="projsearch" data-autofocus placeholder="Buscar…" aria-label="Buscar por nombre" value={q}
          onInput={e => setQ(e.currentTarget.value)}
          onKeyDown={e => { if (e.key === 'Escape' && q) { e.preventDefault(); e.stopPropagation(); setQ(''); } }} />
        <div class="projtabs" role="tablist" aria-label="Carpetas">
          {pestana({ id: 'todas', texto: `Todas (${lista.length})` })}
          {pestana({ id: 'sin', texto: `Sin carpeta (${sinCarpeta})`, destino: '' })}
          {carpetas.map(c => pestana({ id: 'c:' + c, texto: `${c} (${cuenta(c)})`, destino: c }))}
          <button type="button" class="gtab add" onClick={() => nuevaCarpeta()}>+ Carpeta</button>
        </div>
        {pedir && (
          <form class="projask" onSubmit={e => { e.preventDefault(); const v = pedir.valor, f = pedir.hecho; setPedir(null); f(v); }}>
            <input type="text" class="grow" data-autofocus aria-label={pedir.titulo} placeholder={pedir.titulo} maxLength={40} value={pedir.valor} ref={askRef}
              onInput={e => { const v = e.currentTarget.value; setPedir(p => ({ ...p, valor: v })); }}
              onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); setPedir(null); } }} />
            <button type="submit" class="btn small primary">Aceptar</button>
            <button type="button" class="btn small" onClick={() => setPedir(null)}>Cancelar</button>
          </form>
        )}
        {carpetaActual && !buscando && !pedir && (
          <div class="btnrow projfolderbar">
            <button type="button" class="btn small" onClick={renombrar}>Renombrar</button>
            <ConfirmButton class="btn small danger" label="Borrar carpeta" confirmLabel="¿Seguro? Los proyectos pasan a «Sin carpeta»" timeout={4000} onConfirm={borrarCarpeta} />
            <span class="hint">Borrar la carpeta no borra los proyectos: pasan a «Sin carpeta».</span>
          </div>
        )}
      </div>
      <div class="projgrid">
        <button class="projcard new" type="button" onClick={nueva}><span class="plus"><Icon name="plus" size={34} /></span><span>{ed.newLabel}</span></button>
        {visibles.map(pr => (
          <div key={pr.id} class={'projcard' + (pr.id === ed.pid ? ' cur' : '')} role="button" tabIndex={0} draggable={true}
            onDragStart={e => { e.dataTransfer.setData('text/plain', pr.id); e.dataTransfer.effectAllowed = 'move'; }}
            onDragEnd={() => setEncima(null)}
            onClick={() => abrir(pr)} onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) abrir(pr); }}>
            <img src={thumbs[pr.id] || pr.thumb} alt="" draggable={false} />
            <strong>{pr.name}</strong>
            <span class="hint">{new Date(pr.updated).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}</span>
            {(tabOk === 'todas' || buscando) && pr.folder && <span class="projfolder" title="Carpeta">{pr.folder}</span>}
            <div class="btnrow tight">
              <button type="button" class="btn small" onClick={ev => { ev.stopPropagation(); duplicar(pr); }}>Duplicar</button>
              <button type="button" class="btn small" aria-haspopup="menu" onClick={ev => abrirMenu(ev, pr)}>Mover</button>
              <ConfirmButton label="Eliminar" class="btn small danger" stopPropagation={true} onConfirm={() => eliminar(pr)} />
            </div>
          </div>
        ))}
      </div>
      {recs && !visibles.length && (
        <p class="hint projempty" role="status">{buscando ? 'No hay nada que se llame así.' : carpetaActual ? 'Esta carpeta está vacía. Arrastra aquí proyectos o usa «Mover».' : tabOk === 'sin' ? 'No hay proyectos sin carpeta.' : ''}</p>
      )}
      {menu && <ContextMenu x={menu.x} y={menu.y} title={'Mover «' + menu.pr.name + '» a…'} items={itemsMenu(menu.pr)} onClose={() => setMenu(null)} />}
    </div>
  );
}

export { ProjectGallery };
