/**
 * Genera data/herramientas/equipo.json desde TibiaWiki (CC BY-SA).
 *
 *   node scripts/datos/equipo.mjs
 *
 * - Lista los miembros de las categorías de equipo (Helmets, Armors, Legs, Boots, Shields,
 *   Spellbooks, Quivers, Amulets and Necklaces, Rings).
 * - Baja el wikitext de cada página (50 por request) y lee la plantilla {{Infobox Object}}.
 * - Deja fuera los items con status deprecated / unavailable / unobtainable / ts-only.
 * - Amulets y rings solo entran si traen datos útiles (armor, resist o attrib).
 *
 * Sin dependencias npm. Peticiones secuenciales con pausa, cache crudo en os.tmpdir().
 * RT_DUMP=archivo.json guarda además los parámetros crudos (para revisar el parser).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const API = 'https://tibia.fandom.com/api.php';
const UA = 'tibia-tools-data-script/1.0';
const PAUSA_MS = 400;
const CACHE_DIR = path.join(os.tmpdir(), 'rt-datos-cache');
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SALIDA = path.join(RAIZ, 'data', 'herramientas', 'equipo.json');

const CATEGORIAS = [
    ['Helmets', 'helmet'],
    ['Armors', 'armor'],
    ['Legs', 'legs'],
    ['Boots', 'boots'],
    ['Shields', 'shield'],
    ['Spellbooks', 'spellbook'],
    ['Quivers', 'quiver'],
    ['Amulets and Necklaces', 'amulet'],
    ['Rings', 'ring']
];

/* ---------------- HTTP con cache y pausas ---------------- */
fs.mkdirSync(CACHE_DIR, { recursive: true });
let ultima = 0;
const dormir = (ms) => new Promise(r => setTimeout(r, ms));

async function getJSON(params) {
    const url = API + '?' + new URLSearchParams({ format: 'json', formatversion: '2', ...params }).toString();
    const key = crypto.createHash('sha1').update(url).digest('hex');
    const file = path.join(CACHE_DIR, key + '.json');
    if (fs.existsSync(file) && !process.env.RT_NO_CACHE) {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    }
    for (let intento = 1; intento <= 5; intento++) {
        const espera = PAUSA_MS - (Date.now() - ultima);
        if (espera > 0) await dormir(espera);
        ultima = Date.now();
        let res;
        try {
            res = await fetch(url, { headers: { 'User-Agent': UA } });
        } catch (e) {
            console.warn('  error de red, reintento', intento, e.message);
            await dormir(2000 * intento);
            continue;
        }
        if (res.status === 429 || res.status >= 500) {
            console.warn('  HTTP', res.status, '- espero y reintento', intento);
            await dormir(3000 * intento);
            continue;
        }
        if (!res.ok) throw new Error('HTTP ' + res.status + ' en ' + url);
        const txt = await res.text();
        const json = JSON.parse(txt);
        fs.writeFileSync(file, txt);
        return json;
    }
    throw new Error('Demasiados reintentos: ' + url);
}

async function miembros(categoria) {
    const out = [];
    let cont = null;
    do {
        const p = { action: 'query', list: 'categorymembers', cmtitle: 'Category:' + categoria, cmlimit: '500', cmnamespace: '0' };
        if (cont) p.cmcontinue = cont;
        const j = await getJSON(p);
        for (const m of j.query.categorymembers) out.push(m.title);
        cont = j.continue ? j.continue.cmcontinue : null;
    } while (cont);
    return out;
}

async function contenidos(titulos) {
    const out = new Map();
    for (let i = 0; i < titulos.length; i += 50) {
        const lote = titulos.slice(i, i + 50);
        const j = await getJSON({ action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', titles: lote.join('|') });
        for (const p of j.query.pages) {
            if (p.missing || !p.revisions) continue;
            out.set(p.title, p.revisions[0].slots.main.content);
        }
    }
    return out;
}

/* ---------------- Parser de plantillas ---------------- */
/** Devuelve el cuerpo de la primera {{Nombre ...}} (sin las llaves externas). */
export function extraerPlantilla(texto, nombre) {
    const re = new RegExp('\\{\\{\\s*' + nombre.replace(/ /g, '[ _]') + '\\s*[|}]', 'i');
    const m = re.exec(texto);
    if (!m) return null;
    let i = m.index + 2, prof = 1;
    while (i < texto.length && prof > 0) {
        if (texto.startsWith('{{', i)) { prof++; i += 2; continue; }
        if (texto.startsWith('}}', i)) { prof--; i += 2; continue; }
        i++;
    }
    return texto.slice(m.index + 2, i - 2);
}

/** Separa "a|b=c|d" en el nivel superior (respeta {{ }} y [[ ]]) y arma {clave: valor}. */
export function parametros(cuerpo) {
    const partes = [];
    let prof = 0, ini = 0;
    for (let i = 0; i < cuerpo.length; i++) {
        const dos = cuerpo.substr(i, 2);
        if (dos === '{{' || dos === '[[') { prof++; i++; continue; }
        if (dos === '}}' || dos === ']]') { prof--; i++; continue; }
        if (cuerpo[i] === '|' && prof === 0) { partes.push(cuerpo.slice(ini, i)); ini = i + 1; }
    }
    partes.push(cuerpo.slice(ini));
    const out = {};
    partes.slice(1).forEach(p => {
        const eq = p.indexOf('=');
        if (eq < 0) return;
        const k = p.slice(0, eq).trim().toLowerCase();
        const v = p.slice(eq + 1).replace(/<!--[\s\S]*?-->/g, '').trim();
        if (k) out[k] = v;
    });
    return out;
}

/* ---------------- Normalización de campos ---------------- */
const ELEMENTOS = {
    physical: 'physical', fire: 'fire', ice: 'ice', energy: 'energy', earth: 'earth', death: 'death', holy: 'holy',
    drown: 'drown', drowning: 'drown', 'life drain': 'lifedrain', lifedrain: 'lifedrain', 'mana drain': 'manadrain', manadrain: 'manadrain'
};

/* primarytype / secondarytype de TibiaWiki → slot */
const TIPO_SLOT = {
    'helmets': 'helmet', 'armors': 'armor', 'legs': 'legs', 'boots': 'boots', 'shields': 'shield',
    'spellbooks': 'spellbook', 'quivers': 'quiver', 'amulets and necklaces': 'amulet', 'rings': 'ring'
};

function num(v) {
    if (v === undefined || v === null) return null;
    const m = String(v).replace(/,/g, '').match(/-?\d+(\.\d+)?/);
    return m ? parseFloat(m[0]) : null;
}

/** "physical +3%, fire +10%, ice -2%" → {physical:3, fire:10, ice:-2} */
export function parseResist(v, avisos) {
    const out = {};
    if (!v || v === '--') return out;
    String(v).split(/,|<br\s*\/?>/i).forEach(trozo => {
        const t = trozo.replace(/\[\[|\]\]/g, '').trim().toLowerCase();
        if (!t) return;
        const m = t.match(/^([a-z ]+?)\s*([+-]?\s*\d+(?:\.\d+)?)\s*%?$/);
        if (!m || !ELEMENTOS[m[1].trim()]) { avisos.push('resist: ' + trozo.trim()); return; }
        out[ELEMENTOS[m[1].trim()]] = parseFloat(m[2].replace(/\s/g, ''));
    });
    return out;
}

/* Atributos ("attrib") → claves cortas. Lo que no se reconoce queda en "otros" como texto. */
const ATRIB = [
    [/^magic level$/, 'ml'],
    [/^sword fighting$/, 'sword'],
    [/^axe fighting$/, 'axe'],
    [/^club fighting$/, 'club'],
    [/^distance fighting$/, 'distance'],
    [/^fist fighting$/, 'fist'],
    [/^shielding$/, 'shielding'],
    [/^speed$/, 'speed'],
    [/^capacity$/, 'cap'],
    [/^(critical hit chance|critical chance)$/, 'critc'],
    [/^(critical extra damage|critical hit damage|critical damage)$/, 'critd'],
    [/^life leech( amount)?$/, 'lleech'],
    [/^mana leech( amount)?$/, 'mleech'],
    [/^(fire|ice|energy|earth|death|holy|healing) magic level$/, (m) => 'ml_' + m[1]]
];

export function parseAtrib(v, avisos) {
    const bon = {};
    const otros = [];
    if (!v || v === '--') return { bon, otros };
    // Separar por comas que no estén dentro de paréntesis
    const trozos = [];
    let prof = 0, ini = 0;
    for (let i = 0; i < v.length; i++) {
        if (v[i] === '(') prof++;
        else if (v[i] === ')') prof--;
        else if (v[i] === ',' && prof === 0) { trozos.push(v.slice(ini, i)); ini = i + 1; }
    }
    trozos.push(v.slice(ini));
    trozos.forEach(tr => {
        const limpio = tr.replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1').replace(/'''?/g, '').trim();
        if (!limpio) return;
        if (/^arm\s*:/i.test(limpio)) return; // basura de la wiki ("Arm:12"); el armor real viene en su campo
        // "13 damage reflection"
        let r = limpio.match(/^\+?(\d+)\s*damage reflection$/i);
        if (r) { bon.reflect = parseFloat(r[1]); return; }
        // "Magic Shield Capacity +150 and 3%"
        r = limpio.match(/^magic shield capacity\s*\+?(\d+)\s*and\s*(\d+(?:\.\d+)?)\s*%$/i);
        if (r) { bon.msc = parseFloat(r[1]); bon.mscp = parseFloat(r[2]); return; }
        const m = limpio.match(/^(.+?)\s*([+-]\s*\d+(?:\.\d+)?)\s*(%?)$/);
        if (m) {
            const nombre = m[1].trim().toLowerCase();
            const val = parseFloat(m[2].replace(/\s/g, ''));
            for (const [re, k] of ATRIB) {
                const mm = nombre.match(re);
                if (mm) { bon[typeof k === 'function' ? k(mm) : k] = val; return; }
            }
        }
        otros.push(limpio);
        avisos.push('attrib: ' + limpio);
    });
    return { bon, otros };
}

/* vocrequired → lista de vocaciones; [] = todas */
const VOC = { knight: 'knight', paladin: 'paladin', sorcerer: 'sorcerer', druid: 'druid', monk: 'monk' };
export function parseVoc(v, avisos) {
    if (!v) return [];
    const t = String(v).toLowerCase().replace(/\[\[|\]\]/g, '');
    if (/^(none|all|--|-|any|no|without)\.?$/.test(t.trim())) return [];
    const out = [];
    for (const k of Object.keys(VOC)) if (new RegExp('\\b' + k + 's?\\b').test(t)) out.push(VOC[k]);
    if (!out.length) avisos.push('voc: ' + v);
    return out;
}

/** {{Dropped By|A|B|C}} → ['A','B','C'] */
function parseDrop(v) {
    if (!v) return [];
    const m = String(v).match(/\{\{\s*Dropped By\s*\|([\s\S]*)\}\}/i);
    if (!m) return [];
    return m[1].split('|').map(s => s.trim()).filter(s => s && !s.includes('='));
}
function parseNpc(v) {
    if (!v || /^-+$/.test(v.trim())) return [];
    return v.replace(/\[\[|\]\]/g, '').replace(/\{\{[^}]*\}\}/g, '').split(',').map(s => s.trim()).filter(Boolean);
}

const STATUS_FUERA = /^(deprecated|unavailable|unobtainable|ts-only)\.?$/i;

/* ---------------- Main ---------------- */
async function main() {
    const avisos = [];
    const crudo = {};
    const vistos = new Set();
    const items = [];
    const conteo = {};
    const descartes = { status: 0, categoriaFuera: 0, sinInfobox: 0, noEquipable: 0, replica: 0, sinDatos: 0, duplicado: 0 };

    // Igual que las listas de la wiki: fuera lo que está en Category:Deprecated o Category:Unavailable
    const fuera = new Set([...(await miembros('Deprecated')), ...(await miembros('Unavailable'))]);
    console.log('Deprecated + Unavailable:', fuera.size, 'páginas');

    for (const [cat, slotCat] of CATEGORIAS) {
        const titulos = await miembros(cat);
        console.log(cat + ':', titulos.length, 'páginas');
        const textos = await contenidos(titulos.filter(t => !fuera.has(t)));
        for (const titulo of titulos) {
            if (fuera.has(titulo)) { descartes.categoriaFuera++; continue; }
            const txt = textos.get(titulo);
            const cuerpo = txt && extraerPlantilla(txt, 'Infobox Object');
            if (!cuerpo) { descartes.sinInfobox++; continue; }
            const p = parametros(cuerpo);
            crudo[titulo] = p;
            if (p.status && STATUS_FUERA.test(p.status.trim())) { descartes.status++; continue; }
            const nombre = (p.name || titulo).trim();
            if (vistos.has(nombre)) { descartes.duplicado++; continue; }
            if (/replicas/i.test(p.secondarytype || '')) { descartes.replica++; continue; }
            // Variantes de estado (ej. "Fish Tail (Equipped)", speed +300 solo bajo el agua): no son equipo normal
            if (/\((un)?equipped\)$/i.test(nombre)) { descartes.noEquipable++; continue; }
            // Debe ser equipo de verdad: clase Body Equipment o con campo slot
            if (!/body equipment/i.test(p.objectclass || '') && !p.slot) { descartes.noEquipable++; continue; }
            // Slot: primero primarytype, luego secondarytype (ej. Party Hat), si no la categoría
            const slot = TIPO_SLOT[(p.primarytype || '').trim().toLowerCase()]
                || TIPO_SLOT[(p.secondarytype || '').trim().toLowerCase()]
                || slotCat;

            const loc = [];
            const res = parseResist(p.resist, loc);
            const { bon, otros } = parseAtrib(p.attrib, loc);
            const voc = parseVoc(p.vocrequired, loc);
            loc.forEach(a => avisos.push(titulo + ' → ' + a));

            const it = { n: nombre, img: nombre.replace(/\s+/g, '_') + '.gif', slot };
            const arm = num(p.armor);
            const def = num(p.defense);
            if (arm !== null) it.arm = arm;
            if (def !== null && (slot === 'shield' || slot === 'spellbook')) it.def = def;
            if (Object.keys(res).length) it.res = res;
            const lvl = num(p.levelrequired);
            if (lvl) it.lvl = lvl;
            if (voc.length) it.voc = voc;
            const ml = num(p.mlrequired);
            if (ml) it.mlreq = ml;
            if (Object.keys(bon).length) it.bon = bon;
            if (otros.length) it.otros = otros;
            const mantra = num(p.mantra);
            if (mantra) it.mantra = mantra;
            const imb = num(p.imbueslots);
            if (imb) it.imb = imb;
            const peso = num(p.weight);
            if (peso !== null) it.peso = peso;
            const clase = num(p.upgradeclass);
            if (clase) it.clase = clase;
            if (p.augments && p.augments !== '--') {
                it.aug = p.augments.replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1').replace(/<br\s*\/?>/gi, '; ')
                    .replace(/\s*->\s*/g, ': ').replace(/\s+/g, ' ').trim();
            }
            if (p.duration && p.duration !== '--') it.dur = p.duration.replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1').trim();
            if (p.charges && p.charges !== '--') { const c = num(p.charges); if (c) it.carg = c; }
            if (p.status && /^event\.?$/i.test(p.status.trim())) it.evento = 1;
            // Pista de cómo se consigue (solo campos estructurados)
            const drops = parseDrop(p.droppedby);
            if (drops.length) { it.dr = drops.slice(0, 3); if (drops.length > 3) it.drn = drops.length; }
            const npcs = parseNpc(p.buyfrom);
            if (npcs.length) it.npc = npcs.slice(0, 2);

            // Sin ningún dato que sirva para comparar (ej. Quiver básico, anillos de regeneración) → fuera
            const util = it.arm || it.def || it.res || it.bon || it.mantra || it.aug || (slot !== 'amulet' && slot !== 'ring' && it.otros);
            if (!util) { descartes.sinDatos++; continue; }

            vistos.add(nombre);
            items.push(it);
            conteo[slot] = (conteo[slot] || 0) + 1;
        }
    }

    items.sort((a, b) => a.slot.localeCompare(b.slot) || a.n.localeCompare(b.n));
    const hoy = new Date().toISOString().slice(0, 10);
    const salida = {
        actualizado: hoy,
        fuente: 'TibiaWiki (https://tibia.fandom.com, CC BY-SA), plantilla Infobox Object de las categorías Helmets, Armors, Legs, Boots, Shields, Spellbooks, Quivers, Amulets and Necklaces y Rings',
        items
    };
    fs.mkdirSync(path.dirname(SALIDA), { recursive: true });
    fs.writeFileSync(SALIDA, JSON.stringify(salida));
    if (process.env.RT_DUMP) fs.writeFileSync(process.env.RT_DUMP, JSON.stringify({ crudo, avisos }, null, 1));

    console.log('Items:', items.length, conteo);
    console.log('Descartados:', descartes);
    console.log('Avisos de parseo:', avisos.length);
    avisos.slice(0, 40).forEach(a => console.log('  ' + a));
    console.log('Escrito', path.relative(RAIZ, SALIDA), (fs.statSync(SALIDA).size / 1024).toFixed(1) + ' KB');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch(e => { console.error(e); process.exit(1); });
}
