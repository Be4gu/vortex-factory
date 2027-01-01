// La pizarra «Shorts» de un canal, la primera vez que se abre: con las notas y las recetas que haya.
import { listar } from './notas.mjs';
import { GENERALES } from '../comun/beagu.mjs';

const MATERIAL = [n => n.tipo === 'canal', n => n.titulo === 'Mi equipo y mis sitios', n => n.titulo === 'Aprendizajes shorts', n => n.titulo === 'Vídeos largos'];
const RECETAS = [GENERALES.ideas, GENERALES.short, GENERALES.revision];
export async function siembra(raiz) {
  const notas = await listar(raiz), tarjetas = [];
  MATERIAL.map(es => notas.find(n => n.tipo !== 'receta' && es(n))).filter(Boolean).forEach((n, i) => tarjetas.push({ id: `m-${i + 1}`, clase: 'material', nota: n.ruta, x: 0, y: i * 290, w: 320 }));
  RECETAS.map(t => notas.find(n => n.tipo === 'receta' && n.titulo === t)).filter(Boolean).forEach((n, i) => tarjetas.push({ id: `r-${i + 1}`, clase: 'receta', nota: n.ruta, x: 470, y: i * 290, w: 320 }));
  return { tarjetas, flechas: [], vista: null };
}
