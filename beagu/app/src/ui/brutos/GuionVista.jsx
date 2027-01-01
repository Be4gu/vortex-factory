import { useState } from 'preact/hooks';
import { toast } from '../dom.js';
import { Icon } from '../components/Icon.jsx';
import { Visor, mmss, trozosDe } from './Visor.jsx';
import { montarEnDaVinci } from '../../services/brutos.js';

/* La vista «Gancho y guion»: los tres arranques que propone Claude (se ven y se elige uno) y los bloques del vídeo. */
/** @typedef {import('../../services/brutos.js').Ficha} Ficha */
/** @typedef {import('../../services/brutos.js').Tramo} Tramo */
const s1 = t => (Math.round(t * 10) / 10).toFixed(1).replace('.', ',');

/** la miniatura más cercana a un segundo de un clip */
function Mini({ ficha, clip, t, sobre = false }) {
  const c = ficha.clips.find(x => x.nombre === clip); if (!c || !c.minis.length) return null;
  const m = c.minis.reduce((b, x) => (Math.abs(x[1] - t) < Math.abs(b[1] - t) ? x : b));
  return <img class={sobre ? 'sobre' : ''} src={`${c.min}${m[0]}.jpg`} alt="" loading="lazy" title={sobre ? `Encima: vídeo ${c.corto}, ${mmss(t)}` : `Vídeo ${c.corto}, ${mmss(t)}`} />;
}
/** @param {{ ficha: Ficha, t: Tramo, onVer: () => void, onQuitar?: (() => void) | null }} props */
function TramoFila({ ficha, t, onVer, onQuitar = null }) {
  return (
    <li class={'br-tramo' + (t.fuera ? ' fuera' : '')}>
      <button type="button" class="br-tminis" aria-label={`Ver el tramo del vídeo ${t.corto}`} onClick={onVer}><Mini ficha={ficha} clip={t.clip} t={(t.de + Math.min(t.a, t.de + 4)) / 2} />{(t.encima || []).map(e => <Mini key={e.en} ficha={ficha} clip={e.clip} t={e.de + e.dur / 2} sobre />)}</button>
      <div class="br-ttexto">
        <p>{t.transicion && <span class="br-tag">{ficha.transiciones[t.transicion]}</span>}{t.texto ? `«${t.texto}»` : <em>Sin voz</em>}</p>
        <p class="hint">{t.elegido ? '✂ Trozo elegido · ' : ''}Vídeo {t.corto} · {s1(t.dur)} s{t.encima ? ` · ${t.encima.length} ${t.encima.length === 1 ? 'recurso' : 'recursos'} encima` : ''}{t.efecto ? ` · ${ficha.efectos[t.efecto].toLowerCase()}` : ''}</p>
        {t.rotulo && <p class="br-rot"><Icon name="text" size={13} /> {t.rotulo}</p>}
        {t.nota && <p class="hint">{t.nota}</p>}
        {(t.avisos || []).map(a => <p key={a} class="br-aviso mini"><Icon name="alert" size={13} /> {a[0].toUpperCase() + a.slice(1)}.</p>)}
      </div>
      {onQuitar && <button type="button" class="btn" onClick={onQuitar}>{t.fuera ? 'Recuperar' : 'Quitar'}</button>}
    </li>
  );
}

const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
/** «Montar en DaVinci»: la app deja el montaje preparado y dice qué pulsar. Si el guion cambia después, hay que volver a prepararlo
 * @param {{ ficha: Ficha }} props */
function MontarDaVinci({ ficha }) {
  const [r, setR] = useState(/** @type {{ de: any, m?: import('../../services/brutos.js').Montaje, error?: string } | null} */ (null)), [espera, setEspera] = useState(false), m = r && r.m, viejo = !!r && r.de !== ficha.guion;
  const preparar = async () => { const de = ficha.guion; setEspera(true); try { setR({ de, m: await montarEnDaVinci(ficha.id) }); } catch (e) { setR({ de, error: e.message }); } setEspera(false); };
  return (
    <div class="br-davinci">
      <button type="button" class="btn" disabled={espera} onClick={preparar}>{espera ? 'Preparando…' : 'Montar en DaVinci'}</button>
      {!r && <p class="hint">Deja en DaVinci una línea de tiempo con los cortes, los recursos encima, los acercamientos, las transiciones y los rótulos ya puestos.</p>}
      {viejo && !espera && <p class="br-aviso mini" role="status"><Icon name="alert" size={13} /> Has cambiado el guion: vuelve a pulsar para que DaVinci tenga lo último.</p>}
      {r && r.error && !viejo && <p class="br-aviso mini" role="alert"><Icon name="alert" size={13} /> {r.error}</p>}
      {m && !viejo && <div role="status">
        <p><b>Preparado:</b> {[cuantos(m.tramos, 'corte', 'cortes'), cuantos(m.recursos, 'recurso', 'recursos'), cuantos(m.transiciones, 'transición', 'transiciones'), cuantos(m.rotulos, 'rótulo', 'rótulos')].join(', ')} ({mmss(m.duracion)}).</p>
        {m.menu ? <ol>
          {m.nuevo && <li>Es la primera vez: si tienes DaVinci abierto, ciérralo y vuelve a abrirlo.</li>}
          <li>En DaVinci, abre tu proyecto o crea uno nuevo.</li>
          <li>Pulsa <b>Workspace › Scripts › {m.menu}</b>.</li>
        </ol> : <p>No encuentro DaVinci en este ordenador. El montaje, sin rótulos ni transiciones, está en <code>{m.otio}</code>: ábrelo en DaVinci con File › Import › Timeline.</p>}
        {m.menu && <p class="hint">Crea una línea de tiempo nueva: no toca lo que ya tengas.</p>}
        {m.avisos.map(a => <p key={a} class="br-aviso mini"><Icon name="alert" size={13} /> {a}</p>)}
      </div>}
    </div>
  );
}

/** @param {{ ficha: Ficha, mando: any, onEditar: (c: any) => void }} props */
function GuionVista({ ficha, mando, onEditar }) {
  const g = ficha.guion, [ver, setVer] = useState(/** @type {{ clave: string, titulo: string, tramos: Tramo[], auto: boolean } | null} */ (null));
  const frase = `Lee los brutos de «${ficha.nombre}» en Beagu Studio y propónme tres ganchos y el guion de montaje.`;
  if (!g) return (
    <div class="br-vacio"><h2>Todavía no hay guion</h2><p>Marca como favoritos los planos que quieres que salgan sí o sí y pídeselo a Claude con esta frase:</p><p class="br-frase">{frase}</p>
      <button type="button" class="btn primary" onClick={() => navigator.clipboard.writeText(frase).then(() => toast('Frase copiada: pégala en Claude.'), () => toast('No se ha podido copiar.'))}>Copiar la frase</button></div>
  );
  const elegido = g.ganchos.find(x => x.id === g.elegido) || null, base = elegido || g.ganchos[0];
  const todo = [...(base ? base.tramos : []), ...g.bloques.flatMap(b => b.tramos.filter(t => !t.fuera))], dur = todo.reduce((s, t) => s + t.dur, 0);
  const v = ver || { clave: 'todo', titulo: 'Todo seguido', tramos: todo, auto: false };
  return (
    <div class="br-cuerpo guion">
      <div class="br-guion">
        {g.ganchos.length > 0 && <><h2>Elige cómo empieza</h2><div class="br-ganchos">
          {g.ganchos.map(h => <section key={h.id} class="br-gancho" aria-pressed={g.elegido === h.id ? 'true' : 'false'}>
            <h3>{h.titulo}<small>{Math.round(h.dur)} s</small></h3>
            {h.porque && <p>{h.porque}</p>}
            <ol>{h.tramos.map((t, i) => <TramoFila key={i} ficha={ficha} t={t} onVer={() => setVer({ clave: `${h.id}-${i}-${Date.now()}`, titulo: h.titulo, tramos: [t], auto: true })} />)}</ol>
            {h.avisos.map(a => <p key={a} class="br-aviso mini"><Icon name="alert" size={13} /> {a}</p>)}
            <div class="btnrow"><button type="button" class="btn" onClick={() => setVer({ clave: `${h.id}-${Date.now()}`, titulo: h.titulo, tramos: h.tramos, auto: true })}><Icon name="play" size={14} /> Ver este arranque</button>
              <button type="button" class={'btn' + (g.elegido ? '' : ' primary')} aria-pressed={g.elegido === h.id ? 'true' : 'false'} onClick={() => onEditar({ elegido: g.elegido === h.id ? null : h.id })}>{g.elegido === h.id ? 'Elegido' : 'Elegir'}</button></div>
          </section>)}
        </div></>}
        {g.notas && <p class="br-notas">{g.notas}</p>}
        {g.bloques.map((b, i) => <section key={i} class="br-bloque"><h3>{b.titulo}<small>{mmss(b.tramos.filter(t => !t.fuera).reduce((s, t) => s + t.dur, 0))}</small></h3>{b.nota && <p class="hint">{b.nota}</p>}
          <ol>{b.tramos.map((t, k) => <TramoFila key={k} ficha={ficha} t={t} onVer={() => setVer({ clave: `b${i}-${k}-${Date.now()}`, titulo: b.titulo, tramos: [t], auto: true })} onQuitar={() => onEditar({ quitar: [{ bloque: i, tramo: k, fuera: !t.fuera }] })} />)}</ol></section>)}
      </div>
      <aside class="br-dcha" aria-label="Vista previa del guion">
        <h3>{v.titulo}</h3>
        <Visor ficha={ficha.id} clave={v.clave === 'todo' ? `todo-${g.creado}-${g.elegido}-${dur}` : v.clave} auto={v.auto} lista={trozosDe(v.tramos)} mando={mando} />
        {ver && <div class="btnrow"><button type="button" class="btn" onClick={() => setVer(null)}>Ver todo seguido ({mmss(dur)})</button></div>}
        <MontarDaVinci ficha={ficha} />
      </aside>
    </div>
  );
}

export { GuionVista };
