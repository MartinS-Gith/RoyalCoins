// Genera data/herramientas/charms.json desde TibiaWiki (CC BY-SA).
// Uso: node scripts/datos/charms.mjs
// - Lee todas las páginas de Category:Charms ({{Infobox Charm}}), la página "Minor Charms",
//   "Charm Expansion" y el changelog del Winter Update 2024 (rework de charms con tiers).
// - Peticiones secuenciales con pausa, reintentos ante 429/5xx y cache cruda en os.tmpdir().
// - Sin dependencias npm (Node 18+, fetch global). Solo parsea texto: nunca evalúa nada.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const API = 'https://tibia.fandom.com/api.php';
const WIKI = 'https://tibia.fandom.com/wiki/';
const UA = 'tibia-tools-data-script/1.0';
const PAUSA_MS = 400;
const CACHE_DIR = path.join(os.tmpdir(), 'rt-datos-cache');
const CACHE_HORAS = process.env.RT_CACHE_HORAS !== undefined ? Number(process.env.RT_CACHE_HORAS) : 24;
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SALIDA = path.join(RAIZ, 'data', 'herramientas', 'charms.json');

const dormir = (ms) => new Promise(r => setTimeout(r, ms));
let ultima = 0;

async function api(params) {
    const qs = new URLSearchParams({ format: 'json', formatversion: '2', ...params });
    const url = API + '?' + qs.toString();
    const file = path.join(CACHE_DIR, 'charms-' + crypto.createHash('sha1').update(url).digest('hex') + '.json');
    try {
        const st = fs.statSync(file);
        if ((Date.now() - st.mtimeMs) / 3.6e6 < CACHE_HORAS) return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) { /* sin cache */ }
    for (let intento = 1; ; intento++) {
        const espera = ultima + PAUSA_MS - Date.now();
        if (espera > 0) await dormir(espera);
        ultima = Date.now();
        let res;
        try {
            res = await fetch(url, { headers: { 'User-Agent': UA } });
        } catch (e) {
            if (intento >= 5) throw e;
            await dormir(2000 * intento);
            continue;
        }
        if (res.status === 429 || res.status >= 500) {
            if (intento >= 5) throw new Error('HTTP ' + res.status + ' en ' + url);
            const ra = Number(res.headers.get('retry-after'));
            await dormir((ra > 0 ? ra * 1000 : 0) + 2000 * Math.pow(2, intento - 1));
            continue;
        }
        if (!res.ok) throw new Error('HTTP ' + res.status + ' en ' + url);
        const json = await res.json();
        if (json.error) throw new Error('API: ' + JSON.stringify(json.error));
        fs.mkdirSync(CACHE_DIR, { recursive: true });
        fs.writeFileSync(file, JSON.stringify(json));
        return json;
    }
}

async function miembros(cat) {
    const out = [];
    let cont = {};
    do {
        const j = await api({ action: 'query', list: 'categorymembers', cmtitle: 'Category:' + cat, cmnamespace: '0', cmlimit: '500', ...cont });
        for (const m of j.query.categorymembers) out.push(m.title);
        cont = j.continue ? { cmcontinue: j.continue.cmcontinue } : null;
    } while (cont);
    return out;
}

async function contenidos(titulos) {
    const out = new Map();
    for (let i = 0; i < titulos.length; i += 50) {
        const j = await api({ action: 'query', prop: 'revisions', rvprop: 'content|timestamp', rvslots: 'main', titles: titulos.slice(i, i + 50).join('|'), redirects: '1' });
        for (const p of j.query.pages) {
            if (p.missing || !p.revisions) continue;
            out.set(p.title, { txt: p.revisions[0].slots.main.content, ts: p.revisions[0].timestamp });
        }
    }
    return out;
}

/** Campos "| clave = valor" de la primera plantilla {{nombre ...}} (con anidamiento). */
function plantilla(txt, nombre) {
    const re = new RegExp('\\{\\{\\s*' + nombre.replace(/[ _]/g, '[ _]') + '\\s*\\|', 'i');
    const m = re.exec(txt);
    if (!m) return null;
    let i = m.index, d = 0, fin = -1;
    for (; i < txt.length - 1; i++) {
        if (txt[i] === '{' && txt[i + 1] === '{') { d++; i++; } else if (txt[i] === '}' && txt[i + 1] === '}') { d--; i++; if (!d) { fin = i - 1; break; } }
    }
    const cuerpo = txt.slice(m.index + 2, fin);
    // Partir por "|" de primer nivel
    const partes = [];
    let nivel = 0, cur = '';
    for (let k = 0; k < cuerpo.length; k++) {
        const c = cuerpo[k], c2 = cuerpo.slice(k, k + 2);
        if (c2 === '{{' || c2 === '[[') { nivel++; cur += c2; k++; continue; }
        if (c2 === '}}' || c2 === ']]') { nivel--; cur += c2; k++; continue; }
        if (c === '|' && nivel === 0) { partes.push(cur); cur = ''; continue; }
        cur += c;
    }
    partes.push(cur);
    const campos = {};
    for (const p of partes.slice(1)) {
        const eq = p.indexOf('=');
        if (eq < 0) continue;
        campos[p.slice(0, eq).trim().toLowerCase()] = p.slice(eq + 1).trim();
    }
    return campos;
}

/** Wikitext a texto plano (enlaces, negritas, refs, plantillas simples). */
function plano(s) {
    return String(s || '')
        .replace(/<ref[^>]*\/>/g, '').replace(/<ref[\s\S]*?<\/ref>/g, '')
        .replace(/<br\s*\/?>/gi, ' ')
        .replace(/\{\{OfficialNewsArchive\|\d+\|([^}]+)\}\}/g, '$1')
        .replace(/\{\{[^{}]*\}\}/g, '')
        .replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1')
        .replace(/\[https?:\/\/\S+ ([^\]]+)\]/g, '$1')
        .replace(/'''?/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

const num = (s) => Number(String(s).replace(/,/g, ''));
/** "5% / 10% / 11%" -> [5,10,11] (primer trío de porcentajes del texto) */
function trio(txt) {
    const m = /([\d.]+)%\s*\/\s*([\d.]+)%\s*\/\s*([\d.]+)%/.exec(txt);
    return m ? [num(m[1]), num(m[2]), num(m[3])] : null;
}
const PALABRAS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const palabraNum = (w) => PALABRAS[String(w).toLowerCase()] || num(w);

// Clasificación propia (para agrupar en la página; no es un dato del juego)
const GRUPO = {
    'Dodge': 'defensivo', 'Parry': 'defensivo', 'Adrenaline Burst': 'defensivo', 'Cleanse': 'defensivo',
    'Bless': 'defensivo', 'Void Inversion': 'defensivo',
    'Low Blow': 'critico', 'Savage Blow': 'critico',
    'Cripple': 'control', 'Numb': 'control', 'Fatal Hold': 'control',
    'Gut': 'botin', 'Scavenge': 'botin',
    'Vampiric Embrace': 'leech', "Void's Call": 'leech'
};

// Descripción en español. {v1}/{v2}/{v3} se reemplazan por los valores de la wiki.
const DESC = {
    'Dodge': 'Probabilidad de {v} de esquivar un ataque de la criatura sin recibir daño.',
    'Parry': 'Probabilidad de {v} de devolver al atacante el daño que recibes (ignora resistencias, lo reduce la armadura de la criatura).',
    'Low Blow': 'Suma {v} de probabilidad de golpe crítico con armas que pueden hacer crítico.',
    'Savage Blow': 'Suma {v} de daño crítico extra con armas que pueden hacer crítico.',
    'Carnage': 'Al matar a la criatura, probabilidad de {v} de hacer daño Physical igual al {p}% de su vida máxima a los monstruos de alrededor (tope: {lvl} veces tu level).',
    'Cripple': 'Probabilidad de {v} de paralizar a la criatura por 10 segundos, aunque sea inmune a la Paralyse Rune.',
    'Numb': 'Probabilidad de {v}, tras un ataque de la criatura, de paralizarla por 10 segundos.',
    'Fatal Hold': 'Probabilidad de {v} de que la criatura no huya con poca vida durante 30 segundos.',
    'Adrenaline Burst': 'Probabilidad de {v}, al recibir un golpe, de moverte más rápido por 10 segundos.',
    'Cleanse': 'Probabilidad de {v}, al recibir un golpe, de quitarte una condición negativa (Poisoned, Burning, etc.) y darte inmunidad temporal a ella.',
    'Bless': 'Reduce en {v} la pérdida de skills y exp si mueres por esa criatura.',
    'Void Inversion': 'Probabilidad de {v} de ganar maná en vez de perderlo cuando recibes daño Mana Drain.',
    'Gut': '{v} más de Creature Products (tirada extra de loot de productos).',
    'Scavenge': 'Mejora en {v} tu probabilidad de éxito al usar skinning/dusting en la criatura.',
    'Vampiric Embrace': 'Suma {v} de Life Leech a tus ataques, si tu equipo ya da Life Leech.',
    "Void's Call": 'Suma {v} de Mana Leech a tus ataques, si tu equipo ya da Mana Leech.'
};
const ELEM_ES = { physical: 'Physical', fire: 'Fire', ice: 'Ice', energy: 'Energy', earth: 'Earth', death: 'Death', holy: 'Holy' };

function main() { return run().catch(e => { console.error(e); process.exit(1); }); }

async function run() {
    const titulos = (await miembros('Charms')).filter(t => !/^User:/i.test(t));
    const extra = ['Minor Charms', 'Major Charms', 'Charm Expansion', 'Updates/14.10.4e0c16', 'Cyclopedia'];
    const pags = await contenidos([...titulos, ...extra]);
    const charms = [];
    const avisos = [];

    for (const t of titulos) {
        const p = pags.get(t);
        if (!p) { avisos.push('Sin contenido: ' + t); continue; }
        const f = plantilla(p.txt, 'Infobox Charm') || plantilla(p.txt, 'Infobox_Charm');
        if (!f) { avisos.push('Sin Infobox Charm: ' + t); continue; }
        if (f.status && !/active/i.test(f.status)) { avisos.push('No activo: ' + t); continue; }
        const nombre = plano(f.actualname || f.name || t);
        const efecto = plano(f.effect);
        const notas = plano(f.notes);
        const costo = (f.cost || '').split(/[\/]|,\s(?=\d)/).map(s => num(s.replace(/[^\d,]/g, ''))).filter(n => n > 0);
        const valores = trio(efecto);
        const c = {
            n: nombre,
            wiki: t,
            tipo: /minor/i.test(f.type) ? 'Minor' : 'Major',
            costo: costo.length === 3 ? costo : null,
            v: valores,
            ef: efecto
        };

        // ---- Modelo de daño (solo si la wiki lo describe) ----
        let m;
        if ((m = /deal\s+([\d.]+)% of its maximum Hit Points? as (\w+) Damage/i.exec(efecto))) {
            c.dano = { base: 'hpCriatura', pct: num(m[1]), el: m[2].toLowerCase() };
        } else if ((m = /equal to ([\d.]+)% of your maximum (Hit Points?|health)/i.exec(efecto))) {
            c.dano = { base: 'hpPropio', pct: num(m[1]), el: 'physical' };
        } else if ((m = /equal to ([\d.]+)% of your maximum mana/i.exec(efecto))) {
            c.dano = { base: 'manaPropio', pct: num(m[1]), el: 'physical' };
        } else if ((m = /Killing a (?:monster|creature) has .*?equal to ([\d.]+)% of its maximum/i.exec(efecto))) {
            c.dano = { base: 'hpCriatura', pct: num(m[1]), el: 'physical', alMatar: 1, area: 1 };
        }
        if (c.dano) {
            c.prob = valores;
            if ((m = /limited (?:up )?to (\d+) times the character'?s? level/i.exec(notas))) c.dano.topeNivel = num(m[1]);
            if ((m = /limited up to ([\d.]+)% of the creature'?s maximum/i.exec(notas))) c.dano.topeHpCriatura = num(m[1]);
            if (/applied before resistances/i.test(notas)) c.dano.topeAntesRes = 1;
            if (/neutral and will damage the creature regardless of its resistances/i.test(notas)) c.dano.ignoraRes = 1;
            if (/reduced by creatures'? armor/i.test(notas)) c.dano.armadura = 1;
        }

        // ---- Grupo y texto en español ----
        c.g = c.dano ? (c.dano.alMatar ? 'area' : 'dano') : (GRUPO[nombre] || 'otro');
        const vTxt = valores ? valores.map(x => String(x).replace('.', ',') + '%').join(' / ') : '';
        if (c.dano && !c.dano.alMatar) {
            const base = c.dano.base === 'hpCriatura' ? 'de la vida máxima de la criatura'
                : c.dano.base === 'hpPropio' ? 'de tu vida máxima' : 'de tu maná máximo';
            let s = `Cada ataque tiene ${vTxt} de probabilidad de hacer ${String(c.dano.pct).replace('.', ',')}% ${base} como daño ${c.dano.ignoraRes ? 'neutro (se ve como Physical, ignora resistencias)' : ELEM_ES[c.dano.el] || c.dano.el}.`;
            if (c.dano.topeNivel) s += ` Tope: ${c.dano.topeNivel} veces tu level${c.dano.topeAntesRes ? ' (antes de resistencias)' : ''}.`;
            if (c.dano.topeHpCriatura) s += ` Tope: ${String(c.dano.topeHpCriatura).replace('.', ',')}% de la vida máxima de la criatura.`;
            c.es = s;
        } else if (DESC[nombre]) {
            c.es = DESC[nombre].replace('{v}', vTxt || '?')
                .replace('{p}', c.dano ? String(c.dano.pct) : '?')
                .replace('{lvl}', c.dano && c.dano.topeNivel ? String(c.dano.topeNivel) : '?');
        }
        if (!c.es) avisos.push('Sin descripción en español (se usa la de la wiki): ' + nombre);
        if (!valores) avisos.push('No se pudieron leer los valores por tier: ' + nombre);
        if (!c.costo) avisos.push('No se pudo leer el costo: ' + nombre);
        charms.push(c);
    }

    // ---- Reglas generales ----
    const reglas = [];
    const upd = (pags.get('Updates/14.10.4e0c16') || {}).txt || '';
    if (/assign one \[\[Major Charm\]\] and one \[\[Minor Charm\]\] on a given creature/i.test(upd)) {
        reglas.push({ id: 'unoPorTipo', es: 'Cada criatura puede tener a la vez un charm Major y un charm Minor (desde el Winter Update 2024).', src: WIKI + 'Updates/14.10.4e0c16' });
    } else avisos.push('No se encontró la regla Major+Minor por criatura en el changelog');
    if (/Major Charm\]\]s can only be applied to a creature when the full \[\[bestiary\]\] has been unlocked/i.test(upd)) {
        reglas.push({ id: 'majorBestiary', es: 'Un charm Major solo se puede poner en una criatura con el Bestiary completo.', src: WIKI + 'Updates/14.10.4e0c16' });
    }
    const minor = (pags.get('Minor Charms') || {}).txt || '';
    if (/assigned to a creature as soon as '''Stage 2'''/i.test(minor)) {
        reglas.push({ id: 'minorBestiary', es: 'Un charm Minor se puede poner apenas desbloqueas la etapa 2 del Bestiary de la criatura.', src: WIKI + 'Minor_Charms' });
    }
    if (/Charms can now be upgraded from level 1 to 3/i.test(upd)) {
        reglas.push({ id: 'tiers', es: 'Cada charm tiene 3 etapas (I, II y III); los Major se suben con Charm Points y los Minor con Minor Charm Echoes.', src: WIKI + 'Updates/14.10.4e0c16' });
    }
    const exp = (pags.get('Charm Expansion') || {}).txt || '';
    const lim = /free accounts can only have up to (\w+) Charms active, while characters on Premium accounts can have up to (\w+)/i.exec(exp);
    const limites = lim ? { free: palabraNum(lim[1]), premium: palabraNum(lim[2]), expansion: null } : null;
    if (limites) {
        reglas.push({ id: 'limite', es: `Charms activos a la vez: ${limites.free} con cuenta Free, ${limites.premium} con Premium y sin límite con Charm Expansion (página anterior al rework de 2024).`, src: WIKI + 'Charm_Expansion' });
    } else avisos.push('No se pudo leer el límite de charms activos');
    if (/a specific Charm cannot be assigned to more than one creature at a time/i.test(exp)) {
        reglas.push({ id: 'unaCriatura', es: 'Un mismo charm no se puede poner en más de una criatura a la vez.', src: WIKI + 'Charm_Expansion' });
    } else avisos.push('No se encontró la regla "un charm en una sola criatura"');
    const cyc = (pags.get('Cyclopedia') || {}).txt || '';
    if (/offensive charms will only trigger against the main target/i.test(cyc)) {
        reglas.push({ id: 'aoe', es: 'Con munición de área los charms ofensivos solo se activan en el objetivo principal (Low Blow es la excepción).', src: WIKI + 'Cyclopedia#Charms' });
    }
    const echo = /Stage 1: \[\[File:[^\]]+\]\] (\d+) Minor Charm Echoes\.\s*\*\s*Stage 2: \[\[File:[^\]]+\]\] (\d+)[^*]*\*\s*Stage 3: \[\[File:[^\]]+\]\] (\d+)/i.exec(minor);

    charms.sort((a, b) => (a.tipo === b.tipo ? 0 : a.tipo === 'Major' ? -1 : 1) || a.n.localeCompare(b.n));
    const fechas = titulos.map(t => (pags.get(t) || {}).ts).filter(Boolean).sort();
    const out = {
        actualizado: new Date().toISOString().slice(0, 10),
        fuente: 'TibiaWiki (CC BY-SA): ' + WIKI + 'Major_Charms, ' + WIKI + 'Minor_Charms y páginas de cada charm',
        revisionWikiMasReciente: fechas.length ? fechas[fechas.length - 1].slice(0, 10) : null,
        limites,
        costoMinorEchoes: echo ? [num(echo[1]), num(echo[2]), num(echo[3])] : null,
        reglas,
        charms
    };
    fs.mkdirSync(path.dirname(SALIDA), { recursive: true });
    fs.writeFileSync(SALIDA, JSON.stringify(out));
    console.log(`charms.json: ${charms.length} charms (${charms.filter(c => c.tipo === 'Major').length} Major, ${charms.filter(c => c.tipo === 'Minor').length} Minor), ${charms.filter(c => c.dano).length} con modelo de daño, ${reglas.length} reglas.`);
    if (avisos.length) console.log('Avisos:\n - ' + avisos.join('\n - '));
}

main();
