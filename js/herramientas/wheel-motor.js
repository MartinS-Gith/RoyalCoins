/* =========================================================
   Wheel of Destiny · lógica pura (sin DOM)
   Expone window.RTWheel para esta herramienta y la Guía de Build.

   Uso:
     await RTWheel.cargar();                       // baja /data/herramientas/wheel.json
     RTWheel.puntosPorLevel(600);                  // 550
     RTWheel.resumen('knight', { G50: 50, GT75: 75 });

   Una "asignación" es un objeto { idPorción: puntos } (ej. { G50: 50 })
   o un arreglo de 36 números en el orden de RTWheel.datos().porciones.
   ========================================================= */
(function (root) {
    'use strict';

    let DATA = null;
    let IDX = null; // id -> porción

    const api = {};

    /** Usa datos ya cargados (útil en Node o si la página ya tiene el JSON). */
    api.usar = function (datos) {
        DATA = datos;
        IDX = {};
        datos.porciones.forEach((p, k) => { IDX[p.id] = Object.assign({ k }, p); });
        return api;
    };
    api.datos = () => DATA;
    api.listo = () => !!DATA;

    /** Carga wheel.json una vez (usa RT.data si existe). */
    let promesa = null;
    api.cargar = function () {
        if (DATA) return Promise.resolve(DATA);
        if (!promesa) {
            const p = root.RT && root.RT.data ? root.RT.data('wheel')
                : fetch('/data/herramientas/wheel.json').then(r => { if (!r.ok) throw new Error('wheel.json ' + r.status); return r.json(); });
            promesa = p.then(d => { api.usar(d); return d; });
        }
        return promesa;
    };

    function req() {
        if (!DATA) throw new Error('RTWheel: datos no cargados. Llama primero a RTWheel.cargar() o RTWheel.usar(datos).');
    }

    /* ---------- Puntos ---------- */
    /** Puntos que da el level: 1 por cada level desde el 51 (level 1000 = 950). */
    api.puntosPorLevel = function (level) {
        const l = Math.floor(Number(level) || 0);
        const ini = DATA && DATA.reglas && DATA.reglas.nivelInicio ? DATA.reglas.nivelInicio : 51;
        return l >= ini ? l - (ini - 1) : 0;
    };

    /**
     * Puntos extra (scrolls, quest del Monk, Hunting Task Shop, mods de gemas).
     * extras = { scrolls: ['sc3','sc20'], monk: 10, task: 50, mods: 0 }
     */
    api.puntosExtra = function (extras, vocacion) {
        if (!extras || !DATA) return 0;
        let t = 0;
        for (const e of DATA.extras) {
            if (e.voc && vocacion && e.voc !== vocacion) continue;
            if (e.tipo === 'scroll') {
                if ((extras.scrolls || []).includes(e.id)) t += e.p;
            } else {
                const v = Math.max(0, Math.min(e.max, Math.floor(Number(extras[e.id]) || 0)));
                t += v;
            }
        }
        return t;
    };

    /** Total disponible: level + extras (la rueda se abre recién en el level 51). */
    api.puntosTotales = function (level, extras, vocacion) {
        const base = api.puntosPorLevel(level);
        if (!base) return 0;
        return base + api.puntosExtra(extras, vocacion);
    };

    /* ---------- Asignación ---------- */
    /** Normaliza a { id: puntos } con valores enteros dentro de la capacidad. */
    api.normalizar = function (asig) {
        req();
        const out = {};
        if (Array.isArray(asig)) {
            DATA.porciones.forEach((p, k) => {
                const v = Math.max(0, Math.min(p.cap, Math.floor(Number(asig[k]) || 0)));
                if (v) out[p.id] = v;
            });
        } else if (asig) {
            for (const id of Object.keys(asig)) {
                const p = IDX[id];
                if (!p) continue;
                const v = Math.max(0, Math.min(p.cap, Math.floor(Number(asig[id]) || 0)));
                if (v) out[id] = v;
            }
        }
        return out;
    };
    /** Arreglo compacto de 36 números (para links). */
    api.aArreglo = function (asig) {
        req();
        const a = api.normalizar(asig);
        return DATA.porciones.map(p => a[p.id] || 0);
    };
    api.usados = (asig) => Object.values(api.normalizar(asig)).reduce((s, v) => s + v, 0);
    api.llena = (asig, id) => !!IDX[id] && (asig[id] || 0) >= IDX[id].cap;
    api.porcion = (id) => (req(), IDX[id] ? Object.assign({}, IDX[id]) : null);

    /**
     * Porciones llenas "ancladas": se puede llegar a ellas desde una porción central (50)
     * llena pasando solo por porciones llenas y vecinas.
     */
    api.ancladas = function (asig) {
        req();
        const a = api.normalizar(asig);
        const ok = new Set();
        const cola = DATA.porciones.filter(p => p.cap === 50 && (a[p.id] || 0) >= p.cap).map(p => p.id);
        cola.forEach(id => ok.add(id));
        while (cola.length) {
            const id = cola.shift();
            for (const v of IDX[id].adj) {
                if (!ok.has(v) && (a[v] || 0) >= IDX[v].cap) { ok.add(v); cola.push(v); }
            }
        }
        return ok;
    };

    /**
     * Regla de vecindad (TibiaWiki: "as soon as they have filled an initial slice completely,
     * they are able to invest points into the adjacent slices"):
     * se puede invertir en una porción si es central (50) o si tiene una vecina llena y anclada.
     */
    api.accesibles = function (asig) {
        req();
        const anc = api.ancladas(asig);
        const ok = new Set();
        for (const p of DATA.porciones) {
            if (p.cap === 50 || p.adj.some(v => anc.has(v))) ok.add(p.id);
        }
        return ok;
    };
    api.puedeInvertir = (asig, id) => api.accesibles(asig).has(id);

    /** Porciones con puntos que ya no cumplen la regla de vecindad. */
    api.huerfanas = function (asig) {
        const a = api.normalizar(asig);
        const acc = api.accesibles(a);
        return Object.keys(a).filter(id => a[id] > 0 && !acc.has(id));
    };

    /** Quita puntos de las porciones huérfanas hasta que todo vuelve a ser válido. */
    api.podar = function (asig) {
        let a = api.normalizar(asig);
        const quitadas = [];
        for (let guard = 0; guard < 40; guard++) {
            const h = api.huerfanas(a);
            if (!h.length) break;
            h.forEach(id => { quitadas.push(id); delete a[id]; });
        }
        return { asig: a, quitadas };
    };

    /**
     * Suma puntos a una porción respetando capacidad, vecindad y puntos disponibles.
     * cant = número o 'llenar'. Devuelve { asig, cambio, motivo }.
     */
    api.agregar = function (asig, id, cant, disponibles) {
        req();
        const a = api.normalizar(asig);
        const p = IDX[id];
        if (!p) return { asig: a, cambio: 0, motivo: 'porcion' };
        if (!api.puedeInvertir(a, id)) return { asig: a, cambio: 0, motivo: 'vecindad' };
        const actual = a[id] || 0;
        const libre = p.cap - actual;
        if (libre <= 0) return { asig: a, cambio: 0, motivo: 'llena' };
        const quedan = Math.max(0, (disponibles === undefined || disponibles === null ? Infinity : disponibles) - api.usados(a));
        if (quedan <= 0) return { asig: a, cambio: 0, motivo: 'sin-puntos' };
        const pedir = cant === 'llenar' ? libre : Math.max(0, Math.floor(Number(cant) || 0));
        const cambio = Math.min(pedir, libre, quedan);
        if (cambio > 0) a[id] = actual + cambio;
        return { asig: a, cambio, motivo: cambio < pedir ? (quedan < pedir ? 'sin-puntos' : 'llena') : null };
    };

    /**
     * Resta puntos (cant = número o 'vaciar'). Si la porción deja de estar llena,
     * las que dependían de ella se vacían en cascada. Devuelve { asig, cambio, quitadas }.
     */
    api.quitar = function (asig, id, cant) {
        req();
        const a = api.normalizar(asig);
        const actual = a[id] || 0;
        if (!actual) return { asig: a, cambio: 0, quitadas: [] };
        const sacar = cant === 'vaciar' ? actual : Math.min(actual, Math.max(0, Math.floor(Number(cant) || 0)));
        if (actual - sacar > 0) a[id] = actual - sacar; else delete a[id];
        const r = api.podar(a);
        return { asig: r.asig, cambio: sacar, quitadas: r.quitadas };
    };

    /** Etapa (0..3) de una Revelation Perk según los puntos del dominio. */
    api.etapa = function (puntos) {
        const u = (DATA && DATA.reglas.umbrales) || [250, 500, 1000];
        let e = 0;
        u.forEach((x, k) => { if (puntos >= x) e = k + 1; });
        return e;
    };

    /**
     * Resumen completo de una build.
     * opts (opcional) = { level, extras } para calcular puntos disponibles.
     */
    api.resumen = function (vocacion, asignacion, opts) {
        req();
        const V = DATA.voc[vocacion];
        if (!V) throw new Error('RTWheel: vocación desconocida ' + vocacion);
        const a = api.normalizar(asignacion);
        const o = opts || {};
        const usados = api.usados(a);
        const disponibles = o.level !== undefined ? api.puntosTotales(o.level, o.extras, vocacion) : null;
        const huerfanas = api.huerfanas(a);
        const R = DATA.reglas;

        // Dedication
        const ded = { hp: 0, mana: 0, cap: 0, mit: 0 };
        const porDominio = { g: 0, r: 0, p: 0, b: 0 };
        const llenas = [];
        for (const p of DATA.porciones) {
            const pts = a[p.id] || 0;
            if (!pts) continue;
            porDominio[p.d] += pts;
            if (p.ded === 'hp' || p.ded === 'hm') ded.hp += pts * (DATA.ded.hp[vocacion] || 0);
            if (p.ded === 'mana' || p.ded === 'hm') ded.mana += pts * (DATA.ded.mana[vocacion] || 0);
            if (p.ded === 'cap') ded.cap += pts * (DATA.ded.cap[vocacion] || 0);
            if (p.ded === 'mit') ded.mit += pts * (R.mitPorPunto || 0);
            if (pts >= p.cap && !huerfanas.includes(p.id)) llenas.push(p.id);
        }
        ded.mit = Math.round(ded.mit * 1000) / 1000;

        // Conviction (solo porciones llenas y válidas)
        const cuenta = {};
        const fuentes = {};
        for (const id of llenas) {
            const k = V.conv[id];
            if (!k) continue;
            cuenta[k] = (cuenta[k] || 0) + 1;
            (fuentes[k] = fuentes[k] || []).push(id);
        }
        const augments = [];
        const pasivas = [];
        for (const k of Object.keys(cuenta)) {
            const perk = DATA.perks[k];
            if (!perk) continue;
            if (perk.t === 'aug') {
                const etapa = Math.min(2, cuenta[k]);
                augments.push({ clave: k, n: perk.n, etapa, efectos: perk.e.slice(0, etapa), porciones: fuentes[k] });
            } else if (perk.t === 'pas') {
                pasivas.push({ clave: k, n: perk.n, d: perk.d, porciones: fuentes[k] });
            }
        }
        augments.sort((x, y) => y.etapa - x.etapa || x.n.localeCompare(y.n));
        const gen = {
            manaLeech: Math.round((cuenta.mana_leech || 0) * (DATA.perks.mana_leech.v || 0) * 100) / 100,
            lifeLeech: Math.round((cuenta.life_leech || 0) * (DATA.perks.life_leech.v || 0) * 100) / 100,
            skill: (cuenta.skill || 0) * (DATA.perks.skill.v || 1),
            skillNombre: V.skill,
            vessel: { g: 0, r: 0, p: 0, b: 0 }
        };
        (fuentes.vessel || []).forEach(id => { gen.vessel[IDX[id].d]++; });

        // Revelation
        const revelacion = DATA.dominios.map(d => {
            const pts = porDominio[d.id];
            const etapa = api.etapa(pts);
            const id = V.rev[d.id];
            const perk = DATA.rev[id] || { n: 'sin dato', e: [[], [], []] };
            const sig = R.umbrales.find(u => pts < u);
            return {
                dominio: d.id, dominioNombre: d.n, id, n: perk.n, tipo: perk.tipo, puntos: pts, etapa,
                efectos: etapa ? perk.e[etapa - 1] : [], siguiente: sig || null, faltan: sig ? sig - pts : 0,
                bonus: etapa ? R.bonusRev[etapa - 1] : 0
            };
        });
        const bonusDanoCura = revelacion.reduce((s, r) => s + r.bonus, 0);

        return {
            vocacion, usados, disponibles,
            restantes: disponibles === null ? null : disponibles - usados,
            excedido: disponibles !== null && usados > disponibles,
            huerfanas, llenas, porDominio, ded, augments, pasivas, gen, revelacion, bonusDanoCura
        };
    };

    root.RTWheel = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
