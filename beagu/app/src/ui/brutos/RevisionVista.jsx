import { useEffect, useRef, useState } from 'preact/hooks';
import { escucharFinal, leerInforme, listarFinales, revisarFinal, urlFinal } from '../../services/revision.js';
import { toast } from '../dom.js';
import { Icon } from '../components/Icon.jsx';
import { mmss } from './Visor.jsx';

/* La vista «Revisar el final»: el vídeo ya exportado, lo que conviene arreglar antes de subirlo y dónde está. No cambia el vídeo. */
/** @typedef {import('../../services/revision.js').Informe} Informe */
/** @typedef {import('../../services/revision.js').Aviso} Aviso */
const NIVEL = { arreglar: 'Arreglar', mirar: 'Mirar' };
const s1 = t => (Math.round(t * 10) / 10).toFixed(1).replace('.', ',').replace(',0', '');
const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const entero = (a, dur) => a.a - a.de > dur * .6; // afecta a todo el vídeo: no tiene un sitio

/** la miniatura más cercana a un segundo */
const mini = (r, t) => `${r.min}${String(Math.min(r.minis, Math.max(1, Math.round(t / r.cadaMini) + 1))).padStart(4, '0')}.jpg`;
/** la marca de un aviso: forma y color, nunca solo color */
const Marca = ({ nivel }) => <i class={`rv-marca ${nivel}`} aria-hidden="true" />;

/** El vídeo de un vistazo: avisos, planos y sonido sobre la misma línea de tiempo. La lista de avisos dice lo mismo en texto
 * @param {{ r: Informe, t: number, sel: Aviso | null, onIr: (t: number) => void }} props */
function Mapa({ r, t, sel, onIr }) {
  const [x, setX] = useState(/** @type {number | null} */ (null)), pc = s => `${s / r.dur * 100}%`, cortes = [0, ...r.resumen.cambios, r.dur];
  const alto = v => Math.max(0, Math.min(1, (v + 60) / 60)) * 100, area = r.sonido.length ? `M0,100 ${r.sonido.map((v, i) => `L${(i + .5) / r.sonido.length * 1000},${100 - alto(v)}`).join(' ')} L1000,100 Z` : '';
  const en = e => { const q = e.currentTarget.getBoundingClientRect(); return Math.min(r.dur, Math.max(0, (e.clientX - q.left) / q.width * r.dur)); }, paso = [15, 30, 60, 120, 300, 600].find(p => r.dur / p <= 9) || 900;
  return (
    <div class="rv-mapa" role="img" aria-label={`Mapa del vídeo: ${cuantos(r.resumen.cambios.length + 1, 'plano', 'planos')} en ${mmss(r.dur)}. Los avisos están en la lista.`}>
      <div class="rv-ejes" aria-hidden="true"><span>Avisos</span><span>Planos</span><span>Sonido</span></div>
      <div class="rv-pista" onPointerMove={e => setX(en(e))} onPointerLeave={() => setX(null)} onClick={e => onIr(en(e))}>
        <div class="rv-avisos">{r.avisos.filter(a => !entero(a, r.dur)).map((a, i) => <span key={i} class={sel === a ? 'sel' : ''} style={`left:${pc(a.de)}`}><Marca nivel={a.nivel} /></span>)}</div>
        <div class="rv-planos">{cortes.slice(1).map((b, i) => <i key={i} style={`left:${pc(cortes[i])};width:calc(${pc(b - cortes[i])} - 1px)`} />)}</div>
        <svg class="rv-sonido" viewBox="0 0 1000 100" preserveAspectRatio="none">{area && <path d={area} />}</svg>
        <div class="rv-tiempos">{Array.from({ length: Math.floor(r.dur / paso) + 1 }, (_, i) => <span key={i} style={`left:${pc(i * paso)}`}>{mmss(i * paso)}</span>)}</div>
        <b class="rv-cabezal" style={`left:${pc(t)}`} />
        {x !== null && <div class="rv-globo" style={`left:clamp(82px, ${pc(x)}, calc(100% - 82px))`}>{r.minis > 0 && <img src={mini(r, x)} alt="" />}<span>{mmss(x)}</span></div>}
        {x !== null && <b class="rv-raya" style={`left:${pc(x)}`} />}
      </div>
    </div>
  );
}

/** @param {{ r: Informe }} props */
function Arranque({ r }) {
  const a = r.arranque, f = a.referencia;
  return (
    <section class="rv-arranque"><h3>El arranque<small>0:00–0:30</small></h3>
      <dl>
        <div><dt>Imagen nueva</dt><dd>{cuantos(a.cambios, 'vez', 'veces')}{f && <small>{f.nombre}: {f.cambios}</small>}</dd></div>
        <div><dt>Lo más largo sin cambiar</dt><dd>{s1(a.seguido)} s{f && <small>{f.nombre}: {f.seguido} s</small>}</dd></div>
        <div><dt>Primer rótulo</dt><dd>{a.rotulo === null ? 'No hay en el primer minuto' : mmss(a.rotulo)}</dd></div>
        {a.voz !== null && <div class="ancho"><dt>Lo primero que dices</dt><dd>«{a.frase}»<small>a los {s1(Math.max(0, a.voz))} s</small></dd></div>}
      </dl>
      {f && <p class="hint">{f.nombre} es el arranque que mejor aguanta de tu canal.</p>}
    </section>
  );
}

/** @param {{ video: string, mando: any, trabajar: (fn: (o: any) => Promise<any>, hecho: (r: any) => string) => Promise<void>, trabajo: any }} props */
function RevisionVista({ video, mando, trabajar, trabajo }) {
  const [lista, setLista] = useState(/** @type {import('../../services/revision.js').Final[] | null} */ (null)), [archivo, setArchivo] = useState(''), [r, setR] = useState(/** @type {Informe | null} */ (null));
  const [t, setT] = useState(0), [sel, setSel] = useState(/** @type {Aviso | null} */ (null)), [error, setError] = useState(''), v = useRef(/** @type {HTMLVideoElement | null} */ (null)), pide = useRef(0);
  const f = lista && lista.find(x => x.archivo === archivo);
  const cargar = async (elegido = archivo) => {
    const yo = ++pide.current;
    try {
      const l = await listarFinales(video), q = l.find(x => x.archivo === elegido) || l[0], n = q && q.revisado ? await leerInforme(q.id) : null; if (yo !== pide.current) return;
      setLista(l); setArchivo(q ? q.archivo : ''); setR(n); setSel(null); setError('');
    } catch (e) { if (yo === pide.current) { setError(String(e.message || e)); setLista(l => l || []); } }
  };
  useEffect(() => { setLista(null); setR(null); setT(0); cargar(''); }, [video]);
  const ir = (s, tocar = false) => { const e = v.current; if (!e) return; e.currentTime = Math.max(0, s); setT(s); if (tocar) e.play().catch(() => {}); };
  mando.current = v.current ? { alternar: () => (v.current.paused ? v.current.play().catch(() => {}) : v.current.pause()), parar: () => v.current && v.current.pause(), ir } : null;
  const revisar = async () => { await trabajar(o => revisarFinal({ video, archivo }, o), () => 'Vídeo revisado.'); await cargar(archivo); };
  const escuchar = async () => { await trabajar(o => escucharFinal({ id: r.id }, o), () => 'Ya sé lo que dices: he vuelto a mirar los avisos.'); await cargar(archivo); };
  if (!lista) return <div class="br-vacio"><p>Mirando la carpeta…</p></div>;
  if (!lista.length) return <div class="br-vacio">{error ? <p class="br-aviso" role="alert"><Icon name="alert" size={14} /> {error}</p> : <><h2>No hay ningún vídeo terminado</h2><p>Exporta el vídeo desde DaVinci a la carpeta «03 Final» de {video} y vuelve aquí antes de subirlo.</p><button type="button" class="btn" onClick={() => cargar()}>Volver a mirar</button></>}</div>;
  const cab = <div class="rv-cab"><label>Vídeo terminado <select value={archivo} disabled={!!trabajo} onChange={e => cargar(e.currentTarget.value)}>{lista.map(x => <option key={x.id} value={x.archivo}>{x.archivo}{x.revisado ? '' : ' (sin revisar)'}</option>)}</select></label>
    {r && !trabajo && <button type="button" class="btn" onClick={revisar}>Volver a revisar</button>}</div>;
  if (!r) return (
    <div class="br-vacio">{lista.length > 1 && cab}<h2>{f ? f.archivo : ''}</h2>
      <p>Lo miro entero antes de que lo subas: el arranque, huecos en negro, rótulos que no da tiempo a leer o que te tapan la cara, y el sonido. No lo cambio ni sale de tu ordenador.</p>
      {error && <p class="br-aviso" role="alert"><Icon name="alert" size={14} /> {error}</p>}
      <button type="button" class="btn primary" disabled={!!trabajo} onClick={revisar}>Revisar el vídeo</button><p class="hint">Tarda más o menos un minuto por cada diez de vídeo.</p></div>
  );
  const S = r.resumen, dos = [S.arreglar && cuantos(S.arreglar, 'cosa que arreglar', 'cosas que arreglar'), S.mirar && cuantos(S.mirar, 'cosa que mirar', 'cosas que mirar')].filter(Boolean).join(' y ');
  return (
    <div class="br-cuerpo guion">
      <div class="br-guion rv">
        {cab}
        <h2 class="rv-nota">{S.arreglar ? dos[0].toUpperCase() + dos.slice(1) : S.mirar ? `Nada que arreglar. ${dos[0].toUpperCase() + dos.slice(1)}` : 'Nada que arreglar: listo para subir'}</h2>
        {!S.conVoz && !trabajo && <p class="br-aviso"><Icon name="alert" size={14} /> Falta escuchar lo que dices: hasta entonces no miro tu voz, si hay algo privado ni cómo acaba. <button type="button" class="btn" onClick={escuchar}>Escucharlo ahora</button> <span class="hint">Tarda la mitad de lo que dura el vídeo, más o menos.</span></p>}
        {!r.leidos && <p class="br-aviso"><Icon name="alert" size={14} /> No he podido leer los rótulos en este ordenador: no los he revisado.</p>}
        <Mapa r={r} t={t} sel={sel} onIr={s => ir(s)} />
        {S.arreglar + S.mirar > 0 && <ol class="rv-lista">{r.avisos.map((a, i) => (
          <li key={i}><button type="button" class={a.nivel} aria-pressed={sel === a ? 'true' : 'false'} onClick={() => { setSel(a); ir(entero(a, r.dur) ? 0 : a.de - 1.5, !entero(a, r.dur)); }}>
            {r.minis > 0 && <img src={mini(r, entero(a, r.dur) ? r.dur * .4 : (a.de + Math.min(a.a, a.de + 4)) / 2)} alt="" loading="lazy" />}
            <span class="rv-cuando">{entero(a, r.dur) ? 'Todo' : mmss(a.de)}</span>
            <span class="rv-que"><b><Marca nivel={a.nivel} /><span class="sr">{NIVEL[a.nivel]}: </span>{a.titulo}</b><span>{a.detalle}</span></span>
          </button></li>))}</ol>}
        {r.rotulos.length > 0 && <details class="rv-rotulos"><summary>Repasa la ortografía: {cuantos(r.rotulos.length, 'rótulo leído', 'rótulos leídos')}</summary><p class="hint">Tal como los lee el ordenador: puede confundir alguna letra.</p>
          <ul>{r.rotulos.map((x, i) => <li key={i}><button type="button" onClick={() => ir(x.de, true)}><span class="rv-cuando">{mmss(x.de)}</span> {x.texto.replace(/\n/g, ' · ')}</button></li>)}</ul></details>}
      </div>
      <aside class="br-dcha" aria-label="Vídeo y arranque">
        {r.existe ? <video class="rv-video" ref={v} src={urlFinal(r.id)} controls preload="metadata" onTimeUpdate={e => setT(e.currentTarget.currentTime)} onError={() => toast('El navegador no puede reproducir este vídeo.')} /> : <p class="br-aviso"><Icon name="alert" size={14} /> El vídeo ya no está en su carpeta.</p>}
        <Arranque r={r} />
      </aside>
    </div>
  );
}

export { RevisionVista };
