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

    /* ---------------- Spells de los mages ---------------- */
    const ELEM_SPELLS = { sorcerer: ['fire', 'energy', 'death'], druid: ['ice', 'earth'] };

    /** Elemento de los spells de ataque que más le duele a la hunt (null si la vocación no elige). */
    function elementoSpells(an, voc) {
        const els = ELEM_SPELLS[voc];
        if (!els) return null;
        let mejor = null;
        for (const el of els) {
            const pct = efectividad(an, el);
            if (!mejor || pct > mejor.pct) mejor = { el, pct };
        }
        return mejor;
    }

    /** "magic level +4, ice magic level +1" → { ml: 4, ice: 1 } */
    function bonusMagicos(atr) {
        const out = { ml: 0 };
        const re = /(?:\b(fire|ice|energy|earth|death|holy|healing)\s+)?magic level\s*([+-]\s*\d+)/gi;
        let m;
        while ((m = re.exec(String(atr || '')))) {
            const v = parseInt(m[2].replace(/\s+/g, ''), 10);
            if (m[1]) out[m[1].toLowerCase()] = (out[m[1].toLowerCase()] || 0) + v;
            else out.ml += v;
        }
        return out;
    }

    /** "distance fighting +3" → 3 */
    function bonusSkill(atr, skill) {
        const m = String(atr || '').match(new RegExp(skill + '\\s*([+-]\\s*\\d+)', 'i'));
        return m ? parseInt(m[1].replace(/\s+/g, ''), 10) : 0;
    }

    /* ---------------- Munición del paladin ---------------- */
    /** Munición física de uso común por nivel requerido (TibiaWiki). Diamond Arrow pega en área. */
    const MUNICION = {
        arrow: [[0, 'Arrow'], [20, 'Sniper Arrow'], [30, 'Tarsal Arrow'], [40, 'Onyx Arrow'], [90, 'Crystalline Arrow'], [150, 'Diamond Arrow']],
        bolt: [[0, 'Bolt'], [30, 'Piercing Bolt'], [55, 'Power Bolt'], [70, 'Drill Bolt'], [90, 'Prismatic Bolt'], [150, 'Spectral Bolt']]
    };
    const MUNICION_AREA = new Set(['Diamond Arrow']);

    function municionPara(arma, level) {
        const tipo = arma && (arma.sub === 'bow' ? 'arrow' : arma.sub === 'crossbow' ? 'bolt' : null);
        if (!tipo) return null;
        let elegida = null;
        for (const [lvl, n] of MUNICION[tipo]) if (lvl <= (level || 0)) elegida = n;
        return elegida;
    }

    /* ---------------- Arma ---------------- */
    /**
     * Mejores armas para la hunt según la vocación (top 4: [{ a, pts, ef }]).
     * `armas` ya viene filtrada por vocación, nivel, tipo y manos (RTProficiency.armasPara).
     *   knight:   daño efectivo = atk físico × %físico + atk elemental × %elemento (desempate: slots, luego nivel menor)
     *   paladin:  el elemento lo pone la munición: nivel, slots y bonus de distance
     *   mages:    bonus de magic level + magic level del elemento recomendado para sus spells
     *   monk:     atk × % del elemento del bond
     * Con ajuste a mano: `elementoArma` filtra (si hay armas de ese elemento) y `arma` va primera.
     */
    function elegirArma(an, o, armas, ajuste) {
        const voc = o && o.vocacion;
        const todas = armas || [];
        let lista = todas.slice();
        if (voc === 'paladin') lista = lista.filter(a => a.sub !== 'throw');
        // Sin Life y Mana Leech un arma rinde mucho menos: si hay armas con slots de imbuement, solo esas
        if (lista.some(a => a.imb > 0)) lista = lista.filter(a => a.imb > 0);
        if (ajuste && ajuste.elementoArma) {
            const del = lista.filter(a => (a.dano || a.bond || 'physical') === ajuste.elementoArma);
            if (del.length) lista = del;
        }

        const es = elementoSpells(an, voc);
        const puntuar = (a) => {
            if (voc === 'paladin') return { a, pts: a.lvl || 0, ef: efectividad(an, 'physical') };
            if (voc === 'sorcerer' || voc === 'druid') {
                const b = bonusMagicos(a.atr);
                return { a, pts: b.ml + (es ? b[es.el] || 0 : 0), ef: es ? es.pct : 100 };
            }
            if (voc === 'monk') {
                const ef = efectividad(an, a.bond || 'physical');
                return { a, pts: (a.atk || 0) * ef / 100, ef };
            }
            const efFis = efectividad(an, 'physical');
            const efEl = a.dano && a.atkEl ? efectividad(an, a.dano) : null;
            return {
                a,
                pts: (a.atk || 0) * efFis / 100 + (efEl === null ? 0 : a.atkEl * efEl / 100),
                ef: efEl === null ? efFis : efEl
            };
        };
        const orden = {
            paladin: (x, y) => y.pts - x.pts || (y.a.imb || 0) - (x.a.imb || 0)
                || bonusSkill(y.a.atr, 'distance fighting') - bonusSkill(x.a.atr, 'distance fighting'),
            mage: (x, y) => y.pts - x.pts || (y.a.imb || 0) - (x.a.imb || 0) || (y.a.lvl || 0) - (x.a.lvl || 0),
            knight: (x, y) => y.pts - x.pts || (y.a.imb || 0) - (x.a.imb || 0) || (x.a.lvl || 0) - (y.a.lvl || 0)
        };
        const cmp = voc === 'paladin' ? orden.paladin
            : (voc === 'sorcerer' || voc === 'druid' || voc === 'monk') ? orden.mage : orden.knight;
        let out = lista.map(puntuar).sort(cmp);

        if (ajuste && ajuste.arma) {
            const fija = todas.find(a => a.n === ajuste.arma);
            if (fija) out = [puntuar(fija), ...out.filter(x => x.a.n !== fija.n)];
        }
        return out.slice(0, 4);
    }

    /* ---------------- Imbuement de daño del arma ---------------- */
    const IMB_DANO = { fire: 'scorch', ice: 'frost', energy: 'electrify', earth: 'venom', death: 'reap' };

    /**
     * Imbuement para el slot de daño del arma (id de imbuements.json), o null si la vocación no lleva.
     * Los de daño elemental convierten solo la parte FÍSICA del golpe, así que:
     *   arma casi toda elemental (atk elemental >= físico) → Strike;
     *   arma física → el elemento que más le duele a la hunt si supera a Physical; si no, Strike;
     *   paladin con munición de área (Diamond Arrow) → Strike (no funcionan con ella);
     *   monk: los fists solo aceptan Venom o Punch; con bond elemental no hay parte física → Punch.
     */
    function imbuementDano(an, arma, voc, level) {
        if (!arma || voc === 'sorcerer' || voc === 'druid') return null;
        const fis = efectividad(an, 'physical');
        if (voc === 'monk') {
            if (arma.bond && arma.bond !== 'physical') return 'punch';
            return efectividad(an, 'earth') > fis ? 'venom' : 'punch';
        }
        if (arma.dano && arma.atkEl && arma.atkEl >= (arma.atk || 0)) return 'strike';
        if (voc === 'paladin' && level && MUNICION_AREA.has(municionPara(arma, level))) return 'strike';
        let mejor = null;
        for (const el of Object.keys(IMB_DANO)) {
            const pct = efectividad(an, el);
            if (pct > fis && (!mejor || pct > mejor.pct)) mejor = { el, pct };
        }
        return mejor ? IMB_DANO[mejor.el] : 'strike';
    }

    /* ---------------- Reglas compartidas con la Guía y el reporte de revisión ---------------- */
    /** Nivel recomendado de la hunt para la vocación (mages usan el de mage; monk el suyo o el de knight). */
    function nivelHunt(h, voc) {
        if (!h || !h.lvl) return null;
        if (voc === 'sorcerer' || voc === 'druid') return h.lvl.mage || null;
        if (voc === 'monk') return h.lvl.monk || h.lvl.knight || null;
        return h.lvl[voc] || null;
    }

    /**
     * Opciones para RTEquipo.recomendar (sin items ni fijos):
     * protege contra lo que más pega (hasta 3 elementos usados por >= 25% de la hunt);
     * solo → equilibrio; party → el knight protección (bloquea) y el resto ofensiva.
     */
    function opcionesEquipo(an, o, arma) {
        const els = an.recibido.filter(r => r.pct >= 0.25).slice(0, 3).map(r => r.el);
        return {
            vocacion: o.vocacion,
            level: o.level,
            elementos: els.length ? els : ['physical'],
            prioridad: o.modo === 'party' ? (o.vocacion === 'knight' ? 'proteccion' : 'ofensiva') : 'equilibrio',
            arma: o.vocacion === 'knight' ? (o.tipo || null) : null,
            mano: o.vocacion === 'paladin' ? (arma && arma.manos === 1 ? 'shield' : 'quiver') : null
        };
    }

    /** Elementos que pegan en la hunt (aparte de Physical), del más usado al menos: para imbuements de protección. */
    const PROTEGIBLES = ['fire', 'ice', 'energy', 'earth', 'death', 'holy'];
    function protecciones(an) {
        return an.recibido.filter(r => PROTEGIBLES.includes(r.el)).map(r => r.el);
    }

    /* ---------------- Protección contra lo que más pega ---------------- */
    const MARGEN_PROTECCION = 3; // puntos de equipo que se aceptan perder para proteger contra lo que más pega

    /** Lo que más pega aparte de Physical, si lo usa >= 25% de la hunt (o null). */
    function pegaPrincipal(an) {
        const r = an.recibido.find(x => PROTEGIBLES.includes(x.el) && x.pct >= 0.25);
        return r ? r.el : null;
    }

    /**
     * Elemento del imbuement de protección de la armadura y de la mano (escudo/spellbook; el quiver no lleva), o null.
     * La armadura protege contra lo que más pega aparte de Physical; la mano, contra lo segundo, salvo que la armadura
     * no tenga slots: entonces la mano toma lo que más pega. La Guía pinta los imbuements con esta misma regla.
     */
    function imbuementsProteccion(an, set) {
        const prot = protecciones(an);
        const slots = (id) => (set[id] && set[id].item.imb) || 0;
        const armor = slots('armor') > 0 ? (prot[0] || null) : null;
        const manoLleva = slots('mano') > 0 && set.mano.item.slot !== 'quiver';
        const mano = manoLleva ? ((armor ? (prot[1] || prot[0]) : prot[0]) || null) : null;
        return { armor, mano };
    }

    /** ¿El imbuement de protección de la armadura o de la mano cubre este elemento? */
    function cubiertoPorImbuement(an, set, el) {
        const i = imbuementsProteccion(an, set);
        return i.armor === el || i.mano === el;
    }

    /**
     * Si lo que más pega queda sin protección neta en el set y sin imbuement que lo cubra, cambia la pieza
     * (de un slot no fijado a mano) que menos puntos pierde por una que deje la protección en positivo,
     * si pierde a lo más MARGEN_PROTECCION. La pieza nueva lleva { proteccion: el, reemplaza: nombre }.
     * El puntaje del motor de equipo promedia las protecciones entre los elementos marcados (y en Ofensiva
     * las pesa la mitad), por eso casi empata piezas que sí protegen de lo que más pega.
     */
    function asegurarProteccion(an, eq, totalesDe, fijos) {
        const el = pegaPrincipal(an);
        if (!el) return eq;
        const res = (x) => ((x && x.item.res) || {})[el] || 0;
        const neto = (eq.totales.res || {})[el] || 0;
        if (neto > 0 || cubiertoPorImbuement(an, eq.set, el)) return eq;
        // Los otros elementos marcados (los que pegan fuerte) que estaban en 0 o más no pueden quedar en negativo
        const otros = ((eq.ctx && eq.ctx.elementos) || []).filter(e => e !== el);
        const resDe = (x, e) => ((x && x.item.res) || {})[e] || 0;
        const rompeOtro = (actual, c) => otros.some(e => {
            const antes = (eq.totales.res || {})[e] || 0;
            return antes >= 0 && antes - resDe(actual, e) + resDe(c, e) < 0;
        });
        let mejor = null;
        for (const slot of Object.keys(eq.set)) {
            if (fijos && fijos[slot]) continue;
            const actual = eq.set[slot];
            const c = (eq.todos[slot] || []).find(x => res(x) > res(actual) && neto - res(actual) + res(x) > 0 && !rompeOtro(actual, x));
            if (!c) continue;
            const pierde = (actual ? actual.score : 0) - c.score;
            if (pierde <= MARGEN_PROTECCION && (!mejor || pierde < mejor.pierde)) mejor = { slot, c, actual, pierde };
        }
        if (!mejor) return eq;
        const nueva = Object.assign({}, mejor.c, { fijo: false, proteccion: el, reemplaza: mejor.actual ? mejor.actual.item.n : null });
        const set = Object.assign({}, eq.set, { [mejor.slot]: nueva });
        const lista = eq.porSlot[mejor.slot] || [];
        const porSlot = Object.assign({}, eq.porSlot, {
            [mejor.slot]: [nueva].concat(lista.filter(x => x.item.n !== nueva.item.n)).slice(0, Math.max(lista.length, 1))
        });
        const out = Object.assign({}, eq, { set, porSlot, totales: totalesDe(set) });
        if (eq.recomendado) {
            out.recomendado = Object.assign({}, eq.recomendado, { [mejor.slot]: nueva });
            out.totalesRecomendado = totalesDe(out.recomendado);
        }
        return out;
    }

    /** Equipo de la build: RTEquipo.recomendar con las reglas de la Guía de Build + asegurarProteccion. */
    function equipoBuild(E, an, o, arma, items, fijos) {
        const eq = E.recomendar(Object.assign(opcionesEquipo(an, o, arma), { items, fijos: fijos || {}, top: 3 }));
        return asegurarProteccion(an, eq, E.totales, fijos);
    }

    /* ---------------- Builds revisadas a mano ---------------- */
    function datosHunt(revisadas, huntId) {
        return (revisadas && revisadas.hunts && revisadas.hunts[huntId]) || null;
    }

    /** ¿La hunt + vocación fue revisada a mano? (todos sus tramos, tipos de arma y modos) */
    /** Primer tramo revisado de una hunt: el del nivel recomendado para la vocación (o el primero si no tiene). */
    function primerTramo(hunt, voc) {
        return tramoDe(nivelHunt(hunt, voc) || 8);
    }

    /**
     * Marca "Revisada a mano": la hunt + vocación está en revisadas y, si se da el tramo y la hunt, el tramo es
     * desde primerTramo (la revisión cubre desde el nivel de la hunt hasta 2000; más abajo no se revisó).
     */
    function revision(revisadas, huntId, voc, tramo, hunt) {
        const h = datosHunt(revisadas, huntId);
        const enTramo = tramo == null || !hunt || tramo >= primerTramo(hunt, voc);
        const revisada = !!(h && (h.revisadas || []).includes(voc)) && enTramo;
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
        ELEMENTOS, TRAMOS, PESO_OCUR, ELEM_SPELLS, MUNICION, MUNICION_AREA, IMB_DANO,
        tramoDe, etiquetaTramo, analizar, efectividad, revision, ajustesPara,
        elementoSpells, bonusMagicos, municionPara, elegirArma, imbuementDano,
        nivelHunt, opcionesEquipo, protecciones,
        MARGEN_PROTECCION, pegaPrincipal, imbuementsProteccion, cubiertoPorImbuement, asegurarProteccion, equipoBuild,
        primerTramo
    };
})();
