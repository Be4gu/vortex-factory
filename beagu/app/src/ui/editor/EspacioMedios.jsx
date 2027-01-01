import { h } from 'preact';
import { dec } from '../../core/base.js';
import { useEffect, useState } from 'preact/hooks';
import { analizarMedios } from '../../services/espacio.js';
import { borrarMediosDe } from '../../services/servidor.js';
import { ConfirmButton } from '../components/ConfirmButton.jsx';

/* «Archivo > Espacio de medios…» (N.4): cuánto pesa app/medios y qué archivos no usa ningún proyecto.
   Se ve la lista con su tamaño, se marcan los que se quieren quitar y se confirma; nada se borra automáticamente. */
const peso = b => (b >= 1073741824 ? dec(b / 1073741824, 2) + ' GB' : b >= 1048576 ? dec(b / 1048576, 1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB').replace('.', ',');
const nombreDe = a => a.archivo.replace(/^medios\//, '');

/** @param {{ ed: any, onClose: () => void }} props */
function EspacioMedios({ ed, onClose }) {
  const [info, setInfo] = useState(/** @type {any} */ (null)); // null: calculando · false: sin servidor
  const [marcados, setMarcados] = useState(/** @type {Set<string>} */ (new Set()));
  const [res, setRes] = useState(/** @type {any} */ (null)), [trabajando, setTrabajando] = useState(false);
  const cargar = () => analizarMedios(ed.doc).then(i => { setInfo(i || false); if (i) setMarcados(new Set(i.sobrantes.map(a => a.archivo))); });
  useEffect(() => { cargar(); }, []);
  const alternar = a => setMarcados(s => { const n = new Set(s); if (n.has(a)) n.delete(a); else n.add(a); return n; });
  const elegidos = info ? info.sobrantes.filter(a => marcados.has(a.archivo)) : [];
  const bytes = elegidos.reduce((n, a) => n + a.bytes, 0);
  const borrar = async () => {
    if (trabajando || !elegidos.length) return; setTrabajando(true);
    try { const r = await borrarMediosDe(elegidos.map(a => a.archivo)); setRes(r); await cargar(); }
    catch (e) { setRes({ error: e.message || String(e) }); }
    finally { setTrabajando(false); }
  };
  return (
    <div class="espacio">
      {info === null && <p class="hint" role="status">Calculando lo que pesa la carpeta de medios…</p>}
      {info === false && <p role="status">Esto solo funciona con Beagu Studio abierto con su icono (su servidor de Node).</p>}
      {info && (
        <>
          <p data-testid="espacio-total"><b>app/medios pesa {peso(info.total)}</b>. {info.usados.length} {info.usados.length === 1 ? 'archivo lo usa' : 'archivos los usan'} algún proyecto{info.otros ? ` · otros (transcripciones, fotogramas…): ${peso(info.otros)}` : ''}.</p>
          {!info.sobrantes.length && <p role="status">No hay nada que quitar: todos los archivos los usa algún proyecto{info.recientes ? ` (y ${info.recientes} de las últimas 24 h no se ofrecen)` : ''}.</p>}
          {info.sobrantes.length > 0 && (
            <>
              <p>Estos archivos no los usa ningún proyecto guardado ({peso(info.sobrantes.reduce((n, a) => n + a.bytes, 0))}). Marca los que quieras quitar: se borran del disco y no se pueden recuperar.</p>
              <ul class="qlist espacio-lista" aria-label="Archivos sin usar">
                {info.sobrantes.map(a => (
                  <li key={a.archivo} data-archivo={a.archivo}>
                    <label class="qname"><input type="checkbox" checked={marcados.has(a.archivo)} disabled={trabajando} onChange={() => alternar(a.archivo)} /> <b>{nombreDe(a)}</b><small>{peso(a.bytes)}</small></label>
                  </li>
                ))}
              </ul>
              {info.recientes > 0 && <p class="hint">{info.recientes} {info.recientes === 1 ? 'archivo de las últimas 24 h no se ofrece' : 'archivos de las últimas 24 h no se ofrecen'} (pueden ser de un proyecto aún sin abrir).</p>}
              <div class="btnrow">
                <ConfirmButton key={elegidos.length + ':' + bytes} class="btn danger" label={`Borrar ${elegidos.length} ${elegidos.length === 1 ? 'archivo' : 'archivos'} (${peso(bytes)})`} confirmLabel={`¿Borrar ${elegidos.length} de verdad? (${peso(bytes)})`} timeout={5000} onConfirm={borrar} />
                <button class="btn" type="button" onClick={onClose}>Cerrar sin borrar</button>
              </div>
            </>
          )}
        </>
      )}
      {res && <p role={res.error ? 'alert' : 'status'} data-testid="espacio-resultado">{res.error ? res.error : `Borrados ${res.borrados} ${res.borrados === 1 ? 'archivo' : 'archivos'} (${peso(res.bytes)} liberados).${res.fallos.length ? ` No se han podido borrar ${res.fallos.length}.` : ''}`}</p>}
    </div>
  );
}

/** abre el diálogo en un editor (el que se ve) */
function abrirEspacioMedios(ed) { ed.showVModal('Espacio de medios', h(EspacioMedios, { ed, onClose: () => ed.closeModal() })); }

export { EspacioMedios, abrirEspacioMedios };
