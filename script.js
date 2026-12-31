// Configuración de la API Iniflex
const API_URL = "http://64.181.190.229/api/v1/runtime/endpoint/integracao/iniflex/json";
const API_KEY = "-7$-20$111$60$91$-89$81$-72$34$9$39$-20$-22$-64$24$-24$-83$-32$49$-78$67$-84$61$-49$-120$74$14$44$-126$-26$101$63$91$42$33$59$35$-55$22$105$-119$-101$-125$54$-111$124$-77$-99$30$-52$-7$47$-29$-46$-38$85$-8$-84$117$-49$8$-58$-44$7$-42$-45$-112$-66$126$-105$-54$-75$-47$-27$89$-26$63$-33$-48$81$97$-103$116$-38$102$17$37$-101$43$99$85$73$-41$91$18$30$115$57$-128$70$127$9$5$40$44$-51$-46$-112$40$-104$90$-47$-104$121$89$18$-60$23$-85$-118$98$62$-123$-18$9$45$-15$-74$96$-72$-108$61$-42$57$90$-106$114$22$81$-5$38$-10$81$28$-41$52$86$-123$-81$5$28$-4$120$-27$-89$-38$78$-116$72$-20$-6$-121$-116$-9$40$-22$-48$-117$29$-40$-121$-8$-43$61$-124$-43$-32$65$97$-31$89$39$-82$-91$126$105$-97$-59$65$105$-37$53$-55$78$-9$104$123$67$24$-54$44$-36$109$-70$94$112$33$-88$-75$72$10$124$5$10$91$-11$-15$-30$-66$103$105$-115$99$-63$-34$-68$-113$-89$45$113$127$54$-55$-55$113$94$-117$70$-21$-54$23$89$0$102$19$63$-94$102$-117$-2$95$-111$-67$-39$85$101$90$-115$-3$111$42$46$124$23$-86$23$55$111$66$-81$65$64$14$-99$-34$117$-81$-107$-32$38$-47$108$5$-2$39$46$-84$12$51$-101$0$104$-23$108$-35$-36$75$-6$-16$-27$57$82$-28$-44$22$-96$-28$39$-118$-25$119$115$-119$78$86$-43$73$29$-106$3$120$48$8$-73$-49$10$-88$121$63$70$-106$112$108$45$-33$-8$116$-44$-38$-68$55$-92$-26$84$80$-10$-116$108$-128$-73$100$-6$";

// Mapeo de Sectores y Máquinas
const sectorsConfig = [
    { id: 1, name: "Extrusión", machines: Array.from({ length: 16 }, (_, i) => ({ id: 101 + i, name: `EXTRUSORA ${i + 1}` })) },
    { id: 2, name: "Impresión", machines: [{ id: 201, name: "TACHYS" }, { id: 202, name: "CHRONOS" }, { id: 203, name: "SIRIO" }, { id: 204, name: "VENUS 4" }] },
    { id: 3, name: "Laminado", machines: [{ id: 301, name: "SCHIAVI" }, { id: 302, name: "SUPER SIMPLEX" }] },
    { id: 4, name: "Refile", machines: [{ id: 401, name: "REFILADORA 1" }, { id: 402, name: "REFILADORA 2" }, { id: 403, name: "REFILADORA 3" }, { id: 404, name: "REFILADORA 4" }] },
    { id: 5, name: "Corte", machines: [{ id: 501, name: "RUDRA 1" }, { id: 502, name: "RUDRA 2" }, { id: 503, name: "DEBERNARDI" }, { id: 504, name: "HECCE" }, { id: 505, name: "HECCE 2" }, { id: 506, name: "HUDSON" }, { id: 509, name: "ELBA 4" }, { id: 510, name: "ELBA 5" }, { id: 511, name: "MOBERT" }, { id: 512, name: "MOLINO" }, { id: 513, name: "POLIMAQUINA 4 SOLD." }] },
    { id: 6, name: "Corte en Línea", machines: [{ id: 601, name: "ELBA 1" }, { id: 603, name: "ELBA 3" }, { id: 604, name: "POLIMAQUINA" }] },
    { id: 7, name: "Recuperado de Materia Prima", machines: [{ id: 701, name: "Recuperadora 1" }, { id: 702, name: "Recuperadora 2" }] }
];

// Estado global
let currentData = {};
let hourlyProduction = Array(24).fill(0);
let hourlyProductionGrafico = Array(24).fill(0); // solo para el gráfico general (con inicio de bobina estimado) 
let productionChartInstance = null; 
let individualChartsInstances = {}; // Almacena las instancias de los gráficos individuales

// Variable global para guardar el mapa de OPs
window.mapaNombresOps = {};

// OPs excluidas: se carga UNA vez por actualización (antes se descargaba una vez por máquina)
let opsExcluidasCache = [];
const MAX_CONCURRENTES = 6; // máquinas consultadas en paralelo (cada una hace 2 pedidos); ajustable
// Máquinas con microterminal (inicio = fin = hora en que se cerró la bobina).
// SOLO PARA LOS GRÁFICOS: el inicio se estima con la tasa de la máquina (kg/h) y el peso se reparte
// entre las horas trabajadas. Los valores de máquina y de turno siguen siendo los notificados.
// Para sumar otra máquina (Corte, Corte en línea) alcanza con agregar su ID y su kg/h.
const TASAS_KG_H = {
    101: 125, 102: 130, 103: 140, 104: 135, 105: 80, 106: 140,   // Extrusoras 1 a 6 (la 7 no funciona)
    108: 16, 109: 18, 110: 20, 111: 12, 112: 60,                 // Extrusoras 8 a 12
    113: 185, 114: 220, 115: 280                                 // Extrusoras 13 a 15 (la 16 no funciona)
};

// Corte (501-513) e ICL (601-604): las cantidades se expresan SIEMPRE en UN (MIL x 1000).
// El campo "quantidade" del registro viene REDONDEADO a entero (0,5 MIL figura como 1 y 1,5 MIL como 2);
// el detalle por lote (ap_lote) trae la cantidad exacta, así que en Corte/ICL se usa la suma de los lotes.
// El resto de los sectores se calcula como siempre.
function esCorteOICL(id) {
    const n = Number(id);
    return (n >= 501 && n <= 513) || (n >= 601 && n <= 604);
}

function cantidadDeRegistro(item, idMaquina) {
    if (!item.unidade) return null;
    let uni = item.unidade.toString().trim().toUpperCase();
    const qItem = Number(item.quantidade) || 0;

    if (!esCorteOICL(idMaquina)) {
        let q = qItem;
        if (q === 0 && Array.isArray(item.ap_lote)) item.ap_lote.forEach(l => { q += Number(l.quantidade) || 0; });
        return q > 0 ? { uni, qty: q } : null;
    }

    let q = 0;
    if (Array.isArray(item.ap_lote)) item.ap_lote.forEach(l => { q += Number(l.quantidade) || 0; });
    if (!(q > 0)) q = qItem;
    if (qItem > 0 && Math.abs(q - qItem) > 0.5 + 1e-9) {
        console.warn(`Cantidad inconsistente en máquina ${idMaquina}, OP ${item.op}: lotes=${q} / registro=${qItem}`);
    }
    if (uni === 'MIL') { uni = 'UN'; q = Math.round(q * 1000); }
    return q > 0 ? { uni, qty: q } : null;
}

// Impresión, Laminado, Refile y Recuperadoras: las notificaciones traen inicio y fin REALES de cada bobina,
// así que el peso se reparte entre esas horas sin necesidad de tasas.
// SOLO PARA EL GRÁFICO DE LA TARJETA / SEMANAL: los valores y el gráfico general siguen siendo los oficiales.
const MAQUINAS_INICIO_FIN_REAL = new Set([201, 202, 203, 204, 301, 302, 401, 402, 403, 404, 701, 702]);
const MAX_HORAS_BOBINA = 3;   // más que esto entre inicio y fin incluye tiempo sin producir (ver abajo)

function repartirPorIntervalo(eventos, ts0, nHoras) {
    const HORA = 3600000, MAX = MAX_HORAS_BOBINA * HORA;
    const kgHora = Array(nHoras).fill(0);
    const volHora = Array.from({ length: nHoras }, () => ({}));

    // Velocidad habitual de la máquina (kg/h): mediana de los registros de duración normal
    const tasas = eventos
        .filter(e => e.ini > 0 && e.ts - e.ini >= 60000 && e.ts - e.ini <= MAX && e.kg > 0)
        .map(e => e.kg / ((e.ts - e.ini) / HORA))
        .sort((x, y) => x - y);
    const tasaRef = tasas.length ? tasas[Math.floor(tasas.length / 2)] : 0;

    eventos.forEach(e => {
        const vol = e.vol || {};
        let ini = e.ini;
        let conInicio = ini > 0 && e.ts - ini >= 60000;
        // El inicio de una bobina es el fin de la anterior: si pasaron más de 3 h, la máquina estuvo parada.
        // Se toma solo el tramo de trabajo estimado con su velocidad habitual (o, sin referencia, todo a la hora del fin).
        if (conInicio && e.ts - ini > MAX) {
            if (tasaRef > 0) ini = e.ts - Math.min(MAX, Math.max(60000, (e.kg / tasaRef) * HORA));
            else conInicio = false;
        }
        const reparto = [];
        if (!conInicio) {
            reparto.push([Math.floor((e.ts - ts0) / HORA), 1]);
        } else {
            const span = e.ts - ini;
            for (let i = Math.floor((ini - ts0) / HORA); i <= Math.floor((e.ts - ts0) / HORA); i++) {
                const h0 = ts0 + i * HORA;
                const solape = Math.min(e.ts, h0 + HORA) - Math.max(ini, h0);
                if (solape > 0) reparto.push([i, solape / span]);
            }
        }
        reparto.forEach(([i, f]) => {
            if (i < 0 || i >= nHoras) return;   // la parte fuera del día productivo se ve en el día que corresponde
            kgHora[i] += e.kg * f;
            Object.keys(vol).forEach(u => { volHora[i][u] = (volHora[i][u] || 0) + vol[u] * f; });
        });
    });
    return { kgHora, volHora };
}

function repartirEnHoras(eventos, tasaKgH, ts0, nHoras, finPrevio) {
    const HORA = 3600000;
    const kgHora = Array(nHoras).fill(0);
    const volHora = Array.from({ length: nHoras }, () => ({}));

    // Varias bobinas salen juntas y se notifican una tras otra: las que caen dentro de los 5 minutos
    // posteriores a la primera se tratan como una sola tanda que termina en la última notificación
    const MARGEN_TANDA = 5 * 60000;
    const grupos = [];
    eventos.slice().sort((a, b) => a.ts - b.ts).forEach(e => {
        const g = grupos[grupos.length - 1];
        if (g && e.ts - g.primero <= MARGEN_TANDA) {
            g.kg += e.kg;
            g.ts = e.ts;
            Object.keys(e.vol).forEach(u => { g.vol[u] = (g.vol[u] || 0) + e.vol[u]; });
            if (e.op) g.ops.add(e.op);
        } else {
            grupos.push({ ts: e.ts, primero: e.ts, kg: e.kg, vol: { ...e.vol }, ops: new Set(e.op ? [e.op] : []) });
        }
    });

    // Una máquina hace una bobina a la vez: el inicio estimado nunca es anterior al fin de la bobina previa
    let previo = finPrevio === undefined ? -Infinity : finPrevio;
    grupos.forEach(g => {
        const fin = g.ts;
        const inicio = Math.min(Math.max(fin - (g.kg / tasaKgH) * HORA, previo), fin);
        g.inicio = inicio;
        const span = fin - inicio;
        const reparto = [];
        if (span < 60000) {
            reparto.push([Math.floor((fin - ts0) / HORA), 1]);
        } else {
            for (let i = Math.floor((inicio - ts0) / HORA); i <= Math.floor((fin - ts0) / HORA); i++) {
                const h0 = ts0 + i * HORA;
                const solape = Math.min(fin, h0 + HORA) - Math.max(inicio, h0);
                if (solape > 0) reparto.push([i, solape / span]);
            }
        }
        reparto.forEach(([i, f]) => {
            if (i < 0 || i >= nHoras) return;   // lo que cae fuera del rango pertenece al día anterior
            kgHora[i] += g.kg * f;
            Object.keys(g.vol).forEach(u => { volHora[i][u] = (volHora[i][u] || 0) + g.vol[u] * f; });
        });
        previo = fin;
    });

    // El reparto solo mueve kg entre horas: se escala para que el total coincida con lo notificado
    const totKg = grupos.reduce((s, g) => s + g.kg, 0);
    const sumKg = kgHora.reduce((s, v) => s + v, 0);
    if (sumKg > 0) { const k = totKg / sumKg; for (let i = 0; i < nHoras; i++) kgHora[i] *= k; }
    const totVol = {}, sumVol = {};
    grupos.forEach(g => Object.keys(g.vol).forEach(u => { totVol[u] = (totVol[u] || 0) + g.vol[u]; }));
    volHora.forEach(h => Object.keys(h).forEach(u => { sumVol[u] = (sumVol[u] || 0) + h[u]; }));
    volHora.forEach(h => Object.keys(h).forEach(u => { if (sumVol[u] > 0) h[u] *= totVol[u] / sumVol[u]; }));

    return { kgHora, volHora, tandas: grupos.map(g => ({ inicio: g.inicio, fin: g.ts, ops: Array.from(g.ops) })) };
}

async function cargarOpsExcluidas() {
    try {
        const r = await fetch('opsExcluidas.json');
        if (r.ok) opsExcluidasCache = (await r.json()).map(Number);
    } catch (e) {
        console.warn("No se pudo cargar el archivo de OPs excluidas, se continuará sin filtro.", e);
    }
}

// Ejecuta fn sobre cada item con un máximo de 'limite' tareas simultáneas
async function ejecutarConLimite(items, limite, fn) {
    let i = 0;
    const worker = async () => { while (i < items.length) await fn(items[i++]); };
    await Promise.all(Array.from({ length: Math.min(limite, items.length) }, worker));
}

// Carga scripts pesados solo cuando se necesitan (html2canvas y jsPDF se piden al exportar)
const _scriptsCargados = {};
function cargarScript(url) {
    if (!_scriptsCargados[url]) {
        _scriptsCargados[url] = new Promise((ok, mal) => {
            const s = document.createElement('script');
            s.src = url;
            s.onload = ok;
            s.onerror = () => { delete _scriptsCargados[url]; mal(new Error('No se pudo cargar ' + url)); };
            document.head.appendChild(s);
        });
    }
    return _scriptsCargados[url];
}

// Función para leer el archivo ops.json local
async function cargarCatalogoOps() {
    try {
        const response = await fetch('ops.json');
        if (response.ok) {
            window.mapaNombresOps = await response.json();
            console.log("Catálogo local de OPs cargado con éxito.");
        }
    } catch (error) {
        console.error("Error al cargar ops.json:", error);
    }
}

// Función que arma el bloque HTML vertical
function obtenerListaOpsHTML(opsString) {
    let html = `<div class="ops-vertical-list">`;

    if (opsString && opsString !== "—" && opsString !== "Sin Carga" && opsString !== "Sin datos") {
        const listaDeOps = opsString.split(',').map(op => op.trim());
        
        listaDeOps.forEach(opNum => {
            const nombreProducto = (window.mapaNombresOps && window.mapaNombresOps[opNum]) 
                ? window.mapaNombresOps[opNum] 
                : "Sin descripción en catálogo local";

            html += `
                <div class="op-row-item" title="${nombreProducto}">
                    <span class="op-number-tag">${opNum}: ${nombreProducto}</span>
                </div>`;
        });
    } else {
        html += `<div style="color: #94a3b8; font-size: 0.75rem; font-style: italic; padding: 4px;">Sin OPs activas</div>`;
    }

    html += `</div>`;
    return html;
}

// Etiquetas base de tiempo para los gráficos (25 puntos para cierre exacto)
const globalLabels = [
    "06:00", "07:00", "08:00", "09:00", "10:00", "11:00", "12:00", "13:00", 
    "14:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00", "21:00", 
    "22:00", "23:00", "00:00", "01:00", "02:00", "03:00", "04:00", "05:00", 
    "05:59"
];

// Función para procesar y formatear de forma limpia las cantidades físicas de Atiles
function obtenerRendimientoHTML(cantidadesPorUnidad) {
    if (!cantidadesPorUnidad || Object.keys(cantidadesPorUnidad).length === 0) {
        return `—`;
    }
    
    let partes = [];
    // 1. Metros (MT)
    if (cantidadesPorUnidad["MT"] > 0) {
        partes.push(`${cantidadesPorUnidad["MT"].toLocaleString('es-AR', {maximumFractionDigits: 0})} <span class="unit-badge" style="font-size: 0.85em; opacity: 0.8; margin-left: 2px; color: #f8cb38;">MT</span>`);
    }

    // 2. Unidades y Millares (UN + MIL)
    let totalUnidades = (cantidadesPorUnidad["UN"] || 0) + ((cantidadesPorUnidad["MIL"] || 0) * 1000);
    
    if (totalUnidades > 0) {
        partes.push(`${totalUnidades.toLocaleString('es-AR', {maximumFractionDigits: 0})} <span class="unit-badge" style="font-size: 0.85em; opacity: 0.8; margin-left: 2px; color: #f8cb38;">UN</span>`);
    }

    // 3. KG en Corte (Corregido a badge "KG")
    if (cantidadesPorUnidad["KG"] > 0) {
        partes.push(`${cantidadesPorUnidad["KG"].toLocaleString('es-AR', {maximumFractionDigits: 0})} <span class="unit-badge" style="font-size: 0.85em; opacity: 0.8; margin-left: 2px; color: #f8cb38;">KG</span>`);
    }

    // 4. Otras unidades
    Object.keys(cantidadesPorUnidad).forEach(uni => {
        if (!["MT", "UN", "MIL", "KG"].includes(uni) && cantidadesPorUnidad[uni] > 0) {
            partes.push(`${cantidadesPorUnidad[uni].toLocaleString('es-AR', {maximumFractionDigits: 0})} <span class="unit-badge" style="font-size: 0.85em; opacity: 0.8; margin-left: 2px;">${uni}</span>`);
        }
    });

    return partes.length > 0 ? partes.join(" / ") : `—`;
}

document.addEventListener("DOMContentLoaded", async () => {
    initDatePicker();
    updateDateTime();
    setupTabs();
    
    await cargarCatalogoOps(); 
    
    const yaEstabaCargado = sessionStorage.getItem("panel_iniciado");
    
    if (yaEstabaCargado === "true") {
        fetchDashboardData();
    } else {
        console.log("Panel en espera. Presione 'Actualizar' para iniciar el monitoreo.");
    }
    
    const btnRefresh = document.getElementById("btn-refresh");
    if (btnRefresh) {
        btnRefresh.addEventListener("click", () => {
            console.clear();
            sessionStorage.setItem("panel_iniciado", "true");
            fetchDashboardData();
        });
    }

    const btnExport = document.getElementById('btn-export-pdf');
    if (btnExport) {
        btnExport.addEventListener('click', capturarPantallaAPDF);
    }
});

function initDatePicker() {
    const datePicker = document.getElementById("production-date");
    if (!datePicker) return;
    const today = new Date();
    
    const day = String(today.getDate()).padStart(2, '0');
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const year = today.getFullYear();
    const formattedToday = `${year}-${month}-${day}`;
    
    datePicker.value = formattedToday;
    datePicker.max = formattedToday;
}

function updateDateTime() {
    const txtDate = document.getElementById("current-date");
    if (!txtDate) return;
    const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
    const today = new Date();
    txtDate.innerText = today.toLocaleDateString('es-AR', options);
}

function getSelectedDateRange() {
    const dateInput = document.getElementById("production-date");
    if (!dateInput || !dateInput.value) {
        const today = new Date();
        const year = today.getFullYear();
        const month = today.getMonth();
        const day = today.getDate();
        window.currentLimites = {
            estrictoInicio: new Date(year, month, day, 6, 0, 0).getTime(),
            estrictoFin: new Date(year, month, day + 1, 5, 59, 59).getTime()
        };
        return {
            fechaBase: new Date(year, month, day),
            fechaFinStr: `${String(day + 1).padStart(2, '0')}/${String(month + 1).padStart(2, '0')}/${year} 05:59:59`
        };
    }

    const [year, month, day] = dateInput.value.split('-').map(Number);
    
    window.currentLimites = {
        estrictoInicio: new Date(year, month - 1, day, 6, 0, 0).getTime(),
        estrictoFin: new Date(year, month - 1, day + 1, 5, 59, 59).getTime()
    };

    const fechaSeleccionada = new Date(year, month - 1, day);
    const fechaFinConsulta = new Date(year, month - 1, day + 1);

    const endDay = String(fechaFinConsulta.getDate()).padStart(2, '0');
    const endMonth = String(fechaFinConsulta.getMonth() + 1).padStart(2, '0');

    const startDayActual = String(fechaSeleccionada.getDate()).padStart(2, '0');
    const startMonthActual = String(fechaSeleccionada.getMonth() + 1).padStart(2, '0');
    
    const timeRangeEl = document.getElementById("time-range");
    if (timeRangeEl) {
        timeRangeEl.innerText = `Filtro OP: ${startDayActual}/${startMonthActual} 06:00 hs al ${endDay}/${endMonth} 05:59 hs`;
    }

    const txtFechaActual = document.getElementById('current-date');
    if (txtFechaActual) {
        const fechaSegura = new Date(year, month - 1, day, 12, 0, 0);
        const opciones = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' };
        let fechaFormateada = fechaSegura.toLocaleDateString('es-AR', opciones);
        fechaFormateada = fechaFormateada.charAt(0).toUpperCase() + fechaFormateada.slice(1);
        txtFechaActual.innerText = fechaFormateada;
    }

    return {
        fechaBase: fechaSeleccionada,
        fechaFinStr: `${endDay}/${endMonth}/${fechaFinConsulta.getFullYear()} 05:59:59`
    };
}

const delay = ms => new Promise(res => setTimeout(res, ms));

async function fetchDashboardData() {
    const overlay = document.getElementById("loading-overlay");
    const refreshBtn = document.getElementById("btn-refresh");
    const loadingText = document.getElementById("loading-text");

    if (overlay) overlay.classList.add("active");
    if (refreshBtn) refreshBtn.classList.add("loading");

    console.log("=== INICIANDO CARGA GENERAL DEL DASHBOARD ===");
    const infoFechas = getSelectedDateRange();
    currentData = {}; 
    hourlyProduction = Array(24).fill(0);
    hourlyProductionGrafico = Array(24).fill(0); 

    if (loadingText) loadingText.innerHTML = "";

    try {
        await cargarOpsExcluidas();

        // Una línea de estado por sector; se completa cuando terminan todas sus máquinas
        const pendientes = {}, conError = {}, tareas = [];
        sectorsConfig.forEach(sector => {
            pendientes[sector.id] = sector.machines.length;
            if (loadingText) {
                loadingText.innerHTML += `<div id="loading-line-${sector.id}" class="loading-line">Actualizando datos de ${sector.name.toLowerCase()}...</div>`;
            }
            sector.machines.forEach(machine => tareas.push({ sector, machine }));
        });

        await ejecutarConLimite(tareas, MAX_CONCURRENTES, async ({ sector, machine }) => {
            const ok = await fetchMachineData(machine.id, infoFechas.fechaBase, infoFechas.fechaFinStr);
            if (!ok) conError[sector.id] = true;
            if (--pendientes[sector.id] === 0) {
                const linea = document.getElementById(`loading-line-${sector.id}`);
                if (linea) {
                    linea.innerHTML = `Actualizando datos de ${sector.name.toLowerCase()}: ` + (conError[sector.id]
                        ? '<span class="status-error" style="color: #e74c3c; font-weight: bold;">ERROR</span>'
                        : '<span class="status-ok" style="color: #2ecc71; font-weight: bold;">OK</span>');
                }
            }
        });
        
        if (loadingText) {
            loadingText.innerHTML += `<div class="loading-line final" style="color: #00f2fe; font-weight: bold; margin-top: 10px;">Procesando totales...</div>`;
        }
        
        console.log("Procesando totales globales...");
        calculateGlobalTotals();

        console.log("Procesando totales Turnos...");
        actualizarIndicadoresTurnos();
        
        const activeTabEl = document.querySelector(".tab-btn.active");
        const activeTab = activeTabEl ? activeTabEl.dataset.sector : "all";
        renderDashboard(activeTab);
        initGlobalChart(); 
        
        console.log("%c=== TRABAJO COMPLETADO: TODO EL DASHBOARD ACTUALIZADO ===", "color: #00f2fe; font-weight: bold;");
        
    } catch (err) {
        console.error("%cError crítico en la actualización general:", "color: #e74c3c; font-weight: bold;", err);
    } finally {
        if (overlay) overlay.classList.remove("active");
        if (refreshBtn) refreshBtn.classList.remove("loading");
    }
}

function parseIniflexDate(dateStr) {
    if (typeof dateStr !== 'string' || dateStr.trim() === "") {
        return 0;
    }

    const partes = dateStr.split(/[\s/:\-]+/);
    if (partes.length >= 5) {
        if (partes[0].length === 2) {
            return new Date(partes[2], partes[1] - 1, partes[0], partes[3], partes[4], partes[5] || 0).getTime();
        }
        return new Date(partes[0], partes[1] - 1, partes[2], partes[3], partes[4], partes[5] || 0).getTime();
    }
    
    return Date.parse(dateStr) || 0;
}

async function fetchMachineData(recursoId, fechaBaseObj, dataFimStr) {
    const myHeaders = new Headers();
    myHeaders.append("Content-Type", "application/json");
    myHeaders.append("Accept", "application/json");
    myHeaders.append("Authorization", "Bearer " + API_KEY);

    const idNumerico = Number(recursoId);
    const sectorAsociado = sectorsConfig.find(s => s.machines.some(m => m.id === idNumerico));
    const sectorId = sectorAsociado ? sectorAsociado.id : 0;

    let dataInicioCalculadaStr = "";

    if (sectorId === 2 || sectorId === 3 || sectorId === 4) {
        const fechaVariasHorasAtras = new Date(fechaBaseObj.getTime());
        fechaVariasHorasAtras.setDate(fechaVariasHorasAtras.getDate() - 5);
        
        const backDay = String(fechaVariasHorasAtras.getDate()).padStart(2, '0');
        const backMonth = String(fechaVariasHorasAtras.getMonth() + 1).padStart(2, '0');
        const backYear = fechaVariasHorasAtras.getFullYear();
        
        dataInicioCalculadaStr = `${backDay}/${backMonth}/${backYear} 06:00:00`;
    } else {
        const startDay = String(fechaBaseObj.getDate()).padStart(2, '0');
        const startMonth = String(fechaBaseObj.getMonth() + 1).padStart(2, '0');
        const startYear = fechaBaseObj.getFullYear();
        
        dataInicioCalculadaStr = `${startDay}/${startMonth}/${startYear} 00:00:00`;
    }

    const bodyProd = {
        "tipoComando": "ASDCOMANDOJSONTMP",
        "grupoComando": "EXP_AP_PRODUCAO_V1",
        "empresa": 1,
        "data_inicio": dataInicioCalculadaStr,
        "data_fim": dataFimStr,
        "recurso": recursoId
    };

    const bodyScrap = {
        "tipoComando": "ASDCOMANDOJSONTMP",
        "grupoComando": "EXP_AP_PERDA_V1",
        "empresa": 1,
        "data_inicio": dataInicioCalculadaStr, 
        "data_fim": dataFimStr,
        "recurso": recursoId
    };

    const { estrictoInicio, estrictoFin } = window.currentLimites;

    const requestOptionsProd = { method: "POST", headers: myHeaders, body: JSON.stringify(bodyProd), redirect: "follow" };
    const requestOptionsScrap = { method: "POST", headers: myHeaders, body: JSON.stringify(bodyScrap), redirect: "follow" };

    try {
        const [resProd, resScrap] = await Promise.all([
            fetch(API_URL, requestOptionsProd),
            fetch(API_URL, requestOptionsScrap)
        ]);

        const dataProd = resProd.ok ? await resProd.json() : [];
        const dataScrap = resScrap.ok ? await resScrap.json() : [];

        let huboError = false;
        const ahora = new Date();
        const VENTANA_GRACIA_MS = 20 * 60 * 1000;

        function esMuyReciente(fechaStr) {
            if (!fechaStr) return false;
            const partes = fechaStr.split(/[\/\s:]/); 
            const fechaRegistro = new Date(partes[2], partes[1] - 1, partes[0], partes[3], partes[4], partes[5]);
            return (ahora - fechaRegistro) < VENTANA_GRACIA_MS;
        }

        const opsExcluidas = opsExcluidasCache;

        const datosOrdenados = [...dataProd].sort((a, b) => {
            return new Date(parseIniflexDate(a.data_hora_fim || a.data_registro)) - 
                   new Date(parseIniflexDate(b.data_hora_fim || b.data_registro));
        });

        let ultimaOP = null;
        let misPuntosDeCambio = [];

        datosOrdenados.forEach((item, index) => {
            const opActual = Number(item.op);
            if (!opActual) return;

            if (ultimaOP !== null && opActual !== ultimaOP) {
                const itemAnterior = datosOrdenados[index - 1];
                const fechaCambioStr = itemAnterior.data_hora_fim || itemAnterior.data_registro;
                const timestampCambio = parseIniflexDate(fechaCambioStr);

                if (timestampCambio >= estrictoInicio && timestampCambio <= estrictoFin) {
                    const anteriorEsExcluida = opsExcluidas.includes(Number(ultimaOP));
                    const actualEsExcluida = opsExcluidas.includes(opActual);

                    if (!anteriorEsExcluida || !actualEsExcluida) {
                        if (!(anteriorEsExcluida && actualEsExcluida)) {
                            const dtCambio = new Date(timestampCambio);
                            const horaCambio = dtCambio.getHours();
                            let indexCasillero = horaCambio - 6;
                            if (indexCasillero < 0) indexCasillero += 24;

                            const etiquetaX = indexCasillero >= 0 && indexCasillero < globalLabels.length 
                                ? globalLabels[indexCasillero] 
                                : "06:00";

                            const yaExisteEnHora = misPuntosDeCambio.some(p => p.x === etiquetaX);

                            if (!yaExisteEnHora) {
                                misPuntosDeCambio.push({
                                    x: etiquetaX,
                                    opInfo: `Cambio de OP: ${ultimaOP} ➔ ${opActual}`
                                });
                            }
                        }
                    }
                }
            }
            ultimaOP = opActual;
        });

        dataProd.forEach(item => {
            let esFallaProd = false;
            const horaRegistro = item.data_hora_fim || item.data_registro;

            if (esMuyReciente(horaRegistro)) return; 

            if (Array.isArray(item.ap_lote) && item.ap_lote.length > 0) {
                item.ap_lote.forEach(lote => {
                    if (lote.peso < 1.1 || lote.peso > 650) {
                        esFallaProd = true;
                        console.warn("ALERTA PROD (LOTE): Máq " + item.recurso + " | OP " + item.op + " | Peso " + lote.peso + "kg | Hora " + horaRegistro);
                    }
                });
            } else {
                let pesoGeneral = Number(item.peso || 0);
                if (item.recurso != 701 && item.recurso != 702 && (pesoGeneral < 2 || pesoGeneral > 650)) {
                    esFallaProd = true;
                    console.warn("ALERTA PROD (GENERAL): Máq " + item.recurso + " | OP " + item.op + " | Peso " + pesoGeneral + "kg | Hora " + horaRegistro);
                }
            }
            if (esFallaProd) huboError = true;
        });

        dataScrap.forEach(item => {
            let esFallaScrap = false;
            const horaRegistro = item.data_hora || item.data_hora_ini;

            if (esMuyReciente(horaRegistro)) return;

            if (Array.isArray(item.ap_lote) && item.ap_lote.length > 0) {
                item.ap_lote.forEach(lote => {
                    if (lote.peso > 300) {
                        esFallaScrap = true;
                        console.warn("ALERTA SCRAP (LOTE): Máq " + item.recurso + " | OP " + item.op + " | Peso " + lote.peso + "kg | Hora " + horaRegistro);
                    }
                });
            } else {
                let pesoScrapGeneral = Number(item.peso || 0);
                if (pesoScrapGeneral > 200) {
                    esFallaScrap = true;
                    console.warn("ALERTA SCRAP (GENERAL): Máq " + item.recurso + " | OP " + item.op + " | Peso " + pesoScrapGeneral + "kg | Hora " + horaRegistro);
                }
            }
            if (esFallaScrap) huboError = true;
        });

        if (huboError) {
            const modalErr = document.getElementById('modalDatosIncorrectos');
            if (modalErr) modalErr.style.display = 'block';
        }

        const tasaKgH = TASAS_KG_H[idNumerico];
        const eventosEst = [];
        const usaIntervalo = MAQUINAS_INICIO_FIN_REAL.has(idNumerico);
        const eventosInt = [];
        let previoFin = -Infinity;

        let totalProdKilos = 0;
        let listaOPs = new Set();
        let listaOperadores = new Set();
        let machineHourlyHistory = Array(24).fill(0);
        let machineHourlyVolumeByUnit = Array.from({ length: 24 }, () => ({}));
        let machineHourlyScrapHistory = Array(24).fill(0);

        let cantidadesAcumuladas = {}; 

        if (Array.isArray(dataProd) && dataProd.length > 0) {
            dataProd.forEach(item => {
                const fechaReferenciaStr = item.data_hora_fim || item.data_registro;
                
                if (fechaReferenciaStr) {
                    const timestampReferencia = parseIniflexDate(fechaReferenciaStr);
                    
                    if (timestampReferencia >= estrictoInicio && timestampReferencia <= estrictoFin) {
                        const pesoItem = (Number(item.peso_bruto) || Number(item.peso_neto) || Number(item.peso) || 0);
                        totalProdKilos += pesoItem;
                        if (tasaKgH) eventosEst.push({ ts: timestampReferencia, kg: pesoItem, vol: {} });
                        if (usaIntervalo) eventosInt.push({ ts: timestampReferencia, ini: parseIniflexDate(item.data_hora_ini), kg: pesoItem });
                        
                        const dtRef = new Date(timestampReferencia);
                        const horaRef = dtRef.getHours();
                        let indexCasillero = horaRef - 6;
                        if (indexCasillero < 0) indexCasillero += 24; 
                        
                        const cant = cantidadDeRegistro(item, idNumerico);
                        if (cant) {
                            const uni = cant.uni;
                            const qtyItem = cant.qty;
                            cantidadesAcumuladas[uni] = (cantidadesAcumuladas[uni] || 0) + qtyItem;
                            if (indexCasillero >= 0 && indexCasillero < 24) {
                                machineHourlyVolumeByUnit[indexCasillero][uni] = (machineHourlyVolumeByUnit[indexCasillero][uni] || 0) + qtyItem;
                            }
                        }

                        if (item.op) listaOPs.add(item.op.toString().trim());
                        if (item.nome_operador) listaOperadores.add(item.nome_operador.trim());

                        if (indexCasillero >= 0 && indexCasillero < 24) {
                            hourlyProduction[indexCasillero] += pesoItem;
                            machineHourlyHistory[indexCasillero] += pesoItem;
                            if (!tasaKgH) hourlyProductionGrafico[indexCasillero] += pesoItem;
                        }
                    } else if (tasaKgH && timestampReferencia < estrictoInicio) {
                        previoFin = Math.max(previoFin, timestampReferencia);
                    }
                }
            });
        }

        // Serie solo para dibujar: sin huecos entre el inicio estimado y el fin de cada bobina
        let machineHourlyGrafico = machineHourlyHistory.slice();
        if (tasaKgH && eventosEst.length) {
            machineHourlyGrafico = repartirEnHoras(eventosEst, tasaKgH, estrictoInicio, 24, previoFin).kgHora;
            for (let i = 0; i < 24; i++) hourlyProductionGrafico[i] += machineHourlyGrafico[i];
        }
        // Inicio y fin reales: solo la tarjeta de la máquina (el gráfico general sigue con los datos oficiales)
        if (usaIntervalo && eventosInt.length) {
            machineHourlyGrafico = repartirPorIntervalo(eventosInt, estrictoInicio, 24).kgHora;
        }

        let totalScrapKilos = 0;
        if (Array.isArray(dataScrap) && dataScrap.length > 0) {
            dataScrap.forEach(item => {
                const fechaReferenciaStr = item.data_hora_fim || item.data_hora_ini || item.data_hora;
                if (fechaReferenciaStr) {
                    const timestampScrap = parseIniflexDate(fechaReferenciaStr);
                    if (timestampScrap >= estrictoInicio && timestampScrap <= estrictoFin) {
                        const pesoScrap = (Number(item.peso) || 0);
                        totalScrapKilos += pesoScrap;

                        const dtScrap = new Date(timestampScrap);
                        const horaScrap = dtScrap.getHours();
                        let indexCasilleroScrap = horaScrap - 6;
                        if (indexCasilleroScrap < 0) indexCasilleroScrap += 24;

                        if (indexCasilleroScrap >= 0 && indexCasilleroScrap < 24) {
                            machineHourlyScrapHistory[indexCasilleroScrap] += pesoScrap;
                        }
                    }
                }
            });
        }

        const totalProcesado = totalProdKilos + totalScrapKilos;
        const porcScrap = totalProcesado > 0 ? ((totalScrapKilos / totalProcesado) * 100).toFixed(1) : "0.0";

        currentData[recursoId] = {
            production: totalProdKilos,
            quantities: cantidadesAcumuladas,
            scrap: totalScrapKilos,
            percentage: porcScrap,
            operadores: listaOperadores.size > 0 ? Array.from(listaOperadores).join(", ") : "Sin datos",
            ops: listaOPs.size > 0 ? Array.from(listaOPs).join(", ") : "Sin datos",
            hourlyHistory: machineHourlyHistory,
            hourlyHistoryGrafico: machineHourlyGrafico,
            hourlyVolumeByUnit: machineHourlyVolumeByUnit,
            hourlyScrapHistory: machineHourlyScrapHistory,
            puntosCambio: misPuntosDeCambio
        };
        return true;

    } catch (error) {
        console.error(`Error consultando recurso ${recursoId}:`, error);
        currentData[recursoId] = { 
            production: 0, quantities: {}, scrap: 0, percentage: "0.0", 
            operadores: "Error de red", ops: "—", 
            hourlyHistory: Array(24).fill(0),
            hourlyVolumeByUnit: Array.from({ length: 24 }, () => ({})),
            hourlyScrapHistory: Array(24).fill(0)
        };
        return false;
    }
}

function calculateGlobalTotals() {
    let totalProd = 0;
    let totalScrap = 0;

    const sectorTotals = {};
    sectorsConfig.forEach(sector => {
        sectorTotals[sector.id] = { name: sector.name, production: 0, scrap: 0, quantities: {} };
    });

    Object.keys(currentData).forEach(recursoId => {
        const machineData = currentData[recursoId];
        totalProd += machineData.production;
        totalScrap += machineData.scrap;

        const idNumerico = Number(recursoId);
        const sectorAsociado = sectorsConfig.find(s => s.machines.some(m => m.id === idNumerico));
        
        if (sectorAsociado) {
            const secObj = sectorTotals[sectorAsociado.id];
            secObj.production += machineData.production;
            secObj.scrap += machineData.scrap;

            if (machineData.quantities) {
                Object.keys(machineData.quantities).forEach(uni => {
                    if (!secObj.quantities[uni]) {
                        secObj.quantities[uni] = 0;
                    }
                    secObj.quantities[uni] += machineData.quantities[uni];
                });
            }
        }
    });

    const totalsContainer = document.getElementById("sector-totals-container");
    if (totalsContainer) {
        const fmt = v => Math.round(v).toLocaleString('es-AR');
        const secs = Object.entries(sectorTotals);
        const qtyTotal = {};
        secs.forEach(([, sec]) => Object.keys(sec.quantities).forEach(u => { qtyTotal[u] = (qtyTotal[u] || 0) + sec.quantities[u]; }));
        const activasDe = id => {
            const cfg = sectorsConfig.find(s => String(s.id) === String(id));
            return cfg ? [cfg.machines.filter(m => currentData[m.id] && currentData[m.id].production > 0).length, cfg.machines.length] : [0, 0];
        };
        const filas = secs.map(([id, sec]) => {
            const tot = sec.production + sec.scrap;
            const pct = tot > 0 ? (sec.scrap / tot) * 100 : 0;
            const share = totalProd > 0 ? (sec.production / totalProd) * 100 : 0;
            const [act, cant] = activasDe(id);
            return `<tr>
                <td class="st-nombre">${sec.name}</td>
                <td class="st-prod"><div class="st-prod-row"><span class="sector-val-prod">${fmt(sec.production)} kg</span><span class="st-share">${share.toFixed(0)}%</span></div><div class="st-barra"><div style="width:${share.toFixed(1)}%"></div></div></td>
                <td class="sector-val-qty" style="color: #f8cb38; font-weight: bold;">${obtenerRendimientoHTML(sec.quantities)}</td>
                <td class="sector-val-scrap">${fmt(sec.scrap)} kg</td>
                <td class="sector-val-pct">${pct.toFixed(1)}%</td>
                <td class="st-act">${act} / ${cant}</td>
            </tr>`;
        }).join('');
        const totScrapPct = (totalProd + totalScrap) > 0 ? (totalScrap / (totalProd + totalScrap)) * 100 : 0;
        const [actT, cantT] = secs.reduce((acc, [id]) => { const [x, y] = activasDe(id); return [acc[0] + x, acc[1] + y]; }, [0, 0]);
        totalsContainer.innerHTML = `
            <table class="tabla-sectores">
                <caption>Consolidado por sector</caption>
                <thead><tr><th>Sector</th><th>Producción</th><th>Mts/Bls</th><th>Scrap</th><th>% Scrap</th><th>En marcha</th></tr></thead>
                <tbody>${filas}</tbody>
                <tfoot><tr class="st-total">
                    <td class="st-nombre">Total planta</td>
                    <td class="sector-val-prod">${fmt(totalProd)} kg</td>
                    <td class="sector-val-qty" style="color: #f8cb38; font-weight: bold;">${obtenerRendimientoHTML(qtyTotal)}</td>
                    <td class="sector-val-scrap">${fmt(totalScrap)} kg</td>
                    <td class="sector-val-pct">${totScrapPct.toFixed(1)}%</td>
                    <td class="st-act">${actT} / ${cantT}</td>
                </tr></tfoot>
            </table>`;
    }

    const globalTotal = totalProd + totalScrap;
    const globalScrapPercent = globalTotal > 0 ? ((totalScrap / globalTotal) * 100).toFixed(1) : "0.0";

    const elGlobalProd = document.getElementById("global-prod");
    if (elGlobalProd) elGlobalProd.innerHTML = `${totalProd.toLocaleString('es-AR', {minimumFractionDigits: 1, maximumFractionDigits: 1})} <span class="unit">kg</span>`;
    
    const elGlobalScrap = document.getElementById("global-scrap");
    if (elGlobalScrap) elGlobalScrap.innerHTML = `${totalScrap.toLocaleString('es-AR', {minimumFractionDigits: 1, maximumFractionDigits: 1})} <span class="unit">kg</span>`;
    
    const elGlobalPct = document.getElementById("global-scrap-percentage");
    if (elGlobalPct) elGlobalPct.innerText = `${globalScrapPercent}%`;

    const maquinasTotal = sectorsConfig.reduce((n, s) => n + s.machines.length, 0);
    const maquinasActivas = Object.values(currentData).filter(d => d.production > 0).length;
    const secsLista = Object.values(sectorTotals);
    const mayorScrap = secsLista.slice().sort((x, y) => y.scrap - x.scrap)[0];
    const mayorPct = secsLista.map(s => ({ name: s.name, pct: (s.production + s.scrap) > 0 ? s.scrap / (s.production + s.scrap) * 100 : 0 })).sort((x, y) => y.pct - x.pct)[0];
    const setSub = (id, txt) => { const el = document.getElementById(id); if (el) el.innerText = txt; };
    setSub('global-prod-sub', `${maquinasActivas} de ${maquinasTotal} máquinas con producción`);
    setSub('global-scrap-sub', mayorScrap && mayorScrap.scrap > 0 ? `Mayor aporte: ${mayorScrap.name} · ${Math.round(mayorScrap.scrap)} kg (${totalScrap > 0 ? Math.round(mayorScrap.scrap / totalScrap * 100) : 0}%)` : 'Sin scrap registrado');
    setSub('global-pct-sub', mayorPct && mayorPct.pct > 0 ? `Más alto: ${mayorPct.name} · ${mayorPct.pct.toFixed(1)}%` : 'Sin scrap registrado');
}

function actualizarIndicadoresTurnos() {
    let totals = {
        mañana: { p: 0, s: 0 },
        tarde:  { p: 0, s: 0 },
        noche:  { p: 0, s: 0 }
    };

    Object.values(currentData).forEach(data => {
        if (data.hourlyHistory && data.hourlyHistory.length === 24) {
            const histProd = data.hourlyHistory;
            const histScrap = data.hourlyScrapHistory || Array(24).fill(0);

            for (let i = 0; i < 24; i++) {
                if (i >= 0 && i < 8) {
                    totals.mañana.p += histProd[i];
                    totals.mañana.s += histScrap[i];
                } else if (i >= 8 && i < 16) {
                    totals.tarde.p += histProd[i];
                    totals.tarde.s += histScrap[i];
                } else {
                    totals.noche.p += histProd[i];
                    totals.noche.s += histScrap[i];
                }
            }
        }
    });

    const totalDia = totals.mañana.p + totals.tarde.p + totals.noche.p;
    for (let t in totals) {
        const p = totals[t].p;
        const s = totals[t].s;
        const pct = (p + s) > 0 ? ((s / (p + s)) * 100).toFixed(1) : "0.0";

        const elProd = document.getElementById(`turno-${t}-prod`);
        if (elProd) elProd.innerText = p.toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
        
        const elScrap = document.getElementById(`turno-${t}-scrap`);
        if (elScrap) elScrap.innerText = s.toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
        
        const elPct = document.getElementById(`turno-${t}-pct`);
        if (elPct) elPct.innerText = pct;

        const share = totalDia > 0 ? (p / totalDia) * 100 : 0;
        const elShare = document.getElementById(`turno-${t}-share`);
        if (elShare) elShare.innerText = `${share.toFixed(0)}% de la producción del día`;
        const elBar = document.getElementById(`turno-${t}-barra`);
        if (elBar) elBar.style.width = `${share.toFixed(1)}%`;
    }
}

function createShiftsGradient(ctx, width) {
    const backgroundGradient = ctx.createLinearGradient(0, 0, width, 0);
    backgroundGradient.addColorStop(0, 'rgba(46, 204, 113, 0.12)');   
    backgroundGradient.addColorStop(0.35, 'rgba(46, 204, 113, 0.12)'); 
    backgroundGradient.addColorStop(0.35, 'rgba(52, 152, 219, 0.12)'); 
    backgroundGradient.addColorStop(0.6666, 'rgba(52, 152, 219, 0.12)'); 
    backgroundGradient.addColorStop(0.6666, 'rgba(231, 76, 60, 0.12)');  
    backgroundGradient.addColorStop(1, 'rgba(231, 76, 60, 0.12)');     
    return backgroundGradient;
}

const shiftsBackgroundPlugin = {
    id: 'shiftsBackground',
    beforeDraw: (chart) => {
        const { ctx, chartArea: { top, bottom }, scales: { x } } = chart;
        const turnos = [
            { startIdx: 0, endIdx: 8, color: 'rgba(60, 255, 141, 0.05)' },
            { startIdx: 8, endIdx: 16, color: 'rgba(62, 178, 255, 0.05)' },
            { startIdx: 16, endIdx: 24, color: 'rgba(255, 86, 68, 0.05)' }
        ];

        ctx.save();
        turnos.forEach(turno => {
            const left = x.getPixelForValue(turno.startIdx);
            const right = x.getPixelForValue(turno.endIdx);
            ctx.fillStyle = turno.color;
            ctx.fillRect(left, top, right - left, bottom - top);
        });
        ctx.restore();
    }
};

async function initGlobalChart() {
    const canvas = document.getElementById('productionChart');
    if (!canvas) return; 
    const ctx = canvas.getContext('2d');
    
    if (productionChartInstance) {
        productionChartInstance.destroy();
    }

    // 1. Carga de eventos de planta
    let eventosPlanta = [];
    try {
        const resEventos = await fetch('eventosPlanta.json');
        if (resEventos.ok) {
            eventosPlanta = (await resEventos.json()).map(e => {
                const msg = String(e.mensaje || '').replace(/\s*\n\s*/g, ' ');
                return { ...e, mensaje: msg.length > 60 ? msg.slice(0, 59) + '…' : msg };
            });
        }
    } catch (e) {
        console.warn("No se pudieron cargar los eventos de planta.", e);
    }

    const dateInputVal = document.getElementById("production-date").value;
    let fechaActualTurno = "";
    if (dateInputVal) {
        const [yyyy, mm, dd] = dateInputVal.split('-');
        fechaActualTurno = `${dd}/${mm}/${yyyy}`; 
    }

    // 2. Plugin para línea roja punteada y recuadro interno de mensajes
    const lineaRojaPlugin = {
        id: 'lineaRojaPlugin',
        afterDraw(chart) {
            const { ctx, chartArea: { top, bottom, left, right }, scales: { x, y } } = chart;
            
            eventosPlanta.forEach(evento => {
                if (evento.fecha.trim() === fechaActualTurno.trim()) {
                    const iEv = globalLabels.findIndex(l => l.slice(0, 2) === String(evento.hora).trim().slice(0, 2));
                    const xCoor = iEv >= 0 ? x.getPixelForValue(iEv) : NaN;

                    if (xCoor !== undefined && !isNaN(xCoor)) {
                        ctx.save();
                        
                        ctx.beginPath();
                        ctx.lineWidth = 2;
                        ctx.strokeStyle = '#ff1a1a'; 
                        ctx.setLineDash([6, 6]);     
                        ctx.moveTo(xCoor, top);
                        ctx.lineTo(xCoor, bottom);
                        ctx.stroke();
                        ctx.setLineDash([]);         

                        ctx.font = 'bold 11px sans-serif';
                        const textMetrics = ctx.measureText(evento.mensaje);
                        const paddingX = 10;
                        const paddingY = 6;
                        const boxWidth = textMetrics.width + (paddingX * 2);
                        const boxHeight = 22;

                        let boxX = xCoor - (boxWidth / 2);
                        let boxY = top + 10;

                        if (boxX < left + 5) boxX = left + 5;
                        if (boxX + boxWidth > right - 5) boxX = right - boxWidth - 5;

                        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)'; 
                        ctx.strokeStyle = '#ff1a1a';
                        ctx.lineWidth = 1.5;

                        ctx.beginPath();
                        ctx.roundRect ? ctx.roundRect(boxX, boxY, boxWidth, boxHeight, 4) : ctx.rect(boxX, boxY, boxWidth, boxHeight);
                        ctx.fill();
                        ctx.stroke();

                        ctx.fillStyle = '#ff1a1a';
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        ctx.fillText(evento.mensaje, boxX + (boxWidth / 2), boxY + (boxHeight / 2));
                        
                        ctx.restore();
                    }
                }
            });
        }
    };

    // 3. Promedios por turno: chips arriba del gráfico + línea punteada dentro de cada turno
    const fmt0 = v => Number(v).toLocaleString('es-AR', { maximumFractionDigits: 0 });
    const promHoras = (i0, i1) => { let s = 0; for (let i = i0; i < i1; i++) s += hourlyProduction[i] || 0; return s / (i1 - i0); };
    const turnosG = [
        { nombre: 'Mañana', ini: 0, fin: 8, fondo: '#111d20', texto: '#2ecc71', prom: promHoras(0, 8) },
        { nombre: 'Tarde', ini: 8, fin: 16, fondo: '#111926', texto: '#3498db', prom: promHoras(8, 16) },
        { nombre: 'Noche', ini: 16, fin: 24, fondo: '#1b141c', texto: '#e74c3c', prom: promHoras(16, 24) }
    ];
    const iPico = hourlyProductionGrafico.indexOf(Math.max(...hourlyProductionGrafico));
    const chipsEl = document.getElementById('prom-global');
    if (chipsEl) {
        chipsEl.innerHTML = '<span class="prom-titulo">Promedio por turno</span>'
            + turnosG.map(t => `<span class="prom-chip" style="border-color:${t.texto};color:${t.texto};background:${t.fondo};"><b>${fmt0(t.prom)}</b> kg/h · ${t.nombre}</span>`).join('')
            + `<span class="prom-chip"><b>${fmt0(promHoras(0, 24))}</b> kg/h · Día</span>`
            + (hourlyProductionGrafico[iPico] > 0 ? `<span class="prom-chip prom-ambar">Pico <b>${fmt0(hourlyProductionGrafico[iPico])}</b> kg/h · ${globalLabels[iPico]} hs</span>` : '');
    }

    const bandasGlobal = {
        id: 'bandasGlobal',
        beforeDraw(chart) {
            const { ctx, chartArea: { top, bottom }, scales: { x } } = chart;
            ctx.save();
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '11px sans-serif';
            turnosG.forEach((t, k) => {
                const x0 = x.getPixelForValue(t.ini), x1 = x.getPixelForValue(t.fin);
                ctx.fillStyle = t.fondo; ctx.fillRect(x0, top, x1 - x0, bottom - top);
                ctx.fillStyle = t.texto; ctx.fillText(t.nombre, (x0 + x1) / 2, top - 11);
                if (k > 0) {
                    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.setLineDash([2, 4]);
                    ctx.beginPath(); ctx.moveTo(x0, top); ctx.lineTo(x0, bottom); ctx.stroke(); ctx.setLineDash([]);
                }
            });
            ctx.restore();
        }
    };

    const lineasProm = {
        id: 'lineasProm',
        afterDraw(chart) {
            const { ctx, scales: { x, y } } = chart;
            ctx.save();
            turnosG.forEach(t => {
                if (t.prom <= 0) return;
                const py = y.getPixelForValue(t.prom);
                const x0 = x.getPixelForValue(t.ini), x1 = x.getPixelForValue(t.fin);
                ctx.setLineDash([7, 5]); ctx.lineWidth = 1.4; ctx.globalAlpha = 0.85; ctx.strokeStyle = t.texto;
                ctx.beginPath(); ctx.moveTo(x0, py); ctx.lineTo(x1, py); ctx.stroke();
                ctx.setLineDash([]); ctx.globalAlpha = 1;
                ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.lineJoin = 'round';
                ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.strokeText('Promedio', x0 + 8, py - 5);
                ctx.fillStyle = t.texto; ctx.fillText('Promedio', x0 + 8, py - 5);
            });
            ctx.restore();
        }
    };

    const puntoPico = {
        id: 'puntoPico',
        afterDatasetsDraw(chart) {
            if (!(hourlyProductionGrafico[iPico] > 0)) return;
            const { ctx, scales: { x, y } } = chart;
            const px = x.getPixelForValue(iPico), py = y.getPixelForValue(hourlyProductionGrafico[iPico]);
            ctx.save();
            ctx.fillStyle = 'rgba(248,203,56,0.25)'; ctx.beginPath(); ctx.arc(px, py, 14, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#f8cb38'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5;
            ctx.beginPath(); ctx.arc(px, py, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.restore();
        }
    };

    const scrapGlobal = Array(24).fill(0);
    Object.values(currentData).forEach(d => (d.hourlyScrapHistory || []).forEach((v, i) => { if (i < 24) scrapGlobal[i] += Number(v) || 0; }));
    const scrapGlobalExt = [...scrapGlobal, scrapGlobal[23]];

    const chartDataExtended = [...hourlyProductionGrafico, hourlyProductionGrafico[23]];
    const maxProd = Math.max(...chartDataExtended, 0);
    const suggestedMaxY = maxProd > 0 ? maxProd * 1.10 : 1000;

    productionChartInstance = new Chart(ctx, {
        type: 'line',
        data: {
            labels: globalLabels,
            datasets: [{
                label: 'Producción Total Planta (kg/h)',
                data: chartDataExtended,
                borderColor: '#00f2fe',
                borderWidth: 2.2,
                cubicInterpolationMode: 'monotone',
                pointRadius: 0,
                pointHoverRadius: 6,
                pointHoverBackgroundColor: '#00f2fe',
                fill: true,
                backgroundColor: c => {
                    const a = c.chart.chartArea;
                    if (!a) return 'rgba(0,242,254,0.1)';
                    const gr = c.chart.ctx.createLinearGradient(0, a.top, 0, a.bottom);
                    gr.addColorStop(0, 'rgba(0,242,254,0.32)'); gr.addColorStop(1, 'rgba(0,242,254,0.02)');
                    return gr;
                }
            }, {
                label: 'Scrap Total Planta (kg/h, eje derecho)',
                data: scrapGlobalExt,
                borderColor: '#ef4444',
                borderWidth: 1.8,
                cubicInterpolationMode: 'monotone',
                pointRadius: 0,
                pointHoverRadius: 5,
                fill: false,
                yAxisID: 'y1'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            layout: { padding: { top: 22 } },
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { position: 'bottom', labels: { color: '#ffffff', font: { size: 12 }, usePointStyle: true, padding: 14 } },
                tooltip: {
                    backgroundColor: '#000000',
                    titleColor: '#00f2fe',
                    bodyFont: { size: 13 },
                    padding: 10,
                    callbacks: {
                        title: it => { const i = Math.min(it[0].dataIndex, 23); const hh = globalLabels[i].slice(0, 2); return `${hh}:00 a ${hh}:59 hs`; },
                        label: function(context) {
                            let index = context.dataIndex > 23 ? 23 : context.dataIndex;
                            let turnoInfo = index < 8 ? " (T. Mañana)" : (index < 16 ? " (T. Tarde)" : " (T. Noche)");
                            return ` ${context.dataset.label.split(' (')[0]}: ${context.parsed.y.toLocaleString('es-AR', {maximumFractionDigits: 1})} kg${turnoInfo}`;
                        }
                    }
                }
            },
            scales: {
                x: {
                    grid: { color: 'rgba(255,255,255,0.05)' },
                    ticks: { color: '#a8b3c7', font: { size: 11 } }
                },
                y: {
                    grid: { color: 'rgba(255,255,255,0.08)' },
                    ticks: { color: '#a8b3c7', font: { size: 11 }, callback: v => v.toLocaleString('es-AR') + ' kg' },
                    beginAtZero: true,
                    suggestedMax: suggestedMaxY
                },
                y1: {
                    position: 'right', beginAtZero: true, suggestedMax: Math.max(...scrapGlobalExt, 1) * 3,
                    grid: { drawOnChartArea: false },
                    ticks: { color: '#f87171', font: { size: 11 }, maxTicksLimit: 4, callback: v => v.toLocaleString('es-AR') + ' kg' }
                }
            }
        },
        plugins: [bandasGlobal, lineaRojaPlugin, lineasProm, puntoPico]
    });
}

function renderDashboard(filterSector) {
    const container = document.getElementById("machines-container");
    if (!container) return;
    container.innerHTML = "";

    Object.keys(individualChartsInstances).forEach(id => {
        if (individualChartsInstances[id]) individualChartsInstances[id].destroy();
    });
    individualChartsInstances = {};

    sectorsConfig.forEach(sector => {
        if (filterSector !== "all" && sector.id.toString() !== filterSector) return;

        const sectorBlock = document.createElement("section");
        sectorBlock.className = "sector-block";
        
        const title = document.createElement("h2");
        title.className = "sector-title";
        title.innerText = sector.name;
        sectorBlock.appendChild(title);

        const grid = document.createElement("div");
        grid.className = "machines-grid";

        sector.machines.forEach(machine => {
            const data = currentData[machine.id] || { 
                production: 0, quantities: {}, scrap: 0, percentage: "0.0", 
                operadores: "—", ops: "—", hourlyHistory: Array(24).fill(0),
                hourlyScrapHistory: Array(24).fill(0), hourlyVolumeByUnit: Array(24).fill({})
            };

            const isNoSession = (data.production === 0 && data.scrap === 0);
            const sessionClass = isNoSession ? "machine-row no-session" : "machine-row";

            let operHTML = `<span class="no-data-badge">—</span>`;
            if (!isNoSession && data.operadores && data.operadores !== "Sin datos" && data.operadores !== "—") {
                operHTML = data.operadores.split(", ").map(op => `<span class="user-chip">${op}</span>`).join("");
            }

            // Generamos una copia limpia para visualización sin mutar la fuente global (evita acumulativo al cambiar tabs)
            const displayQuantities = {};
            if (data.quantities) {
                Object.keys(data.quantities).forEach(key => {
                    displayQuantities[key] = data.quantities[key];
                });
            }

            const rendimientoHTML = obtenerRendimientoHTML(displayQuantities);

            let prodManana = 0; let prodTarde = 0; let prodNoche = 0;
            let volManana = 0;  let volTarde = 0;  let volNoche = 0;
            let scrapManana = 0; let scrapTarde = 0; let scrapNoche = 0;

            if (data.hourlyHistory) {
                for (let i = 0; i < 24; i++) {
                    let val = data.hourlyHistory[i];
                    if (i < 8) prodManana += val; else if (i < 16) prodTarde += val; else prodNoche += val;
                }
            }

            // Corte/ICL: los turnos muestran la unidad principal de la máquina (normalmente UN), sin mezclar unidades
            let unidadPrincipal = null;
            if (esCorteOICL(machine.id) && data.quantities) {
                let maxQ = 0;
                Object.keys(data.quantities).forEach(k => { if (data.quantities[k] > maxQ) { maxQ = data.quantities[k]; unidadPrincipal = k; } });
            }

            const histVol = data.hourlyVolumeByUnit || Array(24).fill({});
            for (let i = 0; i < 24; i++) {
                let volHora = 0;
                const horaActual = histVol[i] || {};

                if (unidadPrincipal) {
                    volHora = horaActual[unidadPrincipal] || 0;
                } else if (horaActual["MIL"] && horaActual["MIL"] > 0) {
                    volHora = horaActual["MIL"] * 1000;
                } else if (horaActual["UN"] && horaActual["UN"] > 0) {
                    volHora = horaActual["UN"];
                } else if (horaActual["MT"] && horaActual["MT"] > 0) {
                    volHora = horaActual["MT"];
                }

                if (i < 8) volManana += volHora;
                else if (i < 16) volTarde += volHora;
                else volNoche += volHora;
            }

            const histScrap = data.hourlyScrapHistory || Array(24).fill(0);
            for (let i = 0; i < 24; i++) {
                let val = histScrap[i];
                if (i < 8) scrapManana += val; else if (i < 16) scrapTarde += val; else scrapNoche += val;
            }

            const tieneActividad = (prodManana + prodTarde + prodNoche > 0) || (scrapManana + scrapTarde + scrapNoche > 0);

            const row = document.createElement("div");
            row.className = sessionClass;

            if (!tieneActividad) {
                // 1. Reseteamos la altura y el grid del contenedor padre (row)
                row.style.minHeight = 'auto';
                row.style.height = 'auto';
                row.style.gridTemplateColumns = '1fr';
                row.style.padding = '0';
                row.style.marginBottom = '10px';

                // 2. Insertamos la barra compacta
                row.innerHTML = `
                    <div style="display: flex; align-items: center; justify-content: space-between; padding: 10px 18px; background: rgba(239, 68, 68, 0.04); border: 1px dashed rgba(239, 68, 68, 0.35); border-radius: 8px; width: 100%; box-sizing: border-box;">
                        <div style="display: flex; align-items: center; gap: 10px; color: #94a3b8; font-size: 0.9rem; font-weight: bold;">
                            <i class="fas fa-power-off" style="color: #ef4444; font-size: 0.95rem;"></i>
                            <span>${machine.name}</span>
                            <span style="font-family: monospace; font-size: 0.75rem;">(ID ${machine.id})</span>
                        </div>
                        <span style="color: #64748b; font-size: 0.78rem; font-weight: bold; letter-spacing: 0.5px;">SIN PRODUCCIÓN</span>
                    </div>
                `;
            } else {
                row.innerHTML = `
                <div class="machine-data-cell">
                    <div class="machine-header">
                        <span class="machine-name">${machine.name}</span>
                        <span class="machine-id">ID ${machine.id}</span>
                    </div>
                    
                    <div class="machine-history-container">
                        <div class="history-section">
                            <span class="history-label">ORDENES DE PRODUCCIÓN</span>
                            ${obtenerListaOpsHTML(data.ops)}
                        </div>
                        <div class="history-section">
                            <span class="history-label">Personal del Día</span>
                            <div class="chips-wrapper">${operHTML}</div>
                        </div>
                    </div>

                    <div class="machine-stats">
                        <div class="stat-row">
                            <span class="stat-label">Producción KG:</span>
                            <span class="stat-value prod">${data.production.toLocaleString('es-AR', {maximumFractionDigits: 1})} kg</span>
                        </div>
                        <div class="stat-row">
                            <span class="stat-label">Producción Mts/Bls:</span>
                            <span class="stat-value qty" style="color: #f8cb38; font-weight: bold;">${rendimientoHTML}</span>
                        </div>
                        <div class="stat-row">
                            <span class="stat-label">Scrap Total:</span>
                            <span class="stat-value scrap">${data.scrap.toLocaleString('es-AR', {maximumFractionDigits: 1})} kg</span>
                        </div>
                        <div class="stat-row">
                            <span class="stat-label">% Scrap:</span>
                            <span class="stat-value">${data.percentage}%</span>
                        </div>
                        <div class="scrap-bar-container" style="margin-top: 10px;">
                            <div class="scrap-bar" style="width: ${Math.min(parseFloat(data.percentage) * 3, 100)}%"></div>
                        </div>          
                    </div>

                    <div class="turnos-container" style="margin-top: 12px; font-size: 0.9em;">
                        <div class="turno-row header-turno" style="display: grid; grid-template-columns: 1.3fr 1fr 1fr 1fr; font-weight: bold; padding-bottom: 4px; border-bottom: 2px solid #334155; text-align: right; color: #94a3b8;">
                            <span style="text-align: left;">Turno</span>
                            <span>Prod(Kg)</span>
                            <span>Mts/Bls</span>
                            <span>Scrap</span>
                        </div>
                        
                        <div class="turno-row" style="display: grid; grid-template-columns: 1.3fr 1fr 1fr 1fr; padding: 5px 0; border-bottom: 1px solid #1e293b; text-align: right; align-items: center;">
                            <span class="turno-name" style="text-align: left;"><i class="fas fa-sun text-amber"></i> Mañana</span>
                            <span>${prodManana.toLocaleString('es-AR', {maximumFractionDigits: 1})}</span>
                            <span style="color: #f8cb38; font-weight: 500;">${volManana > 0 ? volManana.toLocaleString('es-AR', {maximumFractionDigits: 0}) : '—'}</span>
                            <span class="${scrapManana > 0 ? 'text-red' : ''}">${scrapManana > 0 ? scrapManana.toLocaleString('es-AR', {maximumFractionDigits: 1}) : '—'}</span>
                        </div>
                        
                        <div class="turno-row" style="display: grid; grid-template-columns: 1.3fr 1fr 1fr 1fr; padding: 5px 0; border-bottom: 1px solid #1e293b; text-align: right; align-items: center;">
                            <span class="turno-name" style="text-align: left;"><i class="fas fa-cloud-sun text-blue"></i> Tarde</span>
                            <span>${prodTarde.toLocaleString('es-AR', {maximumFractionDigits: 1})}</span>
                            <span style="color: #f8cb38; font-weight: 500;">${volTarde > 0 ? volTarde.toLocaleString('es-AR', {maximumFractionDigits: 0}) : '—'}</span>
                            <span class="${scrapTarde > 0 ? 'text-red' : ''}">${scrapTarde > 0 ? scrapTarde.toLocaleString('es-AR', {maximumFractionDigits: 1}) : '—'}</span>
                        </div>
                        
                        <div class="turno-row" style="display: grid; grid-template-columns: 1.3fr 1fr 1fr 1fr; padding: 5px 0; text-align: right; align-items: center;">
                            <span class="turno-name" style="text-align: left;"><i class="fas fa-moon text-purple"></i> Noche</span>
                            <span>${prodNoche.toLocaleString('es-AR', {maximumFractionDigits: 1})}</span>
                            <span style="color: #f8cb38; font-weight: 500;">${volNoche > 0 ? volNoche.toLocaleString('es-AR', {maximumFractionDigits: 0}) : '—'}</span>
                            <span class="${scrapNoche > 0 ? 'text-red' : ''}">${scrapNoche > 0 ? scrapNoche.toLocaleString('es-AR', {maximumFractionDigits: 1}) : '—'}</span>
                        </div>
                    </div>
                </div>

                <div class="machine-chart-cell">
                    <canvas id="sparkline-${machine.id}"></canvas>
                </div>
                `;
            }

            grid.appendChild(row);
        });

        sectorBlock.appendChild(grid);
        container.appendChild(sectorBlock);
    });

    initIndividualCharts(filterSector);
}

function initIndividualCharts(filterSector) {
    sectorsConfig.forEach(sector => {
        if (filterSector !== "all" && sector.id.toString() !== filterSector) return;

        sector.machines.forEach(machine => {
            const canvas = document.getElementById(`sparkline-${machine.id}`);
            if (!canvas) return;

            const ctx = canvas.getContext('2d');
            const data = currentData[machine.id] || { 
                hourlyHistory: Array(24).fill(0), 
                puntosCambio: [] 
            };
            
            const histGraf = data.hourlyHistoryGrafico || data.hourlyHistory;
            const machineDataExtended = [...histGraf, histGraf[23]];
            const scrapHist = data.hourlyScrapHistory || Array(24).fill(0);
            const scrapExt = [...scrapHist, scrapHist[23] || 0];

            if (individualChartsInstances[machine.id]) {
                individualChartsInstances[machine.id].destroy();
            }

            const verticalLinePlugin = {
                id: 'verticalLinePlugin',
                afterDraw: (chart) => {
                    const puntos = data.puntosCambio || [];
                    if (puntos.length === 0) return;

                    const { ctx, chartArea: { top, bottom }, scales: { x } } = chart;
                    ctx.save();

                    let cartelesCalculados = puntos.map(p => {
                        const posX = x.getPixelForValue(p.x);
                        const textoEtiqueta = p.opInfo.replace('Cambio de OP: ', '');
                        ctx.font = 'bold 12px sans-serif';
                        const textWidth = ctx.measureText(textoEtiqueta).width;
                        const boxWidth = textWidth + 14;
                        const boxHeight = 20;
                        return {
                            posX,
                            textoEtiqueta,
                            boxWidth,
                            boxHeight,
                            level: 0
                        };
                    });

                    cartelesCalculados.sort((a, b) => a.posX - b.posX);

                    for (let i = 1; i < cartelesCalculados.length; i++) {
                        const actual = cartelesCalculados[i];
                        const anterior = cartelesCalculados[i - 1];

                        if (actual.posX - (actual.boxWidth / 2) < (anterior.posX + (anterior.boxWidth / 2) + 10)) {
                            actual.level = anterior.level === 0 ? 1 : 0;
                        }
                    }

                    cartelesCalculados.forEach(c => {
                        ctx.beginPath();
                        ctx.moveTo(c.posX, top);
                        ctx.lineTo(c.posX, bottom);
                        ctx.strokeStyle = '#f59e0b';
                        ctx.lineWidth = 1;          
                        ctx.setLineDash([3, 3]);    
                        ctx.stroke();
                        ctx.setLineDash([]);        

                        ctx.font = 'bold 12px sans-serif';
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'top';

                        const boxX = c.posX - (c.boxWidth / 2);
                        const boxY = c.level === 0 ? (top + 4) : (top + 26); 
                        const radius = 4;

                        ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
                        ctx.shadowBlur = 6;
                        ctx.shadowOffsetX = 0;
                        ctx.shadowOffsetY = 2;

                        ctx.fillStyle = 'rgba(0, 0, 0, 0.95)';
                        ctx.beginPath();
                        if (ctx.roundRect) {
                            ctx.roundRect(boxX, boxY, c.boxWidth, c.boxHeight, radius);
                        } else {
                            ctx.rect(boxX, boxY, c.boxWidth, c.boxHeight);
                        }
                        ctx.fill();

                        ctx.shadowColor = 'transparent';
                        ctx.shadowBlur = 0;

                        ctx.strokeStyle = '#f59e0b';
                        ctx.lineWidth = 1.2;
                        ctx.beginPath();
                        if (ctx.roundRect) {
                            ctx.roundRect(boxX, boxY, c.boxWidth, c.boxHeight, radius);
                        } else {
                            ctx.rect(boxX, boxY, c.boxWidth, c.boxHeight);
                        }
                        ctx.stroke();

                        ctx.fillStyle = '#f59e0b';
                        ctx.fillText(c.textoEtiqueta, c.posX, boxY + 4);
                    });

                    ctx.restore();
                }
            };

            individualChartsInstances[machine.id] = new Chart(ctx, {
                type: 'line',
                data: {
                    labels: globalLabels,
                    datasets: [
                        {
                            label: 'Prod (kg/h)',
                            data: machineDataExtended,
                            borderColor: '#00f2fe',
                            backgroundColor: 'rgba(0, 242, 254, 0.02)',
                            borderWidth: 2,
                            tension: 0.35,
                            pointBackgroundColor: '#00f2fe',
                            pointRadius: 1.5,
                            pointHoverRadius: 5,
                            fill: true
                        },
                        {
                            label: 'Scrap (kg/h)',
                            data: scrapExt,
                            borderColor: '#ef4444',
                            borderWidth: 1.5,
                            tension: 0.35,
                            pointRadius: 0,
                            pointHoverRadius: 4,
                            fill: false,
                            yAxisID: 'y1'
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
            animation: false,
                    plugins: {
                        legend: { display: false },
                        tooltip: {
                            backgroundColor: '#111',
                            titleColor: '#00f2fe',
                            bodyColor: '#fff',
                            callbacks: {
                                label: function(context) {
                                    let index = context.dataIndex > 23 ? 23 : context.dataIndex;
                                    let turnoInfo = index < 8 ? " (T. Mañana)" : (index < 16 ? " (T. Tarde)" : " (T. Noche)");
                                    return ` ${context.dataset.label.split(' (')[0]}: ${context.parsed.y.toLocaleString('es-AR', {maximumFractionDigits: 1})} kg${turnoInfo}`;
                                }
                            }
                        }
                    },
                    scales: {
                        x: {
                            grid: { color: 'rgba(255,255,255,0.02)', drawBorder: false },
                            ticks: { color: '#ffffff', font: { size: 9 } }
                        },
                        y: {
                            grid: { color: 'rgba(255,255,255,0.02)', drawBorder: false },
                            ticks: { 
                                color: '#ffffff', 
                                font: { size: 9 },
                                callback: v => v.toLocaleString('es-AR') + ' kg'
                            },
                            beginAtZero: true,
                            suggestedMax: function(context) {
                                const maxData = Math.max(...machineDataExtended, 0);
                                return maxData === 0 ? 100 : maxData * 1.10;
                            }
                        },
                        y1: { display: false, position: 'right', beginAtZero: true, suggestedMax: Math.max(...scrapExt, 1) * 3 }
                    }
                },
                plugins: [shiftsBackgroundPlugin, verticalLinePlugin]
            });
        });
    });
}

function setupTabs() {
    const tabs = document.querySelectorAll(".tab-btn");
    tabs.forEach(tab => {
        tab.addEventListener("click", (e) => {
            tabs.forEach(t => t.classList.remove("active"));
            e.target.classList.add("active");
            renderDashboard(e.target.dataset.sector);
        });
    });
}

// --- FUNCIÓN PARA DESCARGAR LA PÁGINA ACTUAL TAL CUAL SE VE EN PANTALLA ---
async function exportarElementoAPDF(elemento, nombreArchivo, boton) {
    if (!elemento) return;
    document.body.style.cursor = 'wait';
    if (boton) boton.disabled = true;
    try {
        await cargarScript('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js');
        await cargarScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
        const canvas = await html2canvas(elemento, { scale: 2, useCORS: true, backgroundColor: '#0f111a', logging: false });
        const imgData = canvas.toDataURL('image/png');
        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF('p', 'mm', 'a4');
        const imgWidth = 210, pageHeight = 295;
        const imgHeight = (canvas.height * imgWidth) / canvas.width;
        let heightLeft = imgHeight, position = 0;
        pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight, undefined, 'FAST');
        heightLeft -= pageHeight;
        while (heightLeft >= 0) {
            position = heightLeft - imgHeight;
            pdf.addPage();
            pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight, undefined, 'FAST');
            heightLeft -= pageHeight;
        }
        pdf.save(nombreArchivo);
    } catch (err) {
        console.error("Error al generar la captura:", err);
    } finally {
        document.body.style.cursor = 'default';
        if (boton) boton.disabled = false;
    }
}

async function capturarPantallaAPDF() {
    const dp = document.getElementById("production-date");
    const fecha = (dp && dp.value) ? dp.value : new Date().toISOString().split('T')[0];
    await exportarElementoAPDF(document.querySelector('.app-container'), `Panel_Iniflex_Captura_${fecha}.pdf`, document.getElementById('btn-export-pdf'));
}
