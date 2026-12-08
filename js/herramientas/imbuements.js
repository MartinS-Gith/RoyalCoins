/* =========================================================
   Imbuements de RubinOT: listado + calculadora de costo
   Datos: /data/herramientas/imbuements.json (scripts/datos/imbuements.mjs)
   ========================================================= */
(function () {
    'use strict';

    const TIER_KEYS = ['basic', 'intricate', 'powerful'];
    const TIER_NOMBRE = ['Basic', 'Intricate', 'Powerful'];

    /**
     * Opciones de compra para un imbuement y tier (lógica pura, sin DOM).
     *
     * Regla de Yana: vende paquetes completos por tier (el paquete del tier j trae todos los
     * materiales de ese tier, igual que la infobox de TibiaWiki). No vende materiales sueltos.
     * Para el tier objetivo t se prueban: todo market (j = -1) y paquete j = 0..t + el resto en market.
     *
     * @param imb      imbuement del JSON ({ tiers:[{mats:[[nombre,cant]]}], gt:bool })
     * @param ti       índice del tier (0 Basic, 1 Intricate, 2 Powerful)
     * @param precios  { "Vampire Teeth": 1234, ... } precio por unidad (undefined = sin precio)
     * @param gt       precio de 1 Gold Token en gp (NaN/null = sin precio)
     * @param fee      tarifa del shrine en gp
     * @param tokens   { basic:2, intricate:4, powerful:6 }
     */
    function opcionesCosto(imb, ti, precios, gt, fee, tokens) {
        const objetivo = imb.tiers[ti].mats;
        const precio = (n) => {
            const p = precios ? precios[n] : undefined;
            return (typeof p === 'number' && isFinite(p) && p >= 0) ? p : null;
        };
        const gtOk = typeof gt === 'number' && isFinite(gt) && gt >= 0;
        const feeN = (typeof fee === 'number' && isFinite(fee) && fee >= 0) ? fee : 0;

        function costoMercado(lista) {
            let total = 0;
            const faltan = [];
            for (const [n, q] of lista) {
                const p = precio(n);
                if (p === null) faltan.push(n); else total += p * q;
            }
            return { total: faltan.length ? null : total, faltan };
        }

        const opciones = [];
        // j = -1: todo en el market
        {
            const m = costoMercado(objetivo);
            opciones.push({ paquete: -1, tokens: 0, mercado: objetivo.slice(), costoGt: 0, costoMercado: m.total, faltan: m.faltan,
                total: m.total === null ? null : m.total + feeN });
        }
        if (imb.gt && tokens) {
            for (let j = 0; j <= ti; j++) {
                const tk = tokens[TIER_KEYS[j]];
                if (typeof tk !== 'number') continue;
                const paquete = imb.tiers[j].mats;
                const cantPaq = (n) => { const x = paquete.find(p => p[0] === n); return x ? x[1] : 0; };
                const resto = objetivo.map(([n, q]) => [n, Math.max(0, q - cantPaq(n))]).filter(([, q]) => q > 0);
                const m = costoMercado(resto);
                const costoGt = gtOk ? tk * gt : null;
                const faltan = m.faltan.slice();
                if (!gtOk) faltan.unshift('Gold Token');
                opciones.push({ paquete: j, tokens: tk, mercado: resto, costoGt, costoMercado: m.total, faltan,
                    total: (costoGt === null || m.total === null) ? null : costoGt + m.total + feeN });
            }
        }
        const calculables = opciones.filter(o => o.total !== null);
        let mejor = null;
        for (const o of calculables) {
            // en empate preferimos la opción con menos Gold Tokens (menos vueltas)
            if (!mejor || o.total < mejor.total || (o.total === mejor.total && o.tokens < mejor.tokens)) mejor = o;
        }
        return {
            fee: feeN,
            objetivo,
            opciones,
            market: opciones[0],
            soloGt: imb.gt ? (opciones.find(o => o.paquete === ti) || null) : null,
            mejor,
            completo: calculables.length === opciones.length
        };
    }

    // Exportar la lógica para pruebas en Node (no corre en el navegador)
    if (typeof module === 'object' && module.exports) {
        module.exports = { opcionesCosto, TIER_KEYS };
        return;
    }

    /* ========================= UI ========================= */
    const RT = window.RT;
    const CATS = {
        dano: { nombre: 'Ataque', icon: 'bi-lightning-fill', desc: 'daño elemental, leech y crítico' },
        proteccion: { nombre: 'Protección', icon: 'bi-shield-fill', desc: 'protección elemental y paralysis' },
        skill: { nombre: 'Skills', icon: 'bi-graph-up-arrow', desc: 'suben una skill' },
        soporte: { nombre: 'Soporte', icon: 'bi-backpack2-fill', desc: 'speed y capacidad' }
    };
    const SLOTS = {
        swords: 'Espadas', clubs: 'Mazas (clubs)', axes: 'Hachas', fists: 'Armas de puño (Monk)',
        bows: 'Arcos (bows)', crossbows: 'Ballestas (crossbows)', wands: 'Wands', rods: 'Rods',
        armors: 'Armaduras', helmets: 'Cascos', 'helmets (sorcerer)': 'Cascos de Sorcerer', 'helmets (druid)': 'Cascos de Druid',
        shields: 'Escudos', spellbooks: 'Spellbooks', boots: 'Botas', containers: 'Mochilas (backpacks)'
    };
    const slotNombre = (s) => SLOTS[s] || RT.titulo(s);

    const KEY_PRECIOS = 'imbuements:precios';
    const KEY_GT = 'imbuements:gt';
    const KEY_FEE = 'imbuements:fee';
    const KEY_CALC = 'imbuements:calc';

    const $lista = document.getElementById('lista');
    const $buscar = document.getElementById('buscar');
    const $filtros = document.getElementById('filtros');
    const $calcImb = document.getElementById('calcImb');
    const $calcGt = document.getElementById('calcGt');
    const $calcFee = document.getElementById('calcFee');
    const $calcFeeNota = document.getElementById('calcFeeNota');
    const $calcMats = document.getElementById('calcMats');
    const $calcRes = document.getElementById('calcRes');
    const $regla = document.getElementById('reglaGt');

    let DATA = null;
    let filtro = 'todos';
    let precios = RT.store.get(KEY_PRECIOS, {}) || {};
    let feeOverride = RT.store.get(KEY_FEE, {}) || {};
    const calc = Object.assign({ id: 'vampirism', ti: 2 }, RT.store.get(KEY_CALC, {}) || {});

    const imgDe = (nombre) => (DATA && DATA.img && DATA.img[nombre]) || undefined;
    const spriteMat = (nombre, lg) => RT.sprite(nombre, 'items', { file: imgDe(nombre), lg });
    const spriteImb = (imb, lg) => RT.sprite(imb.n, 'items', { file: imb.img || undefined, lg, title: imb.n });
    const numOk = (v) => typeof v === 'number' && isFinite(v);

    /* ---------- Listado ---------- */
    function indice(imb) {
        const partes = [imb.n, imb.efecto_tipo, CATS[imb.cat] && CATS[imb.cat].nombre, imb.el && RT.ELEMENTO_NOMBRE[imb.el],
            imb.gt ? 'gold token yana' : '', imb.nota || '', imb.desbloqueo || ''];
        imb.tiers.forEach(t => { partes.push(t.t, t.efecto); t.mats.forEach(m => partes.push(m[0])); });
        imb.slots.forEach(s => partes.push(s, slotNombre(s)));
        return RT.norm(partes.join(' '));
    }

    function coincide(imb, q) {
        if (!q) return true;
        return q.split(/\s+/).every(p => imb._idx.includes(p));
    }

    function tarjeta(imb) {
        const cat = CATS[imb.cat] || { nombre: imb.cat, icon: 'bi-stars' };
        const tiers = imb.tiers.map((t, i) => {
            const prev = i > 0 ? imb.tiers[i - 1].mats.map(m => m[0]) : [];
            const mats = t.mats.map(([n, q]) => {
                const nuevo = !prev.includes(n);
                return `<li class="imb-mat${nuevo ? '' : ' imb-mat-prev'}">${spriteMat(n)}<span class="imb-mat-q rt-num">${RT.fmt(q)}x</span> <span class="imb-mat-n">${RT.esc(n)}</span></li>`;
            }).join('');
            const fee = DATA.tarifas[TIER_KEYS[i]];
            return `<div class="imb-tier">
                <div class="imb-tier-head">
                    <span class="imb-tier-name imb-t${i}">${RT.esc(t.t)}</span>
                    <span class="imb-efecto">${RT.esc(t.efecto)}</span>
                </div>
                <ul class="imb-mats">${mats}</ul>
                <div class="imb-tier-fee rt-note">Tarifa del shrine: <span class="rt-num">${numOk(fee) ? RT.gp(fee) : 'sin dato'}</span>${imb.gt && DATA.gold_token.tokens[TIER_KEYS[i]] ? ` · o ${DATA.gold_token.tokens[TIER_KEYS[i]]} Gold Tokens con Yana` : ''}</div>
            </div>`;
        }).join('');
        const slots = imb.slots.map(s => `<span class="imb-slot">${RT.esc(slotNombre(s))}</span>`).join('');
        const extra = [];
        if (imb.nota) extra.push(`<p class="rt-note mb-1"><i class="bi bi-info-circle"></i> ${RT.esc(imb.nota)}</p>`);
        if (imb.desbloqueo) extra.push(`<p class="rt-note mb-0"><i class="bi bi-unlock"></i> <strong>Powerful</strong> se desbloquea al ${RT.esc(imb.desbloqueo)} (según TibiaWiki).</p>`);
        return `<article class="rt-panel imb-card" id="imb-${RT.esc(imb.id)}">
            <div class="imb-head">
                ${spriteImb(imb, true)}
                <div class="imb-titulo">
                    <h3 class="imb-nombre">${RT.esc(imb.n)}</h3>
                    <div class="imb-meta">
                        <span class="rt-badge"><i class="bi ${cat.icon}"></i> ${RT.esc(cat.nombre)}</span>
                        ${imb.el ? RT.elemento(imb.el) : ''}
                        <span class="imb-tipo">${RT.esc(imb.efecto_tipo || '')}</span>
                        ${imb.gt ? '<span class="rt-badge imb-badge-gt" title="Yana vende sus materiales por Gold Tokens"><i class="bi bi-coin"></i> Gold Token</span>' : ''}
                    </div>
                </div>
                <button type="button" class="btn btn-sm btn-rt-outline imb-calc-btn" data-calc="${RT.esc(imb.id)}"><i class="bi bi-calculator"></i> Calcular</button>
            </div>
            <div class="imb-slots"><span class="rt-label d-inline me-1">Va en:</span>${slots || '<span class="rt-note">sin dato</span>'}</div>
            <div class="imb-tiers">${tiers}</div>
            ${extra.length ? `<div class="imb-extra">${extra.join('')}</div>` : ''}
        </article>`;
    }

    function pintarLista() {
        const q = RT.norm($buscar.value);
        const porBusqueda = DATA.imbuements.filter(i => coincide(i, q));
        // conteos de los chips según la búsqueda actual
        const cuenta = { todos: porBusqueda.length, gt: porBusqueda.filter(i => i.gt).length };
        Object.keys(CATS).forEach(c => { cuenta[c] = porBusqueda.filter(i => i.cat === c).length; });
        $filtros.querySelectorAll('[data-n]').forEach(el => { el.textContent = cuenta[el.dataset.n] || 0; });

        const visibles = porBusqueda.filter(i => filtro === 'todos' || (filtro === 'gt' ? i.gt : i.cat === filtro));
        if (!visibles.length) {
            $lista.innerHTML = `<div class="rt-panel rt-empty"><i class="bi bi-search"></i>No encontramos imbuements con “${RT.esc($buscar.value)}”${filtro !== 'todos' ? ' en este filtro' : ''}.</div>`;
            return;
        }
        $lista.innerHTML = visibles.map(tarjeta).join('');
    }

    /* ---------- Calculadora ---------- */
    function llenarSelect() {
        const grupos = Object.keys(CATS).map(c => {
            const ops = DATA.imbuements.filter(i => i.cat === c)
                .map(i => `<option value="${RT.esc(i.id)}">${RT.esc(i.n)} · ${RT.esc(i.efecto_tipo || '')}${i.gt ? ' (Gold Token)' : ''}</option>`).join('');
            return ops ? `<optgroup label="${RT.esc(CATS[c].nombre)}">${ops}</optgroup>` : '';
        }).join('');
        $calcImb.innerHTML = grupos;
    }

    function imbActual() {
        return DATA.imbuements.find(i => i.id === calc.id) || DATA.imbuements[0];
    }

    function feeActual() {
        const k = TIER_KEYS[calc.ti];
        return numOk(feeOverride[k]) ? feeOverride[k] : DATA.tarifas[k];
    }

    function pintarFee() {
        const k = TIER_KEYS[calc.ti];
        const base = DATA.tarifas[k];
        $calcFee.value = numOk(feeActual()) ? RT.fmt(feeActual()) : '';
        const cambiada = numOk(feeOverride[k]) && feeOverride[k] !== base;
        $calcFeeNota.innerHTML = cambiada
            ? `Usando tu tarifa. La de TibiaWiki para ${TIER_NOMBRE[calc.ti]} es ${RT.gp(base)}. <a href="#" id="feeReset">Volver a esa</a>.`
            : `Tarifa ${TIER_NOMBRE[calc.ti]} según TibiaWiki. Si el shrine de RubinOT cobra otra cosa, cámbiala.`;
    }

    function pintarMats() {
        const imb = imbActual();
        const mats = imb.tiers[calc.ti].mats;
        $calcMats.innerHTML = mats.map(([n, q], i) => {
            const id = 'precio-' + i;
            const p = precios[n];
            return `<div class="imb-calc-mat">
                ${spriteMat(n)}
                <label for="${id}" class="imb-calc-mat-n"><span class="rt-num">${RT.fmt(q)}x</span> ${RT.esc(n)}</label>
                <input id="${id}" type="text" inputmode="decimal" class="form-control form-control-sm rt-num" data-mat="${RT.esc(n)}" value="${numOk(p) ? RT.esc(RT.fmt(p)) : ''}" placeholder="gp c/u" autocomplete="off">
            </div>`;
        }).join('');
    }

    function listaMats(lista) {
        return lista.map(([n, q]) => `${RT.fmt(q)}x ${RT.esc(n)}`).join(', ');
    }

    function textoOpcion(o, ti) {
        if (o.paquete === -1) return 'Compra todos los materiales en el market.';
        const paq = `el paquete <strong>${TIER_NOMBRE[o.paquete]}</strong> de ${RT.esc(imbActual().n)} a Yana (${o.tokens} Gold Tokens)`;
        if (!o.mercado.length) return `Compra ${paq}.`;
        return `Compra ${paq} y en el market: ${listaMats(o.mercado)}.`;
    }

    function pintarResultado() {
        const imb = imbActual();
        const gt = RT.store.get(KEY_GT, null);
        const r = opcionesCosto(imb, calc.ti, precios, numOk(gt) ? gt : null, feeActual(), DATA.gold_token.tokens);
        const horas = DATA.duracion_h;
        const valor = (o) => (o && o.total !== null) ? `<span class="rt-num">${RT.gp(o.total)}</span>` : '<span class="rt-note">faltan precios</span>';

        let soloGt;
        if (!imb.gt) soloGt = '<span class="rt-note">Yana no vende estos materiales</span>';
        else soloGt = valor(r.soloGt);

        let mejorHtml;
        if (r.mejor) {
            const ahorro = (r.market.total !== null && r.mejor.total < r.market.total) ? r.market.total - r.mejor.total : 0;
            mejorHtml = `<div class="rt-stat imb-mejor">
                <div class="rt-stat-label">Lo más barato</div>
                <div class="rt-big rt-num">${RT.gp(r.mejor.total)}</div>
                <div class="small mt-1">${textoOpcion(r.mejor, calc.ti)}</div>
                <div class="rt-note mt-1">Incluye la tarifa del shrine (${RT.gp(r.fee)}).${numOk(horas) && horas > 0 ? ` Son <strong class="rt-num">${RT.gp(r.mejor.total / horas)}</strong> por hora de uso (dura ${horas} h).` : ''}${ahorro > 0 ? ` Te ahorras <strong class="rt-pos rt-num">${RT.gp(ahorro)}</strong> frente a comprar todo en el market.` : ''}</div>
            </div>`;
        } else {
            mejorHtml = `<div class="rt-stat imb-mejor"><div class="rt-stat-label">Lo más barato</div><div class="rt-note">Ingresa el precio de los materiales${imb.gt ? ' o del Gold Token' : ''} para calcular.</div></div>`;
        }

        const faltan = [...new Set(r.opciones.flatMap(o => o.faltan))];
        const avisoFaltan = (!r.completo && r.mejor)
            ? `<p class="rt-note mt-2 mb-0"><i class="bi bi-exclamation-circle"></i> Faltan precios de ${faltan.map(RT.esc).join(', ')}: por ahora solo comparamos las opciones que se pueden calcular.</p>`
            : '';

        let tabla = '';
        if (r.opciones.length > 1) {
            tabla = `<div class="rt-table-wrap mt-2"><table class="rt-table imb-opciones">
                <thead><tr><th>Opción</th><th class="rt-right">Total</th></tr></thead>
                <tbody>${r.opciones.map(o => `<tr class="${r.mejor === o ? 'imb-op-mejor' : ''}">
                    <td>${o.paquete === -1 ? 'Todo market' : `Paquete ${TIER_NOMBRE[o.paquete]} (${o.tokens} GT)${o.mercado.length ? ' + market' : ''}`}</td>
                    <td class="rt-right rt-num">${o.total !== null ? RT.kk(o.total) : '–'}</td></tr>`).join('')}</tbody>
            </table></div>`;
        }

        $calcRes.innerHTML = `${mejorHtml}
            <div class="row g-2 mt-1">
                <div class="col-6"><div class="rt-stat"><div class="rt-stat-label">Solo market</div><div class="rt-stat-value">${valor(r.market)}</div></div></div>
                <div class="col-6"><div class="rt-stat"><div class="rt-stat-label">Solo Gold Token</div><div class="rt-stat-value">${soloGt}</div></div></div>
            </div>${avisoFaltan}${tabla}`;
    }

    function pintarCalc() {
        $calcImb.value = imbActual().id;
        tierGroup.set(String(calc.ti));
        const gt = RT.store.get(KEY_GT, null);
        if (document.activeElement !== $calcGt) $calcGt.value = numOk(gt) ? RT.fmt(gt) : '';
        pintarFee();
        pintarMats();
        pintarResultado();
    }

    function guardarCalc() { RT.store.set(KEY_CALC, { id: calc.id, ti: calc.ti }); }

    function pintarRegla() {
        const g = DATA.gold_token;
        const nombres = g.imbuements.map(id => (DATA.imbuements.find(i => i.id === id) || { n: id }).n);
        $regla.innerHTML = `
            <p class="mb-2"><strong>${RT.esc(g.npc)}</strong> (${RT.esc(g.lugar)}) cambia Gold Tokens por los materiales de <strong>${nombres.map(RT.esc).join(', ')}</strong>. Nada más: el resto de los imbuements se arma con materiales del market o de tu loot.</p>
            <p class="mb-2">Vende <strong>paquetes cerrados por tier</strong>: Basic ${g.tokens.basic} GT, Intricate ${g.tokens.intricate} GT y Powerful ${g.tokens.powerful} GT. Cada paquete trae <strong>todos</strong> los materiales de ese tier (el Intricate incluye los del Basic y el Powerful los tres). No vende materiales sueltos.</p>
            <p class="mb-2">Por eso, para un tier hay pocas formas de comprar: todo en el market, el paquete completo de ese tier, o el paquete de un tier más bajo y lo que falte en el market (por ejemplo, para Powerful: paquete Intricate y el tercer material en el market). La calculadora prueba todas esas opciones y te muestra la más barata. La tarifa del shrine se paga igual en todos los casos, y comprar el paquete Powerful no te desbloquea el Powerful: eso se gana aparte.</p>
            <p class="mb-0">Fuentes: <a href="https://tibia.fandom.com/wiki/Yana" target="_blank" rel="noopener">Yana en TibiaWiki</a> y el diálogo de Yana en <a href="https://github.com/opentibiabr/canary" target="_blank" rel="noopener">Canary</a> (base de muchos OT). Si en RubinOT ves otra cosa al decirle <span class="rt-kbd">trade</span> a Yana, avísanos.</p>`;
    }

    /* ---------- Eventos ---------- */
    const tierGroup = RT.optionGroup('#calcTier', {
        onChange(v) { calc.ti = Number(v); guardarCalc(); pintarCalc(); }
    });

    $calcImb.addEventListener('change', () => { calc.id = $calcImb.value; guardarCalc(); pintarCalc(); });

    const recalcular = RT.debounce(pintarResultado, 150);
    $calcGt.addEventListener('input', () => {
        const v = RT.parseNum($calcGt.value);
        if (numOk(v) && v >= 0) RT.store.set(KEY_GT, v); else RT.store.del(KEY_GT);
        recalcular();
    });
    $calcGt.addEventListener('blur', () => { const v = RT.store.get(KEY_GT, null); $calcGt.value = numOk(v) ? RT.fmt(v) : ''; });

    $calcFee.addEventListener('input', () => {
        const k = TIER_KEYS[calc.ti];
        const v = RT.parseNum($calcFee.value);
        if (numOk(v) && v >= 0) feeOverride[k] = v; else delete feeOverride[k];
        RT.store.set(KEY_FEE, feeOverride);
        recalcular();
    });
    $calcFee.addEventListener('blur', pintarFee);
    $calcFeeNota.addEventListener('click', (e) => {
        if (e.target.id !== 'feeReset') return;
        e.preventDefault();
        delete feeOverride[TIER_KEYS[calc.ti]];
        RT.store.set(KEY_FEE, feeOverride);
        pintarFee();
        pintarResultado();
    });

    $calcMats.addEventListener('input', (e) => {
        const inp = e.target.closest('input[data-mat]');
        if (!inp) return;
        const v = RT.parseNum(inp.value);
        if (numOk(v) && v >= 0) precios[inp.dataset.mat] = v; else delete precios[inp.dataset.mat];
        RT.store.set(KEY_PRECIOS, precios);
        recalcular();
    });
    $calcMats.addEventListener('focusout', (e) => {
        const inp = e.target.closest('input[data-mat]');
        if (!inp) return;
        const v = precios[inp.dataset.mat];
        inp.value = numOk(v) ? RT.fmt(v) : '';
    });

    RT.optionGroup($filtros, { onChange(v) { filtro = v || 'todos'; pintarLista(); } });
    $buscar.addEventListener('input', RT.debounce(pintarLista, 150));

    $lista.addEventListener('click', (e) => {
        const b = e.target.closest('[data-calc]');
        if (!b) return;
        calc.id = b.dataset.calc;
        guardarCalc();
        pintarCalc();
        document.getElementById('calculadora').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    /* ---------- Inicio ---------- */
    RT.data('imbuements').then(d => {
        DATA = d;
        DATA.imbuements.forEach(i => { i._idx = indice(i); });
        if (!DATA.imbuements.some(i => i.id === calc.id)) calc.id = DATA.imbuements[0].id;
        if (!(calc.ti >= 0 && calc.ti <= 2)) calc.ti = 2;
        const act = document.getElementById('actualizado');
        if (act && d.actualizado) act.textContent = d.actualizado;
        llenarSelect();
        pintarRegla();
        pintarLista();
        pintarCalc();
    }).catch(err => {
        console.error(err);
        RT.error($lista, 'No se pudieron cargar los imbuements. Recarga la página.');
        RT.error($calcRes, 'Sin datos para calcular.');
    });
})();
