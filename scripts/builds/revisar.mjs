// Reporte para revisar a mano las builds de la Guía de Build.
// Calcula, con los mismos motores que la página (build-motor, equipo-motor, proficiency-motor),
// la build de cada hunt × vocación (knight con sword/axe/club) × modo (solo/party) × tramo de nivel,
// desde el tramo del nivel de la hunt hasta 2000, y junta los tramos seguidos con la misma build.
// Cada fila trae avisos automáticos (ver chequear) para revisar primero lo sospechoso.
//
// Uso: node scripts/builds/revisar.mjs <id-hunt> [<id-hunt> …] [--salida archivo.md]
//      (una hunt separada por secciones se expande a sus partes)

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { cargarMotor, leerDatos } from '../../tests/cargar.mjs';

export const CASOS = [
    { voc: 'knight', tipo: 'sword' }, { voc: 'knight', tipo: 'axe' }, { voc: 'knight', tipo: 'club' },
    { voc: 'paladin' }, { voc: 'sorcerer' }, { voc: 'druid' }, { voc: 'monk' }
];
export const MODOS = ['solo', 'party'];
const VOC_NOMBRE = { knight: 'Knight', paladin: 'Paladin', sorcerer: 'Sorcerer', druid: 'Druid', monk: 'Monk' };
const EL_NOMBRE = { physical: 'Physical', fire: 'Fire', ice: 'Ice', energy: 'Energy', earth: 'Earth', death: 'Death', holy: 'Holy' };

/** Motores y datos, cargados una vez. */
export function contexto() {
    const B = cargarMotor('js/herramientas/build-motor.js', 'RTBuild');
    const P = cargarMotor('js/herramientas/proficiency-motor.js', 'RTProficiency');
    P.usar(leerDatos('proficiency'));
    const E = cargarMotor('js/herramientas/equipo-motor.js', 'RTEquipo');
    const hj = leerDatos('hunts');
    return {
        B, P, E,
        hunts: new Map(hj.hunts.map(h => [h.id, h])),
        CRI: new Map(leerDatos('criaturas').criaturas.map(c => [c.n, c])),
        items: leerDatos('equipo').items,
        revisadas: leerDatos('builds-revisadas')
    };
}

/** Tramos a revisar: desde el del nivel recomendado de la hunt (o el primero si no tiene) hasta 2000. */
let motorSuelto = null;
export function tramosDe(hunt, voc, B = motorSuelto || (motorSuelto = cargarMotor('js/herramientas/build-motor.js', 'RTBuild'))) {
    const desde = B.primerTramo(hunt, voc); // misma regla que la marca "Revisada a mano" en la Guía
    return B.TRAMOS.filter(t => t >= desde);
}

/** La build que mostraría la Guía de Build para esta hunt, vocación, tramo, tipo de arma y modo. */
export function construir(ctx, { hunt, voc, tramo, tipo, modo }) {
    const { B, P, E } = ctx;
    const ajuste = B.ajustesPara(ctx.revisadas, hunt.id, voc, tramo, voc === 'knight' ? tipo : undefined);
    const an = B.analizar(hunt, ctx.CRI, ajuste.excluir);
    const opts = { level: tramo };
    if (voc === 'knight') { opts.tipo = tipo; opts.manos = 1; }
    const armas = B.elegirArma(an, { vocacion: voc, level: tramo, tipo: opts.tipo }, P.armasPara(voc, opts), ajuste);
    const arma = armas[0] ? armas[0].a : null;
    const eq = B.equipoBuild(E, an, { vocacion: voc, level: tramo, modo, tipo }, arma, ctx.items, ajuste.piezas);
    return {
        hunt, voc, tramo, tipo, modo, an, armas, arma, eq, ajuste,
        municion: voc === 'paladin' ? B.municionPara(arma, tramo) : null,
        spells: B.elementoSpells(an, voc),
        imbDano: B.imbuementDano(an, arma, voc, tramo),
        prot: B.protecciones(an).slice(0, 2),
        B
    };
}

/**
 * Avisos automáticos de una build:
 *  - el arma rinde < 95% contra la hunt (la resisten) y hay otra candidata con >= 100%;
 *  - lo que más pega aparte de Physical (usado por >= 25% de la hunt) queda sin protección: ninguna pieza lo resiste,
 *    tampoco lo cubre el imbuement de protección de la armadura o el escudo, y había alguna pieza candidata que sí;
 *  - una pieza queda vacía habiendo candidatas para ese slot.
 */
export function chequear(b) {
    const avisos = [];
    const [g] = b.armas;
    if (g && g.ef < 95) {
        const mejor = b.armas.find(x => x.ef >= 100);
        if (mejor) avisos.push(`Arma ${g.a.n} rinde ${Math.round(g.ef)}% y ${mejor.a.n} rinde ${Math.round(mejor.ef)}%`);
    }
    const el = b.B.pegaPrincipal(b.an);
    const habiaPieza = el && Object.values(b.eq.todos || {}).some(l => l.some(c => ((c.item.res || {})[el] || 0) > 0));
    if (el && !((b.eq.totales.res || {})[el] > 0) && !b.B.cubiertoPorImbuement(b.an, b.eq.set, el) && habiaPieza) {
        const pct = b.an.recibido.find(r => r.el === el).pct;
        avisos.push(`Pega ${EL_NOMBRE[el] || el} (${Math.round(pct * 100)}% de la hunt) y ninguna pieza protege contra eso`);
    }
    const SLOTS = [['helmet', 'Helmet'], ['armor', 'Armor'], ['legs', 'Legs'], ['boots', 'Boots'], ['mano', 'Mano izquierda'], ['amulet', 'Amulet'], ['ring', 'Ring']];
    for (const [id, nombre] of SLOTS)
        if (!b.eq.set[id] && ((b.eq.todos && b.eq.todos[id]) || []).length) avisos.push(`${nombre} vacío habiendo candidatas`);
    return avisos;
}

/** Celdas de la fila del reporte. */
function celdas(b) {
    const pct = (x) => Math.round(x) + '%';
    const a = b.arma;
    const elA = a ? (a.dano && (a.atkEl || a.tipo === 'wand' || a.tipo === 'rod') ? a.dano : a.bond || 'physical') : null;
    let arma = a ? `${a.n} (${EL_NOMBRE[elA] || elA}${b.voc === 'knight' || b.voc === 'monk' ? ' ' + pct(b.armas[0].ef) : ''})` : '—';
    if (b.municion) arma += ` · ${b.municion}`;
    if (b.spells) arma += ` · spells ${EL_NOMBRE[b.spells.el]} ${pct(b.spells.pct)}`;
    const piezas = ['helmet', 'armor', 'legs', 'boots', 'mano', 'amulet', 'ring'].map(id => (b.eq.set[id] ? b.eq.set[id].item.n : '—')).join(' / ');
    const imb = [b.imbDano && `arma: ${b.imbDano}`, b.prot.length && `prot: ${b.prot.map(e => EL_NOMBRE[e]).join(', ')}`].filter(Boolean).join(' · ') || '—';
    return { arma, piezas, imb, avisos: chequear(b).join('; ') };
}

/** Reporte markdown de una hunt (sus partes si está separada). */
export function reporteHunt(ctx, id) {
    const h = ctx.hunts.get(id);
    if (!h) return { md: `## \`${id}\`: no existe en hunts.json\n`, filas: 0, avisos: 0 };
    if (h.partes) {
        const partes = h.partes.map(p => reporteHunt(ctx, p));
        return { md: partes.map(p => p.md).join('\n'), filas: partes.reduce((s, p) => s + p.filas, 0), avisos: partes.reduce((s, p) => s + p.avisos, 0) };
    }
    const { B } = ctx;
    const an = B.analizar(h, ctx.CRI);
    const rev = (ctx.revisadas.hunts || {})[id];
    const out = [];
    let filas = 0, avisos = 0;
    out.push(`## ${h.n} (\`${id}\`)`);
    out.push(`Nivel: ${h.lvl ? Object.entries(h.lvl).map(([k, v]) => k + ' ' + v).join(', ') : 'sin dato'}${h.aprox ? ' (aprox.)' : ''} · revisadas: ${rev && rev.revisadas ? rev.revisadas.join(', ') : 'ninguna'}`);
    out.push(`Débiles a: ${an.ranking.map(el => `${EL_NOMBRE[el]} ${Math.round(an.debil[el].prom)}%`).join(', ') || 'sin dato'} · Pegan: ${an.recibido.map(r => `${EL_NOMBRE[r.el]} ${Math.round(r.pct * 100)}%`).join(', ') || 'sin dato'}`);
    out.push(`Criaturas: ${an.cs.map(c => c.n + (c.ocur && c.ocur !== 'Common' ? ` (${c.ocur})` : '') + (c.atacaSupuesto ? '*' : '')).join(', ')}${an.cs.some(c => c.atacaSupuesto) ? ' (* sin ataques en la wiki: se asume Physical)' : ''}`);
    out.push('');
    for (const caso of CASOS) for (const modo of MODOS) {
        const grupos = [];
        for (const tramo of tramosDe(h, caso.voc, B)) {
            const c = celdas(construir(ctx, { hunt: h, voc: caso.voc, tramo, tipo: caso.tipo, modo }));
            const clave = JSON.stringify(c);
            const ult = grupos[grupos.length - 1];
            if (ult && ult.clave === clave) ult.hasta = tramo;
            else grupos.push({ clave, c, desde: tramo, hasta: tramo });
        }
        out.push(`### ${VOC_NOMBRE[caso.voc]}${caso.tipo ? ' ' + caso.tipo : ''} · ${modo}`);
        out.push('| Tramos | Arma | Piezas (helmet / armor / legs / boots / mano / amulet / ring) | Imbuements | Avisos |');
        out.push('|---|---|---|---|---|');
        for (const g of grupos) {
            const t = g.desde === g.hasta ? B.etiquetaTramo(g.desde) : `${g.desde}–${B.etiquetaTramo(g.hasta).replace(/^\d+–/, '').replace(/^2000\+$/, '2000+')}`;
            out.push(`| ${t} | ${g.c.arma} | ${g.c.piezas} | ${g.c.imb} | ${g.c.avisos ? '⚠ ' + g.c.avisos : ''} |`);
            filas++;
            if (g.c.avisos) avisos++;
        }
        out.push('');
    }
    return { md: out.join('\n'), filas, avisos };
}

/** Argumentos de la línea de comandos: ids de hunts y, opcional, --salida archivo.md */
export function leerArgs(args) {
    const iSal = args.indexOf('--salida');
    const salida = iSal >= 0 ? (args[iSal + 1] || null) : null;
    const ids = args.filter((a, i) => i !== iSal && (iSal < 0 || i !== iSal + 1));
    return { ids, salida };
}

function main() {
    const { ids, salida } = leerArgs(process.argv.slice(2));
    if (!ids.length) { console.error('Uso: node scripts/builds/revisar.mjs <id-hunt> [...] [--salida archivo.md]'); process.exit(1); }
    const ctx = contexto();
    const partes = ids.map(id => reporteHunt(ctx, id));
    const md = `# Revisión de builds (${new Date().toISOString().slice(0, 10)})\n\n` + partes.map(p => p.md).join('\n');
    const filas = partes.reduce((s, p) => s + p.filas, 0), avisos = partes.reduce((s, p) => s + p.avisos, 0);
    if (salida) {
        fs.mkdirSync(path.dirname(path.resolve(salida)), { recursive: true });
        fs.writeFileSync(salida, md);
        console.log(`${ids.length} hunts · ${filas} filas · ${avisos} con avisos → ${salida}`);
    } else process.stdout.write(md);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
