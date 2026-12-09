// Reporte de apoyo para decidir qué hunts separar por sección (lista SEPARAR de hunts.mjs).
// Lee las páginas de Category:Hunting Places (usa la cache de la wiki) y, para cada hunt con 2+ secciones
// con {{CreatureList}}, calcula por sección el mejor elemento para atacar y el elemento que más pega.
// Contraste = cuánto peor rinde, en la peor otra sección, el mejor elemento de una sección (en puntos de %).
// Lista primero las hunts con contraste >= 20 (ahí una sola build queda mal en alguna sección).
// Uso: node scripts/datos/secciones-candidatas.mjs > candidatas.md
// Requiere data/herramientas/criaturas.json.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { miembrosCategoria, contenidos, prelimpiar, plantillas } from './lib-tibiawiki-criaturas.mjs';
import { listasDe, EXCLUIR_SECCION, SEPARAR } from './hunts.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ELEMENTOS = ['physical', 'fire', 'ice', 'energy', 'earth', 'death', 'holy'];
const PESO = { common: 1, uncommon: 0.5, rare: 0.2, 'very rare': 0.05 };
const clave = (s) => String(s || '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const cj = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'herramientas', 'criaturas.json'), 'utf8'));
const porClave = new Map();
for (const c of cj.criaturas) porClave.set(clave(c.wiki), c);
for (const c of cj.criaturas) if (!porClave.has(clave(c.n))) porClave.set(clave(c.n), c);
const hj = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'herramientas', 'hunts.json'), 'utf8'));
const huntPorWiki = new Map(hj.hunts.filter(h => !h.madre).map(h => [h.wiki, h]));

/** Análisis de un grupo de criaturas: % promedio por elemento (ponderado por frecuencia) y lo que más pega. */
function analizar(cs) {
    const peso = (c) => PESO[clave(c.ocur)] ?? 1;
    const total = cs.reduce((s, c) => s + peso(c), 0) || 1;
    const debil = {};
    for (const el of ELEMENTOS) debil[el] = cs.reduce((s, c) => s + peso(c) * (c.mod && c.mod[el] != null ? c.mod[el] : 100), 0) / total;
    const ranking = ELEMENTOS.slice().sort((a, b) => debil[b] - debil[a]);
    const recibido = {};
    for (const c of cs) for (const el of c.ataca || []) recibido[el] = (recibido[el] || 0) + peso(c) / total;
    const noFisico = Object.entries(recibido).filter(([el]) => el !== 'physical').sort((a, b) => b[1] - a[1])[0];
    const pega = noFisico && noFisico[1] >= 0.3 ? noFisico[0] : 'physical';
    return { debil, mejor: ranking[0], ranking, pega, recibido };
}

const pct = (x) => Math.round(x) + '%';

async function main() {
    const titulos = await miembrosCategoria('Hunting Places');
    const textos = await contenidos(titulos);
    const filas = [];
    for (const titulo of titulos) {
        const txt = prelimpiar(textos.get(titulo) || '');
        if (!plantillas(txt, 'Infobox Hunt').length) continue;
        const secciones = new Map();
        for (const l of listasDe(txt)) {
            if (l.boss || EXCLUIR_SECCION.test(l.seccion)) continue;
            const cs = l.nombres.map(n => porClave.get(clave(n))).filter(c => c && !c.boss);
            if (!cs.length) continue;
            const k = l.seccion || '(sin sección)';
            if (!secciones.has(k)) secciones.set(k, new Map());
            for (const c of cs) secciones.get(k).set(c.n, c);
        }
        if (secciones.size < 2) continue;
        const secs = [...secciones.entries()].map(([n, m]) => ({ n, cs: [...m.values()], an: analizar([...m.values()]) }));
        let contraste = 0;
        for (const a of secs) for (const b of secs) if (a !== b) contraste = Math.max(contraste, a.an.debil[a.an.mejor] - b.an.debil[a.an.mejor]);
        const h = huntPorWiki.get(titulo);
        filas.push({ titulo, id: h ? h.id : slug(titulo), lvl: h && h.lvl ? (h.lvl.knight || h.lvl.mage || h.lvl.paladin) : null, secs, contraste: Math.round(contraste), difiere: contraste >= 20, separada: !!SEPARAR[titulo] });
    }
    filas.sort((a, b) => (b.difiere - a.difiere) || ((a.lvl || 0) - (b.lvl || 0)));

    const out = [];
    out.push('# Hunts con varias secciones', '');
    out.push(`${filas.length} hunts con 2+ secciones con criaturas; ${filas.filter(f => f.difiere).length} con contraste >= 20 entre secciones.`, '');
    let titulo = null;
    for (const f of filas) {
        const t = f.difiere ? '## Contraste alto entre secciones (>= 20)' : '## Contraste bajo';
        if (t !== titulo) { out.push(t, ''); titulo = t; }
        out.push(`### ${f.titulo} (\`${f.id}\`, nivel ${f.lvl ?? '¿?'}, contraste ${f.contraste})${f.separada ? ' · ya separada' : ''}`);
        for (const s of f.secs) {
            const top = s.an.ranking.slice(0, 3).map(el => `${el} ${pct(s.an.debil[el])}`).join(', ');
            const peor = s.an.ranking.slice(-2).map(el => `${el} ${pct(s.an.debil[el])}`).join(', ');
            const pegan = Object.entries(s.an.recibido).sort((a, b) => b[1] - a[1]).map(([el, p]) => `${el} ${Math.round(p * 100)}%`).join(', ');
            out.push(`- **${s.n}** — mejor: ${top} · peor: ${peor} · pegan: ${pegan} · ${s.cs.map(c => c.n).join(', ')}`);
        }
        out.push('');
    }
    process.stdout.write(out.join('\n') + '\n');
}

main().catch(e => { console.error(e); process.exit(1); });
