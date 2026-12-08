/* =========================================================
   Calculadora de Skills (exercise weapons) · RubinOT
   ---------------------------------------------------------
   Fórmula de puntos por nivel (TibiaWiki, "Formulae"):
     puntos para subir de s a s+1 = A · b^(s − c)
     A: Magic Level 1600 (mana), melee/fist 50, distance 30, shielding 100
     c: 0 para Magic Level, 10 para el resto
     b: constante de la vocación (tabla VOC_B)
   Puntos que da cada carga en RubinOT: dependen del stage de rate de la
   skill (rubinot.com.br/serverinfo) y se calibraron contra la calculadora
   oficial (wiki.rubinot.com/pt-BR/calculadora-de-skill) el 2026-12-04.
   ========================================================= */
(function () {
    'use strict';

    const SKILLS = {
        melee:    { nombre: 'Axe / Club / Sword', A: 50,   c: 10, icon: 'bi-hammer' },
        distance: { nombre: 'Distance',           A: 30,   c: 10, icon: 'bi-bullseye' },
        magic:    { nombre: 'Magic Level',        A: 1600, c: 0,  icon: 'bi-stars' },
        shield:   { nombre: 'Shielding',          A: 100,  c: 10, icon: 'bi-shield' },
        fist:     { nombre: 'Fist',               A: 50,   c: 10, icon: 'bi-hand-index-thumb' }
    };

    // Constantes de vocación (b) — TibiaWiki, Formulae
    const VOC_B = {
        knight:   { magic: 3.0,  melee: 1.1, fist: 1.1, distance: 1.4, shield: 1.1 },
        paladin:  { magic: 1.4,  melee: 1.2, fist: 1.2, distance: 1.1, shield: 1.1 },
        sorcerer: { magic: 1.1,  melee: 2.0, fist: 1.5, distance: 2.0, shield: 1.5 },
        druid:    { magic: 1.1,  melee: 1.8, fist: 1.5, distance: 1.8, shield: 1.5 },
        monk:     { magic: 1.25, melee: 1.4, fist: 1.1, distance: 1.5, shield: 1.15 }
    };
    const SKILL_PRINCIPAL = { knight: 'melee', paladin: 'distance', sorcerer: 'magic', druid: 'magic', monk: 'fist' };

    // Stages de rate de RubinOT (serverinfo). hasta = nivel actual máximo del stage.
    const STAGES_SKILL = [{ hasta: 80, rate: 10 }, { hasta: 100, rate: 7 }, { hasta: 120, rate: 4 }, { hasta: Infinity, rate: 2 }];
    const STAGES_MAGIC = [{ hasta: 80, rate: 10 }, { hasta: 100, rate: 7 }, { hasta: 120, rate: 4 }, { hasta: 130, rate: 3 }, { hasta: Infinity, rate: 2 }];

    // Puntos que entrega 1 carga, por stage (mismo orden que los stages)
    const PUNTOS_CARGA = {
        melee:    [68, 47, 27, 13],
        fist:     [68, 47, 27, 13],
        distance: [67, 47, 27, 13],
        shield:   [63, 44, 25, 12],
        magic:    [5989, 4192, 2395, 1796, 1197]
    };

    // Armas de entrenamiento. Precios por defecto según la calculadora oficial de RubinOT,
    // salvo la Durable: la oficial usa 125.000 gp, 10 veces menos por carga que las demás
    // (probable error de tipeo); usamos el precio de Tibia global, 1.250.000 gp.
    const ARMAS = [
        { id: 'daily',    nombre: 'Daily Exercise Weapon',   cargas: 45000, gp: 27300000, rc: 390 },
        { id: 'lasting',  nombre: 'Lasting Exercise Weapon', cargas: 14400, gp: 10000000, rc: 190 },
        { id: 'durable',  nombre: 'Durable Exercise Weapon', cargas: 1800,  gp: 1250000,  rc: 80 },
        { id: 'exercise', nombre: 'Exercise Weapon',         cargas: 500,   gp: 347222,   rc: 40 }
    ];
    const SEG_POR_CARGA = 2;

    /* ---------------- Cálculo puro ---------------- */
    function stageDe(skill, s) {
        const tabla = skill === 'magic' ? STAGES_MAGIC : STAGES_SKILL;
        for (let i = 0; i < tabla.length; i++) if (s <= tabla[i].hasta) return { i, rate: tabla[i].rate };
        return { i: tabla.length - 1, rate: tabla[tabla.length - 1].rate };
    }

    /**
     * @returns {{cargas:number, niveles:Array, puntos:number}}
     */
    function calcular({ vocacion, skill, actual, deseado, falta, dummy, doble }) {
        const sk = SKILLS[skill];
        const b = VOC_B[vocacion][skill];
        const niveles = [];
        let cargasExactas = 0;
        let puntosTotal = 0;
        for (let s = actual; s < deseado; s++) {
            const factor = s === actual ? falta / 100 : 1;
            const puntos = sk.A * Math.pow(b, s - sk.c) * factor;
            const st = stageDe(skill, s);
            let porCarga = PUNTOS_CARGA[skill][st.i];
            if (doble) porCarga *= 2;
            const c = puntos / porCarga;
            cargasExactas += c;
            puntosTotal += puntos;
            niveles.push({ s, puntos, rate: st.rate * (doble ? 2 : 1), porCarga, cargas: c });
        }
        let cargas = Math.ceil(cargasExactas - 1e-9);
        if (dummy) cargas = Math.ceil(cargas * 0.9 - 1e-9);
        return { cargas, niveles, puntos: puntosTotal };
    }

    /** Combinación por tamaño: las más grandes primero y lo que sobra con las más chicas. */
    function combinar(cargas, armas) {
        const out = armas.map(a => ({ ...a, n: 0 }));
        let resto = cargas;
        for (let i = 0; i < out.length; i++) {
            const a = out[i];
            if (i === out.length - 1) { a.n = Math.ceil(resto / a.cargas); resto = 0; break; }
            a.n = Math.floor(resto / a.cargas);
            resto -= a.n * a.cargas;
        }
        if (resto > 0) out[out.length - 1].n += Math.ceil(resto / out[out.length - 1].cargas);
        return out.filter(a => a.n > 0);
    }

    function totales(lista) {
        return lista.reduce((t, a) => ({
            n: t.n + a.n, cargas: t.cargas + a.n * a.cargas, gp: t.gp + a.n * a.gp, rc: t.rc + a.n * a.rc
        }), { n: 0, cargas: 0, gp: 0, rc: 0 });
    }

    function duracion(seg) {
        seg = Math.round(seg);
        const d = Math.floor(seg / 86400); seg -= d * 86400;
        const h = Math.floor(seg / 3600); seg -= h * 3600;
        const m = Math.floor(seg / 60);
        const partes = [];
        if (d) partes.push(d + 'd');
        if (h || d) partes.push(h + 'h');
        partes.push(m + 'min');
        return partes.join(' ');
    }

    // Exponer para pruebas / otras herramientas
    window.RTSkills = { calcular, combinar, totales, SKILLS, VOC_B, PUNTOS_CARGA, ARMAS, STAGES_SKILL, STAGES_MAGIC };
    if (typeof document === 'undefined' || !document.getElementById('calcSkills')) return;

    /* ---------------- UI ---------------- */
    const $ = (id) => document.getElementById(id);
    const estado = Object.assign({
        vocacion: 'knight', skill: 'melee', actual: 100, deseado: 110, falta: 100,
        dummy: false, doble: false, vip: false, boosted: false, modo: 'combo',
        precios: null
    }, RT.store.get('calc-skills', {}));
    const compartido = RT.share.read();
    if (compartido && compartido.vocacion) Object.assign(estado, compartido);

    function precios() {
        const p = estado.precios || {};
        return ARMAS.map(a => ({ ...a, gp: p[a.id] && isFinite(p[a.id].gp) ? p[a.id].gp : a.gp, rc: p[a.id] && isFinite(p[a.id].rc) ? p[a.id].rc : a.rc }));
    }

    const vocGroup = RT.optionGroup('#vocacion', {
        onChange: (v) => {
            estado.vocacion = v;
            estado.skill = SKILL_PRINCIPAL[v];
            skillGroup.set(estado.skill);
            render();
        }
    });
    const skillGroup = RT.optionGroup('#skill', { onChange: (v) => { estado.skill = v; render(); } });
    const modoGroup = RT.optionGroup('#modo', { onChange: (v) => { estado.modo = v; render(); } });

    function leerEntradas() {
        estado.actual = Math.max(0, Math.floor(Number($('actual').value) || 0));
        estado.deseado = Math.max(0, Math.floor(Number($('deseado').value) || 0));
        let f = Number(String($('falta').value).replace(',', '.'));
        if (!isFinite(f) || f <= 0) f = 100;
        estado.falta = Math.min(100, f);
        estado.dummy = $('dummy').checked;
        estado.doble = $('doble').checked;
        estado.vip = $('vip').checked;
        estado.boosted = $('boosted').checked;
        // Solo se guardan los precios que el usuario cambió; el resto sigue a los valores por defecto
        const p = {};
        ARMAS.forEach(a => {
            const gp = RT.parseNum($('gp-' + a.id).value);
            const rc = RT.parseNum($('rc-' + a.id).value);
            const val = { gp: isFinite(gp) ? gp : a.gp, rc: isFinite(rc) ? rc : a.rc };
            if (val.gp !== a.gp || val.rc !== a.rc) p[a.id] = val;
        });
        estado.precios = Object.keys(p).length ? p : null;
    }

    function pintarEntradas() {
        vocGroup.set(estado.vocacion);
        skillGroup.set(estado.skill);
        modoGroup.set(estado.modo);
        $('actual').value = estado.actual;
        $('deseado').value = estado.deseado;
        $('falta').value = estado.falta;
        $('dummy').checked = !!estado.dummy;
        $('doble').checked = !!estado.doble;
        $('vip').checked = !!estado.vip;
        $('boosted').checked = !!estado.boosted;
        precios().forEach(a => {
            $('gp-' + a.id).value = RT.fmt(a.gp);
            $('rc-' + a.id).value = RT.fmt(a.rc);
        });
    }

    function segundos(cargas) {
        let s = cargas * SEG_POR_CARGA;
        if (estado.boosted) s /= 2;
        if (estado.vip) s *= 0.9;
        return s;
    }

    function filaArma(a) {
        return `<div class="d-flex align-items-center gap-2 py-2 border-bottom border-secondary border-opacity-25">
            <span class="rt-sprite-fallback"><i class="bi bi-hammer"></i></span>
            <div class="flex-grow-1">
                <div class="fw-bold">${RT.esc(a.nombre)}</div>
                <div class="rt-note">${RT.fmt(a.cargas)} cargas c/u</div>
            </div>
            <div class="text-end">
                <div class="rt-big" style="font-size:1.3rem">×${RT.fmt(a.n)}</div>
                <div class="rt-note">${RT.fmt(a.n * a.cargas)} cargas</div>
            </div>
        </div>`;
    }

    function render() {
        leerEntradas();
        RT.store.set('calc-skills', estado);
        const $res = $('resultado');
        const $cmp = $('comparar');
        const $det = $('detalle');

        const maxSkill = estado.skill === 'magic' ? 0 : 10;
        if (estado.actual < maxSkill) {
            $res.innerHTML = `<div class="rt-empty"><i class="bi bi-info-circle"></i>La skill mínima es ${maxSkill}.</div>`;
            $cmp.innerHTML = ''; $det.innerHTML = '';
            return;
        }
        if (estado.deseado <= estado.actual) {
            $res.innerHTML = `<div class="rt-empty"><i class="bi bi-info-circle"></i>La skill que quieres tiene que ser mayor que la actual.</div>`;
            $cmp.innerHTML = ''; $det.innerHTML = '';
            return;
        }
        if (estado.deseado - estado.actual > 200) {
            $res.innerHTML = `<div class="rt-empty"><i class="bi bi-info-circle"></i>Calcula de a máximo 200 niveles por vez.</div>`;
            $cmp.innerHTML = ''; $det.innerHTML = '';
            return;
        }

        const r = calcular(estado);
        const armas = precios();
        const opciones = [
            { id: 'combo', nombre: 'Combinación', lista: combinar(r.cargas, armas) },
            ...armas.map(a => ({ id: a.id, nombre: 'Solo ' + a.nombre.replace(' Exercise Weapon', '').replace('Exercise Weapon', 'Exercise'), lista: combinar(r.cargas, [a]) }))
        ];
        const elegida = opciones.find(o => o.id === estado.modo) || opciones[0];
        const tot = totales(elegida.lista);
        const seg = segundos(r.cargas);
        const sk = SKILLS[estado.skill];
        const voc = RT.vocacion(estado.vocacion);

        $res.innerHTML = `
            <div class="rt-note mb-2">${RT.esc(voc.nombre)} · ${RT.esc(sk.nombre)} · de ${RT.fmt(estado.actual)} a ${RT.fmt(estado.deseado)}</div>
            <div class="row g-2 mb-3">
                <div class="col-6 col-md-3"><div class="rt-stat"><div class="rt-stat-label">Cargas</div><div class="rt-stat-value rt-num">${RT.fmt(r.cargas)}</div></div></div>
                <div class="col-6 col-md-3"><div class="rt-stat"><div class="rt-stat-label">Tiempo</div><div class="rt-stat-value rt-num">${duracion(seg)}</div></div></div>
                <div class="col-6 col-md-3"><div class="rt-stat"><div class="rt-stat-label">Costo en gold</div><div class="rt-stat-value rt-num" title="${RT.gp(tot.gp)}">${RT.kk(tot.gp)}</div></div></div>
                <div class="col-6 col-md-3"><div class="rt-stat"><div class="rt-stat-label">Rubini Coins</div><div class="rt-stat-value rt-num">${RT.fmt(tot.rc)} RC</div></div></div>
            </div>
            <h3 class="rt-panel-title mb-1"><i class="bi bi-bag"></i> Armas que necesitas <span class="rt-panel-aside">${RT.esc(elegida.nombre)}</span></h3>
            ${elegida.lista.map(filaArma).join('')}
            <p class="rt-note mt-2 mb-0">
                ${RT.fmt(r.puntos)} ${estado.skill === 'magic' ? 'de mana gastado' : 'skill tries'} en total.
                Te sobran ${RT.fmt(tot.cargas - r.cargas)} cargas.
                Costo exacto en gold: <strong>${RT.gp(tot.gp)}</strong>.
            </p>
            <a class="btn btn-rt mt-3" href="/comprar-rubini-coins?cantidad=${tot.rc}"><i class="bi bi-coin"></i> Cotizar ${RT.fmt(tot.rc)} Rubini Coins</a>
            <span class="rt-note d-block mt-1">Se venden en packs de 250, así que te cotizamos ${RT.fmt(Math.max(250, Math.ceil(tot.rc / 250) * 250))} RC.</span>
        `;

        $cmp.innerHTML = `
            <div class="rt-table-wrap"><table class="rt-table">
                <thead><tr><th>Opción</th><th>Armas</th><th class="rt-right">Gold</th><th class="rt-right">RC</th></tr></thead>
                <tbody>${opciones.map(o => {
                    const t = totales(o.lista);
                    const minGp = Math.min(...opciones.map(x => totales(x.lista).gp));
                    const minRc = Math.min(...opciones.map(x => totales(x.lista).rc));
                    return `<tr${o.id === elegida.id ? ' style="background:rgba(255,215,0,.07)"' : ''}>
                        <td>${RT.esc(o.nombre)}</td>
                        <td class="rt-note">${o.lista.map(a => a.n + '× ' + RT.esc(a.nombre.replace(' Exercise Weapon', '').replace('Exercise Weapon', 'Exercise'))).join(', ')}</td>
                        <td class="rt-right rt-num ${t.gp === minGp ? 'rt-pos' : ''}">${RT.kk(t.gp)}</td>
                        <td class="rt-right rt-num ${t.rc === minRc ? 'rt-pos' : ''}">${RT.fmt(t.rc)}</td>
                    </tr>`;
                }).join('')}</tbody>
            </table></div>
            <p class="rt-note mt-2 mb-0">En verde, la opción más barata en cada moneda. El tiempo es el mismo en todas: depende de las cargas, no del arma.</p>
        `;

        const filas = r.niveles.map(n => `<tr>
            <td>${n.s} → ${n.s + 1}</td>
            <td class="rt-right rt-num">${RT.fmt(n.puntos)}</td>
            <td class="rt-right">${n.rate}x</td>
            <td class="rt-right rt-num">${RT.fmt(n.porCarga)}</td>
            <td class="rt-right rt-num">${RT.fmt(Math.ceil(n.cargas * (estado.dummy ? 0.9 : 1)))}</td>
        </tr>`).join('');
        $det.innerHTML = `<div class="rt-table-wrap rt-scroll"><table class="rt-table">
            <thead><tr><th>Nivel</th><th class="rt-right">${estado.skill === 'magic' ? 'Mana' : 'Tries'}</th><th class="rt-right">Rate</th><th class="rt-right">Por carga</th><th class="rt-right">Cargas</th></tr></thead>
            <tbody>${filas}</tbody></table></div>`;
    }

    // Inputs de precios
    $('precios').innerHTML = ARMAS.map(a => `
        <div class="row g-2 align-items-center mb-2">
            <div class="col-12 col-sm-4 small">${RT.esc(a.nombre)}</div>
            <div class="col-6 col-sm-4"><div class="input-group input-group-sm"><input id="gp-${a.id}" class="form-control" inputmode="numeric" aria-label="Precio en gold de ${RT.esc(a.nombre)}"><span class="input-group-text bg-dark text-secondary border-secondary">gp</span></div></div>
            <div class="col-6 col-sm-4"><div class="input-group input-group-sm"><input id="rc-${a.id}" class="form-control" inputmode="numeric" aria-label="Precio en Rubini Coins de ${RT.esc(a.nombre)}"><span class="input-group-text bg-dark text-secondary border-secondary">RC</span></div></div>
        </div>`).join('');

    pintarEntradas();
    const rerender = RT.debounce(render, 150);
    document.querySelectorAll('#calcSkills input').forEach(el => el.addEventListener('input', rerender));
    document.querySelectorAll('#calcSkills input[type=checkbox]').forEach(el => el.addEventListener('change', render));
    $('resetPrecios').addEventListener('click', () => { estado.precios = null; pintarEntradas(); render(); RT.toast('Precios restablecidos'); });
    $('compartir').addEventListener('click', () => {
        const { precios: _omit, ...resto } = estado;
        RT.copy(RT.share.url(resto), 'Link copiado: compártelo con tu party');
    });
    $('falta').addEventListener('blur', () => { $('falta').value = estado.falta; });
    render();
})();
