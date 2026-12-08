/* =========================================================
   Motor de recomendación de equipamiento (lógica pura, sin DOM)
   Expone window.RTEquipo — lo usan la Guía de Equipamiento y la Guía de Build.

   Uso:
     const data = await RT.data('equipo');
     const r = RTEquipo.recomendar({
         vocacion: 'knight', level: 300,
         elementos: ['physical', 'death'],      // daño que recibes (varios)
         prioridad: 'equilibrio',               // 'proteccion' | 'equilibrio' | 'ofensiva'
         items: data.items,
         arma: 'sword',                         // opcional, solo knight: sword | axe | club
         mano: 'quiver',                        // opcional, solo paladin: quiver | shield
         fijos: { helmet: 'Falcon Coif' },      // opcional: piezas elegidas a mano
         emergencia: false,                     // opcional: incluir amulets/rings de ≤ 20 cargas
         top: 3                                 // opcional
     });
     r.porSlot.helmet → [{ item, score, desglose: [{ k, txt, pts }] }, …]   (top N)
     r.set.helmet     → { item, score, desglose, fijo }  (o null si no hay nada)
     r.totales        → { arm, def, mantra, imb, peso, res: {fire: 10, …}, bon: {ml: 2, …} }
     r.recomendado    → el set sin piezas fijas, y r.totalesRecomendado (para comparar)
   ========================================================= */
(function () {
    'use strict';

    const SLOTS = [
        { id: 'helmet', nombre: 'Helmet', tipos: ['helmet'] },
        { id: 'armor', nombre: 'Armor', tipos: ['armor'] },
        { id: 'legs', nombre: 'Legs', tipos: ['legs'] },
        { id: 'boots', nombre: 'Boots', tipos: ['boots'] },
        { id: 'mano', nombre: 'Mano izquierda', tipos: ['shield', 'spellbook', 'quiver'] },
        { id: 'amulet', nombre: 'Amulet', tipos: ['amulet'] },
        { id: 'ring', nombre: 'Ring', tipos: ['ring'] }
    ];

    const ELEMENTOS = ['physical', 'fire', 'ice', 'energy', 'earth', 'death', 'holy'];
    const ELEMENTOS_MANTRA = ['fire', 'ice', 'energy', 'earth'];

    /* Puntos base (se muestran tal cual en la página, "cómo calculamos esto") */
    const PUNTOS = {
        armor: 1,            // por punto de armor si marcaste Physical
        armorSinPhysical: 0.25,
        def: 0.1,            // por punto de defense de escudos/spellbooks, solo si marcaste Physical
        res: 1,              // por cada 1% de protección (promedio de los elementos marcados)
        mantra: 1,           // por punto de mantra × parte de tus elementos que son Fire/Ice/Energy/Earth
        skillPrincipal: 2,   // por punto
        skillSecundaria: 1,  // por punto
        speed: 0.1,          // por punto de speed
        imb: 2               // por imbuement slot
    };

    const PRIORIDADES = {
        proteccion: { nombre: 'Protección', def: 1.5, ofe: 0.5 },
        equilibrio: { nombre: 'Equilibrio', def: 1, ofe: 1 },
        ofensiva: { nombre: 'Ofensiva', def: 0.5, ofe: 2 }
    };

    const NOMBRE_BON = {
        ml: 'Magic Level', sword: 'Sword Fighting', axe: 'Axe Fighting', club: 'Club Fighting',
        distance: 'Distance Fighting', fist: 'Fist Fighting', shielding: 'Shielding', speed: 'Speed',
        cap: 'Capacity', critc: 'Critical Hit Chance', critd: 'Critical Extra Damage',
        lleech: 'Life Leech', mleech: 'Mana Leech', reflect: 'Damage Reflection',
        msc: 'Magic Shield Capacity', mscp: 'Magic Shield Capacity %',
        ml_fire: 'Fire Magic Level', ml_ice: 'Ice Magic Level', ml_energy: 'Energy Magic Level',
        ml_earth: 'Earth Magic Level', ml_death: 'Death Magic Level', ml_holy: 'Holy Magic Level',
        ml_healing: 'Healing Magic Level'
    };

    /** Skills que cuentan para cada vocación: principal (×2) y secundarias (×1). */
    function skillsDe(vocacion, arma) {
        switch (vocacion) {
            case 'knight':
                return { principal: arma && ['sword', 'axe', 'club'].includes(arma) ? [arma] : ['sword', 'axe', 'club'], melee: !arma, secundarias: ['shielding'] };
            case 'paladin':
                return { principal: ['distance'], secundarias: ['ml', 'ml_holy'] };
            case 'sorcerer':
                return { principal: ['ml'], secundarias: ['ml_fire', 'ml_energy', 'ml_death'] };
            case 'druid':
                return { principal: ['ml'], secundarias: ['ml_ice', 'ml_earth', 'ml_healing'] };
            case 'monk':
                return { principal: ['fist'], secundarias: ['ml'] };
            default:
                return { principal: [], secundarias: [] };
        }
    }

    /** Tipos de item que van en la mano izquierda según vocación (y opción del paladin). */
    function tiposMano(vocacion, mano) {
        if (vocacion === 'knight') return ['shield'];
        if (vocacion === 'paladin') return mano === 'shield' ? ['shield'] : ['quiver'];
        if (vocacion === 'sorcerer' || vocacion === 'druid') return ['spellbook', 'shield'];
        return []; // monk: las armas de fist son de dos manos
    }

    function tiposSlot(slotId, ctx) {
        if (slotId === 'mano') return tiposMano(ctx.vocacion, ctx.mano);
        const s = SLOTS.find(x => x.id === slotId);
        return s ? s.tipos : [];
    }

    /** ¿Lo puede usar esta vocación con este level? */
    function puede(item, vocacion, level) {
        if ((item.lvl || 0) > (level || 0)) return false;
        if (item.voc && item.voc.length && !item.voc.includes(vocacion)) return false;
        return true;
    }

    const r2 = (n) => Math.round(n * 100) / 100;
    const fmt = (n) => {
        const v = r2(n);
        return (Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0$/, '')).replace('.', ',');
    };
    const signo = (n) => (n > 0 ? '+' : '') + fmt(n);

    /**
     * Puntaje de un item. Devuelve { score, defensa, ofensa, otros, desglose: [{k, txt, pts}] }.
     * ctx = { vocacion, elementos, prioridad, arma }
     */
    function puntuar(item, ctx) {
        const pri = PRIORIDADES[ctx.prioridad] || PRIORIDADES.equilibrio;
        const els = (ctx.elementos && ctx.elementos.length) ? ctx.elementos : [];
        const conPhysical = els.includes('physical');
        const desglose = [];
        let defensa = 0, ofensa = 0, otros = 0;

        // Armor
        if (item.arm) {
            const f = conPhysical ? PUNTOS.armor : PUNTOS.armorSinPhysical;
            const pts = item.arm * f * pri.def;
            defensa += pts;
            desglose.push({ k: 'arm', txt: `Armor ${item.arm}` + (conPhysical ? '' : ' (sin Physical marcado: vale ¼)'), pts });
        }
        // Defense de escudos / spellbooks (solo cuenta si recibes Physical)
        if (item.def && conPhysical) {
            const pts = item.def * PUNTOS.def * pri.def;
            defensa += pts;
            desglose.push({ k: 'def', txt: `Defense ${item.def} × ${fmt(PUNTOS.def)}`, pts });
        }
        // Protecciones en los elementos marcados (promedio)
        if (els.length) {
            const res = item.res || {};
            const vals = els.map(e => res[e] || 0);
            const suma = vals.reduce((a, b) => a + b, 0);
            if (vals.some(v => v !== 0)) {
                const prom = suma / els.length;
                const pts = prom * PUNTOS.res * pri.def;
                defensa += pts;
                const detalle = els.filter(e => res[e]).map(e => `${cap(e)} ${signo(res[e])}%`).join(', ');
                desglose.push({ k: 'res', txt: `Protección: ${detalle}` + (els.length > 1 ? ` → promedio ${signo(prom)}%` : ''), pts });
            }
        }
        // Mantra (monk): protección plana contra Fire, Ice, Energy y Earth
        if (item.mantra && els.length) {
            const parte = els.filter(e => ELEMENTOS_MANTRA.includes(e)).length / els.length;
            if (parte > 0) {
                const pts = item.mantra * PUNTOS.mantra * parte * pri.def;
                defensa += pts;
                desglose.push({ k: 'mantra', txt: `Mantra ${item.mantra}` + (parte < 1 ? ` × ${fmt(parte)} (parte Fire/Ice/Energy/Earth)` : ''), pts });
            }
        }
        // Skills útiles para la vocación
        const sk = skillsDe(ctx.vocacion, ctx.arma);
        const bon = item.bon || {};
        if (sk.principal.length) {
            // Knight sin arma elegida: cuenta la mejor de sword/axe/club (no se suman)
            let mejor = null;
            sk.principal.forEach(s => { if (bon[s] && (mejor === null || bon[s] > bon[mejor])) mejor = s; });
            if (mejor) {
                const pts = bon[mejor] * PUNTOS.skillPrincipal * pri.ofe;
                ofensa += pts;
                desglose.push({ k: 'skill', txt: `${NOMBRE_BON[mejor]} ${signo(bon[mejor])} (skill principal)`, pts });
            }
        }
        sk.secundarias.forEach(s => {
            if (!bon[s]) return;
            const pts = bon[s] * PUNTOS.skillSecundaria * pri.ofe;
            ofensa += pts;
            desglose.push({ k: 'skill2', txt: `${NOMBRE_BON[s]} ${signo(bon[s])}`, pts });
        });
        // Speed
        if (bon.speed) {
            const pts = bon.speed * PUNTOS.speed;
            otros += pts;
            desglose.push({ k: 'speed', txt: `Speed ${signo(bon.speed)}`, pts });
        }
        // Imbuement slots
        if (item.imb) {
            const pts = item.imb * PUNTOS.imb;
            otros += pts;
            desglose.push({ k: 'imb', txt: `${item.imb} imbuement slot${item.imb > 1 ? 's' : ''}`, pts });
        }
        const score = r2(defensa + ofensa + otros);
        desglose.forEach(d => { d.pts = r2(d.pts); });
        return { score, defensa: r2(defensa), ofensa: r2(ofensa), otros: r2(otros), desglose };
    }

    function cap(e) { return e.charAt(0).toUpperCase() + e.slice(1); }

    /** Orden: puntaje, luego level más alto (item más nuevo), luego menos peso, luego nombre. */
    function comparar(a, b) {
        return (b.score - a.score) ||
            ((b.item.lvl || 0) - (a.item.lvl || 0)) ||
            ((a.item.peso || 0) - (b.item.peso || 0)) ||
            a.item.n.localeCompare(b.item.n);
    }

    /** Items "de emergencia": amulets/rings con 20 cargas o menos (Stone Skin Amulet, Might Ring…). */
    const MAX_CARGAS_EMERGENCIA = 20;
    const esEmergencia = (it) => !!it.carg && it.carg <= MAX_CARGAS_EMERGENCIA;

    /** Todos los items que caben en un slot para el contexto, ordenados por puntaje. */
    function candidatos(slotId, ctx, items) {
        const tipos = tiposSlot(slotId, ctx);
        if (!tipos.length) return [];
        return items
            .filter(it => tipos.includes(it.slot) && puede(it, ctx.vocacion, ctx.level))
            .filter(it => ctx.emergencia || !esEmergencia(it))
            .map(it => Object.assign({ item: it }, puntuar(it, ctx)))
            .sort(comparar);
    }

    /** Suma simple de las piezas de un set { slotId: {item} | null }. */
    function totales(set) {
        const t = { arm: 0, def: 0, mantra: 0, imb: 0, peso: 0, res: {}, bon: {}, piezas: 0 };
        Object.keys(set).forEach(k => {
            const e = set[k];
            if (!e || !e.item) return;
            const it = e.item;
            t.piezas++;
            t.arm += it.arm || 0;
            t.def += it.def || 0;
            t.mantra += it.mantra || 0;
            t.imb += it.imb || 0;
            t.peso += it.peso || 0;
            Object.keys(it.res || {}).forEach(el => { t.res[el] = r2((t.res[el] || 0) + it.res[el]); });
            Object.keys(it.bon || {}).forEach(b => { t.bon[b] = r2((t.bon[b] || 0) + it.bon[b]); });
        });
        t.peso = r2(t.peso);
        return t;
    }

    function recomendar(opts) {
        const ctx = {
            vocacion: opts.vocacion,
            level: Number(opts.level) || 0,
            elementos: (opts.elementos || []).filter(e => ELEMENTOS.includes(e)),
            prioridad: PRIORIDADES[opts.prioridad] ? opts.prioridad : 'equilibrio',
            arma: opts.arma || null,
            mano: opts.mano || null,
            emergencia: !!opts.emergencia
        };
        const items = opts.items || [];
        const top = opts.top || 3;
        const fijos = opts.fijos || {};
        const porSlot = {}, todos = {}, set = {}, recomendado = {};

        SLOTS.forEach(s => {
            const lista = candidatos(s.id, ctx, items);
            todos[s.id] = lista;
            porSlot[s.id] = lista.slice(0, top);
            recomendado[s.id] = lista[0] ? Object.assign({ fijo: false }, lista[0]) : null;
            const nombreFijo = fijos[s.id];
            let elegido = null;
            if (nombreFijo) {
                elegido = lista.find(c => c.item.n === nombreFijo);
                if (!elegido) {
                    // Pieza fija que no cumple vocación/level: se respeta igual, pero marcada
                    const it = items.find(x => x.n === nombreFijo && tiposSlot(s.id, ctx).includes(x.slot));
                    if (it) elegido = Object.assign({ item: it, noCumple: true }, puntuar(it, ctx));
                }
            }
            set[s.id] = elegido ? Object.assign({ fijo: true }, elegido) : recomendado[s.id];
        });

        return {
            ctx,
            porSlot,
            todos,
            set,
            totales: totales(set),
            recomendado,
            totalesRecomendado: totales(recomendado)
        };
    }

    window.RTEquipo = {
        SLOTS, ELEMENTOS, PRIORIDADES, PUNTOS, NOMBRE_BON, MAX_CARGAS_EMERGENCIA,
        skillsDe, esEmergencia, tiposMano, puede, puntuar, candidatos, totales, recomendar
    };
})();
