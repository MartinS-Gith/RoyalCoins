/* =========================================================
   Motor del Optimizador de Charms (lógica pura, sin DOM)
   Expone window.RTCharms. Lo usan /herramientas/optimizador-de-charms
   y la Guía de Build.

   Uso:
     RTCharms.recomendar({
       criaturas: [{ n: 'Hydra', kills: 120 }, { n: 'Serpent Spawn', kills: 80 }],
       charms: { Wound: 3, Zap: 2, Overpower: 1 },   // o [{n, tier}] o ['Wound', ...] (tier 1)
       hp: 2500, mana: 900, level: 250,              // tu vida/maná máximos y tu level (para topes)
       limite: Infinity,                             // charms activos máximos (2 Free, 6 Premium)
       datos: { charms: <charms.json>, criaturas: <criaturas.json> }
     }) → { asignacion, total, tabla, menores, avisos }

   Modelo (datos de TibiaWiki, ver charms.json):
     daño por activación = base del charm (ej. 5% de la vida máx. de la criatura, 5% de TU vida máx.
       para Overpower, 2,5% de TU maná máx. para Overflux), limitado por su tope (2 × level o
       8% de la vida de la criatura) y multiplicado por el % que recibe la criatura de ese elemento
       (Overpower/Overflux ignoran resistencias).
     daño esperado por ataque = probabilidad del tier × daño por activación.
     % de tus golpes en la criatura ≈ kills × vida / Σ(kills × vida)  (suponiendo daño por golpe parecido).
     valor = % de golpes × daño esperado por ataque  → "daño extra promedio por cada ataque de la hunt".
   Asignación: emparejamiento de peso máximo (caminos de aumento más cortos = óptimo exacto),
   con un charm Major por criatura, cada charm en una sola criatura y a lo más `limite` charms.
   ========================================================= */
(function (root) {
    'use strict';

    const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
    const EPS = 1e-9;

    function listaCharms(datos) {
        const d = datos && datos.charms;
        if (!d) return [];
        return Array.isArray(d) ? d : (d.charms || []);
    }

    function indiceCriaturas(datos) {
        const d = datos && datos.criaturas;
        const m = new Map();
        if (!d) return m;
        if (d instanceof Map) { for (const c of d.values()) m.set(norm(c.n), c); return m; }
        const arr = Array.isArray(d) ? d : (d.criaturas || []);
        for (const c of arr) m.set(norm(c.n), c);
        return m;
    }

    /** ¿El charm hace daño por ataque y se puede comparar? (excluye Carnage, que es al matar y en área) */
    const esDanoPorAtaque = (ch) => !!(ch && ch.dano && !ch.dano.alMatar && Array.isArray(ch.prob));

    /** Normaliza la entrada de charms del usuario a [{charm, tier}] (tier 1..3). */
    function charmsDelUsuario(entrada, catalogo) {
        const porNombre = new Map(catalogo.map(c => [norm(c.n), c]));
        const out = [];
        const add = (n, t) => {
            const ch = porNombre.get(norm(n));
            const tier = Math.max(0, Math.min(3, Math.round(Number(t) || 0)));
            if (ch && tier > 0 && !out.some(x => x.charm === ch)) out.push({ charm: ch, tier });
        };
        if (!entrada) return null;
        if (Array.isArray(entrada)) {
            for (const e of entrada) {
                if (typeof e === 'string') add(e, 1);
                else if (e) add(e.n || e.charm || e.nombre, e.tier === undefined ? 1 : e.tier);
            }
        } else if (typeof entrada === 'object') {
            for (const [n, t] of Object.entries(entrada)) add(n, t === true ? 1 : t);
        }
        return out;
    }

    /**
     * Daño de UNA activación del charm sobre la criatura.
     * ctx: { hp, mana, level }
     * → { dano, bruto, mod, modDesc, tope, nd }  (nd = motivo si no se puede calcular)
     */
    function danoActivacion(ch, c, ctx) {
        const d = ch.dano;
        const r = { dano: 0, bruto: 0, mod: 100, modDesc: false, tope: false, nd: null };
        if (!d) { r.nd = 'no hace daño'; return r; }
        if (d.base === 'hpCriatura') {
            if (!(c.hp > 0)) { r.nd = 'sin vida en la wiki'; return r; }
            r.bruto = c.hp * d.pct / 100;
        } else if (d.base === 'hpPropio') {
            if (!(ctx.hp > 0)) { r.nd = 'falta tu vida máxima'; return r; }
            r.bruto = ctx.hp * d.pct / 100;
        } else if (d.base === 'manaPropio') {
            if (!(ctx.mana > 0)) { r.nd = 'falta tu maná máximo'; return r; }
            r.bruto = ctx.mana * d.pct / 100;
        } else { r.nd = 'modelo desconocido'; return r; }

        let x = r.bruto;
        if (d.topeNivel && ctx.level > 0 && x > ctx.level * d.topeNivel) { x = ctx.level * d.topeNivel; r.tope = true; }
        if (d.topeHpCriatura) {
            if (!(c.hp > 0)) { r.nd = 'sin vida en la wiki (para el tope)'; return r; }
            const cap = c.hp * d.topeHpCriatura / 100;
            if (x > cap) { x = cap; r.tope = true; }
        }
        if (!d.ignoraRes) {
            const m = c.mod && typeof c.mod[d.el] === 'number' ? c.mod[d.el] : null;
            if (m === null) { r.modDesc = true; r.mod = 100; } else r.mod = m;
        }
        r.dano = x * r.mod / 100;
        return r;
    }

    /**
     * Emparejamiento de peso máximo con a lo más K pares.
     * W[i][j] > 0 = valor del par (fila i = criatura, columna j = charm); <= 0 = no permitido.
     * Caminos de aumento más cortos (Bellman-Ford) sobre el grafo residual: cada aumento
     * da el óptimo para ese tamaño, así que parar en K (o cuando ya no suma) es óptimo.
     */
    function emparejar(W, K, sinFila, sinCol) {
        const R = W.length, C = R ? W[0].length : 0;
        const S = 0, T = R + C + 1, V = R + C + 2;
        const ady = Array.from({ length: V }, () => []);
        const aristas = [];
        const arista = (u, v, costo) => {
            ady[u].push(aristas.length); aristas.push({ u, v, cap: 1, costo });
            ady[v].push(aristas.length); aristas.push({ u: v, v: u, cap: 0, costo: -costo });
        };
        for (let i = 0; i < R; i++) if (i !== sinFila) arista(S, 1 + i, 0);
        for (let j = 0; j < C; j++) if (j !== sinCol) arista(1 + R + j, T, 0);
        for (let i = 0; i < R; i++) {
            if (i === sinFila) continue;
            for (let j = 0; j < C; j++) {
                if (j === sinCol || !(W[i][j] > EPS)) continue;
                arista(1 + i, 1 + R + j, -W[i][j]);
            }
        }
        let total = 0, k = 0;
        const lim = Math.min(K === undefined ? Infinity : K, R, C);
        while (k < lim) {
            const dist = new Array(V).fill(Infinity), prev = new Array(V).fill(-1);
            dist[S] = 0;
            for (let it = 0; it < V; it++) {
                let cambio = false;
                for (let e = 0; e < aristas.length; e++) {
                    const a = aristas[e];
                    if (a.cap > 0 && dist[a.u] + a.costo < dist[a.v] - EPS) { dist[a.v] = dist[a.u] + a.costo; prev[a.v] = e; cambio = true; }
                }
                if (!cambio) break;
            }
            if (!(dist[T] < -EPS)) break; // ya no hay ganancia
            for (let v = T; v !== S; v = aristas[prev[v]].u) { aristas[prev[v]].cap -= 1; aristas[prev[v] ^ 1].cap += 1; }
            total -= dist[T];
            k++;
        }
        const pares = [];
        for (let i = 0; i < R; i++) {
            for (const e of ady[1 + i]) {
                const a = aristas[e];
                if (e % 2 === 0 && a.v > R && a.v <= R + C && a.cap === 0) pares.push([i, a.v - 1 - R]);
            }
        }
        return { total, pares };
    }

    function recomendar(opts) {
        opts = opts || {};
        const datos = opts.datos || {};
        const catalogo = listaCharms(datos);
        const idx = indiceCriaturas(datos);
        const ctx = { hp: Number(opts.hp) || 0, mana: Number(opts.mana) || 0, level: Number(opts.level) || 0 };
        const limite = opts.limite === undefined || opts.limite === null || opts.limite === '' ? Infinity : Math.max(0, Number(opts.limite));
        const avisos = [];

        // ---- Charms del usuario ----
        let usuario = charmsDelUsuario(opts.charms, catalogo);
        let supuestoCharms = false;
        if (!usuario) {
            usuario = catalogo.filter(esDanoPorAtaque).map(ch => ({ charm: ch, tier: 1 }));
            supuestoCharms = true;
            avisos.push('No indicaste tus charms: se supone que tienes todos los charms de daño en tier I.');
        }
        const mayores = usuario.filter(u => esDanoPorAtaque(u.charm));
        const menoresUsuario = usuario.filter(u => u.charm.tipo === 'Minor');
        if (!mayores.length) avisos.push('No tienes charms de daño marcados.');
        if (!ctx.level) avisos.push('Sin level no se aplica el tope de 2 × level de los charms elementales.');
        if (mayores.some(u => u.charm.dano.base === 'hpPropio') && !ctx.hp) avisos.push('Overpower necesita tu vida máxima.');
        if (mayores.some(u => u.charm.dano.base === 'manaPropio') && !ctx.mana) avisos.push('Overflux necesita tu maná máximo.');

        // ---- Criaturas ----
        const vistos = new Set();
        const filas = [];
        const fuera = [];
        for (const e of (opts.criaturas || [])) {
            const nombre = typeof e === 'string' ? e : (e && e.n);
            if (!nombre) continue;
            const c = idx.get(norm(nombre));
            if (!c) { fuera.push({ n: nombre, motivo: 'no está en la lista de criaturas' }); continue; }
            if (vistos.has(c.n)) {
                const f = filas.find(x => x.c === c);
                if (f && e.kills > 0) f.kills += Number(e.kills);
                continue;
            }
            vistos.add(c.n);
            if (c.boss) { fuera.push({ n: c.n, motivo: 'es boss (sin Bestiary, no lleva charms)' }); continue; }
            if (!(c.hp > 0)) { fuera.push({ n: c.n, motivo: 'la wiki no trae su vida' }); continue; }
            filas.push({ c, kills: Number(e && e.kills) > 0 ? Number(e.kills) : 0 });
        }
        const conKills = filas.some(f => f.kills > 0);
        if (conKills && filas.some(f => !f.kills)) avisos.push('Algunas criaturas no tienen kills: cuentan como 0 golpes.');
        const pesos = filas.map(f => (conKills ? f.kills : 1) * f.c.hp);
        const sumaPeso = pesos.reduce((a, b) => a + b, 0) || 1;

        // ---- Tabla criatura × charm ----
        const celdas = filas.map((f, i) => mayores.map(u => {
            const a = danoActivacion(u.charm, f.c, ctx);
            const prob = u.charm.prob[u.tier - 1];
            const share = pesos[i] / sumaPeso;
            const esperado = a.nd ? 0 : (prob / 100) * a.dano;
            return {
                valor: share * esperado, esperado, dano: a.dano, bruto: a.bruto, prob,
                mod: a.mod, modDesc: a.modDesc, tope: a.tope, nd: a.nd, asignado: false, delta: null
            };
        }));
        const W = celdas.map(fila => fila.map(x => x.valor));
        const K = Math.min(limite, mayores.length);
        const opt = emparejar(W, K);

        for (const [i, j] of opt.pares) celdas[i][j].asignado = true;

        // Costo de cambiar: para las 3 mejores celdas no asignadas de cada criatura,
        // cuánto baja el total si fuerzas ese par (y el resto se reacomoda de forma óptima).
        if (K > 0) {
            filas.forEach((f, i) => {
                const orden = celdas[i].map((x, j) => [x.valor, j]).filter(([v, j]) => v > EPS && !celdas[i][j].asignado)
                    .sort((a, b) => b[0] - a[0]).slice(0, 3);
                for (const [v, j] of orden) {
                    const resto = emparejar(W, K - 1, i, j);
                    celdas[i][j].delta = v + resto.total - opt.total;
                }
            });
        }

        const asignacion = opt.pares.map(([i, j]) => {
            const x = celdas[i][j], u = mayores[j];
            return {
                criatura: filas[i].c.n, charm: u.charm.n, tier: u.tier, valor: x.valor, esperado: x.esperado,
                dano: x.dano, prob: x.prob, share: pesos[i] / sumaPeso, modDesc: x.modDesc, tope: x.tope, el: u.charm.dano.el,
                ignoraRes: !!u.charm.dano.ignoraRes
            };
        }).sort((a, b) => b.valor - a.valor);

        // ---- Charms Minor de leech: en las criaturas que más golpeas ----
        const menores = [];
        const leech = menoresUsuario.filter(u => u.charm.g === 'leech');
        let libres = Math.max(0, limite - asignacion.length);
        const ordenShare = filas.map((f, i) => i).sort((a, b) => pesos[b] - pesos[a]);
        leech.forEach((u, k) => {
            if (libres <= 0 || k >= ordenShare.length) return;
            const i = ordenShare[k];
            menores.push({ charm: u.charm.n, tier: u.tier, criatura: filas[i].c.n, share: pesos[i] / sumaPeso, valorTier: u.charm.v ? u.charm.v[u.tier - 1] : null });
            libres--;
        });

        return {
            asignacion,
            total: opt.total,
            limite,
            supuestoCharms,
            conKills,
            tabla: {
                criaturas: filas.map((f, i) => ({ n: f.c.n, img: f.c.img, hp: f.c.hp, exp: f.c.exp, kills: f.kills, share: pesos[i] / sumaPeso, mod: f.c.mod || {}, dif: f.c.dif || null })),
                charms: mayores.map(u => ({ n: u.charm.n, tier: u.tier, prob: u.charm.prob[u.tier - 1], el: u.charm.dano.el, base: u.charm.dano.base, ignoraRes: !!u.charm.dano.ignoraRes })),
                celdas
            },
            menores,
            fuera,
            avisos
        };
    }

    root.RTCharms = { recomendar, danoActivacion, emparejar, esDanoPorAtaque, charmsDelUsuario, norm };
})(typeof window !== 'undefined' ? window : globalThis);
