// Genera data/herramientas/spells.json (spells y runas para el planificador de RTC)
// Fuente: TibiaWiki (https://tibia.fandom.com), licencia CC BY-SA.
// Uso: node scripts/datos/spells.mjs
//
// - Peticiones secuenciales, con pausa y reintentos; cache cruda en os.tmpdir()/rt-datos-cache.
// - Todo lo descargado se trata como texto: solo se parsea, nunca se ejecuta.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const API = 'https://tibia.fandom.com/api.php';
const UA = 'tibia-tools-data-script/1.0';
const CACHE = path.join(os.tmpdir(), 'rt-datos-cache');
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SALIDA = path.join(RAIZ, 'data', 'herramientas', 'spells.json');
const PAUSA_MS = 350;

fs.mkdirSync(CACHE, { recursive: true });
const dormir = (ms) => new Promise(r => setTimeout(r, ms));

async function getJSON(params) {
    const url = API + '?' + new URLSearchParams({ format: 'json', formatversion: '2', ...params });
    const f = path.join(CACHE, 'tw-' + crypto.createHash('sha1').update(url).digest('hex') + '.json');
    if (fs.existsSync(f) && Date.now() - fs.statSync(f).mtimeMs < 12 * 3600e3) {
        return JSON.parse(fs.readFileSync(f, 'utf8'));
    }
    for (let intento = 1; intento <= 5; intento++) {
        await dormir(PAUSA_MS);
        const r = await fetch(url, { headers: { 'User-Agent': UA } });
        if (r.ok) {
            const txt = await r.text();
            fs.writeFileSync(f, txt);
            return JSON.parse(txt);
        }
        if (r.status === 429 || r.status >= 500) {
            const espera = 2000 * intento;
            console.warn(`  ${r.status}, reintento en ${espera} ms`);
            await dormir(espera);
            continue;
        }
        throw new Error(`HTTP ${r.status} en ${url}`);
    }
    throw new Error('Demasiados reintentos: ' + url);
}

async function miembros(categoria) {
    const out = [];
    let cont = {};
    do {
        const j = await getJSON({ action: 'query', list: 'categorymembers', cmtitle: 'Category:' + categoria, cmnamespace: '0', cmlimit: '500', ...cont });
        out.push(...j.query.categorymembers.map(m => m.title));
        cont = j.continue ? { cmcontinue: j.continue.cmcontinue } : null;
    } while (cont);
    return out;
}

/** Wikitext + categorías marcadas (Deprecated, Area Runes) de hasta 50 títulos por request */
async function paginas(titulos) {
    const res = new Map();
    for (let i = 0; i < titulos.length; i += 50) {
        const lote = titulos.slice(i, i + 50);
        const j = await getJSON({
            action: 'query', prop: 'revisions|categories', rvprop: 'content', rvslots: 'main',
            clcategories: 'Category:Deprecated|Category:Area Runes', cllimit: '500',
            titles: lote.join('|')
        });
        for (const p of j.query.pages) {
            if (!p.revisions) continue;
            res.set(p.title, {
                texto: p.revisions[0].slots.main.content,
                cats: (p.categories || []).map(c => c.title.replace(/^Category:/, ''))
            });
        }
    }
    return res;
}

/** Extrae los parámetros de la primera plantilla {{nombre|...}} (sin anidar). */
function plantilla(texto, nombre) {
    const ini = texto.search(new RegExp('\\{\\{\\s*' + nombre.replace(/ /g, '[ _]') + '\\s*\\|', 'i'));
    if (ini < 0) return null;
    let nivel = 0, i = ini, fin = -1;
    for (; i < texto.length - 1; i++) {
        if (texto[i] === '{' && texto[i + 1] === '{') { nivel++; i++; }
        else if (texto[i] === '}' && texto[i + 1] === '}') { nivel--; i++; if (nivel === 0) { fin = i - 1; break; } }
    }
    const cuerpo = texto.slice(ini, fin > 0 ? fin : undefined);
    // Separar por | de primer nivel
    const partes = [];
    let buf = '', n2 = 0, nl = 0;
    for (let k = 2; k < cuerpo.length; k++) {
        const c = cuerpo[k], d = cuerpo[k + 1];
        if (c === '{' && d === '{') { n2++; buf += '{{'; k++; continue; }
        if (c === '}' && d === '}') { n2--; buf += '}}'; k++; continue; }
        if (c === '[' && d === '[') { nl++; buf += '[['; k++; continue; }
        if (c === ']' && d === ']') { nl--; buf += ']]'; k++; continue; }
        if (c === '|' && n2 === 0 && nl === 0) { partes.push(buf); buf = ''; continue; }
        buf += c;
    }
    partes.push(buf);
    const params = {};
    for (const p of partes.slice(1)) {
        const m = p.match(/^\s*([a-z0-9_]+)\s*=([\s\S]*)$/i);
        if (m) params[m[1].toLowerCase()] = m[2].trim();
    }
    return params;
}

const limpiar = (s) => String(s || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\[\[(?:File|Image):[^\]]*\]\]/gi, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/'''?/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const VOCS = ['knight', 'paladin', 'sorcerer', 'druid', 'monk'];
function vocaciones(s) {
    const t = limpiar(s).toLowerCase();
    return VOCS.filter(v => t.includes(v));
}
function entero(s) {
    const t = limpiar(s).replace(/,/g, '');
    if (!/^\d+(\.\d+)?$/.test(t)) return null;
    return Number(t);
}
const ELEMENTOS = { physical: 'physical', fire: 'fire', ice: 'ice', energy: 'energy', earth: 'earth', death: 'death', holy: 'holy', drown: 'drown', 'life drain': 'lifedrain', lifedrain: 'lifedrain', 'mana drain': 'manadrain', manadrain: 'manadrain' };
function elemento(s) {
    const t = limpiar(s).toLowerCase().replace(/ damage$/, '').trim();
    return ELEMENTOS[t] || null;
}
const TIPO = { attack: 'ataque', healing: 'curacion', support: 'soporte', summon: 'soporte' };

/*
 * ¿Es de área / multiobjetivo? TibiaWiki no tiene un campo para esto, así que
 * se deduce del texto "effect" con una regla fija y visible:
 *  1. se quita la frase estándar de los "strikes" ("If no target is selected, ... in front of the caster");
 *  2. área (1) si el efecto habla de área, alrededor, ondas, rayos, cadenas, rebotes o varios enemigos;
 *  3. un objetivo (0) si habla de un objetivo concreto, de un enemigo adyacente o de daño en el tiempo;
 *  4. "weaker/strong version of X" hereda lo de X;
 *  5. si no se puede decidir, queda null ("sin dato").
 */
const RE_AREA = /\b(area|around|surrounding|wave|beam|radius|chain\w*|bounc\w*|nearby enemies|enemies in front|adjacent enemies|all adjacent|targets in front|in front of the caster|to the side|box|ring of|explodes|explosion|5x5|3x3|half-circle)\b/i;
const RE_SINGLE = /\b(selected target|single target|a single|an adjacent enemy|a target|the target|your target|enemy target|the enemy|over time|condition)\b/i;
const RE_VERSION = /(?:weaker|strong(?:er)?|lesser|greater) version of (?:the )?([A-Z][\w' ]+?)(?: spell)?\.?$/;
const RE_AMIGO = /(specified player|target ally|not able to heal the caster)/i;
function esArea(efecto) {
    const t = limpiar(efecto).replace(/If no target is selected[^.]*\.?/i, '');
    if (!t) return null;
    if (RE_AREA.test(t)) return 1;
    if (RE_SINGLE.test(t)) return 0;
    return null;
}

async function main() {
    console.log('Bajando lista de spells…');
    const titulosSpells = await miembros('Instant Spells');
    const titulosRunas = [...new Set([
        ...(await miembros('Attack Runes')),
        ...(await miembros('Healing Runes')),
        ...(await miembros('Support Runes'))
    ])];
    const pags = await paginas([...new Set([...titulosSpells, ...titulosRunas])]);

    const spells = [];
    for (const t of titulosSpells) {
        const p = pags.get(t);
        if (!p || p.cats.includes('Deprecated')) continue;
        const ib = plantilla(p.texto, 'Infobox Spell');
        if (!ib) continue;
        if (/^yes$/i.test(limpiar(ib.passivespell))) continue; // pasivas (Gift of Life, etc.) no se lanzan
        if (/deprecated|unimplemented/i.test(ib.status || '')) continue;
        const sub = limpiar(ib.subclass).toLowerCase();
        const s = {
            n: (limpiar(ib.name) || t).replace(/ \((?:Spell|Item)\)$/, ''),
            w: limpiar(ib.words).toLowerCase() || null,
            voc: vocaciones(ib.voc),
            lvl: entero(ib.levelrequired),
            mana: entero(ib.mana),
            tipo: TIPO[sub] || 'soporte',
            el: elemento(ib.damagetype),
            area: sub === 'attack' || sub === 'healing' ? esArea(ib.effect) : null,
            cd: entero(ib.cooldown),
            bp: entero(ib.basepower)
        };
        const grp = limpiar(ib.secondarygroup);
        if (grp) s.grp = grp;
        if (sub === 'healing' && RE_AMIGO.test(limpiar(ib.effect))) s.amigo = 1; // cura a otro, no a uno mismo
        const ver = limpiar(ib.effect).match(RE_VERSION);
        if (ver) s._base = ver[1].trim();
        if (/^yes$/i.test(limpiar(ib.premium))) s.prem = 1;
        if (/^yes$/i.test(limpiar(ib.promotion))) s.promo = 1;
        if (/^yes$/i.test(limpiar(ib.wheelspell))) s.wheel = 1;
        if (!s.voc.length) continue;
        spells.push(s);
    }

    const runas = [];
    for (const t of titulosRunas) {
        const p = pags.get(t);
        if (!p || p.cats.includes('Deprecated')) continue;
        const ib = plantilla(p.texto, 'Infobox Object');
        if (!ib || !/runes/i.test(ib.objectclass || '')) continue;
        const prim = limpiar(ib.primarytype).toLowerCase();
        const tipo = prim.startsWith('attack') ? 'ataque' : prim.startsWith('healing') ? 'curacion' : 'soporte';
        const area = p.cats.includes('Area Runes') || /area runes/i.test(ib.secondarytype || '') ? 1 : (tipo === 'ataque' ? 0 : null);
        const r = {
            n: (limpiar(ib.name) || t).replace(/ \((?:Spell|Item)\)$/, ''),
            w: limpiar(ib.words).toLowerCase() || null,
            voc: vocaciones(ib.vocrequired),
            lvl: entero(ib.levelrequired),
            ml: entero(ib.mlrequired),
            tipo,
            el: elemento(ib.damagetype),
            area,
            bp: entero(ib.basepower)
        };
        if (!r.voc.length) continue;
        runas.push(r);
    }

    // Regla 4: "versión débil/fuerte de X" hereda el área de X
    for (const s of spells) {
        if (s._base) {
            const base = spells.find(o => o.n === s._base);
            if (s.area === null && base && base.area !== null) s.area = base.area;
            delete s._base;
        }
    }
    spells.sort((a, b) => (a.lvl ?? 0) - (b.lvl ?? 0) || a.n.localeCompare(b.n));
    runas.sort((a, b) => (a.lvl ?? 0) - (b.lvl ?? 0) || a.n.localeCompare(b.n));

    const out = {
        actualizado: new Date().toISOString().slice(0, 10),
        fuente: 'TibiaWiki (tibia.fandom.com, CC BY-SA): Category:Instant Spells (Infobox Spell) y Category:Attack/Healing/Support Runes (Infobox Object). "area" se deduce del texto del efecto (regla en scripts/datos/spells.mjs).',
        spells,
        runas
    };
    fs.mkdirSync(path.dirname(SALIDA), { recursive: true });
    fs.writeFileSync(SALIDA, JSON.stringify(out));
    const kb = (fs.statSync(SALIDA).size / 1024).toFixed(1);
    console.log(`OK: ${spells.length} spells, ${runas.length} runas → ${path.relative(RAIZ, SALIDA)} (${kb} KB)`);
    const sinArea = spells.filter(s => s.tipo === 'ataque' && s.area === null).map(s => s.n);
    if (sinArea.length) console.log('  Ataques sin dato de área:', sinArea.join(', '));
}

main().catch(e => { console.error(e); process.exit(1); });
