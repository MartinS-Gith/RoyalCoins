// Genera data/herramientas/criaturas.json, loot.json y bounty.json desde TibiaWiki (CC BY-SA).
// Uso: node scripts/datos/criaturas.mjs   (RT_CACHE_HORAS=0 para ignorar la cache local)
//
// Campos del {{Infobox Creature}} que se usan:
//   name, hp, exp, bestiaryclass, bestiarylevel, occurrence, isboss, isarenaboss, status, implemented,
//   physicalDmgMod, earthDmgMod, fireDmgMod, deathDmgMod, energyDmgMod, holyDmgMod, iceDmgMod,
//   hpDrainDmgMod, drownDmgMod, maxdmg ({{Max Damage|fire=..}}), abilities ({{Melee}}, {{Ability|..|elemento}}),
//   location, loot ({{Loot Table|{{Loot Item|cantidad|Item|rareza}}}}).
// Imagen: el infobox muestra [[File:{{{name}}}.gif]]; se verifica que el archivo exista.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    miembrosCategoria, contenidos, resolverTitulos, plantillas, prelimpiar, textoPlano, recortar,
    entero, hoy, escribirJSON, stats
} from './lib-tibiawiki-criaturas.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SALIDA = path.join(RAIZ, 'data', 'herramientas');
const FUENTE = 'TibiaWiki (CC BY-SA)';

// Elementos en el orden de RT.ELEMENTOS. manadrain no tiene modificador en el infobox.
const MODS = {
    physical: 'physicalDmgMod', fire: 'fireDmgMod', ice: 'iceDmgMod', energy: 'energyDmgMod',
    earth: 'earthDmgMod', death: 'deathDmgMod', holy: 'holyDmgMod', drown: 'drownDmgMod', lifedrain: 'hpDrainDmgMod'
};
const ORDEN_EL = ['physical', 'fire', 'ice', 'energy', 'earth', 'death', 'holy', 'drown', 'lifedrain', 'manadrain'];
const ALIAS_EL = {
    physical: 'physical', fire: 'fire', ice: 'ice', energy: 'energy', earth: 'earth', death: 'death', holy: 'holy',
    drown: 'drown', drowning: 'drown', 'life drain': 'lifedrain', lifedrain: 'lifedrain', 'mana drain': 'manadrain', manadrain: 'manadrain'
};
const STATUS_FUERA = new Set(['deprecated', 'unavailable', 'unobtainable', 'ts-only']);
const RAREZAS = ['always', 'common', 'uncommon', 'semi-rare', 'rare', 'very rare'];

// Regla del Task Board (https://tibia.fandom.com/wiki/Task_Board, sección "Hunting Tasks Creatures"):
// la wiki arma cada lista cruzando la dificultad del Bestiary con la ocurrencia.
const BOUNTY = [
    { id: 'Beginner', dif: ['Easy'], ocur: ['Common', 'Uncommon'], kills: '50–100', bp: 3, rr: 1, wpts: 25, wexp: 200000 },
    { id: 'Adept', dif: ['Easy', 'Medium'], ocur: ['Common', 'Uncommon', 'Rare'], kills: '100–200', bp: 7, rr: 1, wpts: 50, wexp: 800000 },
    { id: 'Expert', dif: ['Medium', 'Hard'], ocur: ['Common', 'Uncommon', 'Rare'], kills: '200–400', bp: 16, rr: 1, wpts: 100, wexp: 3000000 },
    { id: 'Master', dif: ['Hard', 'Challenging'], ocur: ['Common', 'Uncommon', 'Rare'], kills: '300–600', bp: 27, rr: 1, wpts: 110, wexp: null }
];

const log = (...a) => console.log(...a);
const limpiarNombre = (s) => textoPlano(s).replace(/\s+/g, ' ').trim();

/** "110%" → 110 ; los dudosos ("100%?", "100%<?", "100%+?") se aceptan como aproximados; null si falta o es solo "?". */
function modificador(v) {
    if (v === undefined) return null;
    const s = String(v).trim();
    const m = s.match(/^(-?\d+(?:\.\d+)?)\s*%?\s*[<>+]?\s*\??$/);
    return m ? Math.round(parseFloat(m[1])) : null;
}

function elementosQueAtaca(p) {
    const set = new Set();
    for (const md of plantillas(p.maxdmg || '', 'Max Damage')) {
        for (const [k, v] of Object.entries(md.params)) {
            const el = ALIAS_EL[k.toLowerCase()];
            if (el && v && !/^0+$/.test(v.trim())) set.add(el);
        }
    }
    const ab = p.abilities || '';
    for (const m of plantillas(ab, 'Melee')) {
        const el = m.params.element ? ALIAS_EL[m.params.element.trim().toLowerCase()] : 'physical';
        if (el) set.add(el);
    }
    for (const a of plantillas(ab, 'Ability')) {
        const raw = (a.params.element !== undefined ? a.params.element : (a.pos[2] || '')).trim().toLowerCase();
        const el = ALIAS_EL[raw];
        if (el) set.add(el);
    }
    return ORDEN_EL.filter(e => set.has(e));
}

/** {{Loot Item}}: 1 param = item; 2 = item+rareza o cantidad+item; 3 = cantidad+item+rareza. */
function lootDe(p) {
    const out = [];
    for (const li of plantillas(p.loot || '', 'Loot Item')) {
        const a = li.pos.filter(x => x !== '');
        let item = null, rar = '';
        const esRar = (x) => RAREZAS.concat('extremely rare').includes(String(x || '').toLowerCase().replace(/\?+$/, '').trim());
        if (a.length === 1) item = a[0];
        else if (a.length === 2) { if (esRar(a[1])) { item = a[0]; rar = a[1]; } else item = a[1]; }
        else if (a.length >= 3) { item = a[1]; rar = a[2]; }
        if (!item) continue;
        item = textoPlano(item).trim();
        if (!item) continue;
        rar = String(rar || '').toLowerCase().replace(/\?+$/, '').trim();
        if (rar === 'extremely rare') rar = 'very rare';
        if (!RAREZAS.includes(rar)) rar = '';
        out.push([item, rar]);
    }
    return out;
}

function dificultadesBounty(c) {
    if (c.boss || !c.dif || !c.ocur) return [];
    return BOUNTY.filter(b => b.dif.includes(c.dif) && b.ocur.includes(c.ocur)).map(b => b.id);
}

async function main() {
    const t0 = Date.now();
    log('Bajando lista de criaturas…');
    const titulos = await miembrosCategoria('Creatures');
    const deprecated = new Set(await miembrosCategoria('Deprecated'));
    log(`  ${titulos.length} páginas en Category:Creatures, ${deprecated.size} en Category:Deprecated`);

    const wikitexto = await contenidos(titulos, (a, b) => { if (a % 500 === 0 || a === b) log(`  contenido ${a}/${b}`); });

    const descartes = { sinInfobox: 0, status: 0, noImplementada: 0, deprecatedCat: 0 };
    const crudas = [];
    for (const titulo of titulos) {
        const w = wikitexto.get(titulo);
        if (!w) { descartes.sinInfobox++; continue; }
        const ib = plantillas(prelimpiar(w), 'Infobox Creature')[0];
        if (!ib) { descartes.sinInfobox++; continue; }
        const p = ib.params;
        const status = String(p.status || '').toLowerCase().replace(/\.$/, '').trim();
        if (STATUS_FUERA.has(status)) { descartes.status++; continue; }
        if (String(p.implemented || '').trim() === '--') { descartes.noImplementada++; continue; }
        if (deprecated.has(titulo)) { descartes.deprecatedCat++; continue; }
        crudas.push({ titulo, p });
    }
    log(`  válidas: ${crudas.length}`, descartes);

    // Imágenes: [[File:{{{name}}}.gif]]
    log('Verificando imágenes…');
    const archivos = crudas.map(c => limpiarNombre(c.p.name || c.titulo) + '.gif');
    const imgs = await resolverTitulos(archivos, 'File:');

    const criaturas = [];
    const lootPorCriatura = new Map();
    const usados = new Set();
    let sinImg = 0, modsDudosos = 0;
    for (const { titulo, p } of crudas) {
        let n = limpiarNombre(p.name || titulo) || titulo;
        if (usados.has(n.toLowerCase())) n = titulo; // nombres repetidos: se usa el título de la página
        usados.add(n.toLowerCase());
        const c = { n, wiki: titulo };
        const im = imgs.get(limpiarNombre(p.name || titulo) + '.gif');
        if (im && im.existe) c.img = im.titulo.replace(/ /g, '_'); else sinImg++;
        c.hp = entero(p.hp);
        c.exp = entero(p.exp);
        if (p.bestiaryclass) c.clase = limpiarNombre(p.bestiaryclass);
        if (p.bestiarylevel) c.dif = limpiarNombre(p.bestiarylevel);
        if (p.occurrence) c.ocur = limpiarNombre(p.occurrence);
        const yes = (v) => /^yes\.?$/i.test(String(v || '').trim());
        c.boss = yes(p.isboss) || yes(p.isarenaboss) ? 1 : 0;
        const mod = {};
        for (const [el, campo] of Object.entries(MODS)) {
            const v = modificador(p[campo]);
            if (v === null) { if (p[campo] !== undefined && String(p[campo]).trim() !== '') modsDudosos++; continue; }
            mod[el] = v;
        }
        c.mod = mod;
        const ataca = elementosQueAtaca(p);
        if (ataca.length) c.ataca = ataca;
        else if (!c.boss) { c.ataca = ['physical']; c.atacaSupuesto = 1; } // sin datos: todo monstruo pega cuerpo a cuerpo
        const bt = dificultadesBounty(c);
        if (bt.length) c.bt = bt;
        const loc = recortar(textoPlano(p.location || ''), 160);
        if (loc && !/^unknown\.?$/i.test(loc)) c.loc = loc;
        criaturas.push(c);
        const loot = lootDe(p);
        if (loot.length) lootPorCriatura.set(n, loot);
    }

    // Nombres de items = título de la página del item (resuelve mayúsculas y redirecciones)
    log('Normalizando nombres de items…');
    const items = new Set();
    for (const l of lootPorCriatura.values()) for (const [it] of l) items.add(it);
    const itemsRes = await resolverTitulos([...items]);
    let itemsSinPagina = 0;
    const loot = {};
    let filasLoot = 0;
    const conteoRar = {};
    for (const [n, l] of lootPorCriatura) {
        const vistos = new Set();
        const filas = [];
        for (const [it, rar] of l) {
            const r = itemsRes.get(it);
            let nombre = it.charAt(0).toUpperCase() + it.slice(1);
            if (r && r.existe) nombre = r.titulo; else itemsSinPagina++;
            const k = nombre + '|' + rar;
            if (vistos.has(k)) continue;
            vistos.add(k);
            filas.push(rar ? [nombre, rar] : [nombre]);
            conteoRar[rar || '(sin rareza)'] = (conteoRar[rar || '(sin rareza)'] || 0) + 1;
        }
        loot[n] = filas;
        filasLoot += filas.length;
    }

    criaturas.sort((a, b) => a.n.localeCompare(b.n, 'en'));
    const fecha = hoy();
    const kbC = escribirJSON(path.join(SALIDA, 'criaturas.json'), { actualizado: fecha, fuente: FUENTE, criaturas });
    const lootOrdenado = Object.fromEntries(Object.keys(loot).sort((a, b) => a.localeCompare(b, 'en')).map(k => [k, loot[k]]));
    const kbL = escribirJSON(path.join(SALIDA, 'loot.json'), { actualizado: fecha, fuente: FUENTE, loot: lootOrdenado });

    const cuentaBt = Object.fromEntries(BOUNTY.map(b => [b.id, criaturas.filter(c => c.bt && c.bt.includes(b.id)).length]));
    const bounty = {
        actualizado: fecha,
        fuente: 'https://tibia.fandom.com/wiki/Task_Board',
        dificultades: BOUNTY.map(b => ({
            id: b.id,
            regla: `Bestiary ${b.dif.join(' o ')} con ocurrencia ${b.ocur.join(', ').replace(/, ([^,]*)$/, ' o $1')}`,
            bestiary: b.dif,
            ocurrencia: b.ocur,
            tamano_bounty: b.kills,
            bounty_points: b.bp,
            reroll_tokens: b.rr,
            weekly_hunting_task_points: b.wpts,
            ...(b.wexp ? { weekly_exp_max: b.wexp } : {}),
            criaturas: cuentaBt[b.id]
        })),
        notas: 'Regla tomada de las listas "Hunting Tasks Creatures" del Task Board de TibiaWiki (cruce de dificultad y ocurrencia del Bestiary). '
            + 'Por eso una misma criatura puede salir en dos dificultades (ej. Bestiary Medium → Adept y Expert); "bt" en criaturas.json es un arreglo. '
            + 'Las criaturas Harmless, Trivial, Very Rare y los bosses no aparecen en ninguna lista. '
            + 'La exp de una Weekly Task de kill tiene tope en Beginner, Adept y Expert (weekly_exp_max); en Master no tiene tope. '
            + 'Silver Task: x2 de exp y Bounty Points; Gold Task: x4. Los kills de summons no cuentan; en party con exp compartida todos reciben el kill. '
            + 'Weekly Tasks: 6 de kill y 6 de Delivery por semana (9 y 9 con la expansión de la Store); reinician los lunes. '
            + 'Puntos semanales por Delivery Task: 75; multiplicador de Hunting Task Points x2 con 4 tasks, x3 con 8, x5 con 12 y x8 con 16. '
            + 'La wiki no indica cuántos kills pide una Weekly Task de kill. Verificar en RubinOT: su wiki menciona Bounty Tasks Adept, Expert y Master, pero no publica reglas propias.'
    };
    const kbB = escribirJSON(path.join(SALIDA, 'bounty.json'), bounty);

    log('\n=== Resumen ===');
    log(`criaturas: ${criaturas.length} (bosses: ${criaturas.filter(c => c.boss).length}, con Bestiary: ${criaturas.filter(c => c.clase).length})`);
    log(`descartadas:`, descartes);
    log(`sin imagen verificada: ${sinImg} · modificadores dudosos omitidos: ${modsDudosos}`);
    log(`bounty:`, cuentaBt);
    log(`loot: ${Object.keys(loot).length} criaturas, ${filasLoot} filas, ${items.size} items distintos (${itemsSinPagina} filas con item sin página)`, conteoRar);
    log(`tamaños: criaturas.json ${(kbC / 1024).toFixed(0)} KB · loot.json ${(kbL / 1024).toFixed(0)} KB · bounty.json ${(kbB / 1024).toFixed(1)} KB`);
    log(`peticiones: ${stats.red} a la red, ${stats.cache} desde cache · ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

main().catch(e => { console.error(e); process.exit(1); });
