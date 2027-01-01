// El conector de Beagu Studio, de mentira: mismo diálogo, sin montar nada de verdad. Apunta lo que le piden en BEAGU_STUDIO_DIR/conector.jsonl
const fs = require('node:fs'), path = require('node:path'), di = o => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...o }) + '\n'); let resto = '';
process.stdin.on('data', d => { resto += d; const l = resto.split('\n'); resto = l.pop(); for (const x of l) if (x.trim()) atiende(JSON.parse(x)); });
function atiende({ id, method, params }) {
  if (method === 'initialize') return di({ id, result: {} }); if (method !== 'tools/call') return;
  const { name, arguments: a } = params, raiz = process.env.BEAGU_STUDIO_DIR; fs.appendFileSync(path.join(raiz, 'conector.jsonl'), JSON.stringify({ que: name, guion: a.guion, estan: (a.guion?.tramos || []).map(t => fs.existsSync(t.video)), pid: process.pid, canal: process.env.BEAGU_CANAL_DIR, shorts: process.env.BEAGU_SHORTS_DIR }) + '\n');
  const modo = fs.existsSync(path.join(raiz, 'modo')) ? fs.readFileSync(path.join(raiz, 'modo'), 'utf8') : '';
  if (modo === 'no-monta' && name === 'montar_short') return di({ id, result: { isError: true, content: [{ type: 'text', text: 'ffmpeg no puede' }] } });
  if (name === 'ver_short') return di({ id, result: { content: [{ type: 'image', data: Buffer.from('foto').toString('base64'), mimeType: 'image/jpeg' }, { type: 'text', text: 'Vista del short: 6 s en 2 tramos' }] } });
  if (name === 'crear_short_proyecto' || name === 'crear_animacion') { const d = path.join(__dirname, '..', '..', 'inbox'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, `${fs.readdirSync(d).length + 1}.json`), JSON.stringify(a)); return di({ id, result: { content: [{ type: 'text', text: 'Proyecto creado' }] } }); }
  setTimeout(() => { const f = path.join(process.env.BEAGU_SHORTS_DIR, 'short.mp4'); fs.writeFileSync(f, 'VIDEO ' + a.guion.tramos.length); di({ id, result: { content: [{ type: 'text', text: `Short hecho en 1 s: ${f}\n6,5 s en ${a.guion.tramos.length} tramos` }] } }); }, modo === 'monta-lento' ? 20000 : 200);
}
