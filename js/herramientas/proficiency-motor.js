/* =========================================================
   Helpers de Weapon Proficiency (lógica pura, sin DOM)
   Expone window.RTProficiency — lo usan el Planificador de Weapon Proficiency y la Guía de Build.

   Uso:
     await RTProficiency.cargar();                 // baja /data/herramientas/proficiency.json (una vez)
     RTProficiency.armasPara('paladin')            // → [arma, …] (más nuevas primero)
     RTProficiency.armasPara('knight', { level: 300, tipo: 'sword' })
     RTProficiency.perksDe('Falcon Longsword')     // o pasando el objeto arma
       → [{ nivel: 1, xp: 1250, opciones: [{ i: 0, texto, img, icono, cat: {id, nombre, bi} }] }, …]
     RTProficiency.xpNiveles(arma)                 // niveles con perks + 2 de Mastery, con su experiencia

   Un arma: { n, img, tipo: sword|axe|club|distance|wand|rod|fist, sub?: bow|crossbow|throw,
              manos: 1|2, lvl?, voc?: [...], atk?, def?, clase?, imb?, dano?, atr?, tb: tabla }
   Regla del juego (TibiaWiki): se elige UN perk por nivel de proficiency.
   ========================================================= */
(function () {
    'use strict';

    let D = null;          // datos cargados
    let porNombre = null;  // Map nombre → arma

    const TIPOS = {
        sword: 'Sword', axe: 'Axe', club: 'Club', distance: 'Distance', wand: 'Wand', rod: 'Rod', fist: 'Fist'
    };
    const SUBTIPOS = { bow: 'Bow', crossbow: 'Crossbow', throw: 'Arrojadiza' };

    /* Vocación natural de cada tipo, para armas sin requisito de vocación en la wiki */
    const VOC_TIPO = {
        sword: ['knight'], axe: ['knight'], club: ['knight'], distance: ['paladin'],
        wand: ['sorcerer'], rod: ['druid'], fist: ['monk']
    };

    /* Columna de experiencia de la tabla de TibiaWiki ("Standard", "Knight Weapons", "Crossbows") */
    const COLUMNAS = { std: 'Standard', knight: 'Knight Weapons', xbow: 'Crossbows' };

    /* Categorías de perk (para el icono y para agrupar) según la imagen que usa la wiki */
    const CATEGORIAS = [
        { id: 'spell', nombre: 'Spell', bi: 'bi-magic', re: /\.gif$/i },
        { id: 'crit', nombre: 'Crítico', bi: 'bi-lightning-charge-fill', re: /critical/i },
        { id: 'leech', nombre: 'Leech', bi: 'bi-droplet-half', re: /leech/i },
        { id: 'regen', nombre: 'Vida/mana', bi: 'bi-heart-pulse-fill', re: /gain on (kill|hit)/i },
        { id: 'skill', nombre: 'Skill', bi: 'bi-graph-up-arrow', re: /skill bonus|magic level$/i },
        { id: 'heal', nombre: 'Curación', bi: 'bi-bandaid-fill', re: /spell healing/i },
        { id: 'bicho', nombre: 'Contra criaturas', bi: 'bi-bullseye', re: /against|powerful foe/i },
        { id: 'dano', nombre: 'Daño extra', bi: 'bi-fire', re: /extra damage|strike extra damage/i },
        { id: 'pierce', nombre: 'Perforación', bi: 'bi-arrow-right-circle-fill', re: /pierce|penetration/i },
        { id: 'missile', nombre: 'Misil', bi: 'bi-rocket-takeoff-fill', re: /homing missile/i },
        { id: 'atk', nombre: 'Ataque', bi: 'bi-hammer', re: /attack damage|perfect shot/i },
        { id: 'def', nombre: 'Defensa', bi: 'bi-shield-fill', re: /defence|shield mod/i },
        { id: 'range', nombre: 'Alcance', bi: 'bi-crosshair', re: /range|hit chance/i }
    ];
    const CAT_OTRO = { id: 'otro', nombre: 'Otro', bi: 'bi-stars' };

    /* Marca chica que la wiki pone sobre los perks de spell */
    const ICONOS = {
        'Extra Critical Perk Icon': 'Crítico',
        'Spell Damage Perk Icon': 'Daño',
        'Life Leech Perk Icon': 'Life leech',
        'Mana Perk Icon': 'Mana',
        'Cooldown Reduction Perk Icon': 'Cooldown'
    };

    function usar(datos) {
        D = datos;
        porNombre = new Map((D.armas || []).map(a => [a.n, a]));
        return D;
    }

    let promesa = null;
    function cargar() {
        if (D) return Promise.resolve(D);
        if (!promesa) promesa = window.RT.data('proficiency').then(usar);
        return promesa;
    }

    function requerirDatos() {
        if (!D) throw new Error('RTProficiency: primero llama a RTProficiency.cargar()');
    }

    function arma(x) {
        requerirDatos();
        if (!x) return null;
        return typeof x === 'string' ? (porNombre.get(x) || null) : x;
    }

    function vocacionesDe(a) {
        a = arma(a);
        if (!a) return [];
        return (a.voc && a.voc.length) ? a.voc.slice() : (VOC_TIPO[a.tipo] || []).slice();
    }

    /** Armas que una vocación puede usar con sus perks activos. opts: { level, tipo, manos } */
    function armasPara(vocacion, opts = {}) {
        requerirDatos();
        return D.armas
            .filter(a => vocacionesDe(a).includes(vocacion))
            .filter(a => !opts.level || (a.lvl || 0) <= opts.level)
            .filter(a => !opts.tipo || a.tipo === opts.tipo)
            .filter(a => !opts.manos || a.manos === opts.manos)
            .sort((x, y) => ((y.lvl || 0) - (x.lvl || 0)) || x.n.localeCompare(y.n));
    }

    function categoria(img) {
        return CATEGORIAS.find(c => c.re.test(img || '')) || CAT_OTRO;
    }

    function columnaXp(a) {
        a = arma(a);
        if (!a) return 'std';
        if (a.tipo === 'distance' && a.sub === 'crossbow') return 'xbow';
        if (a.tipo === 'sword' || a.tipo === 'axe' || a.tipo === 'club') return 'knight';
        return 'std';
    }

    function xpDe(nivel, col) {
        const fila = (D.xp && D.xp.niveles || []).find(f => f.nivel === nivel);
        return fila ? fila[col] : null;
    }

    /** Niveles del arma con sus perks posibles (una elección por nivel). */
    function perksDe(x) {
        const a = arma(x);
        if (!a) return [];
        const tabla = D.tablas[a.tb] || [];
        const col = columnaXp(a);
        return tabla.map((nivel, i) => ({
            nivel: i + 1,
            xp: xpDe(i + 1, col),
            opciones: nivel.map((idx, j) => {
                const p = D.perks[idx];
                const img = D.imgs[p[1]] || '';
                const icono = p[2] ? (D.iconos[p[2]] || '') : '';
                return { i: j, texto: p[0], img, icono, marca: ICONOS[icono] || '', cat: categoria(img) };
            })
        }));
    }

    /** Niveles con perks + los 2 de Mastery (solo título y logros), con la experiencia de la wiki. */
    function xpNiveles(x) {
        const a = arma(x);
        if (!a) return [];
        const col = columnaXp(a);
        const n = (D.tablas[a.tb] || []).length;
        const extra = (D.reglas && D.reglas.nivelesMastery) || 2;
        const out = [];
        for (let i = 1; i <= n + extra; i++) out.push({ nivel: i, xp: xpDe(i, col), mastery: i > n });
        return out;
    }

    window.RTProficiency = {
        TIPOS, SUBTIPOS, COLUMNAS, CATEGORIAS, VOC_TIPO,
        cargar, usar, datos: () => D, arma, vocacionesDe, armasPara, perksDe, xpNiveles, columnaXp, categoria
    };
})();
