/* =========================================================
   Motor de la Guía de Build (lógica pura, sin DOM ni dependencias)
   Expone window.RTBuild — lo usan la Guía de Build y scripts/builds/revisar.mjs.

   Uso:
     RTBuild.tramoDe(623)                       // → 600 (el nivel se elige en tramos de 50)
     const an = RTBuild.analizar(hunt, criPorNombre, excluir)
     RTBuild.efectividad(an, 'ice')             // → % de daño de hielo, ponderado por frecuencia
     RTBuild.ajustesPara(revisadas, huntId, 'knight', 600, 'sword')  // correcciones a mano
   ========================================================= */
(function () {
    'use strict';

    const ELEMENTOS = ['physical', 'fire', 'ice', 'energy', 'earth', 'death', 'holy'];

    /* ---------------- Tramos de nivel ---------------- */
    const TRAMO_MAX = 2000;
    const TRAMO_DEF = 150;
    const TRAMOS = [8];
    for (let t = 50; t <= TRAMO_MAX; t += 50) TRAMOS.push(t);

    /** Inicio del tramo de 50 que contiene n (623 → 600; < 50 → 8; > 2000 → 2000; inválido → 150). */
    function tramoDe(n) {
        const v = parseInt(n, 10);
        if (!Number.isFinite(v)) return TRAMO_DEF;
        if (v < 50) return 8;
        if (v >= TRAMO_MAX) return TRAMO_MAX;
        return Math.floor(v / 50) * 50;
    }

    /** "600–649", "8–49", "2000+" */
    function etiquetaTramo(t) {
        if (t >= TRAMO_MAX) return TRAMO_MAX + '+';
        if (t < 50) return t + '–49';
        return t + '–' + (t + 49);
    }

    /* ---------------- Análisis de la hunt ---------------- */
    /** Peso de cada criatura según su ocurrencia en el Bestiary (sin dato = Common). */
    const PESO_OCUR = { Common: 1, Uncommon: 0.5, Rare: 0.2, 'Very Rare': 0.05 };
    const peso = (c) => (c.ocur in PESO_OCUR ? PESO_OCUR[c.ocur] : 1);

    /**
     * Debilidades y daño recibido de una hunt, ponderados por frecuencia.
     * Fuera del análisis: bosses, criaturas de hunt.ocasionales (secciones de bosses/raras) y las de `excluir`.
     * Una criatura sin dato de un elemento cuenta como 100%.
     * → { cs, debil: { el: { prom, peso } | null }, recibido: [{ el, pct }], ranking, mejor }
     */
    function analizar(hunt, criPorNombre, excluir) {
        const fuera = new Set([...(hunt.ocasionales || []), ...(excluir || [])]);
        const cs = (hunt.criaturas || [])
            .filter(n => !fuera.has(n))
            .map(n => criPorNombre.get(n))
            .filter(c => c && !c.boss);
        const total = cs.reduce((s, c) => s + peso(c), 0);

        const debil = {};
        for (const el of ELEMENTOS) {
            if (!total) { debil[el] = null; continue; }
            let suma = 0, conDato = 0;
            for (const c of cs) {
                const v = c.mod && typeof c.mod[el] === 'number' ? c.mod[el] : null;
                suma += peso(c) * (v === null ? 100 : v);
                if (v !== null) conDato += peso(c);
            }
            debil[el] = { prom: suma / total, peso: conDato / total };
        }

        const ataque = {};
        for (const c of cs) for (const el of new Set(c.ataca || [])) if (ELEMENTOS.includes(el)) ataque[el] = (ataque[el] || 0) + peso(c);
        const recibido = Object.keys(ataque).map(el => ({ el, pct: ataque[el] / total })).sort((a, b) => b.pct - a.pct);

        const ranking = ELEMENTOS.filter(el => debil[el] && debil[el].peso >= 0.5)
            .sort((a, b) => debil[b].prom - debil[a].prom);
        return { cs, debil, recibido, ranking, mejor: ranking[0] || 'physical' };
    }

    /** % de daño de un elemento contra la hunt (100 si no hay datos). */
    function efectividad(an, el) {
        const d = an && an.debil && an.debil[el || 'physical'];
        return d ? d.prom : 100;
    }

    /* ---------------- Builds revisadas a mano ---------------- */
    function datosHunt(revisadas, huntId) {
        return (revisadas && revisadas.hunts && revisadas.hunts[huntId]) || null;
    }

    /** ¿La hunt + vocación fue revisada a mano? (todos sus tramos, tipos de arma y modos) */
    function revision(revisadas, huntId, voc) {
        const h = datosHunt(revisadas, huntId);
        const revisada = !!(h && (h.revisadas || []).includes(voc));
        return { revisada, nota: revisada && h.nota ? h.nota : null };
    }

    /** Ajustes a mano que aplican a esta hunt, vocación, tramo y (si se da) tipo de arma, mezclados en orden. */
    function ajustesPara(revisadas, huntId, voc, tramo, tipoArma) {
        const out = { excluir: [], piezas: {} };
        const h = datosHunt(revisadas, huntId);
        for (const a of (h && h.ajustes) || []) {
            if (a.voc && a.voc !== voc) continue;
            if (tramo < (a.desde || 0) || tramo > (a.hasta == null ? Infinity : a.hasta)) continue;
            if (a.tipo && a.tipo !== tipoArma) continue;
            if (a.arma) out.arma = a.arma;
            if (a.elementoArma) out.elementoArma = a.elementoArma;
            if (a.nota) out.nota = a.nota;
            if (a.excluir) out.excluir.push(...a.excluir);
            if (a.piezas) Object.assign(out.piezas, a.piezas);
        }
        return out;
    }

    window.RTBuild = {
        ELEMENTOS, TRAMOS, PESO_OCUR,
        tramoDe, etiquetaTramo, analizar, efectividad, revision, ajustesPara
    };
})();
