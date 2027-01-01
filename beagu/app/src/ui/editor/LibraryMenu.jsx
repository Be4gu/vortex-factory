import { useEffect, useState } from 'preact/hooks';
import { groupsFor, onLibraryChange } from '../../model/library.js';
import { Menu } from '../components/Menu.jsx';

/* elementos de la biblioteca como opciones de un menú: [{ head }, { label, title, onSelect }…] (vacío si no hay ninguno) */
function libraryItems(ed, kind) {
  const gs = groupsFor(kind);
  return gs.length ? [{ head: 'Creados por Claude' }, ...gs.map(g => ({ label: g.nombre, title: g.descripcion || undefined, onSelect: () => ed.addLibraryGroup(g) }))] : [];
}

/* menú «Elementos» de Miniaturas: solo aparece cuando Claude ha creado algún grupo para miniaturas */
function LibraryMenu({ ed, kind }) {
  const [, setRev] = useState(0);
  useEffect(() => onLibraryChange(() => setRev(r => r + 1)), []);
  if (!groupsFor(kind).length) return null;
  return <Menu label="Elementos" items={() => libraryItems(ed, kind)} />;
}

export { LibraryMenu, libraryItems };
