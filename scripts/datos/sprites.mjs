// Descarga los sprites (GIF) que usan las herramientas desde el CDN oficial de Tibia
// (static.tibia.com). TibiaWiki no permite bajar sus imágenes con scripts.
//
// Uso: node scripts/datos/sprites.mjs [--solo criaturas|items] [--bosses] [--max N]
//
// - Criaturas: la lista de la Library de tibia.com (vía api.tibiadata.com) trae la imagen
//   de cada criatura del Bestiary; las que no están en la Library quedan sin sprite.
// - Items: se busca el itemid en TibiaWiki (API) y se baja la imagen del Char Bazaar.
// Se guardan en img/sprites/<tipo>/<Archivo>.gif con el nombre que arma RT.spriteFile()
// (js/herramientas/comun.js). Lo que ya existe no se vuelve a bajar.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DATA = path.join(RAIZ, 'data', 'herramientas');
const SALIDA = path.join(RAIZ, 'img', 'sprites');
const CACHE = path.join(os.tmpdir(), 'rt-datos-cache', 'sprites');
const WIKI_API = 'https://tibia.fandom.com/api.php';
const UA = { 'User-Agent': 'tibia-tools-data-script/1.0' };
const args = process.argv.slice(2);
const SOLO = args.includes('--solo') ? args[args.indexOf('--solo') + 1] : null;
const MAX = args.includes('--max') ? Number(args[args.indexOf('--max') + 1]) : Infinity;
const CON_BOSSES = args.includes('--bosses');

fs.mkdirSync(CACHE, { recursive: true });
const espera = (ms) => new Promise(r => setTimeout(r, ms));
const archivo = (n) => String(n || '').trim().replace(/\s+/g, '_').replace(/[\\/:*?"<>|]/g, '') + '.gif';
const leer = (f) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch { return null; } };
const raza = (n) => String(n).toLowerCase().replace(/[^a-z0-9]/g, '');

async function getJSON(url, intento = 1) {
    const r = await fetch(url, { headers: UA });
    if ((r.status === 429 || r.status >= 500) && intento < 5) { await espera(2000 * intento); return getJSON(url, intento + 1); }
    if (!r.ok) throw new Error(r.status + ' ' + url);
    return r.json();
}

function esImagen(buf) {
    const h = buf.subarray(0, 4).toString('latin1');
    return h.startsWith('GIF8') || h.startsWith('\x89PNG');
}

const stats = { nuevos: 0, ya: 0, sin: 0, malos: 0, bytes: 0 };
async function bajar(url, destinos) {
    destinos = destinos.filter(d => !fs.existsSync(d));
    if (!destinos.length) { stats.ya++; return; }
    try {
        const r = await fetch(url, { headers: UA });
        if (!r.ok) { stats.sin++; return; }
        const buf = Buffer.from(await r.arrayBuffer());
        if (!esImagen(buf) || buf.length > 512 * 1024) { stats.malos++; return; }
        for (const d of destinos) fs.writeFileSync(d, buf);
        stats.nuevos++; stats.bytes += buf.length;
    } catch { stats.sin++; }
    await espera(100);
}

/* ---------------- Criaturas ---------------- */
async function criaturas() {
    const datos = leer('criaturas.json');
    if (!datos) return console.log('Falta criaturas.json');
    const dir = path.join(SALIDA, 'criaturas');
    fs.mkdirSync(dir, { recursive: true });
    const lista = (await getJSON('https://api.tibiadata.com/v4/creatures')).creatures.creature_list;
    // La Library usa nombres en plural ("Pirate Cooks") y códigos de raza que no siempre calzan
    // con el nombre ("cook"), así que se prueba por código y por las formas plurales del nombre.
    const porRaza = new Map(lista.map(c => [c.race, c.image_url]));
    const porPlural = new Map(lista.map(c => [raza(c.name), c.image_url]));
    const plurales = (n) => {
        const out = [n + 's', n + 'es', n.replace(/y$/i, 'ies'), n.replace(/f$/i, 'ves'), n.replace(/fe$/i, 'ves'),
            n.replace(/man$/i, 'men'), n.replace(/mouse$/i, 'mice'), n.replace(/us$/i, 'i'), n, n.replace(/ of /i, 's of ')];
        return out.map(raza);
    };
    const buscar = (n) => porRaza.get(raza(n)) || plurales(n).map(p => porPlural.get(p)).find(Boolean);
    let pedidos = 0, sinLibrary = 0, n = 0;
    for (const c of datos.criaturas) {
        if (c.boss && !CON_BOSSES) continue;
        pedidos++;
        const url = buscar(c.n);
        if (!url) { sinLibrary++; continue; }
        if (n++ >= MAX) break;
        const destinos = [path.join(dir, c.img || archivo(c.n))];
        if (c.img && c.img !== archivo(c.n)) destinos.push(path.join(dir, archivo(c.n)));
        await bajar(url, destinos);
    }
    console.log(`criaturas: ${pedidos} pedidas, ${sinLibrary} no están en la Library de tibia.com`);
}

/* ---------------- Items ---------------- */
function itemsPedidos() {
    const m = new Map(); // nombre -> Set(archivos locales)
    const add = (n, img) => {
        if (!n) return;
        if (!m.has(n)) m.set(n, new Set());
        m.get(n).add(archivo(n));
        if (img) m.get(n).add(img);
    };
    const equipo = leer('equipo.json');
    if (equipo) for (const it of equipo.items || []) add(it.n, it.img);
    const prof = leer('proficiency.json');
    if (prof) for (const a of prof.armas || prof.weapons || []) add(a.n || a.nombre, a.img);
    const imbu = leer('imbuements.json');
    if (imbu) for (const im of imbu.imbuements || []) for (const t of im.tiers || []) for (const [mat] of t.mats || []) add(mat);
    const loot = leer('loot.json');
    if (loot) for (const lista of Object.values(loot.loot || {})) for (const [item] of lista) add(item);
    return m;
}

async function itemIds(nombres) {
    const cacheFile = path.join(CACHE, 'itemids.json');
    const cache = fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, 'utf8')) : {};
    const faltan = nombres.filter(n => !(n in cache));
    for (let i = 0; i < faltan.length; i += 50) {
        const lote = faltan.slice(i, i + 50);
        const q = new URLSearchParams({ action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', redirects: '1', format: 'json', formatversion: '2', titles: lote.join('|') });
        const j = await getJSON(WIKI_API + '?' + q);
        const alias = new Map();
        for (const x of [...(j.query.normalized || []), ...(j.query.redirects || [])]) alias.set(x.to, x.from);
        const original = (t) => { let o = t; const vistos = new Set(); while (alias.has(o) && !vistos.has(o)) { vistos.add(o); o = alias.get(o); } return o; };
        for (const p of j.query.pages || []) {
            const txt = p.revisions && p.revisions[0] && p.revisions[0].slots.main.content || '';
            const mm = txt.match(/\|\s*itemid\s*=\s*(\d+)/i);
            cache[original(p.title)] = mm ? Number(mm[1]) : null;
            cache[p.title] = mm ? Number(mm[1]) : null;
        }
        for (const n of lote) if (!(n in cache)) cache[n] = null;
        fs.writeFileSync(cacheFile, JSON.stringify(cache));
        await espera(400);
    }
    return cache;
}

async function items() {
    const dir = path.join(SALIDA, 'items');
    fs.mkdirSync(dir, { recursive: true });
    const pedidos = itemsPedidos();
    const nombres = [...pedidos.keys()];
    console.log(`items: ${nombres.length} pedidos, buscando itemid en TibiaWiki…`);
    const ids = await itemIds(nombres);
    let sinId = 0, n = 0;
    for (const nombre of nombres) {
        const id = ids[nombre];
        if (!id) { sinId++; continue; }
        if (n++ >= MAX) break;
        await bajar(`https://static.tibia.com/images/charactertrade/objects/${id}.gif`, [...pedidos.get(nombre)].map(f => path.join(dir, f)));
    }
    console.log(`items: ${sinId} sin itemid en la wiki`);
}

if (!SOLO || SOLO === 'criaturas') await criaturas();
if (!SOLO || SOLO === 'items') await items();
console.log(`Listo: ${stats.nuevos} nuevos (${(stats.bytes / 1048576).toFixed(1)} MB), ${stats.ya} ya estaban, ${stats.sin} sin imagen, ${stats.malos} descartados.`);
