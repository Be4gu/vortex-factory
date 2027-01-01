// Los ajustes de quien usa la app: su canal, su nombre y sus carpetas. La primera vez sale sola y ocupa la ventana.
import { useEffect, useState } from 'preact/hooks';
import { DENTRO, api, canal, ventanaAjustes, ventanaProgramas } from './estado.js';
import { Ventana } from './Ventanas.jsx';

function Carpeta({ a, k, pon, titulo, ayuda, obligatoria }) {
  const [mal, ponMal] = useState(''), id = `aj-${k}`;
  const elige = async () => { ponMal(''); try { const { carpeta } = await api('ajustes/elige', 'POST', { desde: a[k] }); if (carpeta) pon(k, carpeta); } catch (e) { ponMal(e.message); } };
  return <div class="carpeta"><label for={id}>{titulo}</label><div class="fila"><input id={id} required={obligatoria} value={a[k]} spellcheck={false} aria-describedby={`${id}-a`} onInput={e => pon(k, e.target.value)} /><button type="button" aria-label={`Elegir: ${titulo}`} onClick={elige}>Elegir…</button></div><small id={`${id}-a`}>{ayuda}</small>{mal ? <p class="mal" role="alert">{mal}</p> : null}</div>;
}
function Campos({ cierra }) {
  const [a, ponA] = useState(null), [mal, ponMal] = useState(''), [ocupado, ponOcupado] = useState(false), pon = (k, v) => ponA(x => ({ ...x, [k]: v }));
  useEffect(() => { api('ajustes').then(ponA, e => ponMal(e.message)); }, []);
  const guarda = async e => { e.preventDefault(); ponOcupado(true); ponMal(''); try { await api('ajustes', 'POST', a.nuevo ? a : { ...a, usuario: '' }); (DENTRO ? parent : window).location.reload(); } catch (x) { ponMal(x.message); ponOcupado(false); } };
  if (!a) return <p role={mal ? 'alert' : undefined}>{mal || 'Abriendo…'}</p>;
  return <form class="ajustes" onSubmit={guarda}><h2>{a.nuevo ? 'Prepara Vortex Factory' : 'Ajustes'}</h2>{a.nuevo ? <p>Solo hace falta una vez. Luego puedes cambiarlo en «Ajustes».</p> : null}
    <div class="dos"><label>Nombre del canal<input required maxLength={60} value={a.nombre} onInput={e => pon('nombre', e.target.value)} /></label><label>Tu nombre<input maxLength={40} value={a.autor} onInput={e => pon('autor', e.target.value)} placeholder="Para que Claude sepa quién habla" /></label></div>
    {a.nuevo ? <label>Tu usuario<input maxLength={40} value={a.usuario} onInput={e => pon('usuario', e.target.value)} placeholder="@tucanal" /></label> : null}
    <Carpeta a={a} k="notas" pon={pon} obligatoria titulo="Carpeta de las notas" ayuda="Aquí van tus ideas, guiones y recetas. Si usas Obsidian, elige una carpeta de tu bóveda." />
    <Carpeta a={a} k="videos" pon={pon} obligatoria titulo="Carpeta de los vídeos" ayuda="Dentro hay una carpeta por vídeo, con sus brutos y el vídeo terminado. Necesita mucho sitio." />
    <Carpeta a={a} k="musica" pon={pon} titulo="Carpeta de la música (opcional)" ayuda="Las canciones que se pueden usar en tus vídeos." />
    <Carpeta a={a} k="efectos" pon={pon} titulo="Carpeta de los efectos de sonido (opcional)" ayuda="Puede ser la misma que la de la música si es de Epidemic Sound." />
    {a.nuevo ? null : <label class="casilla"><input type="checkbox" checked={a.clave} onInput={e => pon('clave', e.target.checked)} />Uso Claude con una clave de API y pago por uso. Sin marcarlo, la app nunca gasta de una clave.</label>}
    {a.nuevo ? null : <p class="nota">Si cambias una carpeta, no se mueve nada de la que tenías. Los colores y tu usuario se cambian en Miniaturas, en Archivo › Kit de marca.</p>}
    {mal ? <p class="mal" role="alert">{mal}</p> : null}
    <div class="acc"><button class="pri" disabled={ocupado}>{ocupado ? 'Guardando…' : a.nuevo ? 'Empezar' : 'Guardar'}</button>{cierra ? <button type="button" onClick={() => { cierra(); ventanaProgramas.value = true; }}>Programas que usa</button> : null}{cierra ? <button type="button" onClick={cierra}>Cerrar</button> : null}</div></form>;
}
export function Ajustes() {
  if (!ventanaAjustes.value) return null; if (!canal.value) return <div class="inicio primera"><Campos /></div>;
  const cierra = () => { ventanaAjustes.value = false; }; return <Ventana cierra={cierra} nombre="Ajustes">{() => <Campos cierra={cierra} />}</Ventana>;
}
