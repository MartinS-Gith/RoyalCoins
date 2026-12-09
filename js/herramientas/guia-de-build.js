/* =========================================================
   Guía de Build — junta las otras herramientas para una hunt.
   Usa: RT (comun.js), RTBuild (build-motor.js: tramos, análisis, arma), RTEquipo (equipo-motor.js),
        RTProficiency (proficiency-motor.js), RTWheel (wheel-motor.js) y RTCharms (charms-motor.js, si está cargado).
   Datos: hunts, criaturas, equipo, imbuements, builds-revisadas (+ los que cargan los motores).
   Acepta ?hunt=<id> (desde el Buscador de Hunts y Spots para Tasks) y #c=... (link compartido).
   El level se elige por tramos de 50 (8, 50, 100…); estado.l guarda el inicio del tramo.
   ========================================================= */
(function () {
    'use strict';

    const $ = (s) => document.querySelector(s);
    const STORE_KEY = 'guia-build';
    const ELEMENTOS = ['physical', 'fire', 'ice', 'energy', 'earth', 'death', 'holy'];

    /* Imbuement según elemento (ids de imbuements.json) */
    const IMB_PROT = { fire: 'dragon-hide', ice: 'quara-scale', energy: 'cloud-fabric', earth: 'snake-skin', death: 'lich-shroud', holy: 'demon-presence' };
    const IMB_SKILL = { sword: 'slash', axe: 'chop', club: 'bash', distance: 'precision', wand: 'epiphany', rod: 'epiphany', fist: 'punch' };

    /* Skill principal en la Calculadora de Skills */
    const SKILL_CALC = { knight: 'melee', paladin: 'distance', sorcerer: 'magic', druid: 'magic', monk: 'fist' };

    const B = window.RTBuild;
    let D = {};            // datos cargados
    let CRI = new Map();   // nombre → criatura
    const params = new URLSearchParams(location.search);
    let estado = leerEstado();

    /* ---------------- Estado ---------------- */
    function leerEstado() {
        const def = { v: 'knight', l: 150, m: 'solo', h: null, a: 'sword' };
        const compartido = RT.share.read();
        const s = Object.assign({}, def, RT.store.get(STORE_KEY, {}), compartido || {});
        if (params.get('hunt')) s.h = params.get('hunt');
        if (!RT.vocacion(s.v)) s.v = def.v;
        s.l = B.tramoDe(s.l);  // links y datos guardados con otro level (623) caen en su tramo (600)
        if (!['solo', 'party'].includes(s.m)) s.m = 'solo';
        if (!['sword', 'axe', 'club'].includes(s.a)) s.a = 'sword';
        return s;
    }
    function guardar() {
        RT.store.set(STORE_KEY, estado);
        const q = estado.h ? '?hunt=' + encodeURIComponent(estado.h) : '';
        try { history.replaceState(null, '', location.pathname + q); } catch (e) { /* nada */ }
    }

    /* ---------------- Hunts ---------------- */
    function lvlHunt(h, voc) {
        if (!h.lvl) return null;
        if (voc === 'sorcerer' || voc === 'druid') return h.lvl.mage || null;
        if (voc === 'monk') return h.lvl.monk || h.lvl.knight || null;
        return h.lvl[voc] || null;
    }
    /** Último level del tramo elegido (600 → 649; 2000 → sin tope). */
    const finTramo = () => (estado.l >= B.TRAMOS[B.TRAMOS.length - 1] ? Infinity : estado.l < 50 ? 49 : estado.l + 49);
    /* Las hunts separadas por sección se listan por sus partes, no por la hunt madre */
    const elegibles = () => D.hunts.filter(h => !h.partes);
    function huntsSugeridas() {
        const l = estado.l;
        return elegibles()
            .map(h => ({ h, lv: lvlHunt(h, estado.v) }))
            .filter(x => x.lv && x.lv <= finTramo() && x.lv >= Math.floor(l * 0.5))
            .sort((a, b) => b.lv - a.lv || (b.h.exp || 0) - (a.h.exp || 0));
    }
    function buscarHunts(q) {
        const t = RT.norm(q);
        return elegibles()
            .filter(h => RT.norm(h.n).includes(t) || RT.norm(h.zona || '').includes(t) || RT.norm(h.ciudad || '').includes(t) || h.criaturas.some(c => RT.norm(c).includes(t)))
            .map(h => ({ h, lv: lvlHunt(h, estado.v) }))
            .sort((a, b) => (a.lv || 9999) - (b.lv || 9999));
    }
    function pintarHunts() {
        const q = $('#buscarHunt').value.trim();
        const lista = q.length >= 2 ? buscarHunts(q) : huntsSugeridas();
        $('#notaHunts').textContent = q.length >= 2
            ? `${lista.length} hunts con "${q}".`
            : `Hunts con nivel recomendado entre ${RT.fmt(Math.floor(estado.l * 0.5))} y ${finTramo() === Infinity ? 'más' : RT.fmt(finTramo())} para ${RT.vocacion(estado.v).nombre} (${lista.length}).`;
        if (!lista.length) {
            $('#listaHunts').innerHTML = '<div class="rt-empty py-3">No hay hunts. Prueba con otro level o búscala por nombre.</div>';
            return;
        }
        $('#listaHunts').innerHTML = lista.slice(0, 60).map(({ h, lv }) => `
            <button type="button" class="gb-hunt${h.id === estado.h ? ' active' : ''}" data-hunt="${RT.esc(h.id)}" role="option" aria-selected="${h.id === estado.h}">
                <span class="gb-hunt-n">${RT.esc(h.n)}</span>
                <span class="gb-hunt-m">${h.zona ? RT.esc(h.zona) + ' · ' : ''}${RT.esc(h.ciudad || '–')}${lv ? ' · lvl ' + (h.aprox ? '~' : '') + RT.fmt(lv) : ''}${h.exp ? ' · exp ' + '★'.repeat(h.exp) : ''}</span>
            </button>`).join('');
    }

    /* ---------------- Análisis y arma (RTBuild) ---------------- */
    /** Correcciones a mano (builds-revisadas.json) para la hunt, vocación, tramo y tipo de arma actuales. */
    function ajusteActual(h) {
        return B.ajustesPara(D.revisadas, h.id, estado.v, estado.l, estado.v === 'knight' ? estado.a : undefined);
    }
    function elegirArma(an, ajuste) {
        const opts = { level: estado.l };
        if (estado.v === 'knight') { opts.tipo = estado.a; opts.manos = 1; }
        return B.elegirArma(an, { vocacion: estado.v, level: estado.l, tipo: opts.tipo }, RTProficiency.armasPara(estado.v, opts), ajuste);
    }
    /** Elemento con que pega el arma: el elemental si lo tiene, el del bond (monk) o físico. */
    const elementoArma = (a) => (a.dano && (a.atkEl || a.tipo === 'wand' || a.tipo === 'rod') ? a.dano : a.bond || 'physical');

    /* ---------------- Equipo ---------------- */
    function prioridad() {
        if (estado.m === 'solo') return 'equilibrio';
        return estado.v === 'knight' ? 'proteccion' : 'ofensiva';
    }
    function elementosEquipo(an) {
        const els = an.recibido.filter(r => r.pct >= 0.25).slice(0, 3).map(r => r.el);
        return els.length ? els : ['physical'];
    }
    function equipo(an, arma, ajuste) {
        return RTEquipo.recomendar({
            fijos: ajuste.piezas,
            vocacion: estado.v, level: estado.l, elementos: elementosEquipo(an), prioridad: prioridad(),
            items: D.equipo.items, arma: estado.v === 'knight' ? estado.a : null,
            mano: estado.v === 'paladin' ? (arma && arma.manos === 1 ? 'shield' : 'quiver') : null, top: 3
        });
    }

    /* ---------------- Imbuements ---------------- */
    function imbuements(an, arma, eq) {
        const imb = (id) => D.imbuements.imbuements.find(i => i.id === id);
        const protMejor = an.recibido.filter(r => r.el !== 'physical' && IMB_PROT[r.el]);
        const filas = [];
        const agregar = (pieza, nombrePieza, slots, ids, porque) => {
            const usados = ids.filter(Boolean).slice(0, slots).map(imb).filter(Boolean);
            filas.push({ pieza, nombrePieza, slots, usados, porque });
        };
        // Arma: sustain (Vampirism/Void) y luego el de daño que calcula el motor
        if (arma) {
            const slots = arma.imb || 0;
            if (estado.v === 'sorcerer' || estado.v === 'druid') {
                agregar('arma', arma.n, slots, ['void', 'vampirism', 'strike'], 'Mana Leech y Life Leech para el sustain, y Strike (crítico) si tu arma tiene un tercer slot.');
            } else {
                const dano = B.imbuementDano(an, arma, estado.v, estado.l);
                agregar('arma', arma.n, slots, ['vampirism', 'void', dano], 'Sustain (Vampirism/Void) y luego daño: ' + porqueDano(an, arma, dano));
            }
        }
        const pieza = (slot) => eq.set[slot] && eq.set[slot].item;
        const helm = pieza('helmet');
        if (helm) {
            const skill = arma ? IMB_SKILL[arma.tipo] : null;
            agregar('helmet', helm.n, helm.imb || 0, [skill, 'void'], 'Tu skill principal y Mana Leech.');
        }
        const arm = pieza('armor');
        if (arm) {
            agregar('armor', arm.n, arm.imb || 0, [protMejor[0] && IMB_PROT[protMejor[0].el], 'vampirism'],
                protMejor[0] ? `Protección contra ${RT.ELEMENTO_NOMBRE[protMejor[0].el]}, el elemento que más te pega aparte de Physical.` : 'Life Leech.');
        }
        const mano = pieza('mano');
        if (mano && mano.slot !== 'quiver') {
            const segunda = protMejor[1] || protMejor[0];
            agregar('mano', mano.n, mano.imb || 0, [segunda && IMB_PROT[segunda.el], 'blockade'],
                segunda ? `Protección contra ${RT.ELEMENTO_NOMBRE[segunda.el]}.` : 'Shielding.');
        }
        const boots = pieza('boots');
        if (boots) agregar('boots', boots.n, boots.imb || 0, ['swiftness'], 'Speed para moverte y escapar.');
        return filas;
    }

    /** Explica el imbuement de daño del arma (knight, paladin, monk). */
    function porqueDano(an, arma, dano) {
        const pct = (el) => Math.round(B.efectividad(an, el)) + '%';
        const el = Object.keys(B.IMB_DANO).find(k => B.IMB_DANO[k] === dano);
        if (estado.v === 'monk') {
            if (dano === 'venom') return `Venom, porque Earth le duele a esta hunt (${pct('earth')}) más que Physical (${pct('physical')}).`;
            return arma.bond && arma.bond !== 'physical'
                ? `Punch (fist fighting): tu arma ya pega ${RT.ELEMENTO_NOMBRE[arma.bond]}, así que no hay daño físico que convertir.`
                : 'Punch (fist fighting), porque Earth no le duele a esta hunt más que Physical.';
        }
        if (dano !== 'strike') return `${RT.titulo(dano)}: convierte la mitad del daño físico en ${RT.ELEMENTO_NOMBRE[el]}, que a esta hunt le duele ${pct(el)} (Physical ${pct('physical')}).`;
        if (arma.dano && arma.atkEl && arma.atkEl >= (arma.atk || 0)) return 'Strike (crítico): los imbuements de daño elemental solo convierten la parte física del golpe, y esta arma pega casi todo con su elemento.';
        if (estado.v === 'paladin' && B.MUNICION_AREA.has(B.municionPara(arma, estado.l))) return 'Strike (crítico): los imbuements de daño elemental no funcionan con munición de área como la Diamond Arrow.';
        return 'Strike (crítico): a esta hunt ningún elemento le duele más que Physical.';
    }

    /* ---------------- Charms ---------------- */
    function charms(an) {
        if (!window.RTCharms || !D.charms) return null;
        try {
            // Lo que guardó el Optimizador de Charms en este navegador (tiers, vida y maná)
            const pj = RT.store.get('charms:pj', {}) || {};
            const lim = RT.store.get('charms:limite', 'inf');
            return RTCharms.recomendar({
                criaturas: an.cs.map(c => ({ n: c.n, kills: 1 })),
                charms: RT.store.get('charms:tiers', null),
                hp: pj.hp || null, mana: pj.mana || null, level: estado.l,
                limite: lim === 'inf' ? Infinity : lim,
                datos: { charms: D.charms, criaturas: D.criaturas }
            });
        } catch (e) {
            console.warn('RTCharms', e);
            return null;
        }
    }

    /* ---------------- Pintar ---------------- */
    const linkHerr = (url, txt) => `<a class="btn btn-sm btn-rt-outline" href="${url}"><i class="bi bi-box-arrow-up-right"></i> ${txt}</a>`;
    const encode = (o) => RT.share.encode(o);

    function seccion(icono, titulo, cuerpo, aside) {
        return `<section class="rt-panel mb-3">
            <h2 class="rt-panel-title"><i class="bi ${icono}"></i> ${titulo}${aside ? `<span class="rt-panel-aside">${aside}</span>` : ''}</h2>
            ${cuerpo}
        </section>`;
    }

    function pintarHunt(h, an, rev, ajuste) {
        const lv = lvlHunt(h, estado.v);
        const debiles = an.ranking.slice(0, 3).map(el => RT.elemento(el, Math.round(an.debil[el].prom) + '%')).join(' ');
        const recibe = an.recibido.slice(0, 4).map(r => RT.elemento(r.el, Math.round(r.pct * 100) + '%')).join(' ');
        const bichos = an.cs.slice(0, 14).map(c => `<span class="gb-bicho" title="${RT.esc(c.n)} · ${RT.fmt(c.hp)} HP · ${RT.fmt(c.exp)} exp">${RT.sprite(c.n, 'criaturas', { file: c.img })}<span>${RT.esc(c.n)}</span></span>`).join('');
        const aviso = lv && lv > finTramo() ? `<p class="rt-note text-warning mb-2"><i class="bi bi-exclamation-triangle"></i> El nivel recomendado (${RT.fmt(lv)}) es mayor que tu tramo de level.</p>` : '';
        const supuestos = an.cs.filter(c => c.atacaSupuesto).length;
        const notaSupuestos = supuestos ? ` ${supuestos === an.cs.length ? 'Ningún monstruo de esta hunt tiene' : supuestos + ' de ' + an.cs.length + ' monstruos no tienen'} ataques en TibiaWiki: asumimos que pegan Physical.` : '';
        const notas = [rev.nota, ajuste.nota].filter(Boolean).map(n => `<p class="gb-nota mb-2"><i class="bi bi-info-circle"></i> ${RT.esc(n)}</p>`).join('');
        const madre = h.madre ? D.hunts.find(x => x.id === h.madre) : null;
        const hermanas = madre ? `<div class="mb-3"><span class="rt-label d-inline me-2">Secciones de ${RT.esc(madre.n)}</span>${madre.partes.map(id => {
            const p = D.hunts.find(x => x.id === id);
            return p ? `<button type="button" class="rt-chip${p.id === h.id ? ' active' : ''}" data-hunt="${RT.esc(p.id)}">${RT.esc(p.n.replace(madre.n, '').replace(/^\s*\(|\)\s*$/g, ''))}</button>` : '';
        }).join(' ')}</div>` : '';
        const marca = rev.revisada ? ' <span class="gb-revisada"><i class="bi bi-patch-check-fill"></i> Revisada a mano</span>' : '';
        const mapa = h.mapa ? `<a class="btn btn-sm btn-rt-outline" href="https://tibiamaps.io/map#${RT.esc(h.mapa)}" target="_blank" rel="noopener"><i class="bi bi-map"></i> Mapa</a>` : '';
        return seccion('bi-geo-alt', RT.esc(h.n) + marca, `
            ${notas}${aviso}
            ${hermanas}
            <div class="gb-kv mb-2">
                ${h.zona ? `<span><small>Zona</small>${RT.esc(h.zona)}</span>` : ''}
                <span><small>Ciudad</small>${RT.esc(h.ciudad || '–')}</span>
                <span><small>Nivel recomendado</small>${lv ? (h.aprox ? '~' : '') + RT.fmt(lv) : 'sin dato'}</span>
                <span><small>Exp / Loot</small>${h.exp ? '★'.repeat(h.exp) : '–'} / ${h.loot ? '★'.repeat(h.loot) : '–'}</span>
            </div>
            <div class="mb-2"><span class="rt-label d-inline me-2">Más débiles a</span>${debiles || '<span class="rt-note">sin dato</span>'}</div>
            <div class="mb-3"><span class="rt-label d-inline me-2">Te atacan con</span>${recibe || '<span class="rt-note">sin dato</span>'}
                <span class="rt-note d-block">% de los monstruos de la hunt que usan ese elemento (los más comunes pesan más).${notaSupuestos}</span></div>
            <div class="gb-bichos mb-3">${bichos}</div>
            <div class="d-flex flex-wrap gap-2">
                <a class="btn btn-sm btn-rt-outline" href="https://tibia.fandom.com/wiki/${encodeURIComponent((h.wiki || h.n).replace(/ /g, '_'))}" target="_blank" rel="noopener"><i class="bi bi-book"></i> TibiaWiki</a>
                ${mapa}
                ${linkHerr('/herramientas/buscador-de-hunts', 'Buscador de Hunts')}
            </div>`, RT.vocacion(estado.v).nombre + ' · tramo ' + B.etiquetaTramo(estado.l) + ' · ' + (estado.m === 'solo' ? 'Solo' : 'Party'));
    }

    /** Qué regla eligió el arma, en palabras de jugador. */
    function reglaArma() {
        switch (estado.v) {
            case 'knight': return 'Gana el arma que más daño le hace a estos monstruos: ataque físico × % de daño físico que reciben + ataque elemental × % de su elemento (promedio de la hunt, donde los monstruos comunes pesan más que los raros). Solo armas con slots de imbuement (sin Life y Mana Leech un arma rinde mucho menos); si empatan, la de más slots y luego la de menos level. Mostramos armas de una mano, para usar escudo.';
            case 'paladin': return 'Los arcos y ballestas no traen elemento: lo pone la munición. Por eso elegimos el de más level, con más slots de imbuement y más bonus de distance, y te recomendamos la munición física de uso común para tu tramo.';
            case 'monk': return 'Puntaje = ataque del arma × % de daño que reciben los monstruos del elemento de su Elemental Bond. Solo armas con slots de imbuement; si empatan, la de más slots y luego la de más level.';
            default: return 'Tu daño viene de los spells, no del ataque de la wand o rod: elegimos la que da más magic level, sumando el magic level del elemento recomendado para tus spells. Si empatan, la de más slots de imbuement y luego la de más level.';
        }
    }

    function pintarArma(armas, an) {
        if (!armas.length) return seccion('bi-hammer', 'Arma', '<p class="rt-empty">No encontramos armas para tu vocación y tramo de level en los datos.</p>');
        const [g, ...alt] = armas;
        const a = g.a;
        const elA = elementoArma(a);
        const filaAlt = alt.map(x => `<li>${RT.sprite(x.a.n, 'items', { file: x.a.img })} ${RT.esc(x.a.n)} <span class="rt-note">lvl ${x.a.lvl ? RT.fmt(x.a.lvl) : '–'} · ${RT.ELEMENTO_NOMBRE[elementoArma(x.a)]}${estado.v === 'knight' || estado.v === 'monk' ? ' ' + Math.round(x.ef) + '%' : ''}</span></li>`).join('');
        const niveles = RTProficiency.perksDe(a).length;
        const linkProf = '/herramientas/weapon-proficiency#c=' + encode({ a: a.n, p: [] });
        const atk = a.atk || a.atkEl ? ' · Atk ' + (a.atk || 0) + (a.atkEl ? ' + ' + a.atkEl + ' ' + RT.ELEMENTO_NOMBRE[a.dano] : '') : '';
        let extra = '';
        if (estado.v === 'paladin') {
            const mun = B.municionPara(a, estado.l);
            const holy = B.efectividad(an, 'holy');
            extra = (mun ? `<div class="mt-1"><span class="rt-label d-inline me-2">Munición</span><strong>${RT.esc(mun)}</strong>${B.MUNICION_AREA.has(mun) ? ' <span class="rt-note">(pega en área)</span>' : ''}</div>` : '')
                + (holy >= 110 ? `<div class="mt-1">${RT.elemento('holy', Math.round(holy) + '%')} <span class="rt-note">Esta hunt es débil a Holy: usa tus spells de Holy.</span></div>` : '');
        } else if (estado.v === 'sorcerer' || estado.v === 'druid') {
            const es = B.elementoSpells(an, estado.v);
            if (es) extra = `<div class="mt-1"><span class="rt-label d-inline me-2">Ataca con</span>${RT.elemento(es.el, Math.round(es.pct) + '% en esta hunt')} <span class="rt-note">el elemento de tus spells que más le duele a la hunt.</span></div>`;
        }
        const efArma = estado.v === 'knight' || estado.v === 'monk'
            ? `<div class="mt-1">${RT.elemento(elA, Math.round(g.ef) + '% en esta hunt')}${estado.v === 'monk' ? ' <span class="rt-note">Elemental Bond</span>' : ''}</div>` : '';
        return seccion('bi-hammer', 'Arma', `
            <div class="gb-pieza mb-2">
                ${RT.sprite(a.n, 'items', { file: a.img, lg: true })}
                <div>
                    <strong>${RT.esc(a.n)}</strong>
                    <div class="rt-note">${a.lvl ? 'Level ' + RT.fmt(a.lvl) + ' · ' : ''}${a.manos === 2 ? 'Dos manos' : 'Una mano'}${atk}${a.imb ? ' · ' + a.imb + ' slots de imbuement' : ''}</div>
                    ${efArma}
                    ${a.atr ? `<div class="rt-note mt-1">${RT.esc(a.atr)}</div>` : ''}
                    ${extra}
                </div>
            </div>
            <p class="rt-note">${reglaArma()}</p>
            ${filaAlt ? `<span class="rt-label">Alternativas</span><ul class="gb-alt">${filaAlt}</ul>` : ''}
            <div class="d-flex flex-wrap gap-2 mt-2">
                ${linkHerr(linkProf, `Weapon Proficiency (${niveles} niveles con perks)`)}
            </div>`);
    }

    function pintarEquipo(eq, an) {
        const filas = RTEquipo.SLOTS.map(s => {
            const sel = eq.set[s.id];
            if (!sel) return `<tr><th>${s.nombre}</th><td colspan="2" class="rt-note">Nada que calce con tu vocación y level.</td></tr>`;
            const it = sel.item;
            const alt = (eq.porSlot[s.id] || []).slice(1).map(x => RT.esc(x.item.n)).join(' · ');
            return `<tr>
                <th>${s.nombre}</th>
                <td><div class="gb-pieza">${RT.sprite(it.n, 'items', { file: it.img })}<div><strong>${RT.esc(it.n)}</strong>${alt ? `<div class="rt-note">o ${alt}</div>` : ''}</div></div></td>
                <td class="rt-right rt-num">${RT.fmt(Math.round(sel.score * 10) / 10, 1)}</td>
            </tr>`;
        }).join('');
        const t = eq.totales;
        const res = Object.keys(t.res || {}).filter(k => t.res[k]).map(k => RT.elemento(k, (t.res[k] > 0 ? '+' : '') + t.res[k] + '%')).join(' ');
        const linkEq = '/herramientas/guia-de-equipamiento#c=' + encode({ v: estado.v, l: estado.l, e: eq.ctx.elementos, p: eq.ctx.prioridad, a: estado.a, m: eq.ctx.mano || 'quiver' });
        const pri = RTEquipo.PRIORIDADES[eq.ctx.prioridad].nombre;
        return seccion('bi-shield', 'Equipo', `
            <p class="rt-note mb-2">Prioridad <strong>${pri}</strong> (${estado.m === 'solo' ? 'vas solo' : estado.v === 'knight' ? 'en party bloqueas tú' : 'en party el knight bloquea'}) contra ${eq.ctx.elementos.map(e => RT.ELEMENTO_NOMBRE[e]).join(', ')}.</p>
            <div class="rt-table-wrap"><table class="rt-table"><thead><tr><th>Slot</th><th>Pieza</th><th class="rt-right">Puntaje</th></tr></thead><tbody>${filas}</tbody></table></div>
            <div class="gb-kv mt-2">
                <span><small>Armor total</small>${RT.fmt(t.arm || 0)}</span>
                <span><small>Protecciones</small>${res || '–'}</span>
            </div>
            <div class="d-flex flex-wrap gap-2 mt-2">${linkHerr(linkEq, 'Ajustar en la Guía de Equipamiento')}</div>`);
    }

    function pintarImbuements(filas) {
        if (!filas.length) return '';
        const cuerpo = filas.map(f => {
            const chips = f.usados.length
                ? f.usados.map(i => {
                    const pow = i.tiers[i.tiers.length - 1];
                    return `<span class="gb-imb" title="${RT.esc(pow ? pow.efecto : '')}"><strong>${RT.esc(i.n)}</strong><small>${RT.esc(pow ? pow.efecto : i.efecto_tipo)}</small></span>`;
                }).join('')
                : `<span class="rt-note">${f.slots ? 'sin sugerencia' : 'según TibiaWiki, esta pieza no tiene slots de imbuement'}</span>`;
            return `<div class="gb-imb-fila">
                <div class="gb-imb-pieza"><small>${RT.esc(f.pieza === 'mano' ? 'Mano izquierda' : RT.titulo(f.pieza))}</small>${RT.esc(f.nombrePieza)}<small>${f.slots} slot${f.slots === 1 ? '' : 's'}</small></div>
                <div class="gb-imb-lista">${chips}<div class="rt-note w-100">${RT.esc(f.porque)}</div></div>
            </div>`;
        }).join('');
        return seccion('bi-gem', 'Imbuements', `${cuerpo}
            <p class="rt-note mt-2">Efectos del tier Powerful. Si todavía no lo tienes desbloqueado, el Intricate y el Basic hacen lo mismo con menos fuerza.</p>
            <div class="d-flex flex-wrap gap-2">${linkHerr('/herramientas/imbuements', 'Materiales y costos de cada imbuement')}</div>`);
    }

    function pintarCharms(r) {
        const link = linkHerr('/herramientas/optimizador-de-charms?hunt=' + encodeURIComponent(estado.h), 'Ajustar en el Optimizador de Charms');
        if (!r || !r.asignacion || !r.asignacion.length) {
            return seccion('bi-stars', 'Charms', `<p class="rt-note">Arma la mejor combinación de charms para estos monstruos en el optimizador.</p><div class="d-flex flex-wrap gap-2">${link}</div>`);
        }
        const filas = r.asignacion.slice(0, 8).map(x => `<tr>
            <td><div class="gb-pieza">${RT.sprite(x.criatura, 'criaturas', { file: (CRI.get(x.criatura) || {}).img })}<span>${RT.esc(x.criatura)}</span></div></td>
            <td><strong>${RT.esc(x.charm)}</strong></td>
            <td class="rt-right rt-num">${typeof x.valor === 'number' ? RT.fmt(Math.round(x.valor)) : RT.esc(x.valor || '')}</td></tr>`).join('');
        return seccion('bi-stars', 'Charms', `
            <div class="rt-table-wrap"><table class="rt-table"><thead><tr><th>Criatura</th><th>Charm</th><th class="rt-right">Daño extra por ataque</th></tr></thead><tbody>${filas}</tbody></table></div>
            <p class="rt-note mt-2">Calculado con los charms y tiers que guardaste en el optimizador (o todos en el tier base si no has guardado nada) y el mismo peso para cada monstruo.</p>
            <div class="d-flex flex-wrap gap-2">${link}</div>`);
    }

    function pintarWheel() {
        if (!window.RTWheel || !RTWheel.listo()) return '';
        const pts = RTWheel.puntosPorLevel(estado.l);
        const W = RTWheel.datos();
        const V = W.voc[estado.v];
        const u = W.reglas.umbrales;
        const filas = W.dominios.map(d => {
            const perk = W.rev[V.rev[d.id]] || { n: 'sin dato', tipo: '', e: [[]] };
            return `<li><span class="gb-dom gb-dom-${d.id}"></span><strong>${RT.esc(perk.n)}</strong> <span class="rt-note">${RT.esc(perk.tipo || '')} · dominio ${RT.esc(d.n.toLowerCase())}</span>
                <div class="rt-note">${RT.esc((perk.e[0] || [])[0] || '')}</div></li>`;
        }).join('');
        const n1 = Math.min(4, Math.floor(pts / u[0]));
        const alcance = pts < u[0]
            ? `Te faltan ${RT.fmt(u[0] - pts)} puntos para la primera etapa de una Revelation Perk (${u[0]} en un dominio).`
            : `Te alcanza para la etapa 1 en ${n1} dominio${n1 === 1 ? '' : 's'} (${u[0]} puntos cada uno)${pts >= u[1] ? `, o la etapa 2 en ${Math.min(4, Math.floor(pts / u[1]))} (${u[1]} cada uno)` : ''}${pts >= u[2] ? `, o la etapa 3 en ${Math.min(4, Math.floor(pts / u[2]))} (${u[2]} cada uno)` : ''}.`;
        return seccion('bi-bullseye', 'Wheel of Destiny', `
            <div class="gb-kv mb-2"><span><small>Puntos a level ${RT.fmt(estado.l)}</small>${RT.fmt(pts)}</span><span><small>Sin contar</small>scrolls ni extras</span></div>
            <p class="mb-2">${alcance}</p>
            <span class="rt-label">Tus Revelation Perks</span>
            <ul class="gb-rev">${filas}</ul>
            <p class="rt-note">${estado.m === 'solo' ? 'Solo: Gift of Life te salva de una muerte cada cierto tiempo; muchos jugadores la buscan primero.' : 'En party, lo usual es partir por el dominio de tu spell o avatar de daño.'} Tú decides: arma tu rueda porción por porción en el planificador.</p>
            <div class="d-flex flex-wrap gap-2">${linkHerr('/herramientas/wheel-of-destiny', 'Planificar mi Wheel of Destiny')}</div>`);
    }

    function pintarSkills() {
        const link = '/herramientas/calculadora-de-skills#c=' + encode({ vocacion: estado.v, skill: SKILL_CALC[estado.v] });
        return seccion('bi-graph-up-arrow', 'Skills', `
            <p class="mb-2">Para cazar cómodo en esta hunt, revisa las skills que recomienda TibiaWiki en el Buscador de Hunts y calcula cuántos exercise weapons te faltan para llegar.</p>
            <div class="d-flex flex-wrap gap-2">${linkHerr(link, 'Calculadora de Skills')}${linkHerr('/herramientas/hunt-analyzer', 'Hunt Analyzer')}</div>`);
    }

    function pintar() {
        $('#pasoVoc').textContent = RT.vocacion(estado.v).nombre;
        $('#pasoLvl').textContent = B.etiquetaTramo(estado.l);
        $('#pasoModo').textContent = estado.m === 'solo' ? 'Solo' : 'Party';
        $('#bloqueArma').hidden = estado.v !== 'knight';
        const h = estado.h ? D.hunts.find(x => x.id === estado.h) : null;
        $('#pasoHunt').textContent = h ? h.n : 'Elige una';
        $('#pasoBuild').textContent = h ? 'Lista' : '–';
        document.querySelectorAll('#pasos .rt-step').forEach(s => {
            const n = Number(s.dataset.paso);
            s.classList.toggle('done', n <= 3 || (n === 4 && !!h) || (n === 5 && !!h));
            s.classList.toggle('current', h ? n === 5 : n === 4);
        });
        pintarHunts();
        if (!h) {
            $('#resultado').innerHTML = `<section class="rt-panel"><div class="rt-empty py-4"><i class="bi bi-signpost-split fs-2 d-block mb-2"></i>
                Elige una hunt de la lista (o búscala) y aquí aparece tu build.</div></section>`;
            return;
        }
        if (h.partes) {
            // Hunt separada por sección (?hunt=secret-library): cada sección tiene su propia build
            const partes = h.partes.map(id => D.hunts.find(x => x.id === id)).filter(Boolean);
            $('#pasoBuild').textContent = '–';
            $('#resultado').innerHTML = seccion('bi-signpost-split', RT.esc(h.n), `
                <p class="mb-3">Esta hunt tiene secciones con monstruos distintos, y cada una pide otra build. Elige una:</p>
                <div class="gb-secciones">${partes.map(p => {
                    const lv = lvlHunt(p, estado.v);
                    return `<button type="button" class="gb-hunt" data-hunt="${RT.esc(p.id)}"><span class="gb-hunt-n">${RT.esc(p.n)}</span>
                        <span class="gb-hunt-m">${lv ? 'lvl ' + (p.aprox ? '~' : '') + RT.fmt(lv) + ' · ' : ''}${RT.esc(p.criaturas.slice(0, 4).join(', '))}</span></button>`;
                }).join('')}</div>`);
            return;
        }
        const rev = B.revision(D.revisadas, h.id, estado.v);
        const ajuste = ajusteActual(h);
        const an = B.analizar(h, CRI, ajuste.excluir);
        const armas = elegirArma(an, ajuste);
        const arma = armas[0] ? armas[0].a : null;
        const eq = equipo(an, arma, ajuste);
        const imbs = imbuements(an, arma, eq);
        $('#resultado').innerHTML = `
            ${pintarHunt(h, an, rev, ajuste)}
            ${pintarArma(armas, an)}
            ${pintarEquipo(eq, an)}
            ${pintarImbuements(imbs)}
            ${pintarCharms(charms(an))}
            ${pintarWheel()}
            ${pintarSkills()}
            <div class="d-flex flex-wrap gap-2 justify-content-end mb-3">
                <button type="button" class="btn btn-rt-outline" id="btnTexto"><i class="bi bi-clipboard"></i> Copiar como texto</button>
                <button type="button" class="btn btn-rt" id="btnLink"><i class="bi bi-link-45deg"></i> Copiar link</button>
            </div>`;
        $('#btnLink').addEventListener('click', () => RT.copy(location.origin + location.pathname + '?hunt=' + encodeURIComponent(estado.h) + '#c=' + encode({ v: estado.v, l: estado.l, m: estado.m, a: estado.a }), 'Link copiado: compártelo con tu party'));
        $('#btnTexto').addEventListener('click', () => RT.copy(texto(h, arma, eq, imbs), 'Build copiada'));
    }

    function texto(h, arma, eq, imbs) {
        const l = [];
        l.push(`Build ${RT.vocacion(estado.v).nombre} tramo ${B.etiquetaTramo(estado.l)} (${estado.m}) — ${h.n}`);
        if (arma) l.push(`Arma: ${arma.n}`);
        RTEquipo.SLOTS.forEach(s => { if (eq.set[s.id]) l.push(`${s.nombre}: ${eq.set[s.id].item.n}`); });
        imbs.forEach(f => { if (f.usados.length) l.push(`Imbuements ${f.nombrePieza}: ${f.usados.map(i => i.n).join(', ')}`); });
        l.push('Hecha en ' + location.origin + '/herramientas/guia-de-build');
        return l.join('\n');
    }

    /* ---------------- Eventos ---------------- */
    function enlazar() {
        const voc = RT.optionGroup('#vocacion', { onChange: v => { estado.v = v; guardar(); pintar(); } });
        voc.set(estado.v);
        const tipo = RT.optionGroup('#tipoArma', { onChange: v => { estado.a = v; guardar(); pintar(); } });
        tipo.set(estado.a);
        const modo = RT.optionGroup('#modo', { onChange: v => { estado.m = v; guardar(); pintar(); } });
        modo.set(estado.m);
        $('#level').innerHTML = B.TRAMOS.map(t => `<option value="${t}">${B.etiquetaTramo(t)}</option>`).join('');
        $('#level').value = String(estado.l);
        $('#level').addEventListener('change', () => { estado.l = B.tramoDe($('#level').value); guardar(); pintar(); });
        $('#buscarHunt').addEventListener('input', RT.debounce(pintarHunts, 200));
        const elegirHunt = (e) => {
            const b = e.target.closest('[data-hunt]');
            if (!b) return;
            estado.h = b.dataset.hunt;
            guardar();
            pintar();
            if (window.innerWidth < 992) $('#resultado').scrollIntoView({ behavior: 'smooth', block: 'start' });
        };
        $('#listaHunts').addEventListener('click', elegirHunt);
        $('#resultado').addEventListener('click', elegirHunt);  // secciones de una hunt separada
    }

    /* ---------------- Inicio ---------------- */
    Promise.all([
        RT.data('hunts'), RT.data('criaturas'), RT.data('equipo'), RT.data('imbuements'),
        RTProficiency.cargar(), window.RTWheel ? RTWheel.cargar() : null,
        window.RTCharms ? RT.data('charms').catch(() => null) : null,
        RT.data('builds-revisadas').catch(() => ({ hunts: {} }))
    ]).then(([hunts, criaturas, eq, imb, , , ch, revisadas]) => {
        D = { hunts: hunts.hunts, criaturas, equipo: eq, imbuements: imb, charms: ch, revisadas };
        CRI = new Map(criaturas.criaturas.map(c => [c.n, c]));
        if (estado.h && !D.hunts.some(h => h.id === estado.h)) estado.h = null;
        enlazar();
        pintar();
    }).catch((e) => {
        console.error(e);
        RT.error('#resultado', 'No pudimos cargar los datos. Recarga la página.');
    });
})();
