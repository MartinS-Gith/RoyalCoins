// Genera data/herramientas/hunts.json desde los Hunting Places de TibiaWiki (CC BY-SA).
// Requiere data/herramientas/criaturas.json (correr antes: node scripts/datos/criaturas.mjs).
// Uso: node scripts/datos/hunts.mjs
//
// Campos del {{Infobox Hunt}} que se usan:
//   name, city, location, status, lvlknights, lvlpaladins, lvlmages, lvlmonk,
//   skknights, defknights, skpaladins, defpaladins, skmages, defmages, skmonk, mlmonk,
//   expstar / exp (Very Bad…Very Good), lootstar / loot.
// Criaturas: todas las {{CreatureList|...}} de la página, cada una con su sección (== encabezado ==).
// Coordenadas: {{Mapper Coords}} de "location" (o la primera de la página).
//
// Ajustes propios (ver spec docs/superpowers/specs/2026-12-08-guia-de-build-por-hunt-design.md):
//   SEPARAR      hunts cuyas secciones piden otra build: cada parte sale como hunt propia ("<madre>-<parte>")
//                y la madre queda con "partes" (y su lista completa, para las otras herramientas). Una parte es el
//                encabezado de la sección ("Fire Section" → "Fire") o { n, id?, secciones: [encabezados], lvl? }.
//                Lista confirmada por Martin el 2026-12-09 (Asura Palace se dejó entera a propósito).
//   EXCLUIR_SECCION  secciones de bosses/raras/eventos: sus criaturas van a "ocasionales" (fuera del análisis de la build).
//   SOLO_SECCIONES   hunts donde solo cuentan esas secciones para la build; el resto va a "ocasionales".
//   EXTRA        páginas sin {{Infobox Hunt}} que igual son hunts (Ingol), con su nivel puesto a mano.
//   ZONAS        zona a la que pertenece cada área (Soul War, Rotten Blood, Gnomprona, Marapur) para buscar por zona.
//   NIVEL_MANUAL nivel para hunts que no lo traen en la wiki (queda marcado "aprox").

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
    miembrosCategoria, contenidos, resolverTitulos, plantillas, prelimpiar, textoPlano, recortar,
    entero, buscarCoords, hoy, escribirJSON, stats
} from './lib-tibiawiki-criaturas.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SALIDA = path.join(RAIZ, 'data', 'herramientas');
const log = (...a) => console.log(...a);

const ESTRELLAS = { 'very bad': 1, bad: 2, average: 3, good: 4, 'very good': 5 };
const STATUS_FUERA = new Set(['deprecated', 'unavailable', 'unobtainable', 'ts-only']);

const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const clave = (s) => String(s || '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

const regularDevoted = [
    { n: 'Regular', secciones: ['Regular Creatures'] },
    { n: 'Devoted', secciones: ['Devoted Creatures'], lvl: 1000 }
];
export const SEPARAR = {
    'Secret Library': ['Fire Section', 'Energy Section', 'Ice Section', 'Earth Section'],
    'Razachai': [
        { n: 'Main area', secciones: ['Creatures in the main area'] },
        { n: 'Sewers', secciones: ['Creatures in the sewers'] },
        { n: 'Palace', secciones: ['Creatures in the palace'] }
    ],
    'Oramond Dungeon': [
        { id: 'set-up-a', n: 'Set-up A: Golems', secciones: ['Set-up A'] },
        { id: 'set-up-b', n: 'Set-up B: Minotaurs', secciones: ['Set-up B'] },
        { id: 'set-up-c', n: 'Set-up C: Demons', secciones: ['Set-up C'] }
    ],
    'Radiant Skyhold': regularDevoted,
    'Radiant Ascendancy': regularDevoted
};
/** Demon Forge: los 7 sellos son de la Inquisition Quest, no de la zona de caza. */
export const SOLO_SECCIONES = { 'Demon Forge': ['Hunting areas'] };
export const EXCLUIR_SECCION = /boss|summon|\brare\b|\braids?\b|special|and sometimes|\bevents?\b/i; // "Bog Raider Area" no es raid
export const EXTRA = [{ titulo: 'Ingol', lvl: 300 }];
export const ZONAS = {
    'Soul War': ['Ebb and Flow', 'Furious Crater', 'Rotten Wasteland', 'Claustrophobic Inferno', 'Mirrored Nightmare'],
    'Rotten Blood': ['Jaded Roots', 'Darklight Core', 'Gloom Pillars', 'Putrefactory'],
    'Gnomprona': ['Monster Graveyard', 'Crystal Enigma', 'Sparkling Pools'],
    'Marapur': ['Temple of the Moon Goddess', 'Great Pearl Fan Reef']
};
/** Niveles estimados por la exp de las criaturas, aceptados por Martin el 2026-12-09. */
export const NIVEL_MANUAL = {
    'Jaded Roots': 650, 'Darklight Core': 650, 'Gloom Pillars': 650, 'Putrefactory': 650,
    'Azzilon Castle': 350, 'Asura Citadel': 350, 'Crimson Court': 20,
    'Radiant Skyhold': 800, 'Radiant Ascendancy': 800,
    'Warzone 1': 200, 'Warzone 2': 250, 'Warzone 3': 300, 'Warzone 5': 200, 'Warzone 6': 100
};
const VOCS = ['knight', 'paladin', 'mage', 'monk'];
const nivelTodos = (n) => Object.fromEntries(VOCS.map(v => [v, n]));

/** Encabezados == x == del wikitexto, con su posición. */
export function encabezados(txt) {
    return [...txt.matchAll(/^(={2,6})\s*([^=\n]+?)\s*\1\s*$/gm)].map(m => ({ i: m.index, n: textoPlano(m[2]).trim() }));
}

/** Cada {{CreatureList}} con la sección en que está ('' si va antes de cualquier encabezado). */
export function listasDe(txt) {
    const hs = encabezados(txt);
    return plantillas(txt, 'CreatureList').map(cl => {
        let seccion = '';
        for (const h of hs) { if (h.i < cl.inicio) seccion = h.n; else break; }
        return {
            boss: /boss/i.test(cl.params.caption || ''),
            seccion,
            nombres: cl.pos.map(x => textoPlano(x)).filter(Boolean)
        };
    });
}

/** "Fire Section" → "Fire" */
export const seccionCorta = (n) => String(n).replace(/\bsection\b/i, '').replace(/\s+/g, ' ').trim();

/** Normaliza una parte de SEPARAR: "Fire Section" → { n: 'Fire', secciones: ['Fire Section'] } */
export const parteDe = (x) => typeof x === 'string' ? { n: seccionCorta(x), secciones: [x] } : x;

function estrellas(p, num, palabra) {
    const n = entero(p[num] || p[num + 's']);
    if (n >= 1 && n <= 5) return n;
    const w = clave(textoPlano(p[palabra] || ''));
    return ESTRELLAS[w] || null;
}

/** Texto corto de skill: "65", "120?", "80+"; null si no es un número. */
function skill(v) {
    const s = String(v || '').trim();
    const m = s.match(/^(\d+)\s*([+?]?)/);
    return m ? m[1] + m[2] : null;
}

async function main() {
    const t0 = Date.now();
    const cj = JSON.parse(fs.readFileSync(path.join(SALIDA, 'criaturas.json'), 'utf8'));
    const porClave = new Map();
    for (const c of cj.criaturas) porClave.set(clave(c.wiki), c);
    for (const c of cj.criaturas) if (!porClave.has(clave(c.n))) porClave.set(clave(c.n), c);
    log(`criaturas.json: ${cj.criaturas.length} criaturas`);

    const titulos = await miembrosCategoria('Hunting Places');
    const deprecated = new Set(await miembrosCategoria('Deprecated'));
    const todasCriaturas = new Set((await miembrosCategoria('Creatures')).map(clave));
    const wikitexto = await contenidos(titulos);
    log(`${titulos.length} páginas en Category:Hunting Places`);

    const descartes = { sinInfobox: [], deprecated: [], sinCriaturas: [] };
    const crudas = [];
    const pendientes = new Set();
    for (const titulo of titulos) {
        const w = wikitexto.get(titulo);
        const txt = prelimpiar(w || '');
        const ib = plantillas(txt, 'Infobox Hunt')[0];
        if (!ib) { descartes.sinInfobox.push(titulo); continue; }
        const p = ib.params;
        const status = clave(p.status).replace(/\.$/, '');
        if (deprecated.has(titulo) || STATUS_FUERA.has(status)) { descartes.deprecated.push(titulo); continue; }

        // Criaturas de las {{CreatureList}}. En listas "boss room" solo se toman los bosses (lo demás suelen ser summons).
        const listas = listasDe(txt);
        let porEnlaces = false;
        if (!listas.length) {
            // Sin CreatureList: enlaces [[...]] del texto (fuera del infobox) que sean criaturas
            const cuerpo = txt.slice(0, ib.inicio) + txt.slice(ib.fin);
            const nombres = [...cuerpo.matchAll(/\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g)].map(m => m[1].trim());
            listas.push({ boss: false, seccion: '', nombres, soloConocidas: true });
            porEnlaces = true;
        }
        for (const l of listas) for (const n of l.nombres) if (!l.soloConocidas && !porClave.has(clave(n))) pendientes.add(n);
        crudas.push({ titulo, txt, p, listas, porEnlaces, evento: status === 'event' || plantillas(txt, 'event').length > 0 });
    }

    // Páginas que no tienen {{Infobox Hunt}} pero son hunts (Ingol): se toman sus {{CreatureList}}
    const textosExtra = await contenidos(EXTRA.map(e => e.titulo));
    for (const e of EXTRA) {
        const txt = prelimpiar(textosExtra.get(e.titulo) || '');
        const listas = listasDe(txt);
        if (!listas.length) { log('  EXTRA sin CreatureList:', e.titulo); continue; }
        for (const l of listas) for (const n of l.nombres) if (!porClave.has(clave(n))) pendientes.add(n);
        crudas.push({ titulo: e.titulo, txt, p: { name: e.titulo }, listas, porEnlaces: false, evento: false, extra: e });
    }

    // Nombres de CreatureList que no calzan directo: se resuelven redirecciones en la wiki
    const redir = await resolverTitulos([...pendientes]);

    const ids = new Set();
    const hunts = [];
    const fuera = { criaturaDescartada: new Map(), noEsCriatura: new Map(), summonsDeBoss: 0 };
    const sumar = (m, k) => m.set(k, (m.get(k) || 0) + 1);
    let conMapa = 0, porEnlacesN = 0, conOcasionales = 0;
    const zonaDe = new Map(Object.entries(ZONAS).flatMap(([z, ts]) => ts.map(t => [t, z])));
    for (const h of crudas) {
        const { titulo, txt, p } = h;
        const crit = new Set(), bosses = new Set();
        const resueltas = h.listas.map(l => ({ l, crit: [], bosses: [] }));
        for (const r of resueltas) {
            const l = r.l;
            for (const nombre of l.nombres) {
                let c = porClave.get(clave(nombre));
                if (!c && redir.has(nombre)) c = porClave.get(clave(redir.get(nombre).titulo));
                if (!c) {
                    if (l.soloConocidas) continue;
                    const r = redir.has(nombre) ? redir.get(nombre).titulo : nombre;
                    sumar(todasCriaturas.has(clave(r)) || todasCriaturas.has(clave(nombre)) ? fuera.criaturaDescartada : fuera.noEsCriatura, nombre);
                    continue;
                }
                if (c.boss) { if (!l.soloConocidas) { bosses.add(c.n); r.bosses.push(c.n); } continue; }
                if (l.boss) { fuera.summonsDeBoss++; continue; }
                crit.add(c.n);
                r.crit.push(c.n);
            }
        }
        if (!crit.size && !bosses.size) { descartes.sinCriaturas.push(titulo); continue; }
        if (h.porEnlaces) porEnlacesN++;

        let id = slug(titulo);
        while (ids.has(id)) id += '-2';
        ids.add(id);

        const nombre = textoPlano(String(p.name || titulo).replace(/<br\s*\/?>/gi, ' - ')).replace(/\s+-\s+/g, ' - ') || titulo;
        const out = { id, n: nombre, wiki: titulo };
        const ciudad = textoPlano(p.city || '');
        if (ciudad) out.ciudad = ciudad;

        const lvl = {}, sk = {};
        let aprox = false;
        for (const [voc, campo] of [['knight', 'lvlknights'], ['paladin', 'lvlpaladins'], ['mage', 'lvlmages'], ['monk', 'lvlmonk']]) {
            const v = entero(p[campo]);
            if (v !== null && v > 0) { lvl[voc] = v; if (/\?/.test(p[campo])) aprox = true; }
        }
        const manual = h.extra ? h.extra.lvl : NIVEL_MANUAL[titulo];
        if (manual) { Object.assign(lvl, nivelTodos(manual)); aprox = true; }
        if (Object.keys(lvl).length) out.lvl = lvl;
        if (aprox) out.aprox = 1;
        if (zonaDe.has(titulo)) out.zona = zonaDe.get(titulo);
        const par = (a, b) => (a && b ? `${a}/${b}` : a);
        const kn = par(skill(p.skknights), skill(p.defknights));
        const pa = par(skill(p.skpaladins), skill(p.defpaladins));
        const ma = skill(p.skmages) ? 'ML ' + par(skill(p.skmages), skill(p.defmages)) : null;
        const mo = skill(p.skmonk) ? skill(p.skmonk) + (skill(p.mlmonk) ? ' · ML ' + skill(p.mlmonk) : '') : null;
        if (kn) sk.knight = kn;
        if (pa) sk.paladin = pa;
        if (ma) sk.mage = ma;
        if (mo) sk.monk = mo;
        if (Object.keys(sk).length) out.sk = sk;

        const ex = estrellas(p, 'expstar', 'exp');
        const lo = estrellas(p, 'lootstar', 'loot');
        if (ex) out.exp = ex;
        if (lo) out.loot = lo;
        out.criaturas = [...crit];
        if (bosses.size) out.bosses = [...bosses];
        // Criaturas que solo salen en secciones de bosses/raras/eventos: quedan en la lista, pero fuera del análisis
        const solo = SOLO_SECCIONES[titulo];
        const cuenta = (r) => solo ? solo.some(x => clave(x) === clave(r.l.seccion)) : !EXCLUIR_SECCION.test(r.l.seccion);
        const normales = new Set(resueltas.filter(cuenta).flatMap(r => r.crit));
        const ocasionales = out.criaturas.filter(n => !normales.has(n));
        if (ocasionales.length && ocasionales.length < out.criaturas.length) { out.ocasionales = ocasionales; conOcasionales++; }
        const mapa = buscarCoords(p.location || '') || buscarCoords(txt);
        if (mapa) { out.mapa = mapa; conMapa++; }
        const loc = recortar(textoPlano(p.location || ''), 160);
        if (loc) out.loc = loc;
        if (h.evento) out.evento = 1;
        hunts.push(out);

        // Secciones que se separan en hunts propias
        for (const def of (SEPARAR[titulo] || []).map(parteDe)) {
            if (def.secciones.some(x => EXCLUIR_SECCION.test(x))) continue;
            const deSec = resueltas.filter(r => def.secciones.some(x => clave(x) === clave(r.l.seccion)));
            const critSec = [...new Set(deSec.flatMap(r => r.crit))];
            if (!critSec.length) { log('  SEPARAR sin criaturas:', titulo, '→', def.n); continue; }
            let idp = id + '-' + (def.id || slug(def.n));
            while (ids.has(idp)) idp += '-2';
            ids.add(idp);
            const parte = { id: idp, n: `${nombre} (${def.n})`, madre: id };
            for (const [k, v] of Object.entries(out)) if (!['id', 'n', 'criaturas', 'bosses', 'ocasionales', 'partes'].includes(k)) parte[k] = v;
            if (def.lvl) { parte.lvl = nivelTodos(def.lvl); parte.aprox = 1; }
            parte.criaturas = critSec;
            const bossSec = [...new Set(deSec.flatMap(r => r.bosses))];
            if (bossSec.length) parte.bosses = bossSec;
            (out.partes = out.partes || []).push(idp);
            hunts.push(parte);
        }
        if (SEPARAR[titulo] && !out.partes) log('  SEPARAR no encontró secciones en', titulo);
    }

    // Misma ciudad escrita distinto ("Ab'dendriel" / "Ab'Dendriel"): se usa la forma más común
    const formas = new Map();
    for (const h of hunts) if (h.ciudad) {
        const k = clave(h.ciudad);
        if (!formas.has(k)) formas.set(k, new Map());
        formas.get(k).set(h.ciudad, (formas.get(k).get(h.ciudad) || 0) + 1);
    }
    for (const h of hunts) if (h.ciudad) h.ciudad = [...formas.get(clave(h.ciudad)).entries()].sort((a, b) => b[1] - a[1])[0][0];

    hunts.sort((a, b) => a.n.localeCompare(b.n, 'en'));
    const kb = escribirJSON(path.join(SALIDA, 'hunts.json'), { actualizado: hoy(), fuente: 'TibiaWiki (CC BY-SA)', hunts });

    const top = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]);
    log('\n=== Resumen ===');
    log(`hunts: ${hunts.length} (partes: ${hunts.filter(h => h.madre).length}, con zona: ${hunts.filter(h => h.zona && !h.madre).length}, con ocasionales: ${conOcasionales}, con mapa: ${conMapa}, con nivel: ${hunts.filter(h => h.lvl).length}, con ratings exp: ${hunts.filter(h => h.exp).length}, de evento: ${hunts.filter(h => h.evento).length}, criaturas por enlaces: ${porEnlacesN})`);
    log(`descartadas: sin infobox ${descartes.sinInfobox.length}, deprecated ${descartes.deprecated.length}, sin criaturas válidas ${descartes.sinCriaturas.length}`);
    log('  sin infobox:', descartes.sinInfobox.join(' | '));
    log('  sin criaturas:', descartes.sinCriaturas.join(' | '));
    const sumaMap = (m) => [...m.values()].reduce((a, b) => a + b, 0);
    log(`criaturas fuera: ${sumaMap(fuera.criaturaDescartada)} menciones de criaturas descartadas (deprecated/no disponibles), `
        + `${sumaMap(fuera.noEsCriatura)} menciones que no son criaturas de la wiki, ${fuera.summonsDeBoss} summons en listas de boss`);
    log('  descartadas:', top(fuera.criaturaDescartada).map(([k, v]) => `${k} (${v})`).join(', '));
    log('  no son criaturas:', top(fuera.noEsCriatura).map(([k, v]) => `${k} (${v})`).join(', '));
    log(`tamaño: hunts.json ${(kb / 1024).toFixed(0)} KB · peticiones: ${stats.red} red, ${stats.cache} cache · ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch(e => { console.error(e); process.exit(1); });
}
