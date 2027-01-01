import { useEffect, useState } from 'preact/hooks';
import { destinoCanal, estadoCanal, fijarDestinoCanal } from '../../services/canal.js';
import { Field } from './fields.jsx';

/* «Guardar en la carpeta del vídeo» (Fase O.11): en el diálogo de exportar, a qué carpeta del canal va lo que se exporta.
   Sin servidor de Node o sin la carpeta del canal no pinta nada y se descarga como siempre.
   tipo (opcional): fijo (miniatura…); sin él sale un selector «Es un…» con tipoDefecto (short si el lienzo es vertical, overlay si no). */
const TIPOS = [['short', 'Short (04 Shorts)'], ['overlay', 'Overlay / animación (07 Overlays)'], ['final', 'Vídeo final (03 Final)']];
function CanalDestino({ p, tipo = '', tipoDefecto = 'overlay' }) {
  const [estado, setEstado] = useState(null), [d, setD] = useState(destinoCanal());
  useEffect(() => { let vivo = true; estadoCanal().then(e => { if (vivo) setEstado(e); }); return () => { vivo = false; }; }, []);
  const valido = TIPOS.some(([v]) => v === d.tipo), elegido = valido ? d.tipo : tipoDefecto;
  useEffect(() => { // el tipo por defecto (short si es vertical) queda fijado aunque no se toque el selector
    if (estado && estado.existe && !tipo && d.video && d.video !== '@shorts' && d.tipo !== elegido) { const x = { video: d.video, tipo: elegido }; fijarDestinoCanal(x); setD(x); }
  }, [estado, elegido]);
  if (!estado) return null;
  if (!estado.existe) return <p class="hint" data-testid="canal-sin-carpeta">Carpeta del canal ({estado.raiz}) sin crear: se descarga como siempre. Pídele a Claude carpeta_video con la acción crear (o crea esa carpeta).</p>;
  const nombres = estado.videos.map(v => v.nombre);
  const video = d.video && (d.video === '@shorts' || nombres.includes(d.video)) ? d.video : '';
  const cambia = (nuevo, nuevoTipo = d.tipo) => { const x = { video: nuevo, tipo: nuevoTipo }; fijarDestinoCanal(x); setD(x); };
  return (
    <>
      <Field label="Guardar en la carpeta del vídeo" title="Guarda el archivo en la carpeta de ese vídeo, «AAAA-MM Tema», en la subcarpeta que toca, sin pisar nada; si eliges «Descargar», va a la carpeta de descargas como siempre">
        <select id={p + 'canal'} value={video} onChange={e => cambia(e.currentTarget.value, tipo ? d.tipo : elegido)}>
          <option value="">Descargar (carpeta de descargas)</option>
          <option value="@shorts">Shorts sueltos (Canal\Shorts)</option>
          {estado.videos.map(v => <option value={v.nombre}>{v.nombre}{estado.activo === v.nombre ? ' · activo en Claude' : ''}</option>)}
        </select>
      </Field>
      {video && video !== '@shorts' && !tipo && <Field label="Es un…">
        <select id={p + 'canaltipo'} value={elegido} onChange={e => cambia(video, e.currentTarget.value)}>
          {TIPOS.map(([v, l]) => <option value={v}>{l}</option>)}
        </select>
      </Field>}
    </>
  );
}

export { CanalDestino };
