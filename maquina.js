// Vista por máquina (rango de hasta 7 días).
// Reutiliza de script.js: API_URL, API_KEY, sectorsConfig, parseIniflexDate,
// cargarCatalogoOps, obtenerListaOpsHTML y obtenerRendimientoHTML.

const MAX_DIAS = 7;
const HORA_MS = 3600000;
const FACTOR_QTY = { 505: 2, 509: 2, 510: 2 }; // misma corrección de volumen que el panel diario
let chartMaq = null;
let ultimaConsulta = null;

const pad = n => String(n).padStart(2, '0');
const num = (n, d = 1) => Number(n).toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d });
const ddmmyyyy = dt => `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}/${dt.getFullYear()}`;
const diaLargo = dt => { const s = dt.toLocaleDateString('es-AR', { weekday: 'long' }); return s.charAt(0).toUpperCase() + s.slice(1); };
const ddmmyy = dt => `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}/${String(dt.getFullYear()).slice(2)}`;
const ymd = dt => `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const sumar = (arr, a, b) => arr.slice(a, b).reduce((x, y) => x + y, 0);
const turnoDe = i => (i % 24) < 8 ? 'T. Mañana' : (i % 24) < 16 ? 'T. Tarde' : 'T. Noche';

function setEstado(txt, tipo = '') {
    const el = document.getElementById('estado');
    el.textContent = txt;
    el.className = tipo;
}

async function cargarJSON(url, porDefecto) {
    try { const r = await fetch(url); return r.ok ? await r.json() : porDefecto; }
    catch (e) { console.warn('No se pudo cargar ' + url, e); return porDefecto; }
}

document.addEventListener('DOMContentLoaded', () => {
    const sel = document.getElementById('sel-maquina');
    sectorsConfig.forEach(s => {
        const g = document.createElement('optgroup');
        g.label = s.name;
        s.machines.forEach(m => g.appendChild(new Option(`${m.name} (ID ${m.id})`, m.id)));
        sel.appendChild(g);
    });

    // Día productivo actual: antes de las 06:00 todavía es el día anterior
    const hoy = new Date();
    if (hoy.getHours() < 6) hoy.setDate(hoy.getDate() - 1);
    const desde = document.getElementById('fecha-desde');
    const hasta = document.getElementById('fecha-hasta');
    const maxStr = ymd(hoy);
    desde.max = hasta.max = maxStr;
    hasta.value = maxStr;
    const ini = new Date(hoy); ini.setDate(ini.getDate() - (MAX_DIAS - 1));
    desde.value = ymd(ini);

    // El rango nunca supera 7 días: al mover una fecha se acomoda la otra
    desde.addEventListener('change', () => {
        const d = parseYmd(desde.value), h = parseYmd(hasta.value);
        const tope = new Date(d); tope.setDate(tope.getDate() + MAX_DIAS - 1);
        if (h < d || h > tope) hasta.value = ymd(tope > parseYmd(maxStr) ? parseYmd(maxStr) : tope);
    });
    hasta.addEventListener('change', () => {
        const d = parseYmd(desde.value), h = parseYmd(hasta.value);
        const piso = new Date(h); piso.setDate(piso.getDate() - (MAX_DIAS - 1));
        if (d > h || d < piso) desde.value = ymd(piso);
    });

    document.getElementById('btn-consultar').addEventListener('click', consultar);
    document.getElementById('btn-export-semanal').addEventListener('click', exportarSemanalPDF);
    document.getElementById('btn-ir-semanal').addEventListener('click', () => mostrarVista('semanal'));
    document.getElementById('btn-ir-diario').addEventListener('click', () => mostrarVista('diario'));
    if (location.hash === '#semanal') mostrarVista('semanal');
});

async function consultar() {
    const id = Number(document.getElementById('sel-maquina').value);
    const dStr = document.getElementById('fecha-desde').value;
    const hStr = document.getElementById('fecha-hasta').value;
    if (!id) return setEstado('Elegí una máquina.', 'error');
    if (!dStr || !hStr) return setEstado('Completá las dos fechas.', 'error');

    const d = parseYmd(dStr), h = parseYmd(hStr);
    const dias = Math.round((h - d) / 86400000) + 1;
    if (dias < 1) return setEstado('La fecha "Hasta" no puede ser anterior a "Desde".', 'error');
    if (dias > MAX_DIAS) return setEstado(`El rango máximo es de ${MAX_DIAS} días.`, 'error');

    const maquina = sectorsConfig.flatMap(s => s.machines).find(m => m.id === id);
    const sector = sectorsConfig.find(s => s.machines.some(m => m.id === id));
    const btn = document.getElementById('btn-consultar');
    btn.disabled = true;
    setEstado(`Consultando ${maquina.name}...`);

    // Misma ventana que el panel diario: 06:00 del primer día a 05:59:59 del día siguiente al último
    const ts0 = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 6, 0, 0).getTime();
    const tsFin = new Date(h.getFullYear(), h.getMonth(), h.getDate() + 1, 5, 59, 59).getTime();
    const N = dias * 24;

    // Impresión, Laminado y Refile traen 5 días hacia atrás (igual que el panel diario)
    const retro = [2, 3, 4].includes(sector.id);
    const base = new Date(d); if (retro) base.setDate(base.getDate() - 5);
    const inicioStr = `${ddmmyyyy(base)} ${retro ? '06:00:00' : '00:00:00'}`;
    const finStr = `${ddmmyyyy(new Date(tsFin))} 05:59:59`;

    const headers = { 'Content-Type': 'application/json', 'Accept': 'application/json', 'Authorization': 'Bearer ' + API_KEY };
    const llamar = grupo => fetch(API_URL, {
        method: 'POST', headers, redirect: 'follow',
        body: JSON.stringify({ tipoComando: 'ASDCOMANDOJSONTMP', grupoComando: grupo, empresa: 1, data_inicio: inicioStr, data_fim: finStr, recurso: id })
    }).then(r => { if (!r.ok) throw new Error(`La API respondió ${r.status} (${grupo})`); return r.json(); });

    let prod, scrap, excluidas, eventos;
    try {
        [prod, scrap, excluidas, eventos] = await Promise.all([
            llamar('EXP_AP_PRODUCAO_V1'), llamar('EXP_AP_PERDA_V1'),
            cargarJSON('opsExcluidas.json', []), cargarJSON('eventosPlanta.json', [])
        ]);
    } catch (err) {
        // Un error de red se muestra como error, no como "sin producción"
        console.error(err);
        btn.disabled = false;
        return setEstado('No se pudieron traer los datos: ' + err.message, 'error');
    }
    btn.disabled = false;
    if (!Array.isArray(prod)) prod = [];
    if (!Array.isArray(scrap)) scrap = [];

    const enVentana = ts => ts >= ts0 && ts <= tsFin;
    const idx = ts => Math.floor((ts - ts0) / HORA_MS);
    const hProd = Array(N).fill(0), hScrap = Array(N).fill(0), hVolU = Array.from({ length: N }, () => ({}));
    const ops = new Set(), oper = new Set(), qty = {}, opsInfo = {};

    // Máquinas con microterminal: solo para el gráfico se estima el inicio de cada bobina (ver TASAS_KG_H en script.js)
    const tasa = TASAS_KG_H[id];
    const eventosEst = [];
    const usaInt = MAQUINAS_INICIO_FIN_REAL.has(id);   // inicio y fin reales (impresión y recuperadoras)
    const eventosInt = [];
    let previoFin = -Infinity;

    prod.forEach(it => {
        const ts = parseIniflexDate(it.data_hora_fim || it.data_registro);
        if (!enVentana(ts)) { if (tasa && ts < ts0) previoFin = Math.max(previoFin, ts); return; }
        const peso = Number(it.peso_bruto) || Number(it.peso_neto) || Number(it.peso) || 0;
        hProd[idx(ts)] += peso;
        const evento = { ts, kg: peso, vol: {}, op: it.op ? it.op.toString().trim() : null };
        if (tasa) eventosEst.push(evento);
        if (usaInt) { evento.ini = parseIniflexDate(it.data_hora_ini); eventosInt.push(evento); }
        if (it.op) {
            const o = it.op.toString().trim();
            ops.add(o);
            const f = opsInfo[o] || (opsInfo[o] = { ini: ts, fin: ts, kg: 0, vol: {} });
            if (ts < f.ini) f.ini = ts;
            if (ts > f.fin) f.fin = ts;
            f.kg += peso;
        }
        if (it.nome_operador) oper.add(it.nome_operador.trim());
        if (it.unidade) {
            const u = it.unidade.toString().trim().toUpperCase();
            let q = Number(it.quantidade) || 0;
            if (q === 0 && Array.isArray(it.ap_lote)) it.ap_lote.forEach(l => q += Number(l.quantidade) || 0);
            if (q > 0) { const qf = q / (FACTOR_QTY[id] || 1); qty[u] = (qty[u] || 0) + qf; const hv = hVolU[idx(ts)]; hv[u] = (hv[u] || 0) + qf; if (tasa || usaInt) evento.vol[u] = (evento.vol[u] || 0) + qf; if (it.op) { const fo = opsInfo[it.op.toString().trim()]; fo.vol[u] = (fo.vol[u] || 0) + qf; } }
        }
    });
    // Series solo para el gráfico (las tablas y totales usan hProd / hVolU, tal cual se notificó)
    let hProdGraf = hProd, hVolGraf = hVolU;
    if (usaInt && eventosInt.length) {
        const rep = repartirPorIntervalo(eventosInt, ts0, N);
        hProdGraf = rep.kgHora; hVolGraf = rep.volHora;
    } else if (tasa && eventosEst.length) {
        const rep = repartirEnHoras(eventosEst, tasa, ts0, N, previoFin);
        hProdGraf = rep.kgHora; hVolGraf = rep.volHora;
        // Inicio de cada OP = inicio estimado de la primera tanda en la que apareció
        rep.tandas.forEach(t => t.ops.forEach(o => { const f = opsInfo[o]; if (f) f.ini = Math.min(f.ini, Math.max(t.inicio, ts0)); }));
    }
    scrap.forEach(it => {
        const ts = parseIniflexDate(it.data_hora_fim || it.data_hora_ini || it.data_hora);
        if (enVentana(ts)) hScrap[idx(ts)] += Number(it.peso) || 0;
    });

    // Cambios de OP (misma regla que el panel: se ignoran si ambas OPs están excluidas; uno por hora)
    const ordenados = [...prod].sort((a, b) => parseIniflexDate(a.data_hora_fim || a.data_registro) - parseIniflexDate(b.data_hora_fim || b.data_registro));
    const cambios = [];
    let ultima = null;
    ordenados.forEach((it, i) => {
        const op = Number(it.op);
        if (!op) return;
        if (ultima !== null && op !== ultima) {
            const prev = ordenados[i - 1];
            const ts = parseIniflexDate(prev.data_hora_fim || prev.data_registro);
            if (enVentana(ts) && !(excluidas.includes(ultima) && excluidas.includes(op)) && !cambios.some(c => c.i === idx(ts))) {
                cambios.push({ i: idx(ts), texto: `${ultima} ➔ ${op}` });
            }
        }
        ultima = op;
    });

    // Lecturas fuera de rango (mismos umbrales del panel), solo dentro del rango elegido
    let anomalias = 0;
    prod.forEach(it => {
        if (!enVentana(parseIniflexDate(it.data_hora_fim || it.data_registro))) return;
        if (Array.isArray(it.ap_lote) && it.ap_lote.length) it.ap_lote.forEach(l => { if (l.peso < 1.1 || l.peso > 650) anomalias++; });
        else { const p = Number(it.peso || 0); if (id !== 701 && id !== 702 && (p < 2 || p > 650)) anomalias++; }
    });
    scrap.forEach(it => {
        if (!enVentana(parseIniflexDate(it.data_hora_fim || it.data_hora_ini || it.data_hora))) return;
        if (Array.isArray(it.ap_lote) && it.ap_lote.length) it.ap_lote.forEach(l => { if (l.peso > 300) anomalias++; });
        else if (Number(it.peso || 0) > 200) anomalias++;
    });

    // Eventos de planta que caen dentro del rango
    const marcasEvento = [];
    eventos.forEach(ev => {
        const [dd, mm, yy] = (ev.fecha || '').trim().split('/').map(Number);
        const [hh] = (ev.hora || '').trim().split(':').map(Number);
        if (!dd || isNaN(hh)) return;
        const i = idx(new Date(yy, mm - 1, dd, hh, 0, 0).getTime());
        if (i >= 0 && i < N) marcasEvento.push({ i, texto: String(ev.mensaje || '').replace(/\s*\n\s*/g, ' ') });
    });

    pintar({ id, maquina, d, dias, N, ts0, hProd, hScrap, hVolU, hProdGraf, hVolGraf, ops, opsInfo, oper, qty, cambios, marcasEvento });
    ultimaConsulta = { nombre: maquina.name, desde: dStr, hasta: hStr };
    const hayDatos = sumar(hProd, 0, N) + sumar(hScrap, 0, N) > 0;
    if (!hayDatos) setEstado(`${maquina.name}: sin registros de producción en el rango elegido.`, 'aviso');
    else if (anomalias > 0) setEstado(`Atención: ${anomalias} registro(s) con peso fuera de rango en este período (ver consola).`, 'aviso');
    else setEstado(`${maquina.name} · ${ddmmyyyy(d)} al ${ddmmyyyy(h)}`);
}

function pintar(r) {
    document.getElementById('resultado').style.display = 'block';
    const prodT = sumar(r.hProd, 0, r.N), scrapT = sumar(r.hScrap, 0, r.N);
    document.getElementById('k-prod').innerHTML = `${num(prodT)} <span class="unit">kg</span>`;
    document.getElementById('k-scrap').innerHTML = `${num(scrapT)} <span class="unit">kg</span>`;
    document.getElementById('k-pct').textContent = (prodT + scrapT > 0 ? num(scrapT / (prodT + scrapT) * 100) : '0,0') + '%';
    document.getElementById('k-vol').innerHTML = obtenerRendimientoHTML(r.qty);
    document.getElementById('titulo-grafico').textContent = `${r.maquina.name}: producción por hora (kg/h)`;

    const volDe = (a, b) => {
        const u = {};
        for (let i = a; i < b; i++) for (const k in r.hVolU[i]) u[k] = (u[k] || 0) + r.hVolU[i][k];
        return obtenerRendimientoHTML(u);
    };
    const celda = (a, b, fuerte) => {
        const kg = sumar(r.hProd, a, b);
        return `<td><div>${fuerte ? '<strong>' + num(kg) + '</strong>' : num(kg)}</div><div class="vol">${volDe(a, b)}</div></td>`;
    };
    let filas = '';
    for (let k = 0; k < r.dias; k++) {
        const a = k * 24, s = sumar(r.hScrap, a, a + 24), p = sumar(r.hProd, a, a + 24);
        const dia = new Date(r.d.getFullYear(), r.d.getMonth(), r.d.getDate() + k);
        filas += `<tr><td>${diaLargo(dia)} ${ddmmyy(dia)}</td>${celda(a, a + 8)}${celda(a + 8, a + 16)}${celda(a + 16, a + 24)}${celda(a, a + 24, true)}
            <td class="${s > 0 ? 'rojo' : ''}">${num(s)}</td><td>${num(p + s > 0 ? s / (p + s) * 100 : 0)}%</td></tr>`;
    }
    filas += `<tr class="total"><td>Total del período</td><td colspan="3"></td>${celda(0, r.N, true)}<td class="rojo">${num(scrapT)}</td><td>${num(prodT + scrapT > 0 ? scrapT / (prodT + scrapT) * 100 : 0)}%</td></tr>`;
    document.getElementById('tabla-dias').innerHTML = filas;
    const cuando = ts => {
        const i = Math.floor((ts - r.ts0) / HORA_MS);
        const dia = new Date(r.d.getFullYear(), r.d.getMonth(), r.d.getDate() + Math.floor(i / 24));
        const t = new Date(ts);
        return `<div>${diaLargo(dia).slice(0, 3)} ${pad(dia.getDate())}/${pad(dia.getMonth() + 1)} · ${pad(t.getHours())}:${pad(t.getMinutes())}</div><div class="sub">${turnoDe(i)}</div>`;
    };
    const filasOps = Array.from(r.ops).sort((x, y) => r.opsInfo[x].ini - r.opsInfo[y].ini).map(op => {
        const nombre = (window.mapaNombresOps && window.mapaNombresOps[op]) || 'Sin descripción en catálogo local';
        const f = r.opsInfo[op];
        return `<tr><td class="op-num">${op}</td><td class="op-desc">${nombre}</td><td>${cuando(f.ini)}</td><td>${cuando(f.fin)}</td><td class="op-kg">${num(f.kg)}</td><td class="op-vol">${obtenerRendimientoHTML(f.vol)}</td></tr>`;
    }).join('');
    document.getElementById('lista-ops').innerHTML = r.ops.size
        ? `<table class="tabla-ops"><thead><tr><th>OP</th><th>Producto</th><th>Inicio</th><th>Fin</th><th>Kg</th><th>Mts/Bls</th></tr></thead><tbody>${filasOps}</tbody></table>`
        : '<div class="sin-datos">Sin OPs en el rango</div>';
    document.getElementById('lista-oper').innerHTML = r.oper.size
        ? Array.from(r.oper).map(o => `<span class="user-chip">${o}</span>`).join('')
        : '<span class="no-data-badge">—</span>';

    dibujarGrafico(r);
}

function dibujarGrafico(r) {
    if (chartMaq) chartMaq.destroy();
    const hora = i => new Date(r.ts0 + i * HORA_MS);
    const labels = Array.from({ length: r.N }, (_, i) => { const t = hora(i); return `${pad(t.getDate())}/${pad(t.getMonth() + 1)} ${pad(t.getHours())}:00`; });
    const turnos = [
        { nombre: 'Mañana', fondo: '#111d20', texto: '#2ecc71' },
        { nombre: 'Tarde', fondo: '#111926', texto: '#3498db' },
        { nombre: 'Noche', fondo: '#1b141c', texto: '#e74c3c' }
    ];
    // Con barras de scrap la escala x es "offset": cada hora ocupa una casilla de ancho w
    const geo = chart => {
        const { left, right, top, bottom } = chart.chartArea;
        const w = (right - left) / r.N;
        return { left, right, top, bottom, w, px: i => left + i * w, cx: i => left + (i + 0.5) * w };
    };
    // Promedio por minuto: horas en marcha con cantidad registrada (cantidad de la hora / 60)
    const tasaPorMin = clave => {
        let tot = 0, h = 0;
        r.hVolGraf.forEach((u, i) => {
            const v = clave === 'MT' ? (u.MT || 0) : (u.UN || 0) + (u.MIL || 0) * 1000;
            if (r.hProdGraf[i] > 0 && v > 0) { tot += v; h++; }
        });
        return h ? tot / h / 60 : 0;
    };
    const tasas = [{ valor: tasaPorMin('MT'), unidad: 'mts/min' }, { valor: tasaPorMin('UN'), unidad: 'un/min' }].filter(t => t.valor > 0);
    const enMarcha = r.hProdGraf.filter(v => v > 0);
    const promedio = enMarcha.length ? enMarcha.reduce((x, y) => x + y, 0) / enMarcha.length : 0;
    document.getElementById('promedios').innerHTML = promedio > 0
        ? `<span class="prom-titulo">Promedio en marcha</span><span class="prom-chip"><b>${num(promedio, 0)}</b> kg/h</span>`
          + tasas.map(t => `<span class="prom-chip prom-ambar"><b>${num(t.valor, 1)}</b> ${t.unidad}</span>`).join('')
        : '';

    // Fondo: bandas de turno, nombre del turno y nombre del día arriba del gráfico
    const bandas = {
        id: 'bandas',
        beforeDraw(chart) {
            const { ctx } = chart, g = geo(chart);
            ctx.save();
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            for (let b = 0; b < r.N / 8; b++) {
                const t = turnos[b % 3], x0 = g.px(b * 8), x1 = g.px(b * 8 + 8);
                ctx.fillStyle = t.fondo; ctx.fillRect(x0, g.top, x1 - x0, g.bottom - g.top);
                ctx.fillStyle = t.texto; ctx.font = '10px sans-serif';
                ctx.fillText(t.nombre, (x0 + x1) / 2, g.top - 12);
                ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.setLineDash([2, 4]);
                ctx.beginPath(); ctx.moveTo(x0, g.top); ctx.lineTo(x0, g.bottom); ctx.stroke(); ctx.setLineDash([]);
                if (b % 3 === 0) {
                    const dia = hora(b * 8), x2 = g.px(b * 8 + 24);
                    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
                    ctx.beginPath(); ctx.moveTo(x0, g.top - 46); ctx.lineTo(x0, g.bottom); ctx.stroke();
                    ctx.fillStyle = '#e2e8f0'; ctx.font = 'bold 12px sans-serif';
                    ctx.fillText(`${diaLargo(dia)} ${ddmmyy(dia)}`, (x0 + Math.min(x2, g.right)) / 2, g.top - 32);
                }
            }
            ctx.restore();
        }
    };

    // Encima: promedio en marcha, cambios de OP (ámbar) y eventos de planta (rojo)
    const marcas = {
        id: 'marcas',
        afterDraw(chart) {
            const { ctx, scales: { y } } = chart, g = geo(chart);
            ctx.save();
            ctx.font = 'bold 11px sans-serif'; ctx.textBaseline = 'middle';
            ctx.textAlign = 'center';
            const cartel = (px, yy, texto, color) => {
                const w = ctx.measureText(texto).width + 12;
                const bx = Math.min(Math.max(px - w / 2, g.left + 2), g.right - w - 2);
                ctx.fillStyle = 'rgba(0,0,0,0.92)'; ctx.strokeStyle = color; ctx.lineWidth = 1.2;
                ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx, yy, w, 18, 4) : ctx.rect(bx, yy, w, 18); ctx.fill(); ctx.stroke();
                ctx.fillStyle = color; ctx.fillText(texto, bx + w / 2, yy + 9);
                return bx + w;
            };
            const linea = (px, color) => {
                ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
                ctx.beginPath(); ctx.moveTo(px, g.top); ctx.lineTo(px, g.bottom); ctx.stroke(); ctx.setLineDash([]);
            };
            const fin = [-Infinity, -Infinity, -Infinity];
            [...r.cambios].sort((a, b) => a.i - b.i).forEach(c => {
                const px = g.cx(c.i), w = ctx.measureText(c.texto).width + 12;
                let n = fin.findIndex(f => px - w / 2 > f + 6);
                if (n < 0) n = fin.indexOf(Math.min(...fin));
                linea(px, '#f59e0b');
                fin[n] = cartel(px, g.top + 4 + n * 22, c.texto, '#f59e0b');
            });
            r.marcasEvento.forEach(ev => {
                const t = ev.texto.length > 45 ? ev.texto.slice(0, 44) + '…' : ev.texto;
                linea(g.cx(ev.i), '#ff1a1a');
                cartel(g.cx(ev.i), g.top + 4 + 3 * 22, t, '#ff1a1a');
            });
            ctx.restore();
        }
    };

    const maxY = Math.max(...r.hProdGraf, 0);
    const maxS = Math.max(...r.hScrap, 0);
    const holgura = r.marcasEvento.length ? 1.5 : 1.3; // espacio arriba para los carteles
    chartMaq = new Chart(document.getElementById('chartMaquina').getContext('2d'), {
        type: 'line',
        data: {
            labels,
            datasets: [
                { type: 'line', label: 'Scrap (kg/h, eje derecho)', data: r.hScrap, yAxisID: 'y1', borderColor: '#ef4444', backgroundColor: '#ef4444', borderWidth: 1.8, cubicInterpolationMode: 'monotone', pointRadius: 0, pointHoverRadius: 4, fill: false, order: 2 },
                ...(promedio > 0 ? [{ type: 'line', label: `Promedio en marcha: ${num(promedio, 0)} kg/h`, data: Array(r.N).fill(promedio), yAxisID: 'y', borderColor: 'rgba(226,232,240,0.6)', borderWidth: 1.2, borderDash: [8, 5], pointRadius: 0, pointHoverRadius: 0, fill: false, order: 3 }] : []),
                {
                    type: 'line', label: 'Producción (kg/h)', data: r.hProdGraf, yAxisID: 'y', order: 1,
                    borderColor: '#00f2fe', borderWidth: 2, cubicInterpolationMode: 'monotone',
                    pointRadius: 0, pointHoverRadius: 5, pointHoverBackgroundColor: '#00f2fe', fill: true,
                    backgroundColor: c => {
                        const a = c.chart.chartArea;
                        if (!a) return 'rgba(0,242,254,0.1)';
                        const gr = c.chart.ctx.createLinearGradient(0, a.top, 0, a.bottom);
                        gr.addColorStop(0, 'rgba(0,242,254,0.32)'); gr.addColorStop(1, 'rgba(0,242,254,0.02)');
                        return gr;
                    }
                }
            ]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            layout: { padding: { top: 56 } },
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { position: 'bottom', labels: { color: '#ffffff', usePointStyle: true, padding: 16 } },
                tooltip: {
                    backgroundColor: '#000', titleColor: '#00f2fe', padding: 10,
                    filter: it => !it.dataset.label.startsWith('Promedio'),
                    callbacks: {
                        title: it => { const t = hora(it[0].dataIndex); return `${diaLargo(t)} ${ddmmyy(t)} · ${pad(t.getHours())}:00 hs`; },
                        label: c => ` ${c.dataset.label.split(' (')[0]}: ${num(c.parsed.y)} kg`,
                        footer: it => turnoDe(it[0].dataIndex)
                    }
                }
            },
            scales: {
                x: {
                    offset: true, grid: { display: false },
                    ticks: { color: '#a8b3c7', font: { size: 11 }, maxRotation: 0, autoSkip: false, callback: function (v, i) { return i % 6 === 0 ? this.getLabelForValue(i).slice(-5) : ''; } }
                },
                y: {
                    beginAtZero: true, suggestedMax: maxY > 0 ? maxY * holgura : 100,
                    grid: { color: 'rgba(255,255,255,0.08)' },
                    ticks: { color: '#a8b3c7', font: { size: 11 }, callback: v => v.toLocaleString('es-AR') + ' kg' }
                },
                y1: {
                    position: 'right', beginAtZero: true, suggestedMax: Math.max(maxS, 1) * 3,
                    grid: { drawOnChartArea: false },
                    ticks: { color: '#f87171', font: { size: 11 }, maxTicksLimit: 4, callback: v => v.toLocaleString('es-AR') + ' kg' }
                }
            }
        },
        plugins: [bandas, marcas]
    });
}

// Cambio de vista sin recargar la página (el panel diario conserva sus datos)
function mostrarVista(v) {
    const sem = v === 'semanal';
    const mostrar = (ids, visible) => ids.forEach(id => { document.getElementById(id).style.display = visible ? '' : 'none'; });
    mostrar(['vista-diaria', 'ctrl-diario', 'hdr-dt-diario'], !sem);
    mostrar(['vista-semanal', 'ctrl-semanal', 'hdr-dt-semanal'], sem);
    history.replaceState(null, '', sem ? '#semanal' : location.pathname + location.search);
}

function exportarSemanalPDF() {
    if (!ultimaConsulta) return setEstado('Primero consultá una máquina para poder exportar.', 'error');
    const nombre = `Semanal_${ultimaConsulta.nombre.replace(/\s+/g, '_')}_${ultimaConsulta.desde}_${ultimaConsulta.hasta}.pdf`;
    exportarElementoAPDF(document.querySelector('.app-container'), nombre, document.getElementById('btn-export-semanal'));
}
