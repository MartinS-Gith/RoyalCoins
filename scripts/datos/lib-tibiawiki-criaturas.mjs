// Utilidades compartidas por scripts/datos/criaturas.mjs y scripts/datos/hunts.mjs
// - Cliente educado para la API de MediaWiki de TibiaWiki (secuencial, pausas, reintentos, cache en os.tmpdir()).
// - Parser mínimo de wikitext (plantillas {{...}} con anidamiento, enlaces [[...]]).
// Sin dependencias npm. Node 18+ (fetch global).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export const API = 'https://tibia.fandom.com/api.php';
export const WIKI = 'https://tibia.fandom.com/wiki/';
const UA = 'tibia-tools-data-script/1.0';
const PAUSA_MS = 400;
const CACHE_DIR = path.join(os.tmpdir(), 'rt-datos-cache');
// Horas que vale la cache (RT_CACHE_HORAS=0 fuerza bajar todo de nuevo)
const CACHE_HORAS = process.env.RT_CACHE_HORAS !== undefined ? Number(process.env.RT_CACHE_HORAS) : 24;

const dormir = (ms) => new Promise(r => setTimeout(r, ms));
let ultimaPeticion = 0;
export const stats = { red: 0, cache: 0 };

/** GET a la API con cache en disco. params: objeto con los parámetros de la query. */
export async function api(params) {
    const qs = new URLSearchParams({ format: 'json', formatversion: '2', ...params });
    const url = API + '?' + qs.toString();
    const key = crypto.createHash('sha1').update(url).digest('hex');
    const file = path.join(CACHE_DIR, key + '.json');
    try {
        const st = fs.statSync(file);
        if ((Date.now() - st.mtimeMs) / 3.6e6 < CACHE_HORAS) {
            stats.cache++;
            return JSON.parse(fs.readFileSync(file, 'utf8'));
        }
    } catch (e) { /* sin cache */ }

    for (let intento = 1; ; intento++) {
        const espera = ultimaPeticion + PAUSA_MS - Date.now();
        if (espera > 0) await dormir(espera);
        ultimaPeticion = Date.now();
        let res;
        try {
            res = await fetch(url, { headers: { 'User-Agent': UA } });
        } catch (e) {
            if (intento >= 5) throw e;
            await dormir(2000 * intento);
            continue;
        }
        stats.red++;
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

/** Todos los títulos (namespace 0) de una categoría. */
export async function miembrosCategoria(cat) {
    const out = [];
    let cont = {};
    do {
        const j = await api({ action: 'query', list: 'categorymembers', cmtitle: 'Category:' + cat, cmnamespace: '0', cmlimit: '500', ...cont });
        for (const m of j.query.categorymembers) out.push(m.title);
        cont = j.continue ? { cmcontinue: j.continue.cmcontinue } : null;
    } while (cont);
    return out;
}

/** Wikitext de muchas páginas (50 por petición). Devuelve Map título -> wikitext. */
export async function contenidos(titulos, alAvanzar) {
    const out = new Map();
    for (let i = 0; i < titulos.length; i += 50) {
        const lote = titulos.slice(i, i + 50);
        const j = await api({ action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', titles: lote.join('|') });
        for (const p of j.query.pages) {
            if (p.missing || !p.revisions) continue;
            out.set(p.title, p.revisions[0].slots.main.content);
        }
        if (alAvanzar) alAvanzar(Math.min(i + 50, titulos.length), titulos.length);
    }
    return out;
}

/**
 * Resuelve títulos (normalización + redirecciones). Devuelve Map original -> { titulo, existe }.
 * prefijo: por ejemplo 'File:' (se agrega al consultar y se quita al devolver).
 */
export async function resolverTitulos(nombres, prefijo = '') {
    const out = new Map();
    const lista = [...new Set(nombres)];
    for (let i = 0; i < lista.length; i += 50) {
        const lote = lista.slice(i, i + 50);
        const j = await api({ action: 'query', redirects: '1', titles: lote.map(n => prefijo + n).join('|') });
        const q = j.query || {};
        const norm = new Map((q.normalized || []).map(x => [x.from, x.to]));
        const redir = new Map((q.redirects || []).map(x => [x.from, x.to]));
        const paginas = new Map((q.pages || []).map(p => [p.title, p]));
        for (const n of lote) {
            let t = prefijo + n;
            if (norm.has(t)) t = norm.get(t);
            const vistos = new Set();
            while (redir.has(t) && !vistos.has(t)) { vistos.add(t); t = redir.get(t); }
            const p = paginas.get(t);
            out.set(n, { titulo: prefijo && t.startsWith(prefijo) ? t.slice(prefijo.length) : t, existe: !!(p && !p.missing && !p.invalid) });
        }
    }
    return out;
}

/** Expande wikitext en el servidor (para plantillas como {{Next Update}}). */
export async function expandir(texto) {
    const j = await api({ action: 'expandtemplates', text: texto, prop: 'wikitext' });
    return (j.expandtemplates && j.expandtemplates.wikitext || '').trim();
}

/* ======================= Parser de wikitext ======================= */

/** Quita comentarios HTML, <noinclude>, <ref> y los parámetros {{{x|}}} de las plantillas. */
export function prelimpiar(t) {
    let s = String(t || '')
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<noinclude>[\s\S]*?<\/noinclude>/gi, '')
        .replace(/<ref[^>]*\/>/gi, '')
        .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '');
    // {{{1|}}} / {{{GetValue|}}} → vacío (repetido por si hay anidados)
    for (let k = 0; k < 3; k++) s = s.replace(/\{\{\{[^{}]*\}\}\}/g, '');
    return s;
}

/** Índice justo después del '}}' que cierra la plantilla que empieza en i (o -1). */
function finPlantilla(t, i) {
    let d = 0;
    for (let j = i; j < t.length - 1; ) {
        if (t[j] === '{' && t[j + 1] === '{') { d++; j += 2; }
        else if (t[j] === '}' && t[j + 1] === '}') { d--; j += 2; if (d === 0) return j; }
        else j++;
    }
    return -1;
}

/** Separa por '|' de primer nivel (fuera de {{ }} y [[ ]]). */
export function separar(inner) {
    const partes = [];
    let d = 0, l = 0, desde = 0;
    for (let j = 0; j < inner.length; j++) {
        const c = inner[j], c2 = inner[j + 1];
        if (c === '{' && c2 === '{') { d++; j++; }
        else if (c === '}' && c2 === '}') { d--; j++; }
        else if (c === '[' && c2 === '[') { l++; j++; }
        else if (c === ']' && c2 === ']') { l--; j++; }
        else if (c === '|' && d === 0 && l === 0) { partes.push(inner.slice(desde, j)); desde = j + 1; }
    }
    partes.push(inner.slice(desde));
    return partes;
}

const normNombre = (s) => String(s || '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase().replace(/^template:/, '');

/** Interpreta el interior de una plantilla (sin las llaves). */
export function parsearPlantilla(inner) {
    const partes = separar(inner);
    const nombre = partes.shift().trim();
    const params = {};
    const pos = [];
    for (const p of partes) {
        // Un '=' cuenta como separador solo si está antes de cualquier {{ o [[
        const eq = p.indexOf('=');
        const llave = p.search(/\{\{|\[\[/);
        if (eq > 0 && (llave === -1 || eq < llave)) {
            const k = p.slice(0, eq).trim();
            if (k && !/\s{2,}|\n/.test(k)) { params[k] = p.slice(eq + 1).trim(); continue; }
        }
        pos.push(p.trim());
    }
    return { nombre, params, pos };
}

/** Todas las apariciones (a cualquier profundidad) de las plantillas con ese nombre. */
export function plantillas(texto, ...nombres) {
    const buscados = new Set(nombres.map(normNombre));
    const out = [];
    const t = texto;
    for (let i = t.indexOf('{{'); i !== -1; i = t.indexOf('{{', i + 2)) {
        const fin = finPlantilla(t, i);
        if (fin === -1) continue;
        const inner = t.slice(i + 2, fin - 2);
        const corte = inner.search(/[|}]/);
        const nom = normNombre(corte === -1 ? inner : inner.slice(0, corte));
        if (buscados.has(nom)) out.push({ ...parsearPlantilla(inner), inicio: i, fin });
    }
    return out;
}

/** Texto plano corto a partir de wikitext (para ubicaciones). */
export function textoPlano(s) {
    let t = prelimpiar(s);
    // Plantillas de adentro hacia afuera
    for (let k = 0; k < 10 && /\{\{/.test(t); k++) {
        t = t.replace(/\{\{([^{}]*)\}\}/g, (m, inner) => {
            const p = parsearPlantilla(inner);
            const n = normNombre(p.nombre);
            if (n === 'ilink' || n === 'link' || n === 'nowrap') return p.pos[0] || '';
            if (n === 'icon') return '';
            return '';
        });
    }
    t = t
        .replace(/\[\[(?:file|image|category):[^\]]*\]\]/gi, '')
        .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2')
        .replace(/\[\[([^\]]*)\]\]/g, (m, a) => a.replace(/#.*$/, ''))
        .replace(/\[(?:https?:)?\/\/[^\s\]]+\s+([^\]]*)\]/g, '$1')
        .replace(/\[(?:https?:)?\/\/[^\]]*\]/g, '')
        .replace(/<br\s*\/?>/gi, ' ')
        .replace(/<[^>]+>/g, '')
        .replace(/'{2,}/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/^[*#:;]+\s*/gm, '')
        .replace(/\s+/g, ' ')
        .replace(/\(\s*\)/g, '')
        .replace(/\s+([,.;:)])/g, '$1')
        .replace(/([,;])\s*([,.;])/g, '$2')
        .replace(/\(\s+/g, '(')
        .trim()
        .replace(/^[,.;:]\s*/, '')
        .replace(/\s*[,;:]$/, '');
    return t;
}

/** Recorta a n caracteres en un límite de palabra, con "…". */
export function recortar(s, n = 160) {
    if (s.length <= n) return s;
    const corte = s.lastIndexOf(' ', n - 1);
    return s.slice(0, corte > n * 0.6 ? corte : n - 1).replace(/[\s,;:.(]+$/, '') + '…';
}

/** Primer entero de un texto ("600?" → 600, "1,900" → 1900). null si no hay. */
export function entero(v) {
    const m = String(v || '').replace(/(\d),(\d{3})/g, '$1$2').match(/-?\d+/);
    return m ? parseInt(m[0], 10) : null;
}

/**
 * Coordenadas del Mapper de TibiaWiki ("129.74|123.213|7|1") → "x,y,z:zoom" absoluto para tibiamaps.io.
 * El Mapper usa "bloque.offset" (x = bloque*256 + offset).
 */
export function coordsMapper(x, y, z, zoom) {
    const conv = (v) => {
        const s = String(v || '').trim();
        if (/^\d+\.\d+$/.test(s)) { const [a, b] = s.split('.'); return parseInt(a, 10) * 256 + parseInt(b, 10); }
        if (/^\d{4,5}$/.test(s)) return parseInt(s, 10);
        return null;
    };
    const X = conv(x), Y = conv(y), Z = parseInt(z, 10);
    if (X === null || Y === null || isNaN(Z) || Z < 0 || Z > 15) return null;
    if (X < 31000 || X > 34500 || Y < 30500 || Y > 33500) return null;
    let zm = parseInt(zoom, 10);
    if (isNaN(zm)) zm = 2;
    zm = Math.max(1, Math.min(4, zm));
    return `${X},${Y},${Z}:${zm}`;
}

/** Busca las primeras coordenadas en un wikitext: {{Mapper Coords}} o enlaces Mapper?coords=... */
export function buscarCoords(texto) {
    for (const p of plantillas(texto, 'Mapper Coords')) {
        const x = p.params.x || p.pos[0], y = p.params.y || p.pos[1], z = p.params.z || p.pos[2], zoom = p.params.zoom || p.pos[3];
        const c = coordsMapper(x, y, z, zoom);
        if (c) return c;
    }
    const m = String(texto).match(/Mapper\?coords=(\d+\.\d+)[,-](\d+\.\d+)[,-](\d+)(?:[,-](\d+))?/);
    if (m) return coordsMapper(m[1], m[2], m[3], m[4]);
    return null;
}

export function hoy() {
    return new Date().toISOString().slice(0, 10);
}

export function escribirJSON(ruta, obj) {
    fs.mkdirSync(path.dirname(ruta), { recursive: true });
    const txt = JSON.stringify(obj);
    fs.writeFileSync(ruta, txt);
    return Buffer.byteLength(txt);
}
