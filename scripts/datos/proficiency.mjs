/**
 * Genera data/herramientas/proficiency.json desde TibiaWiki (CC BY-SA).
 *
 *   node scripts/datos/proficiency.mjs
 *
 * Cómo arma TibiaWiki la Weapon Proficiency de cada arma (y cómo la leemos acá):
 *  - "Template:Weapon Proficiency Name" traduce el nombre del arma al nombre de su tabla
 *    (ej. "Abyss Hammer" → "Generic 2H Club Class 1", "Falcon Longsword" → "Falcon 2H Sword").
 *  - La página "Weapon Proficiency Tables" tiene una sección ===Nombre=== por tabla con
 *    {{Weapon Proficiency Table|perk_1=...|perk_2=...}}; cada perk_N trae uno o más
 *    {{Weapon Proficiency Button|skill_image=|icon=|text=}} (las opciones de ese nivel).
 *  - Los datos del arma (tipo, manos, level, vocación…) salen de su {{Infobox Object}}.
 *  - La página "Weapon Proficiency" trae la experiencia por nivel y por dificultad de criatura.
 *
 * Sin dependencias npm. Peticiones secuenciales con pausa, cache crudo en os.tmpdir().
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
const SALIDA = path.join(RAIZ, 'data', 'herramientas', 'proficiency.json');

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
function cerrarLlaves(texto, desde) {
    let i = desde + 2, prof = 1;
    while (i < texto.length && prof > 0) {
        if (texto.startsWith('{{', i)) { prof++; i += 2; continue; }
        if (texto.startsWith('}}', i)) { prof--; i += 2; continue; }
        i++;
    }
    return i; // índice justo después de las }} de cierre
}

/** Todas las {{Nombre ...}} del texto → array de cuerpos (sin llaves externas). */
export function plantillas(texto, nombre) {
    const re = new RegExp('\\{\\{\\s*' + nombre.replace(/ /g, '[ _]') + '\\s*[|}]', 'gi');
    const out = [];
    let m;
    while ((m = re.exec(texto))) {
        const fin = cerrarLlaves(texto, m.index);
        out.push(texto.slice(m.index + 2, fin - 2));
        re.lastIndex = fin;
    }
    return out;
}

/** Separa en el nivel superior (respeta {{ }} y [[ ]]). */
function partir(cuerpo) {
    const partes = [];
    let prof = 0, ini = 0;
    for (let i = 0; i < cuerpo.length; i++) {
        const dos = cuerpo.substr(i, 2);
        if (dos === '{{' || dos === '[[') { prof++; i++; continue; }
        if (dos === '}}' || dos === ']]') { prof--; i++; continue; }
        if (cuerpo[i] === '|' && prof === 0) { partes.push(cuerpo.slice(ini, i)); ini = i + 1; }
    }
    partes.push(cuerpo.slice(ini));
    return partes;
}

export function parametros(cuerpo) {
    const out = {};
    partir(cuerpo).slice(1).forEach(p => {
        const eq = p.indexOf('=');
        if (eq < 0) return;
        const k = p.slice(0, eq).trim().toLowerCase();
        const v = p.slice(eq + 1).replace(/<!--[\s\S]*?-->/g, '').trim();
        if (k) out[k] = v;
    });
    return out;
}

const sinMarcado = (s) => String(s || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/'''?/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
const claveTabla = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

/* ---------------- Template:Weapon Proficiency Name → {arma: tabla} ---------------- */
export function parseMapaNombres(wikitext) {
    const ini = wikitext.indexOf('{{#switch:');
    const fin = cerrarLlaves(wikitext, ini);
    const cuerpo = wikitext.slice(ini + 2, fin - 2).replace(/<!--[\s\S]*?-->/g, '');
    const partes = partir(cuerpo).slice(1);
    const mapa = new Map();
    let pendientes = [];
    for (const p of partes) {
        const eq = p.indexOf('=');
        if (eq < 0) { if (p.trim()) pendientes.push(p.trim()); continue; }
        const k = p.slice(0, eq).trim();
        const v = p.slice(eq + 1).trim();
        for (const nombre of [...pendientes, k]) {
            if (nombre === '#default' || !v) continue;
            if (!mapa.has(nombre)) mapa.set(nombre, v); // #switch: gana la primera coincidencia
        }
        pendientes = [];
    }
    return mapa;
}

/* ---------------- Weapon Proficiency Tables → {tabla: [[perk…] por nivel]} ---------------- */
export function parseTablas(wikitext) {
    const texto = wikitext.replace(/<noinclude>[\s\S]*?<\/noinclude>/g, '').replace(/<\/?includeonly>/g, '');
    const trozos = texto.split(/^===\s*([^=].*?)\s*===\s*$/m);
    const tablas = new Map();
    for (let i = 1; i < trozos.length; i += 2) {
        const nombre = trozos[i].trim();
        const cuerpo = plantillas(trozos[i + 1], 'Weapon Proficiency Table')[0];
        if (!cuerpo) continue;
        const p = parametros(cuerpo);
        const niveles = [];
        for (let n = 1; n <= 9; n++) {
            const v = p['perk_' + n];
            if (!v) break;
            const opciones = plantillas(v, 'Weapon Proficiency Button').map(b => {
                const q = parametros(b);
                return { t: sinMarcado(q.text), img: (q.skill_image || '').trim(), icon: (q.icon || '').trim() };
            }).filter(o => o.t);
            if (!opciones.length) break;
            niveles.push(opciones);
        }
        if (niveles.length && !tablas.has(claveTabla(nombre))) tablas.set(claveTabla(nombre), { nombre, niveles });
    }
    return tablas;
}

/* ---------------- Página "Weapon Proficiency": experiencia ---------------- */
export function parseExperiencia(wikitext) {
    const filas = [];
    // Solo la sección "Levels":  | colspan="2" | 1 || 1,750 || 1,250 || 600
    //   | rowspan="2" | <small>Mastery</small> || 8 || 60,000,000 || ...    y    | 9 || 90,000,000 || ...
    const iniLv = wikitext.search(/=+\s*Levels\s*=+/);
    const finLv = wikitext.search(/=+\s*Experience by Creature Type\s*=+/);
    const seccion = iniLv >= 0 ? wikitext.slice(iniLv, finLv > iniLv ? finLv : undefined) : '';
    const re = /^\|(?:.*[|\s])?(\d)\s*\|\|\s*([\d,]+)\s*\|\|\s*([\d,]+)\s*\|\|\s*([\d,]+)\s*$/gm;
    let m;
    while ((m = re.exec(seccion))) {
        const n = (s) => parseInt(s.replace(/,/g, ''), 10);
        filas.push({ nivel: parseInt(m[1], 10), std: n(m[2]), knight: n(m[3]), xbow: n(m[4]) });
    }
    filas.sort((a, b) => a.nivel - b.nivel);
    // Dificultad de criatura: | Harmless || 1 || 1 ... || 2   /   | Bane || colspan="7" | 500
    const dif = [];
    const re2 = /^\|\s*(Harmless|Trivial|Easy|Medium|Hard|Challenging)\s*\|\|(.*)$/gm;
    while ((m = re2.exec(wikitext))) {
        const v = m[2].split('||').map(s => parseInt(s.replace(/[^\d]/g, ''), 10));
        dif.push({ d: m[1], base: v[0], stacks: v.slice(1, 6), fiend: v[6] });
    }
    const re3 = /^\|\s*(Bane|Archfoe|Nemesis)\s*\|\|\s*colspan="\d+"\s*\|\s*([\d,]+)/gm;
    while ((m = re3.exec(wikitext))) dif.push({ d: m[1], base: parseInt(m[2].replace(/,/g, ''), 10), boss: 1 });
    return { niveles: filas, dificultad: dif };
}

/* ---------------- Clasificación de armas ---------------- */
const VOC = ['knight', 'paladin', 'sorcerer', 'druid', 'monk'];
function parseVoc(v) {
    if (!v) return [];
    const t = String(v).toLowerCase().replace(/\[\[|\]\]/g, '');
    if (/^(none|all|--|-|any|no|without)\.?$/.test(t.trim())) return [];
    return VOC.filter(k => new RegExp('\\b' + k + 's?\\b').test(t));
}
function num(v) {
    if (v === undefined || v === null) return null;
    const m = String(v).replace(/,/g, '').match(/-?\d+(\.\d+)?/);
    return m ? parseFloat(m[0]) : null;
}

/** Tipo de arma para filtros: sword, axe, club, distance, wand, rod, fist */
function tipoArma(p, tabla) {
    const pt = (p.primarytype || '').toLowerCase();
    const st = (p.secondarytype || '').toLowerCase();
    const wt = (p.weapontype || '').toLowerCase();
    if (/wand/.test(pt)) return 'wand';
    if (/rod/.test(pt)) return 'rod';
    if (/fist/.test(pt) || /fist/.test(wt)) return 'fist';
    if (/sword/.test(pt) || wt === 'sword') return 'sword';
    if (/axe/.test(pt) || wt === 'axe') return 'axe';
    if (/club/.test(pt) || wt === 'club') return 'club';
    if (/distance|throw|bow|crossbow|spear|star/.test(pt + ' ' + st + ' ' + wt)) return 'distance';
    // Respaldo: el nombre de la tabla ("Axe 1H ...", "Throw - ...", "Wand 1H ...")
    const t = tabla.toLowerCase();
    for (const k of ['sword', 'axe', 'club', 'fist', 'wand', 'rod']) if (new RegExp('\\b' + k + '\\b').test(t)) return k;
    if (/distance|bow|crossbow|throw/.test(t)) return 'distance';
    return null;
}
function subtipoDistancia(p, tabla) {
    const s = ((p.secondarytype || '') + ' ' + (p.primarytype || '') + ' ' + tabla).toLowerCase();
    if (/crossbow/.test(s)) return 'crossbow';
    if (/throw/.test(s)) return 'throw';
    if (/bow/.test(s)) return 'bow';
    return null;
}

/* ---------------- Main ---------------- */
async function main() {
    const avisos = [];
    const paginas = await contenidos(['Template:Weapon Proficiency Name', 'Weapon Proficiency Tables', 'Weapon Proficiency']);
    const mapa = parseMapaNombres(paginas.get('Template:Weapon Proficiency Name'));
    const tablas = parseTablas(paginas.get('Weapon Proficiency Tables'));
    const xp = parseExperiencia(paginas.get('Weapon Proficiency'));
    console.log('Nombres mapeados:', mapa.size, '· tablas:', tablas.size, '· filas de experiencia:', xp.niveles.length, '· dificultades:', xp.dificultad.length);

    const enCategoria = await miembros('Weapons with Proficiency Tables');
    const fuera = new Set([...(await miembros('Deprecated')), ...(await miembros('Unavailable'))]);
    const titulos = [...new Set([...enCategoria, ...mapa.keys()])].filter(t => !t.includes('{') && !t.includes('#'));
    console.log('Armas candidatas:', titulos.length, '(categoría:', enCategoria.length + ')');
    const textos = await contenidos(titulos);

    // Interning de perks: lista única de textos e imágenes para no repetirlos
    const imgs = [], imgIdx = new Map();
    const perks = [], perkIdx = new Map();
    const iconos = ['', 'Extra Critical Perk Icon', 'Spell Damage Perk Icon', 'Life Leech Perk Icon', 'Mana Perk Icon', 'Cooldown Reduction Perk Icon'];
    const idImg = (s) => { if (!imgIdx.has(s)) { imgIdx.set(s, imgs.length); imgs.push(s); } return imgIdx.get(s); };
    const idPerk = (o) => {
        let ic = iconos.indexOf(o.icon);
        if (ic < 0) { iconos.push(o.icon); ic = iconos.length - 1; }
        const k = o.t + '\u0000' + o.img + '\u0000' + ic;
        if (!perkIdx.has(k)) { perkIdx.set(k, perks.length); perks.push(ic ? [o.t, idImg(o.img), ic] : [o.t, idImg(o.img)]); }
        return perkIdx.get(k);
    };

    const tablasUsadas = {};
    const armas = [];
    const sinTabla = [], sinInfobox = [];
    const descartes = { fuera: 0, status: 0 };
    for (const titulo of titulos) {
        if (fuera.has(titulo)) { descartes.fuera++; continue; }
        const txt = textos.get(titulo);
        const cuerpo = txt && plantillas(txt, 'Infobox Object')[0];
        if (!cuerpo) { sinInfobox.push(titulo); continue; }
        const p = parametros(cuerpo);
        if (p.status && /^(deprecated|unavailable|unobtainable|ts-only)\.?$/i.test(p.status.trim())) { descartes.status++; continue; }
        const nombre = (p.name || titulo).trim();
        const nombreTabla = mapa.get(nombre) || mapa.get(titulo);
        let tabla = nombreTabla && tablas.get(claveTabla(nombreTabla));
        if (!tabla && nombreTabla) {
            // Respaldo para erratas del mapeo en la wiki (ej. "Stellar Moonsilver  Wand" vs
            // "Stellar Moonsilver 1H Wand"): se ignora 1H/2H y se acepta solo si hay UNA coincidencia.
            const suelta = (x) => claveTabla(x).replace(/\b[12]h\b/g, '').replace(/\s+/g, ' ').trim();
            const cand = [...tablas.values()].filter(t => suelta(t.nombre) === suelta(nombreTabla));
            if (cand.length === 1) { tabla = cand[0]; avisos.push('mapeo corregido: ' + titulo + ' → "' + nombreTabla + '" ≈ "' + tabla.nombre + '"'); }
        }
        if (!tabla) { sinTabla.push(titulo + ' → ' + (nombreTabla || '(sin mapeo)')); continue; }

        const tipo = tipoArma(p, tabla.nombre);
        if (!tipo) avisos.push('tipo desconocido: ' + titulo);
        const a = { n: nombre, img: nombre.replace(/\s+/g, '_') + '.gif', tipo, tb: tabla.nombre };
        if (tipo === 'distance') { const s = subtipoDistancia(p, tabla.nombre); if (s) a.sub = s; }
        const manos = (p.hands || '').toLowerCase();
        const slot = (p.slot || '').toLowerCase();
        a.manos = /two/.test(manos) || /both/.test(slot) ? 2 : 1;
        const lvl = num(p.levelrequired); if (lvl) a.lvl = lvl;
        const voc = parseVoc(p.vocrequired); if (voc.length) a.voc = voc;
        const atk = num(p.attack); if (atk) a.atk = atk;
        const def = num(p.defense); if (def) a.def = def;
        const clase = num(p.upgradeclass); if (clase) a.clase = clase;
        const imb = num(p.imbueslots); if (imb) a.imb = imb;
        // Daño elemental de melee/distancia: "attack = 7, death_attack = 45" → atk 7 físico + 45 de muerte.
        // Las wands/rods traen damagetype, que manda si existe.
        for (const el of ['fire', 'ice', 'energy', 'earth', 'death', 'holy']) {
            const n = num(p[el + '_attack']);
            if (n) { a.dano = el; a.atkEl = n; break; }
        }
        if (p.damagetype) a.dano = sinMarcado(p.damagetype).toLowerCase();
        // Armas de monk: elemento al que está ligado el daño del arma (Physical/Earth/Energy)
        if (p.elementalbond && sinMarcado(p.elementalbond).trim()) a.bond = sinMarcado(p.elementalbond).trim().toLowerCase();
        if (p.attrib && p.attrib !== '--') a.atr = sinMarcado(p.attrib);
        armas.push(a);

        if (!tablasUsadas[tabla.nombre]) tablasUsadas[tabla.nombre] = tabla.niveles.map(nivel => nivel.map(idPerk));
    }

    armas.sort((x, y) => x.n.localeCompare(y.n));
    const hoy = new Date().toISOString().slice(0, 10);
    const salida = {
        actualizado: hoy,
        fuente: 'TibiaWiki (https://tibia.fandom.com, CC BY-SA): páginas "Weapon Proficiency", "Weapon Proficiency Tables", "Template:Weapon Proficiency Name" e Infobox Object de cada arma',
        reglas: {
            perksPorNivel: 1,
            nivelesMaxConPerks: 7,
            nivelesMastery: 2
        },
        xp,
        iconos,
        imgs,
        perks,
        tablas: tablasUsadas,
        armas
    };
    fs.mkdirSync(path.dirname(SALIDA), { recursive: true });
    fs.writeFileSync(SALIDA, JSON.stringify(salida));

    const porTipo = {};
    armas.forEach(a => { porTipo[a.tipo] = (porTipo[a.tipo] || 0) + 1; });
    console.log('Armas:', armas.length, porTipo);
    console.log('Tablas usadas:', Object.keys(tablasUsadas).length, '· perks únicos:', perks.length, '· imágenes:', imgs.length);
    console.log('Descartadas:', descartes, '· sin infobox:', sinInfobox.length, '· sin tabla:', sinTabla.length);
    sinInfobox.slice(0, 20).forEach(s => console.log('  sin infobox:', s));
    sinTabla.slice(0, 40).forEach(s => console.log('  sin tabla:', s));
    avisos.forEach(a => console.log('  aviso:', a));
    const tablasSinArma = [...tablas.values()].filter(t => !tablasUsadas[t.nombre]).map(t => t.nombre);
    console.log('Tablas sin arma asociada:', tablasSinArma.length, tablasSinArma.slice(0, 30).join(' | '));
    console.log('Escrito', path.relative(RAIZ, SALIDA), (fs.statSync(SALIDA).size / 1024).toFixed(1) + ' KB');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch(e => { console.error(e); process.exit(1); });
}
