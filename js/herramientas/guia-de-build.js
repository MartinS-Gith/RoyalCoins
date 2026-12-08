/* =========================================================
   Guía de Build — junta las otras herramientas para una hunt.
   Usa: RT (comun.js), RTEquipo (equipo-motor.js), RTProficiency (proficiency-motor.js),
        RTWheel (wheel-motor.js) y RTCharms (charms-motor.js, si está cargado).
   Datos: hunts, criaturas, equipo, imbuements (+ los que cargan los motores).
   Acepta ?hunt=<id> (desde el Buscador de Hunts y Spots para Tasks) y #c=... (link compartido).
   ========================================================= */
(function () {
    'use strict';

    const $ = (s) => document.querySelector(s);
    const STORE_KEY = 'guia-build';
    const ELEMENTOS = ['physical', 'fire', 'ice', 'energy', 'earth', 'death', 'holy'];
    const ELEM_DANO = ['fire', 'ice', 'energy', 'earth', 'death'];

    /* Imbuement según elemento (ids de imbuements.json) */
    const IMB_DANO = { fire: 'scorch', ice: 'frost', energy: 'electrify', earth: 'venom', death: 'reap' };
    const IMB_PROT = { fire: 'dragon-hide', ice: 'quara-scale', energy: 'cloud-fabric', earth: 'snake-skin', death: 'lich-shroud', holy: 'demon-presence' };
    const IMB_SKILL = { sword: 'slash', axe: 'chop', club: 'bash', distance: 'precision', wand: 'epiphany', rod: 'epiphany', fist: 'punch' };

    /* Skill principal en la Calculadora de Skills */
    const SKILL_CALC = { knight: 'melee', paladin: 'distance', sorcerer: 'magic', druid: 'magic', monk: 'fist' };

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
        s.l = Math.max(8, Math.min(3000, parseInt(s.l, 10) || def.l));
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
    function huntsSugeridas() {
        const l = estado.l;
        return D.hunts
            .map(h => ({ h, lv: lvlHunt(h, estado.v) }))
            .filter(x => x.lv && x.lv <= l && x.lv >= Math.floor(l * 0.5))
            .sort((a, b) => b.lv - a.lv || (b.h.exp || 0) - (a.h.exp || 0));
    }
    function buscarHunts(q) {
        const t = RT.norm(q);
        return D.hunts
            .filter(h => RT.norm(h.n).includes(t) || RT.norm(h.ciudad || '').includes(t) || h.criaturas.some(c => RT.norm(c).includes(t)))
            .map(h => ({ h, lv: lvlHunt(h, estado.v) }))
            .sort((a, b) => (a.lv || 9999) - (b.lv || 9999));
    }
    function pintarHunts() {
        const q = $('#buscarHunt').value.trim();
        const lista = q.length >= 2 ? buscarHunts(q) : huntsSugeridas();
        $('#notaHunts').textContent = q.length >= 2
            ? `${lista.length} hunts con "${q}".`
            : `Hunts con nivel recomendado entre ${RT.fmt(Math.floor(estado.l * 0.5))} y ${RT.fmt(estado.l)} para ${RT.vocacion(estado.v).nombre} (${lista.length}).`;
        if (!lista.length) {
            $('#listaHunts').innerHTML = '<div class="rt-empty py-3">No hay hunts. Prueba con otro level o búscala por nombre.</div>';
            return;
        }
        $('#listaHunts').innerHTML = lista.slice(0, 60).map(({ h, lv }) => `
            <button type="button" class="gb-hunt${h.id === estado.h ? ' active' : ''}" data-hunt="${RT.esc(h.id)}" role="option" aria-selected="${h.id === estado.h}">
                <span class="gb-hunt-n">${RT.esc(h.n)}</span>
                <span class="gb-hunt-m">${RT.esc(h.ciudad || '–')}${lv ? ' · lvl ' + RT.fmt(lv) : ''}${h.exp ? ' · exp ' + '★'.repeat(h.exp) : ''}</span>
            </button>`).join('');
    }

    /* ---------------- Análisis de la hunt ---------------- */
    function analizar(h) {
        const cs = h.criaturas.map(n => CRI.get(n)).filter(Boolean);
        const debil = {};
        ELEMENTOS.forEach(el => {
            const vals = cs.map(c => c.mod && c.mod[el]).filter(v => typeof v === 'number');
            debil[el] = vals.length ? { prom: vals.reduce((s, v) => s + v, 0) / vals.length, n: vals.length } : null;
        });
        const ataque = {};
        cs.forEach(c => (c.ataca || []).forEach(el => { if (ELEMENTOS.includes(el)) ataque[el] = (ataque[el] || 0) + 1; }));
        const recibido = Object.keys(ataque).map(el => ({ el, pct: ataque[el] / Math.max(1, cs.length) }))
            .sort((a, b) => b.pct - a.pct);
        const ranking = ELEMENTOS.filter(el => debil[el] && debil[el].n >= Math.ceil(cs.length / 2))
            .sort((a, b) => debil[b].prom - debil[a].prom);
        return { cs, debil, recibido, mejor: ranking[0] || 'physical', ranking };
    }

    /* ---------------- Arma ---------------- */
    function elegirArma(an) {
        const P = window.RTProficiency;
        const opts = { level: estado.l };
        if (estado.v === 'knight') { opts.tipo = estado.a; opts.manos = 1; }
        let lista = P.armasPara(estado.v, opts);
        if (estado.v === 'paladin') lista = lista.filter(a => a.sub !== 'throw');
        // Sin Life y Mana Leech un arma rinde mucho menos: si hay armas con slots de imbuement, solo esas
        if (lista.some(a => a.imb > 0)) lista = lista.filter(a => a.imb > 0);
        const efect = (a) => {
            const el = a.dano || 'physical';
            const d = an.debil[el];
            return d ? d.prom : 100;
        };
        const puntaje = (a) => (a.lvl || Math.max(1, Math.round((a.atk || 10) / 2))) * efect(a) / 100;
        return lista.map(a => ({ a, ef: efect(a), pts: puntaje(a) }))
            .sort((x, y) => y.pts - x.pts || (y.a.imb || 0) - (x.a.imb || 0) || (y.a.atk || 0) - (x.a.atk || 0))
            .slice(0, 4);
    }

    /* ---------------- Equipo ---------------- */
    function prioridad() {
        if (estado.m === 'solo') return 'equilibrio';
        return estado.v === 'knight' ? 'proteccion' : 'ofensiva';
    }
    function elementosEquipo(an) {
        const els = an.recibido.filter(r => r.pct >= 0.25).slice(0, 3).map(r => r.el);
        return els.length ? els : ['physical'];
    }
    function equipo(an, arma) {
        return RTEquipo.recomendar({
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
        // Arma
        if (arma) {
            const slots = arma.imb || 0;
            let ids;
            if (estado.v === 'sorcerer' || estado.v === 'druid') ids = ['void', 'vampirism', 'strike'];
            else if (estado.v === 'monk') ids = ['vampirism', 'void', (an.debil.earth && an.debil.physical && an.debil.earth.prom > an.debil.physical.prom) ? 'venom' : 'punch'];
            else {
                const el = an.ranking.find(e => ELEM_DANO.includes(e));
                const fis = an.debil.physical ? an.debil.physical.prom : 100;
                const dano = el && an.debil[el].prom > fis ? IMB_DANO[el] : 'strike';
                ids = ['vampirism', 'void', dano];
            }
            agregar('arma', arma.n, slots, ids, 'Sustain (Vampirism/Void) y luego daño: el elemento que más le duele a la hunt si supera a Physical; si no, Strike.');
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

    function pintarHunt(h, an) {
        const lv = lvlHunt(h, estado.v);
        const debiles = an.ranking.slice(0, 3).map(el => RT.elemento(el, Math.round(an.debil[el].prom) + '%')).join(' ');
        const recibe = an.recibido.slice(0, 4).map(r => RT.elemento(r.el, Math.round(r.pct * 100) + '%')).join(' ');
        const bichos = an.cs.slice(0, 14).map(c => `<span class="gb-bicho" title="${RT.esc(c.n)} · ${RT.fmt(c.hp)} HP · ${RT.fmt(c.exp)} exp">${RT.sprite(c.n, 'criaturas', { file: c.img })}<span>${RT.esc(c.n)}</span></span>`).join('');
        const aviso = lv && lv > estado.l ? `<p class="rt-note text-warning mb-2"><i class="bi bi-exclamation-triangle"></i> El nivel recomendado (${RT.fmt(lv)}) es mayor que tu level.</p>` : '';
        const mapa = h.mapa ? `<a class="btn btn-sm btn-rt-outline" href="https://tibiamaps.io/map#${RT.esc(h.mapa)}" target="_blank" rel="noopener"><i class="bi bi-map"></i> Mapa</a>` : '';
        return seccion('bi-geo-alt', RT.esc(h.n), `
            ${aviso}
            <div class="gb-kv mb-2">
                <span><small>Ciudad</small>${RT.esc(h.ciudad || '–')}</span>
                <span><small>Nivel recomendado</small>${lv ? RT.fmt(lv) : 'sin dato'}</span>
                <span><small>Exp / Loot</small>${h.exp ? '★'.repeat(h.exp) : '–'} / ${h.loot ? '★'.repeat(h.loot) : '–'}</span>
            </div>
            <div class="mb-2"><span class="rt-label d-inline me-2">Más débiles a</span>${debiles || '<span class="rt-note">sin dato</span>'}</div>
            <div class="mb-3"><span class="rt-label d-inline me-2">Te atacan con</span>${recibe || '<span class="rt-note">sin dato</span>'}
                <span class="rt-note d-block">% de los monstruos de la hunt que usan ese elemento.</span></div>
            <div class="gb-bichos mb-3">${bichos}</div>
            <div class="d-flex flex-wrap gap-2">
                <a class="btn btn-sm btn-rt-outline" href="https://tibia.fandom.com/wiki/${encodeURIComponent((h.wiki || h.n).replace(/ /g, '_'))}" target="_blank" rel="noopener"><i class="bi bi-book"></i> TibiaWiki</a>
                ${mapa}
                ${linkHerr('/herramientas/buscador-de-hunts', 'Buscador de Hunts')}
            </div>`, RT.vocacion(estado.v).nombre + ' · ' + RT.fmt(estado.l) + ' · ' + (estado.m === 'solo' ? 'Solo' : 'Party'));
    }

    function pintarArma(armas) {
        if (!armas.length) return seccion('bi-hammer', 'Arma', '<p class="rt-empty">No encontramos armas para tu vocación y level en los datos.</p>');
        const [g, ...alt] = armas;
        const a = g.a;
        const filaAlt = alt.map(x => `<li>${RT.sprite(x.a.n, 'items', { file: x.a.img })} ${RT.esc(x.a.n)} <span class="rt-note">lvl ${x.a.lvl ? RT.fmt(x.a.lvl) : '–'} · ${RT.ELEMENTO_NOMBRE[x.a.dano || 'physical']} ${Math.round(x.ef)}%</span></li>`).join('');
        const niveles = RTProficiency.perksDe(a).length;
        const linkProf = '/herramientas/weapon-proficiency#c=' + encode({ a: a.n, p: [] });
        return seccion('bi-hammer', 'Arma', `
            <div class="gb-pieza mb-2">
                ${RT.sprite(a.n, 'items', { file: a.img, lg: true })}
                <div>
                    <strong>${RT.esc(a.n)}</strong>
                    <div class="rt-note">${a.lvl ? 'Level ' + RT.fmt(a.lvl) + ' · ' : ''}${a.manos === 2 ? 'Dos manos' : 'Una mano'}${a.atk ? ' · Atk ' + a.atk : ''}${a.imb ? ' · ' + a.imb + ' slots de imbuement' : ''}</div>
                    <div class="mt-1">${RT.elemento(a.dano || 'physical', Math.round(g.ef) + '% en esta hunt')}</div>
                    ${a.atr ? `<div class="rt-note mt-1">${RT.esc(a.atr)}</div>` : ''}
                </div>
            </div>
            <p class="rt-note">Puntaje = level del arma × % de daño que reciben los monstruos de la hunt del elemento del arma. Solo consideramos armas con slots de imbuement (sin Life y Mana Leech un arma rinde mucho menos); si empatan, gana la de más slots y luego la de más ataque.${estado.v === 'knight' ? ' Para knight mostramos armas de una mano, para usar escudo.' : ''}</p>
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
        $('#pasoLvl').textContent = RT.fmt(estado.l);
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
        const an = analizar(h);
        const armas = elegirArma(an);
        const arma = armas[0] ? armas[0].a : null;
        const eq = equipo(an, arma);
        const imbs = imbuements(an, arma, eq);
        $('#resultado').innerHTML = `
            ${pintarHunt(h, an)}
            ${pintarArma(armas)}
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
        l.push(`Build ${RT.vocacion(estado.v).nombre} lvl ${estado.l} (${estado.m}) — ${h.n}`);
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
        $('#level').value = estado.l;
        $('#level').addEventListener('input', RT.debounce(() => {
            const v = parseInt($('#level').value, 10);
            if (v >= 8 && v <= 3000) { estado.l = v; guardar(); pintar(); }
        }, 300));
        $('#buscarHunt').addEventListener('input', RT.debounce(pintarHunts, 200));
        $('#listaHunts').addEventListener('click', (e) => {
            const b = e.target.closest('[data-hunt]');
            if (!b) return;
            estado.h = b.dataset.hunt;
            guardar();
            pintar();
            if (window.innerWidth < 992) $('#resultado').scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
    }

    /* ---------------- Inicio ---------------- */
    Promise.all([
        RT.data('hunts'), RT.data('criaturas'), RT.data('equipo'), RT.data('imbuements'),
        RTProficiency.cargar(), window.RTWheel ? RTWheel.cargar() : null,
        window.RTCharms ? RT.data('charms').catch(() => null) : null
    ]).then(([hunts, criaturas, eq, imb, , , ch]) => {
        D = { hunts: hunts.hunts, criaturas, equipo: eq, imbuements: imb, charms: ch };
        CRI = new Map(criaturas.criaturas.map(c => [c.n, c]));
        if (estado.h && !D.hunts.some(h => h.id === estado.h)) estado.h = null;
        enlazar();
        pintar();
    }).catch((e) => {
        console.error(e);
        RT.error('#resultado', 'No pudimos cargar los datos. Recarga la página.');
    });
})();
