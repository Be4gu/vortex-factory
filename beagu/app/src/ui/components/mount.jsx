import { h, render } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { Icon } from './Icon.jsx';

/* Puente entre la interfaz actual (nodos DOM creados con el()) y los componentes de Preact,
   mientras los módulos se van rehaciendo en las subfases 5.2–5.4. */

/** monta `vnode` dentro de un elemento nuevo (por defecto un <span> con display:contents) y lo devuelve */
function mount(vnode, tag = 'span') {
  const host = document.createElement(tag);
  host.style.display = 'contents';
  render(vnode, host);
  return host;
}

/** icono como nodo DOM, para usarlo dentro de el() */
const iconEl = (name, size) => mount(<Icon name={name} size={size} />);

/** muestra un nodo DOM ya creado dentro de un componente */
function DomNode({ node }) {
  const ref = useRef(null);
  useLayoutEffect(() => { ref.current.replaceChildren(node); }, [node]);
  return <div ref={ref} style="display:contents" />;
}

export { h, render, mount, iconEl, DomNode };
