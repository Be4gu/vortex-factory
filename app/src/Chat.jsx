// El chat con Claude, a la izquierda de la pizarra.
import { useEffect, useRef, useState } from 'preact/hooks';
import { carta, charla, manda, pizarra, traeResultado, ve } from './estado.js';
import { Markdown, linea } from './Markdown.jsx';

const FASE = { entender: 'Mirando tu pizarra', hacer: 'Haciendo el encargo', hablar: 'Pensando', montar: 'Montando el vídeo', preparar: 'Preparándolo para el editor', estudiar: 'Aprendiendo' };
const pct = u => (u ? `${Math.round(u.utilization * 100)} %` : null);

function Mensaje({ m }) {
  const usa = m.usa && [['Sigo la receta', m.usa.filter(u => u.clase === 'receta')], ['Uso', m.usa.filter(u => u.clase !== 'receta')]].filter(([, l]) => l.length);
  return <div class={`m ${m.de}${m.error ? ' mal' : ''}`}>
    {m.de === 'yo' ? m.texto : <Markdown texto={m.texto} />}
    {usa?.length ? <ul>{usa.map(([t, l]) => <li key={t}>{t}: {l.map(u => u.titulo).join(', ')}</li>)}</ul> : null}
    {m.avisos?.map(a => <p class="ojo" key={a}>{a}</p>)}
    {m.dudas?.length ? <><p><strong>Dudas</strong></p><ol>{m.dudas.map(d => <li key={d}>{linea(d)}</li>)}</ol>{m.pregunta ? <p>Contéstame aquí abajo si quieres. Si no, haré lo que propongo.</p> : null}</> : null}
    {m.montado && carta(m.montado) ? <div class="acc"><button onClick={() => ve(m.montado)}>Ver el vídeo</button></div> : null}
    {m.resultado?.colocado ? <div class="acc"><button onClick={() => traeResultado(m.resultado)}>{pizarra.value.tarjetas.some(t => t.id === m.resultado.id) ? 'Ver en la pizarra' : 'Volver a ponerlo en la pizarra'}</button></div> : null}
  </div>;
}

export function Chat() {
  const c = charla.value, t = c?.trabajo, [texto, ponTexto] = useState(''), caja = useRef(), abajo = useRef(true);
  useEffect(() => { if (abajo.current && caja.current) caja.current.scrollTop = caja.current.scrollHeight; }, [c]);
  if (!c) return <aside class="chat" />;
  const envia = async e => { e?.preventDefault(); const x = texto.trim(); if (!x || t) return; abajo.current = true; ponTexto(''); if (!(await (/^mira( mi| la)? pizarra[.!]?$/i.test(x) ? manda('mira') : manda('habla', { texto: x })))) ponTexto(x); };
  const espera = c.mensajes.findLast(m => m.pregunta)?.pregunta, cinco = pct(c.limites?.cinco), semana = pct(c.limites?.semana);
  return <aside class="chat" aria-label="Chat con Claude">
    <div class="msjs" ref={caja} onScroll={e => { const b = e.currentTarget; abajo.current = b.scrollHeight - b.scrollTop - b.clientHeight < 60; }}>
      {c.mensajes.length || t ? null : <p class="nadie">Escribe un encargo, únele lo que quieras que use y pulsa «Mira mi pizarra». También puedes preguntarme cualquier cosa.</p>}
      {c.mensajes.map(m => <Mensaje key={m.id} m={m} />)}
      {t?.texto ? <div class="m claude"><Markdown texto={t.texto} /></div> : null}
    </div>
    {t ? <div class="trabajo" role="status"><div><strong>{FASE[t.fase]}{t.encargo && carta(t.encargo) ? `: ${carta(t.encargo).titulo}` : ''}…</strong>{t.paso ? <span>{t.paso}</span> : null}</div><button onClick={() => manda('para')}>Parar</button></div>
      : espera ? <div class="visto"><p>¿Empiezo con «{carta(espera.encargo)?.titulo || 'este encargo'}»?</p><div class="acc"><button class="pri" onClick={() => { abajo.current = true; manda('adelante'); }}>Adelante</button><button onClick={() => { abajo.current = true; manda('mira', { encargo: espera.encargo }); }}>Mirar otra vez</button><button class="lig" onClick={() => manda('deja')}>Ahora no</button></div></div>
      : <button class="pri mira" onClick={() => { abajo.current = true; manda('mira'); }}>Mira mi pizarra</button>}
    <form onSubmit={envia}><textarea rows="2" aria-label="Escribe a Claude" placeholder="Escribe a Claude" value={texto} onInput={e => ponTexto(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) envia(e); }} /><button disabled={!!t || !texto.trim()}>Enviar</button></form>
    <div class="pies"><label>Claude <select value={c.modelo} disabled={!!t} onChange={e => manda('modelo', { modelo: e.target.value })}><option value="normal">Normal</option><option value="fondo">A fondo (gasta más)</option></select></label>
      {c.mensajes.length ? <button class="lig" disabled={!!t} onClick={() => manda('vacia')}>Vaciar chat</button> : null}
      {cinco || semana ? <span class="gasto">Límite usado: {[cinco && `${cinco} de 5 horas`, semana && `${semana} de la semana`].filter(Boolean).join(' · ')}</span> : null}</div>
  </aside>;
}
