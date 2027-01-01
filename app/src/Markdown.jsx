// Lee una nota de Obsidian y la pinta. Crea elementos, nunca HTML: lo que venga dentro de una nota no se puede ejecutar.
const TROZOS = /(`[^`]+`)|\*\*(.+?)\*\*|\*([^*\s][^*]*?)\*|~~(.+?)~~|!?\[\[([^\]]+)\]\]|\[([^\]]+)\]\(((?:[^()\s]|\([^()]*\))+)\)/;
export function linea(t) {
  const s = []; let r = String(t), m;
  while ((m = TROZOS.exec(r))) {
    if (m.index) s.push(r.slice(0, m.index));
    if (m[1]) s.push(<code>{m[1].slice(1, -1)}</code>);
    else if (m[2]) s.push(<strong>{linea(m[2])}</strong>);
    else if (m[3]) s.push(<em>{linea(m[3])}</em>);
    else if (m[4]) s.push(<s>{linea(m[4])}</s>);
    else if (m[5]) s.push(<span class="nota-citada">{m[5].split('|').pop()}</span>);
    else s.push(/^https?:\/\//i.test(m[7]) ? <a href={m[7]} target="_blank" rel="noreferrer">{m[6]}</a> : m[6]);
    r = r.slice(m.index + m[0].length);
  }
  if (r) s.push(r);
  return s;
}
const celdas = l => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|').replace(/(\d) (?=[%€h])/g, '$1\u00a0'));
const ITEM = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/;

export function Markdown({ texto }) {
  const ls = texto.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(\r?\n|$)/, '').split(/\r?\n/), s = []; let i = 0;
  while (i < ls.length) {
    const l = ls[i]; let m;
    if (!l.trim()) i++;
    else if (/^\s*```/.test(l)) { const c = []; for (i++; i < ls.length && !/^\s*```/.test(ls[i]); i++) c.push(ls[i]); i++; s.push(<pre>{c.join('\n')}</pre>); }
    else if ((m = /^(#{1,6})\s+(.*)$/.exec(l))) { const H = `h${Math.min(6, m[1].length + 1)}`; s.push(<H>{linea(m[2])}</H>); i++; }
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { s.push(<hr />); i++; }
    else if (/^\s*\|/.test(l) && /^\s*\|?[\s:|-]+$/.test(ls[i + 1] || '')) {
      const cab = celdas(l), f = []; for (i += 2; i < ls.length && /^\s*\|/.test(ls[i]); i++) f.push(celdas(ls[i]));
      s.push(<div class="tabla"><table><thead><tr>{cab.map(c => <th>{linea(c)}</th>)}</tr></thead><tbody>{f.map(r => <tr>{r.map(c => <td>{linea(c)}</td>)}</tr>)}</tbody></table></div>);
    } else if (/^\s*>/.test(l)) { const c = []; for (; i < ls.length && /^\s*>/.test(ls[i]); i++) c.push(ls[i].replace(/^\s*>\s?/, '').replace(/^\[!\w+\][-+]?\s*/, '')); s.push(<blockquote><Markdown texto={c.join('\n')} /></blockquote>); }
    else if (ITEM.test(l)) {
      const n = /^\s*\d/.test(l), c = [], base = ITEM.exec(l)[1].length;
      for (; i < ls.length && (m = ITEM.exec(ls[i])); i++) c.push(<li class={m[2] !== undefined ? 'casilla' : ''} style={{ marginLeft: `${Math.min(4, Math.round((m[1].length - base) / 2)) * 1.2}em` }}>{m[2] !== undefined ? <span aria-label={m[2] === ' ' ? 'Sin marcar' : 'Marcado'}>{m[2] === ' ' ? '☐ ' : '☑ '}</span> : null}{linea(m[3])}</li>);
      s.push(n ? <ol>{c}</ol> : <ul>{c}</ul>);
    } else { const c = [l]; for (i++; i < ls.length && ls[i].trim() && !/^\s*(#{1,6}\s|>|```|\|)/.test(ls[i]) && !ITEM.test(ls[i]); i++) c.push(ls[i]); s.push(<p>{c.flatMap((x, k) => (k ? [<br />, ...linea(x)] : linea(x)))}</p>); }
  }
  return <>{s}</>;
}
