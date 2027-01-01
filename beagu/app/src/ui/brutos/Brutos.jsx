import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { cambiarPlanos, editarGuion, guardarTrozo, leerFicha, listarBrutos, selloFicha, separarBrutos, transcribirBrutos } from '../../services/brutos.js';
import { LS } from '../../services/db.js';
import { toast } from '../dom.js';
import { Icon } from '../components/Icon.jsx';
import { GuionVista } from './GuionVista.jsx';
import { Recorte } from './Recorte.jsx';
import { RevisionVista } from './RevisionVista.jsx';
import { Visor, mmss } from './Visor.jsx';

/* Pestaña Brutos (el «montador», 22/12/2026): los brutos de un vídeo, ya partidos en planos y separados por tipo. El usuario corrige el grupo, marca
   favoritos y descarta; Claude lee esas marcas al proponer los ganchos y el guion, que se ven en la segunda vista. La tercera revisa el vídeo ya terminado.
   Solo con el servidor del ordenador. */
/** @typedef {import('../../services/brutos.js').Ficha} Ficha */
/** @typedef {import('../../services/brutos.js').Plano} Plano */
const TECLAS = ['camara', 'voz', 'fijo', 'movimiento', 'sinhablar'];
const CAMARA = { fijo: 'cámara quieta', andando: 'avanzando', paneo: 'girando la cámara' };
const sinTildes = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const minutos = s => (s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60) ? Math.round(s % 60) + ' s' : ''}`.trim() : `${Math.round(s)} s`);

/** la miniatura de un plano; al pasar el ratón de izquierda a derecha se recorre el plano */
function Tarjeta({ p, clip, tipos, elegido, onElegir }) {
  const minis = useMemo(() => { const l = clip.minis.filter(([, t]) => t >= p.de - .3 && t <= p.a); return l.length ? l : clip.minis.slice(0, 1); }, [clip, p.de, p.a]);
  const [k, setK] = useState(/** @type {number | null} */ (null)), img = k === null ? p.mini : k;
  const texto = p.frases.filter(f => !f.falsa).map(f => f.texto).join(' '), ref = useRef(/** @type {HTMLButtonElement | null} */ (null));
  useEffect(() => { if (elegido) ref.current?.scrollIntoView({ block: 'nearest' }); }, [elegido]);
  return (
    <button type="button" ref={ref} class={'br-card' + (p.fuera ? ' fuera' : '')} data-plano={p.id} data-tipo={p.tipo} aria-pressed={elegido ? 'true' : 'false'}
      aria-label={`${tipos[p.tipo]}, vídeo ${p.corto}, de ${mmss(p.de)} a ${mmss(p.a)}${p.elegido ? ', trozo elegido' : p.fav ? ', favorito' : ''}${p.resto ? ', solo sale el trozo elegido' : p.fuera ? ', descartado' : ''}${texto ? ': ' + texto.slice(0, 90) : ''}`}
      onClick={() => onElegir(p)} onPointerMove={e => { const r = e.currentTarget.getBoundingClientRect(); setK(minis[Math.min(minis.length - 1, Math.max(0, Math.floor((e.clientX - r.left) / r.width * minis.length)))][0]); }} onPointerLeave={() => setK(null)}>
      <span class="br-mini"><img src={`${clip.min}${img}.jpg`} alt="" loading="lazy" draggable={false} />
        <span class="br-dur">{mmss(p.a - p.de)}</span>{p.fav && <span class="br-fav" aria-hidden="true">{p.elegido ? '✂ ★' : '★'}</span>}{p.privado && <span class="br-priv" title="Puede ser algo privado"><Icon name="alert" size={13} /></span>}</span>
      <span class="br-tipo"><i data-tipo={p.tipo} />{tipos[p.tipo]}{p.auto && <em title={`La app decía: ${tipos[p.auto]}`}>corregido</em>}{p.elegido && <em>trozo elegido</em>}{p.resto && <em>sale un trozo</em>}</span>
      <span class="br-texto">{texto || (p.sinVoz ? 'Falta escuchar este vídeo' : p.frases.length ? 'Solo tomas falsas' : 'Sin voz')}</span>
    </button>
  );
}

/** el plano elegido, a la derecha: verlo, corregirlo y leer lo que dice */
function Detalle({ ficha, p, mando, tiempo, onCambiar, onRecortar, onQuitar, onVerTrozo }) {
  const [t, setT] = useState(-1), propio = !p.elegido && !p.resto; // un trozo elegido (y lo que queda a su alrededor) no se marca: se edita o se quita
  return (
    <div class="br-detalle">
      <Visor ficha={ficha.id} clave={`${p.id}|${p.a}`} auto lista={[{ clip: p.clip, de: p.de, a: p.a }]} mando={mando} onTiempo={v => { tiempo.current = v; setT(v); }} />
      <p class="br-info">{p.elegido ? 'Trozo elegido · ' : ''}Vídeo {p.corto} · {mmss(p.de)}–{mmss(p.a)}{p.tipo === 'camara' || p.tipo === 'sinhablar' ? '' : ` · ${CAMARA[p.camara]}`}</p>
      {propio && <div class="br-grupos" role="radiogroup" aria-label="Tipo de plano">
        {TECLAS.map((k, i) => <button key={k} type="button" role="radio" aria-checked={p.tipo === k ? 'true' : 'false'} class="br-chip" title={`Tecla ${i + 1}`} onClick={() => onCambiar(p, { tipo: k === (p.auto || p.tipo) ? null : k })}><i data-tipo={k} />{ficha.tipos[k]}</button>)}
      </div>}
      {p.elegido && <><p class="hint">Sale siempre en el vídeo{p.acorta ? ', aunque se puede acortar' : ', entero'}.</p><div class="btnrow"><button type="button" class="btn primary" onClick={() => onRecortar(p)}>Cambiar el trozo</button><button type="button" class="btn" onClick={() => onQuitar(p)}>Quitar el trozo</button></div></>}
      {p.resto && <><p class="hint">De este plano solo sale el trozo que has elegido.</p><div class="btnrow"><button type="button" class="btn primary" onClick={() => onVerTrozo(p)}>Ver el trozo elegido</button><button type="button" class="btn" title="Tecla I u O" onClick={() => onRecortar(p)}>Elegir otro trozo</button></div></>}
      {propio && <div class="btnrow">
        <button type="button" class="btn primary" title="Tecla I u O" onClick={() => onRecortar(p)}>Elegir un trozo</button>
        <button type="button" class="btn" aria-pressed={p.fav ? 'true' : 'false'} title="Tecla F" onClick={() => onCambiar(p, { fav: !p.fav })}>{p.fav ? '★ Favorito' : '☆ Favorito'}</button>
        <button type="button" class="btn" aria-pressed={p.fuera ? 'true' : 'false'} title="Tecla X" onClick={() => onCambiar(p, { fuera: !p.fuera })}>{p.fuera ? 'Recuperar' : 'Descartar'}</button>
      </div>}
      {p.privado && <p class="br-aviso"><Icon name="alert" size={14} /> Puede ser algo privado: {p.privado.join(', ')}.</p>}
      {p.frases.length > 0 && <div class="br-frases" aria-label="Lo que se dice">
        {p.frases.map(f => <button key={f.de} type="button" class={(f.falsa ? 'falsa' : '') + (t >= f.de && t < f.a ? ' suena' : '')} title={f.falsa ? 'Toma falsa: la repites después' : 'Ir a esta frase'} onClick={() => mando.current?.irA(f.de)}>{f.texto}</button>).flatMap(b => [b, ' '])}
      </div>}
      {p.frases.some(f => f.falsa) && <p class="hint">Lo tachado son tomas falsas.</p>}
    </div>
  );
}

function Brutos({ api }) {
  const [lista, setLista] = useState(/** @type {{ nombre: string, brutos: number, ficha: string | null, finales?: number }[] | null} */ (null)), [raiz, setRaiz] = useState(''), [video, setVideo] = useState(''), [ficha, setFicha] = useState(/** @type {Ficha | null} */ (null));
  const [pedida, setVista] = useState('planos'), [filtro, setFiltro] = useState('todos'), [q, setQ] = useState(''), [sel, setSel] = useState(''), [error, setError] = useState('');
  const [trabajo, setTrabajo] = useState(/** @type {{ p: number, m: string, ctl: AbortController } | null} */ (null)), mando = useRef(/** @type {any} */ (null)), sello = useRef('');
  const [rec, setRec] = useState(/** @type {{ id?: string, clip: string, de: number, a: number, acorta: boolean } | null} */ (null)), [guardando, setGuardando] = useState(false), tiempo = useRef(0); // el trozo que se está eligiendo
  const elegida = lista && lista.find(v => v.nombre === video), id = elegida ? elegida.ficha : null, tieneFinal = !!(elegida && elegida.finales);
  const vista = tieneFinal && (pedida === 'final' || !elegida.brutos && !id) ? 'final' : pedida === 'final' ? 'planos' : pedida; // con solo el vídeo terminado, directo a revisarlo
  const cargarLista = async () => {
    try {
      const r = await listarBrutos(), propias = r.fichas.filter(f => !r.videos.some(v => v.ficha === f.id)).map(f => ({ nombre: f.nombre, brutos: 0, ficha: f.id })), l = [...r.videos, ...propias];
      setLista(l); setRaiz(r.raiz || ''); setVideo(v => (l.some(x => x.nombre === v) ? v : (l.find(x => x.nombre === LS.get('beagu-brutos-video', '')) || l.find(x => x.ficha) || l[0] || { nombre: '' }).nombre)); setError('');
    } catch (e) { setError(String(e.message || e)); }
  };
  const cargarFicha = async (fid = id) => { if (!fid) { setFicha(null); return; } try { const s = await selloFicha(fid), f = await leerFicha(fid); sello.current = s; setFicha(f); setError(''); } catch (e) { setError(String(e.message || e)); } };
  useEffect(() => { cargarLista(); }, []);
  useEffect(() => { setSel(''); setRec(null); setFicha(null); cargarFicha(id); }, [id]);
  // Claude escribe el guion y las transcripciones por su cuenta: con la pestaña a la vista, se mira cada 4 s si algo ha cambiado
  useEffect(() => {
    const t = setInterval(async () => { if (!api.activo || document.hidden || api.busyWork) return; if (!id) { if (lista && !trabajo) cargarLista(); return; } try { if (await selloFicha(id) !== sello.current) cargarFicha(id); } catch (e) { /* ya se verá en la próxima */ } }, 4000);
    return () => clearInterval(t);
  }, [id, trabajo, lista]);
  const elegirVideo = n => { setVideo(n); LS.set('beagu-brutos-video', n); setFiltro('todos'); setQ(''); };
  const trabajar = async (fn, hecho) => {
    const ctl = new AbortController(); setTrabajo({ p: 0, m: 'Empezando…', ctl }); setError(''); api.busyWork = true;
    try { const r = await fn({ signal: ctl.signal, onProgreso: (p, m) => setTrabajo({ p, m, ctl }) }); if (r.errores && r.errores.length) toast(`No se han podido leer: ${r.errores.join('; ')}`, 12000); else toast(hecho(r)); }
    catch (e) { if (!e.cancelado) setError(String(e.message || e)); }
    await cargarLista(); if (id) await cargarFicha(id); api.busyWork = false; setTrabajo(null); // el aviso de que falta algo no vuelve a salir un momento mientras se recarga
  };
  const separar = () => trabajar(o => separarBrutos(id ? { id } : { video }, o), r => `${r.clips} vídeos separados.`);
  const escuchar = () => trabajar(o => transcribirBrutos({ id }, o), r => `${r.hechos} ${r.hechos === 1 ? 'archivo escuchado' : 'archivos escuchados'}.`);

  const planos = ficha ? ficha.planos : [];
  const enFiltro = (p, f) => (f === 'fuera' ? !!p.fuera : !p.fuera && (f === 'todos' || (f === 'fav' ? !!p.fav : f === 'trozos' ? !!p.elegido : p.tipo === f)));
  const visibles = useMemo(() => { const b = sinTildes(q.trim()); return planos.filter(p => enFiltro(p, filtro) && (!b || sinTildes(p.frases.map(f => f.texto).join(' ')).includes(b) || p.corto === q.trim())); }, [ficha, filtro, q]);
  const actual = planos.find(p => p.id === sel) || null;
  const cuenta = f => { const l = planos.filter(p => enFiltro(p, f)); return { n: l.length, s: l.reduce((s, p) => s + p.a - p.de, 0) }; };
  const cambiar = async (p, c) => {
    if (!ficha || p.elegido || p.resto) return; const i = visibles.indexOf(p), auto = p.auto || p.tipo;
    const n = { ...p }; if (c.tipo !== undefined) { n.tipo = c.tipo || auto; if (n.tipo === auto) delete n.auto; else n.auto = auto; }
    for (const [k, o] of [['fav', 'fuera'], ['fuera', 'fav']]) if (c[k] !== undefined) { if (c[k]) { n[k] = true; delete n[o]; } else delete n[k]; }
    setFicha({ ...ficha, planos: ficha.planos.map(x => (x === p ? n : x)) });
    if (!enFiltro(n, filtro) && i >= 0) setSel((visibles[i + 1] || visibles[i - 1] || { id: '' }).id); // sale del grupo que se está viendo: se pasa al siguiente
    try { await cambiarPlanos(ficha.id, [{ clip: p.clip, de: p.de, a: p.a, ...c }]); sello.current = await selloFicha(ficha.id); } catch (e) { toast(`No se ha guardado: ${e.message}`); cargarFicha(); }
  };
  /** abre el recorte: de un plano, desde donde se está viendo; de un trozo ya elegido, con sus bordes */
  const recortar = (p, borde = null) => {
    const t = tiempo.current >= p.de && tiempo.current <= p.a ? tiempo.current : p.de, r = { ...(p.elegido ? { id: p.elegido } : {}), clip: p.clip, de: p.de, a: p.a, acorta: !!p.acorta };
    if (borde === 'de' && t < p.a - .5) r.de = t; if (borde === 'a' && t > p.de + .5) r.a = t; mando.current?.parar(); setRec(r);
  };
  const conTrozo = async (cuerpo, hecho) => {
    if (!ficha || guardando) return; setGuardando(true);
    try {
      const { trozos } = await guardarTrozo(ficha.id, cuerpo), s = await selloFicha(ficha.id), f = await leerFicha(ficha.id); sello.current = s; setFicha(f); setRec(null);
      const mio = cuerpo.quitar ? null : cuerpo.id || trozos[trozos.length - 1].id, q = mio ? f.planos.find(x => x.elegido === mio) : f.planos.find(x => x.clip === rec?.clip || x.id === sel);
      if (mio && filtro !== 'todos' && filtro !== 'fav' && filtro !== 'trozos') setFiltro('trozos'); setSel(q ? q.id : ''); toast(hecho);
    } catch (e) { toast(`No se ha guardado: ${e.message}`); }
    setGuardando(false);
  };
  const guardaRec = () => rec && conTrozo(rec, 'Trozo guardado: saldrá siempre en el vídeo.');
  const mover = d => { if (!visibles.length) return; const i = visibles.findIndex(p => p.id === sel), k = i < 0 ? 0 : Math.min(visibles.length - 1, Math.max(0, i + d)); setSel(visibles[k].id); };
  api.tecla = e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return false; const k = e.key.toLowerCase();
    if (e.code === 'Space') { if (!mando.current) return false; e.preventDefault(); mando.current.alternar(); return true; }
    if (vista !== 'planos') return false;
    if (rec) { // eligiendo un trozo, las demás teclas no cambian de plano
      const c = ficha && ficha.clips.find(x => x.nombre === rec.clip), t = Math.round(tiempo.current * 100) / 100;
      if (k === 'i') setRec({ ...rec, de: Math.min(t, rec.a - .5) }); else if (k === 'o') setRec({ ...rec, a: Math.max(Math.min(t, c ? c.dur : t), rec.de + .5) });
      else if (k === 'escape') setRec(null); else if (k === 'enter' && !(e.target instanceof Element && e.target.closest('button'))) guardaRec(); else return false;
      e.preventDefault(); return true;
    }
    if (k === 'arrowright' || k === 'arrowdown') { e.preventDefault(); mover(1); return true; }
    if (k === 'arrowleft' || k === 'arrowup') { e.preventDefault(); mover(-1); return true; }
    if (!actual) return false;
    if (k === 'i' || k === 'o') { recortar(actual, k === 'i' ? 'de' : 'a'); return true; }
    if (TECLAS[+k - 1]) { const t = TECLAS[+k - 1]; cambiar(actual, { tipo: t === (actual.auto || actual.tipo) ? null : t }); return true; }
    if (k === 'f') { cambiar(actual, { fav: !actual.fav }); return true; }
    if (k === 'x') { cambiar(actual, { fuera: !actual.fuera }); return true; }
    return false;
  };
  api.parar = () => mando.current && mando.current.parar();

  const faltan = ficha ? ficha.sinTranscribir : [], voces = ficha && ficha.audios || [], nuevas = voces.filter(a => a.nuevo).length, segFaltan = faltan.reduce((s, n) => s + (([...ficha.clips, ...voces].find(c => c.nombre === n) || { dur: 0 }).dur), 0);
  const grupos = ficha ? [['todos', 'Todos'], ...TECLAS.map(k => [k, ficha.tipos[k]])] : [];
  return (
    <div class="br">
      <div class="br-top">
        <label class="br-video">Vídeo <select value={video} onChange={e => elegirVideo(e.currentTarget.value)} disabled={!!trabajo}>{(lista || []).map(v => <option key={v.nombre} value={v.nombre}>{v.nombre}{v.ficha || !v.brutos ? '' : ` (${v.brutos} sin separar)`}</option>)}</select></label>
        {(ficha || tieneFinal) && <div class="subtabs" role="tablist" aria-label="Vista del vídeo">
          {(ficha || (elegida && elegida.brutos > 0)) && <button type="button" role="tab" id="br-tab-planos" aria-selected={vista === 'planos' ? 'true' : 'false'} onClick={() => setVista('planos')}>Planos</button>}
          {ficha && <button type="button" role="tab" id="br-tab-guion" aria-selected={vista === 'guion' ? 'true' : 'false'} onClick={() => setVista('guion')}>Gancho y guion</button>}
          {tieneFinal && <button type="button" role="tab" id="br-tab-final" aria-selected={vista === 'final' ? 'true' : 'false'} onClick={() => setVista('final')}>Revisar el final</button>}
        </div>}
        {ficha && vista !== 'final' && !trabajo && <button type="button" class="btn br-otra" title="Busca vídeos nuevos en la carpeta de brutos. Lo que ya has corregido se queda." onClick={separar}>Buscar vídeos nuevos</button>}
        {trabajo && <div class="br-trabajo" role="status"><div class="progress"><div style={`width:${Math.round(trabajo.p * 100)}%`} /></div><span>{trabajo.m}</span><button type="button" class="btn" onClick={() => trabajo.ctl.abort()}>Cancelar</button></div>}
      </div>
      {error && <p class="br-aviso" role="alert"><Icon name="alert" size={14} /> {error}</p>}
      {lista && !lista.length && !error && <div class="br-vacio"><p>No hay brutos todavía. Crea el vídeo en la pizarra y copia lo que has grabado en su carpeta «01 Brutos». Los de un short suelto, en una carpeta con su nombre dentro de «Shorts».</p>{raiz && <p>Tus vídeos están en <b>{raiz}</b>.</p>}</div>}
      {elegida && !id && elegida.brutos > 0 && vista !== 'final' && !trabajo && <div class="br-vacio">
        <h2>{elegida.nombre}</h2><p>Tiene {elegida.brutos} {elegida.brutos === 1 ? 'vídeo' : 'vídeos'} sin separar. La app los parte en planos y los agrupa: hablando a cámara, voz sobre paisaje, plano fijo, en movimiento o tú sin hablar. Los originales no se tocan.</p>
        <button type="button" class="btn primary" onClick={separar}>Separar los brutos</button></div>}
      {ficha && vista !== 'final' && faltan.length > 0 && !trabajo && <p class="br-aviso"><Icon name="alert" size={14} /> {faltan.length === 1 ? `Falta escuchar un ${voces.some(a => a.nombre === faltan[0]) ? 'audio' : 'vídeo'}` : `Faltan por escuchar ${faltan.length} ${faltan.some(n => voces.some(a => a.nombre === n)) ? 'archivos' : 'vídeos'}`} ({minutos(segFaltan)}): hasta entonces no sé cuándo hablas. <button type="button" class="btn" onClick={escuchar}>Escucharlos ahora</button></p>}
      {ficha && vista !== 'final' && nuevas > 0 && !trabajo && <p class="br-aviso"><Icon name="alert" size={14} /> {nuevas === 1 ? 'Hay un audio nuevo' : `Hay ${nuevas} audios nuevos`} de voz en off. Pulsa «Buscar vídeos nuevos».</p>}
      {ficha && vista === 'planos' && <div class="br-cuerpo">
        <nav class="br-lado" aria-label="Grupos de planos">
          {grupos.map(([k, n]) => { const c = cuenta(k); return <button key={k} type="button" class="br-grupo" aria-pressed={filtro === k ? 'true' : 'false'} onClick={() => setFiltro(k)}>{k !== 'todos' && <i data-tipo={k} />}<span>{n}</span><small>{c.n} · {mmss(c.s)}</small></button>; })}
          <hr />
          {[['fav', '★ Favoritos'], ['trozos', '✂ Trozos elegidos'], ['fuera', 'Descartados']].map(([k, n]) => { const c = cuenta(k); return <button key={k} type="button" class="br-grupo" aria-pressed={filtro === k ? 'true' : 'false'} onClick={() => setFiltro(k)}><span>{n}</span><small>{c.n} · {mmss(c.s)}</small></button>; })}
          <hr />
          <input type="search" placeholder="Buscar lo que dices" aria-label="Buscar lo que dices" value={q} onInput={e => setQ(e.currentTarget.value)} />
          <p class="hint">Flechas: pasar de plano. Espacio: ver. 1 a 5: cambiar de grupo. F: favorito. X: descartar. I y O: elegir un trozo.</p>
        </nav>
        <div class="br-lista">
          {!visibles.length && <p class="br-nada">{filtro === 'fav' ? 'Aún no has marcado favoritos. Los que marques, Claude los usará primero en el guion.' : filtro === 'trozos' ? 'Aún no has elegido ningún trozo. Abre un plano y pulsa «Elegir un trozo»: saldrá siempre en el vídeo.' : 'No hay planos aquí.'}</p>}
          {voces.length > 0 && filtro === 'todos' && <section class="br-off" aria-label="Voz en off"><h3>Tu voz en off</h3>{voces.map(a => <p key={a.nombre} class="br-nada"><b>{a.nombre}</b>{a.nuevo ? ' · nuevo' : ` · ${mmss(a.dur)}`}{a.transcrito ? ` · ${a.frases.length ? `«${a.frases.map(f => f.texto).join(' ')}»` : 'no se oye voz'}` : a.nuevo ? '' : ' · falta escucharlo'}</p>)}</section>}
          {ficha.clips.map(c => { const l = visibles.filter(p => p.clip === c.nombre); return l.length ? <section key={c.nombre}><h3>{c.corto}<small>{[c.hora, mmss(c.dur), c.existe ? '' : 'ya no está en la carpeta'].filter(Boolean).join(' · ')}</small></h3><div class="br-grid">{l.map(p => <Tarjeta key={p.id} p={p} clip={c} tipos={ficha.tipos} elegido={p.id === sel} onElegir={x => { setRec(null); setSel(x.id); }} />)}</div></section> : null; })}
        </div>
        <aside class="br-dcha" aria-label="Plano elegido">{rec ? <Recorte ficha={ficha} clip={/** @type {any} */ (ficha.clips.find(c => c.nombre === rec.clip))} r={rec} mando={mando} tiempo={tiempo} guardando={guardando} onCambio={setRec} onGuardar={guardaRec} onCancelar={() => setRec(null)} />
          : actual ? <Detalle ficha={ficha} p={actual} mando={mando} tiempo={tiempo} onCambiar={cambiar} onRecortar={recortar} onQuitar={p => conTrozo({ id: p.elegido, quitar: true }, 'Trozo quitado: el plano vuelve a estar entero.')}
            onVerTrozo={p => { const q = planos.find(x => x.elegido && x.clip === p.clip && x.de < p.a && x.a > p.de); if (q) { setFiltro('todos'); setSel(q.id); } }} /> : <p class="br-nada">Elige un plano para verlo y corregirlo.</p>}</aside>
      </div>}
      {ficha && vista === 'guion' && <GuionVista ficha={ficha} mando={mando}
        onEditar={async c => { try { const r = await editarGuion(ficha.id, c); sello.current = await selloFicha(ficha.id); setFicha({ ...ficha, guion: r.guion }); } catch (e) { toast(e.message); } }} />}
      {elegida && vista === 'final' && <RevisionVista key={video} video={video} mando={mando} trabajar={trabajar} trabajo={trabajo} />}
    </div>
  );
}

/** el módulo que ve app.js: la misma forma que los editores, con lo justo */
class BrutosModule {
  constructor(root) { this.kind = 'brutos'; this.busyWork = false; this.root = root; this.tecla = null; this.parar = null; this.montado = false; }
  get activo() { return !this.root.hidden; }
  abrir() { if (!this.montado) { this.montado = true; render(<Brutos api={this} />, this.root); } }
  frame() {}
  flushSave() {}
  key(e) { return this.tecla ? this.tecla(e) : false; }
}

export { BrutosModule };
