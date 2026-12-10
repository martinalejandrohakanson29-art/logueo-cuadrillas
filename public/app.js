'use strict';
/* Celltrex · Control de Ingresos y EPP — frontend sin build. Rutas por hash: #/, #/nuevo, #/ingreso/:id, #/historial, #/admin */

const S = {
  usuario: null,
  config: null,
  detalle: null,      // { ingreso, fotos, eventos, ... } del ingreso abierto
  subidas: [],        // fotos que se están procesando/subiendo
  timers: [],         // timers de la vista actual
  geo: { pos: null, error: null, watch: null, alCambiar: null },
  resumen: null,
};
const $app = document.getElementById('app');
const ZONA = 'America/Argentina/Buenos_Aires';
let secuencia = 0;

// ─── Íconos ──────────────────────────────────────────────────────────────────
const svg = (d, t = 20) => `<svg viewBox="0 0 24 24" width="${t}" height="${t}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  inicio: (t) => svg('<path d="M3 11 12 3l9 8"/><path d="M5 10v10h14V10"/>', t),
  mas: (t) => svg('<path d="M12 5v14M5 12h14"/>', t),
  lista: (t) => svg('<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>', t),
  escudo: (t) => svg('<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z"/><path d="m9 12 2 2 4-4"/>', t),
  camara: (t) => svg('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>', t),
  imagen: (t) => svg('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>', t),
  gps: (t) => svg('<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Z"/><circle cx="12" cy="10" r="2.5"/>', t),
  salir: (t) => svg('<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>', t),
  atras: (t) => svg('<path d="m15 18-6-6 6-6"/>', t),
  config: (t) => svg('<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.4 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1c.6.5 1.3.9 2 1.2L10 21h4l.4-2.6c.7-.3 1.4-.7 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.2-.8.2-1.2Z"/>', t),
  enviar: (t) => svg('<path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z"/>', t),
  check: (t) => svg('<path d="m5 12 5 5 9-10"/>', t),
  x: (t) => svg('<path d="M18 6 6 18M6 6l12 12"/>', t),
  torre: (t) => svg('<path d="M12 3 7 21M12 3l5 18M8.5 15h7M10 9h4M5 6a9 9 0 0 1 2.5-2.5M19 6a9 9 0 0 0-2.5-2.5"/>', t),
};

// ─── Utilidades ──────────────────────────────────────────────────────────────
function h(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const fmt = {
  fechaHora: (iso) => (iso ? new Date(iso).toLocaleString('es-AR', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'),
  hora: (iso) => (iso ? new Date(iso).toLocaleTimeString('es-AR', { timeZone: ZONA, hour: '2-digit', minute: '2-digit' }) : '—'),
  fecha: (iso) => (iso ? new Date(iso).toLocaleDateString('es-AR', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric' }) : '—'),
  hace(iso) {
    if (!iso) return '';
    const min = Math.round((Date.now() - new Date(iso)) / 60000);
    if (min < 1) return 'recién';
    if (min < 60) return `hace ${min} min`;
    const hs = Math.floor(min / 60);
    if (hs < 24) return `hace ${hs} h ${min % 60 ? (min % 60) + ' min' : ''}`.trim();
    return `hace ${Math.floor(hs / 24)} d`;
  },
  distancia: (m) => (m == null ? '—' : m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`),
  coords: (lat, lng) => (lat == null ? 'Sin ubicación' : `${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}`),
};
const NOMBRE_ESTADO = { borrador: 'Borrador', pendiente: 'En auditoría', rechazado: 'Rechazado', aprobado: 'Aprobado', finalizado: 'Finalizado' };
const NOMBRE_ROL = { cuadrilla: 'Cuadrilla', auditor: 'Higiene y Seguridad', admin: 'Administrador' };
const NOMBRE_EVENTO = {
  creado: 'Ingreso creado', ubicacion: 'Ubicación actualizada', enviado: 'Enviado a Higiene y Seguridad',
  reenviado: 'Reenviado con correcciones', aprobado: 'Inicio de obra APROBADO', rechazado: 'Inicio de obra RECHAZADO',
  finalizado: 'Tareas finalizadas',
};
const chip = (e) => `<span class="estado ${h(e)}">${h(NOMBRE_ESTADO[e] || e)}</span>`;
const esAuditor = () => ['auditor', 'admin'].includes(S.usuario?.rol);
const categoria = (id) => S.config.categorias.find((c) => c.id === id) || { id, titulo: id };

async function api(url, opciones = {}) {
  const o = { method: 'GET', credentials: 'same-origin', ...opciones, headers: { 'X-App': '1', ...(opciones.headers || {}) } };
  if (o.json !== undefined) {
    o.body = JSON.stringify(o.json);
    o.headers['Content-Type'] = 'application/json';
    delete o.json;
  }
  let r;
  try {
    r = await fetch(url, o);
  } catch {
    throw Object.assign(new Error('Sin conexión. Revisá la señal e intentá de nuevo.'), { sinRed: true });
  }
  const datos = r.headers.get('content-type')?.includes('json') ? await r.json() : {};
  if (r.status === 401 && S.usuario && !url.endsWith('/login')) {
    S.usuario = null;
    location.hash = '#/';
    render();
  }
  if (!r.ok) throw Object.assign(new Error(datos.error || `Error ${r.status}`), { datos, status: r.status });
  return datos;
}

let toastTimer;
function toast(msg, tipo = '') {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = `toast ${tipo}`;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, tipo === 'error' ? 5000 : 3000);
}
function cada(ms, fn) { S.timers.push(setInterval(fn, ms)); }
function cargando() { $app.innerHTML = '<div class="cargando"><div class="girador"></div></div>'; }
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

// ─── GPS ─────────────────────────────────────────────────────────────────────
function mensajeGeo(e) {
  if (!window.isSecureContext) return 'La ubicación solo funciona con conexión segura (https).';
  if (e.code === 1) return 'Permiso de ubicación denegado. Activalo para este sitio en la configuración del navegador.';
  if (e.code === 3) return 'El GPS tarda en responder. Salí a cielo abierto y reintentá.';
  return 'No se pudo obtener la ubicación. Revisá que el GPS esté activado.';
}
function iniciarGeo(alCambiar) {
  S.geo.alCambiar = alCambiar || null;
  if (!('geolocation' in navigator)) { S.geo.error = 'Este dispositivo no permite obtener la ubicación.'; alCambiar?.(); return; }
  if (S.geo.watch != null) { alCambiar?.(); return; }
  S.geo.watch = navigator.geolocation.watchPosition(
    (p) => {
      S.geo.pos = { lat: p.coords.latitude, lng: p.coords.longitude, precision: Math.round(p.coords.accuracy), t: Date.now() };
      S.geo.error = null;
      S.geo.alCambiar?.();
    },
    (e) => { S.geo.error = mensajeGeo(e); S.geo.alCambiar?.(); },
    { enableHighAccuracy: true, maximumAge: 15000, timeout: 30000 },
  );
}
function detenerGeo() {
  if (S.geo.watch != null) navigator.geolocation.clearWatch(S.geo.watch);
  S.geo.watch = null;
  S.geo.alCambiar = null;
}
function htmlUbicacion(guardada) {
  const p = S.geo.pos;
  if (guardada) {
    return `<div class="ubicacion ok">${I.gps(26)}<div class="txt">Ubicación registrada<small class="mono">${fmt.coords(guardada.lat, guardada.lng)} · ±${Math.round(guardada.precision_m || 0)} m</small></div>
      <button type="button" class="boton chico linea" data-accion="actualizar-ubicacion" ${p ? '' : 'disabled'}>Actualizar</button></div>`;
  }
  if (p) {
    const mala = p.precision > 100;
    return `<div class="ubicacion ${mala ? 'mal' : 'ok'}">${I.gps(26)}<div class="txt">${mala ? 'Ubicación imprecisa' : 'Ubicación obtenida'}<small class="mono">${fmt.coords(p.lat, p.lng)} · ±${p.precision} m${mala ? ' · esperá unos segundos a cielo abierto' : ''}</small></div></div>`;
  }
  if (S.geo.error) return `<div class="ubicacion mal">${I.gps(26)}<div class="txt">Sin ubicación<small>${h(S.geo.error)}</small></div><button type="button" class="boton chico linea" data-accion="reintentar-gps">Reintentar</button></div>`;
  return `<div class="ubicacion"><div class="girador" style="width:24px;height:24px;border-width:3px"></div><div class="txt">Obteniendo ubicación GPS…<small>Aceptá el permiso de ubicación si el navegador lo pide.</small></div></div>`;
}

// ─── Fotos: compresión y sello ───────────────────────────────────────────────
function cargarImagen(file) {
  return new Promise((ok, mal) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); ok(img); };
    img.onerror = () => { URL.revokeObjectURL(url); mal(new Error('No se pudo leer la imagen')); };
    img.src = url;
  });
}
// Achica a 1600 px, agrega una banda con sitio, categoría, fecha/hora y GPS, y devuelve un JPEG.
async function procesarFoto(file, lineas) {
  const img = await cargarImagen(file);
  const max = 1600;
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * k);
  const alto = Math.round(img.naturalHeight * k);
  const c = document.createElement('canvas');
  c.width = w; c.height = alto;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, w, alto);
  const fs = Math.max(13, Math.round(Math.min(w, alto) / 34));
  const pad = Math.round(fs * 0.6);
  const lh = Math.round(fs * 1.3);
  const bh = lineas.length * lh + pad * 2;
  ctx.fillStyle = 'rgba(0,0,0,.58)';
  ctx.fillRect(0, alto - bh, w, bh);
  ctx.fillStyle = '#ffc21a';
  ctx.fillRect(0, alto - bh, Math.max(4, Math.round(fs / 4)), bh);
  ctx.textBaseline = 'top';
  lineas.forEach((t, i) => {
    ctx.font = `${i === 0 ? 700 : 500} ${fs}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
    ctx.fillStyle = '#fff';
    ctx.fillText(t, pad + 4, alto - bh + pad + i * lh, w - pad * 2);
  });
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.82));
  if (!blob) throw new Error('No se pudo procesar la foto');
  return blob;
}

// ─── Barra y rutas ───────────────────────────────────────────────────────────
function pintarBarra() {
  const barra = document.getElementById('barra');
  barra.hidden = false;
  document.body.classList.add('con-menu');
  const ruta = location.hash.slice(1) || '/';
  const items = S.usuario.rol === 'cuadrilla'
    ? [['/', 'Inicio', I.inicio()], ['/nuevo', 'Nuevo ingreso', I.mas()], ['/historial', 'Mis ingresos', I.lista()]]
    : [['/', 'Control HyS', I.escudo()], ['/historial', 'Ingresos', I.lista()], ...(S.usuario.rol === 'admin' ? [['/admin', 'Administración', I.config()]] : [])];
  const pend = S.resumen?.por_estado?.pendiente || 0;
  document.getElementById('menu').innerHTML = items.map(([href, txt, ic]) => {
    const activo = href === '/' ? ruta === '/' : ruta.startsWith(href);
    const burbuja = href === '/' && esAuditor() && pend ? `<span class="burbuja">${pend}</span>` : '';
    return `<a href="#${href}" class="${activo ? 'activo' : ''}">${ic}<span>${txt}</span>${burbuja}</a>`;
  }).join('');
  document.getElementById('barra-usuario').innerHTML = `
    <span class="nombre-usuario"><span class="rol">${h(NOMBRE_ROL[S.usuario.rol])}</span>${h(S.usuario.nombre)}</span>
    <button type="button" id="salir" title="Cerrar sesión">${I.salir(18)}</button>`;
  document.getElementById('salir').onclick = async () => {
    if (!confirm('¿Cerrar sesión?')) return;
    await api('/api/logout', { method: 'POST' }).catch(() => {});
    S.usuario = null;
    location.hash = '#/';
    render();
  };
  document.title = (esAuditor() && pend ? `(${pend}) ` : '') + 'Ingresos y EPP · Celltrex';
}

async function actualizarResumen() {
  if (!S.usuario) return;
  try {
    S.resumen = await api('/api/resumen');
    pintarBarra();
  } catch { /* sin red: se reintenta en el próximo ciclo */ }
}
setInterval(() => { if (esAuditor() && document.visibilityState === 'visible') actualizarResumen(); }, 30000);

async function render() {
  S.timers.forEach(clearInterval);
  S.timers = [];
  $app.onclick = $app.onsubmit = $app.onchange = $app.oninput = null;
  if (!S.config) S.config = await api('/api/config').catch(() => null);
  if (!S.config) {
    $app.innerHTML = '<div class="vacio" style="margin:2rem 1rem"><p><b>Sin conexión con el servidor.</b></p><button class="boton" onclick="render()">Reintentar</button></div>';
    return;
  }
  if (!S.usuario) {
    try { S.usuario = (await api('/api/yo')).usuario; } catch { /* sin sesión */ }
  }
  if (!S.usuario) return vistaLogin();
  const ruta = location.hash.slice(1) || '/';
  const m = ruta.match(/^\/ingreso\/(\d+)/);
  if (!m) detenerGeo();
  if (!S.resumen) await actualizarResumen();
  pintarBarra();
  window.scrollTo(0, 0);
  try {
    if (ruta === '/') return await (S.usuario.rol === 'cuadrilla' ? vistaInicioCuadrilla() : vistaBandeja());
    if (ruta === '/nuevo') return vistaNuevo();
    if (m) return await vistaIngreso(Number(m[1]));
    if (ruta.startsWith('/historial')) return await vistaHistorial();
    if (ruta.startsWith('/admin') && S.usuario.rol === 'admin') return await vistaAdmin(ruta.includes('sitios') ? 'sitios' : 'usuarios');
    location.hash = '#/';
  } catch (e) {
    $app.innerHTML = `<div class="vacio"><p><b>${h(e.message)}</b></p><button class="boton" onclick="render()">Reintentar</button></div>`;
  }
}
window.addEventListener('hashchange', render);
window.render = render;

// ─── Login ───────────────────────────────────────────────────────────────────
function vistaLogin() {
  document.getElementById('barra').hidden = true;
  document.body.classList.remove('con-menu');
  document.title = 'Ingresar · Ingresos y EPP · Celltrex';
  $app.className = '';
  $app.innerHTML = `
  <div class="login">
    <div class="login-caja">
      <img class="login-logo" src="/img/celltrex-blanco.png" alt="Celltrex">
      <h2 class="login-titulo">Control de Ingresos <b>y EPP</b></h2>
      <p class="lema">Ingreso a sitio · Elementos de protección personal<br>Trabajo en altura</p>
      <form class="tarjeta" id="form-login" autocomplete="on">
        <h1>Ingresar</h1>
        <div class="campo"><label for="usuario">Usuario</label>
          <input type="text" id="usuario" name="usuario" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required></div>
        <div class="campo"><label for="pass">Contraseña</label>
          <input type="password" id="pass" name="pass" autocomplete="current-password" required></div>
        <div class="error-form" id="error-login"></div>
        <button class="boton primario ancho grande" type="submit">Ingresar</button>
      </form>
      <div class="login-cliente"><span>Servicio para</span><img src="/img/claro.png" alt="Claro" width="34" height="34"><b>Claro</b></div>
    </div>
  </div>`;
  const form = document.getElementById('form-login');
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const btn = form.querySelector('button');
    btn.disabled = true;
    document.getElementById('error-login').textContent = '';
    try {
      const r = await api('/api/login', { method: 'POST', json: { usuario: form.usuario.value, pass: form.pass.value } });
      S.usuario = r.usuario;
      S.resumen = null;
      $app.className = 'contenido';
      location.hash = '#/';
      render();
    } catch (e) {
      document.getElementById('error-login').textContent = e.message;
      btn.disabled = false;
    }
  };
}

// ─── Listas ──────────────────────────────────────────────────────────────────
function itemIngreso(i, opciones = {}) {
  const alertas = [];
  if (i.lejos_del_sitio) alertas.push(`<span class="marca-alerta">A ${fmt.distancia(i.distancia_sitio_m)} del sitio</span>`);
  const cuando = opciones.espera && i.enviado_en ? `Esperando ${fmt.hace(i.enviado_en).replace('hace ', '')}` : fmt.fechaHora(i.enviado_en || i.creado_en);
  return `<a class="item ${h(i.estado)}" href="#/ingreso/${i.id}">
    <div class="sitio">${h(i.codigo_sitio)} ${i.sitio_nombre ? `<small>· ${h(i.sitio_nombre)}</small>` : ''}</div>
    <div>${chip(i.estado)}</div>
    <div class="meta">
      <span>${h(i.empresa || i.creado_por_empresa || '—')}</span>
      ${S.usuario.rol !== 'cuadrilla' ? `<span>${h(i.creado_por_nombre)}</span>` : ''}
      <span>${h(cuando)}</span>
      <span>${i.cant_fotos} fotos · ${i.integrantes.length} pers.</span>
      ${alertas.join('')}
    </div>
  </a>`;
}
const listaHtml = (items, vacio, opciones) => (items.length ? `<div class="lista">${items.map((i) => itemIngreso(i, opciones)).join('')}</div>` : `<div class="vacio">${vacio}</div>`);

async function vistaInicioCuadrilla(refresco = false) {
  if (!refresco) cargando();
  const { ingresos } = await api('/api/ingresos?limite=30');
  const activos = ingresos.filter((i) => i.estado === 'aprobado');
  const pendientes = ingresos.filter((i) => i.estado === 'pendiente');
  const rechazados = ingresos.filter((i) => i.estado === 'rechazado');
  $app.innerHTML = `
    <div class="angosto">
      <div class="encabezado"><div><p>${h(S.usuario.empresa || '')}</p></div></div>
      ${activos.map((i) => `<a class="alerta verde" href="#/ingreso/${i.id}" style="text-decoration:none">${I.check(22)}<div><b>Obra autorizada en ${h(i.codigo_sitio)}</b><br>Al terminar y estar todos en tierra, tocá acá para finalizar.</div></a>`).join('')}
      ${pendientes.map((i) => `<a class="alerta ambar" href="#/ingreso/${i.id}" style="text-decoration:none">${I.escudo(22)}<div><b>${h(i.codigo_sitio)}: esperando a Higiene y Seguridad</b><br>No suban a la torre hasta que esté aprobado.</div></a>`).join('')}
      ${rechazados.map((i) => `<a class="alerta rojo" href="#/ingreso/${i.id}" style="text-decoration:none">${I.x(22)}<div><b>${h(i.codigo_sitio)}: rechazado</b><br>${h(i.observacion || '')} — tocá para corregir.</div></a>`).join('')}
      <a class="cta-nuevo" href="#/nuevo"><span class="circulo">${I.mas(28)}</span><div><b>Nuevo ingreso a sitio</b><span>Registrá la llegada, la ubicación y las fotos de EPP</span></div></a>
      <h2>Mis últimos ingresos</h2>
      ${listaHtml(ingresos, 'Todavía no registraste ingresos.')}
    </div>`;
  if (pendientes.length && !refresco) cada(15000, () => { if (document.visibilityState === 'visible' && (location.hash.slice(1) || '/') === '/') vistaInicioCuadrilla(true).catch(() => {}); });
}

async function vistaBandeja(refresco = false) {
  if (!refresco) cargando();
  const [pend, enObra, resumen] = await Promise.all([
    api('/api/ingresos?estado=pendiente&limite=200'),
    api('/api/ingresos?estado=aprobado&limite=200'),
    api('/api/resumen'),
  ]);
  S.resumen = resumen;
  pintarBarra();
  const pe = resumen.por_estado;
  const hoy = resumen.auditados_hoy;
  $app.innerHTML = `
    <div class="encabezado"><div><h1>Control de ingresos y EPP</h1><p>Ingresos a sitio para auditar. Se actualiza sola cada 20 segundos.</p></div></div>
    <div class="indicadores">
      <a class="indicador pendiente" href="#/historial?estado=pendiente"><b>${pe.pendiente}</b><span>Esperando auditoría</span></a>
      <a class="indicador aprobado" href="#/historial?estado=aprobado"><b>${pe.aprobado}</b><span>En obra ahora</span></a>
      <a class="indicador rechazado" href="#/historial?estado=rechazado"><b>${hoy.rechazado || 0}</b><span>Rechazados hoy</span></a>
      <a class="indicador finalizado" href="#/historial?estado=finalizado"><b>${(hoy.aprobado || 0) + (hoy.finalizado || 0)}</b><span>Aprobados hoy</span></a>
    </div>
    <div class="grilla-2" style="align-items:start">
      <section><h2>Pendientes (${pend.ingresos.length})</h2>${listaHtml(pend.ingresos, 'No hay ingresos esperando auditoría.', { espera: true })}</section>
      <section><h2>En obra ahora (${enObra.ingresos.length})</h2>${listaHtml(enObra.ingresos, 'No hay cuadrillas trabajando en este momento.')}</section>
    </div>`;
  if (!refresco) cada(20000, () => { if (document.visibilityState === 'visible' && (location.hash.slice(1) || '/') === '/') vistaBandeja(true).catch(() => {}); });
}

async function vistaHistorial() {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  $app.innerHTML = `
    <div class="encabezado"><div><h1>Registro de ingresos</h1><p>Todos los ingresos a sitio registrados${S.usuario.rol === 'cuadrilla' ? ' por vos' : ''}.</p></div></div>
    <form class="filtros" id="filtros">
      <input class="buscar" type="search" name="q" placeholder="Buscar sitio, empresa, tarea…" value="${h(params.get('q') || '')}">
      <select name="estado"><option value="">Todos los estados</option>${Object.entries(NOMBRE_ESTADO).map(([k, v]) => `<option value="${k}" ${params.get('estado') === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <input type="date" name="desde" value="${h(params.get('desde') || '')}" aria-label="Desde">
      <input type="date" name="hasta" value="${h(params.get('hasta') || '')}" aria-label="Hasta">
    </form>
    <div id="resultados"><div class="cargando"><div class="girador"></div></div></div>`;
  const form = document.getElementById('filtros');
  const buscar = async () => {
    const p = new URLSearchParams();
    for (const [k, v] of new FormData(form)) if (v) p.set(k, v);
    history.replaceState(null, '', `#/historial${p.toString() ? '?' + p : ''}`);
    p.set('limite', '300');
    try {
      const { ingresos } = await api(`/api/ingresos?${p}`);
      document.getElementById('resultados').innerHTML = `<p class="chico">${ingresos.length} resultado${ingresos.length === 1 ? '' : 's'}</p>${listaHtml(ingresos, 'No hay ingresos con esos filtros.')}`;
    } catch (e) {
      document.getElementById('resultados').innerHTML = `<div class="vacio">${h(e.message)}</div>`;
    }
  };
  form.onsubmit = (e) => e.preventDefault();
  form.oninput = debounce(buscar, 350);
  form.onchange = buscar;
  await buscar();
}

// ─── Nuevo ingreso / edición de datos ────────────────────────────────────────
function htmlIntegrante(x = {}) {
  return `<div class="integrante-fila">
    <input type="text" name="nombre" placeholder="Nombre y apellido" value="${h(x.nombre || '')}" autocomplete="off">
    <input type="tel" name="dni" placeholder="DNI" inputmode="numeric" value="${h(x.dni || '')}" autocomplete="off">
    <label class="sube"><input type="checkbox" name="sube" ${x.sube ? 'checked' : ''}> Sube</label>
    <button type="button" class="quitar" data-accion="quitar-integrante" title="Quitar">×</button>
  </div>`;
}
function htmlFormDatos(ing = {}) {
  const integrantes = ing.integrantes?.length ? ing.integrantes : [{ sube: true }, {}];
  return `
    <div class="campo"><label for="codigo_sitio">Código del sitio</label>
      <input class="codigo-input" type="text" id="codigo_sitio" name="codigo_sitio" required placeholder="Ej: COR-0001" value="${h(ing.codigo_sitio || '')}" autocomplete="off" autocapitalize="characters">
      <div id="info-sitio" class="chico" style="margin-top:.3rem"></div></div>
    <div class="grilla-2">
      <div class="campo"><label for="empresa">Empresa contratista</label>
        <input type="text" id="empresa" name="empresa" value="${h(ing.empresa ?? S.usuario.empresa ?? '')}"></div>
      <div class="campo"><label for="tarea">Tarea a realizar</label>
        <input type="text" id="tarea" name="tarea" list="tareas" value="${h(ing.tarea || '')}" placeholder="Ej: Instalación de antenas">
        <datalist id="tareas"><option>Instalación de antenas</option><option>Mantenimiento preventivo</option><option>Mantenimiento correctivo</option><option>Relevamiento / inspección</option><option>Desmontaje de equipos</option><option>Cambio de radioenlace</option></datalist></div>
    </div>
    <div class="campo"><label>Integrantes de la cuadrilla</label>
      <p class="chico" style="margin-top:0">Marcá "Sube" en quienes trabajan en altura.</p>
      <div id="integrantes">${integrantes.map(htmlIntegrante).join('')}</div>
      <button type="button" class="boton chico linea" data-accion="agregar-integrante">${I.mas(16)} Agregar integrante</button></div>`;
}
function leerFormDatos(form) {
  const integrantes = [...form.querySelectorAll('.integrante-fila')].map((f) => ({
    nombre: f.querySelector('[name=nombre]').value.trim(),
    dni: f.querySelector('[name=dni]').value.trim(),
    sube: f.querySelector('[name=sube]').checked,
  })).filter((x) => x.nombre);
  return { codigo_sitio: form.codigo_sitio.value.trim(), empresa: form.empresa.value.trim(), tarea: form.tarea.value.trim(), integrantes };
}
function conectarFormDatos(form) {
  const info = form.querySelector('#info-sitio');
  const buscarSitio = debounce(async () => {
    const cod = form.codigo_sitio.value.trim();
    if (cod.length < 3) { info.textContent = ''; return; }
    try {
      const { sitio } = await api(`/api/sitios/${encodeURIComponent(cod)}`);
      const p = S.geo.pos;
      const d = p && sitio.lat != null ? distancia(p.lat, p.lng, sitio.lat, sitio.lng) : null;
      info.innerHTML = `✔ <b>${h(sitio.nombre || sitio.codigo)}</b>${sitio.direccion ? ' · ' + h(sitio.direccion) : ''}${sitio.altura_m ? ` · torre ${sitio.altura_m} m` : ''}${d != null ? ` · <b style="color:${d > S.config.lejos_sitio_m ? 'var(--rojo)' : 'var(--verde)'}">estás a ${fmt.distancia(d)}</b>` : ''}`;
    } catch {
      info.textContent = 'Sitio no registrado en el sistema (se puede continuar igual).';
    }
  }, 400);
  form.codigo_sitio.addEventListener('input', buscarSitio);
  if (form.codigo_sitio.value) buscarSitio();
  form.addEventListener('click', (ev) => {
    const a = ev.target.closest('[data-accion]')?.dataset.accion;
    if (a === 'agregar-integrante') form.querySelector('#integrantes').insertAdjacentHTML('beforeend', htmlIntegrante());
    if (a === 'quitar-integrante') ev.target.closest('.integrante-fila').remove();
  });
}
function distancia(lat1, lng1, lat2, lng2) {
  const rad = (x) => (x * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return Math.round(2 * 6371000 * Math.asin(Math.sqrt(a)));
}

function vistaNuevo() {
  if (S.usuario.rol === 'auditor') { location.hash = '#/'; return; }
  $app.innerHTML = `
    <div class="angosto">
      <a class="volver" href="#/">${I.atras(18)} Volver</a>
      <div class="encabezado"><div><h1>Nuevo ingreso a sitio</h1><p>Paso 1 de 2 · Datos y ubicación. Después vas a subir las fotos de EPP y seguridad.</p></div></div>
      <form class="tarjeta" id="form-nuevo" novalidate>
        <div id="bloque-gps">${htmlUbicacion()}</div>
        ${htmlFormDatos()}
        <div class="error-form" id="error-nuevo"></div>
        <button class="boton primario ancho grande" type="submit">Continuar a las fotos ${I.camara(22)}</button>
      </form>
    </div>`;
  const form = document.getElementById('form-nuevo');
  conectarFormDatos(form);
  iniciarGeo(() => { const b = document.getElementById('bloque-gps'); if (b) b.innerHTML = htmlUbicacion(); });
  form.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-accion=reintentar-gps]')) { detenerGeo(); S.geo.error = null; iniciarGeo(S.geo.alCambiar); document.getElementById('bloque-gps').innerHTML = htmlUbicacion(); }
  });
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const datos = leerFormDatos(form);
    const err = document.getElementById('error-nuevo');
    if (!datos.codigo_sitio) { err.textContent = 'Ingresá el código del sitio.'; form.codigo_sitio.focus(); return; }
    if (!datos.integrantes.length) { err.textContent = 'Cargá al menos un integrante de la cuadrilla.'; return; }
    if (!S.geo.pos && !confirm('Todavía no hay ubicación GPS. Vas a poder cargarla en el paso siguiente, pero es obligatoria para enviar. ¿Continuar?')) return;
    const p = S.geo.pos;
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const r = await api('/api/ingresos', { method: 'POST', json: { ...datos, ...(p ? { lat: p.lat, lng: p.lng, precision_m: p.precision } : {}) } });
      location.hash = `#/ingreso/${r.ingreso.id}`;
    } catch (e) {
      err.textContent = e.message;
      btn.disabled = false;
    }
  };
}

// ─── Detalle de ingreso ──────────────────────────────────────────────────────
async function vistaIngreso(id, { silencioso = false } = {}) {
  S.timers.forEach(clearInterval);
  S.timers = [];
  if (!silencioso) cargando();
  const d = await api(`/api/ingresos/${id}`);
  if (S.detalle?.ingreso.id !== id) S.subidas = [];
  S.detalle = d;
  if (d.puede_editar) return vistaIngresoEditable();
  detenerGeo();
  return vistaIngresoLectura();
}

function faltantesLocales() {
  const { ingreso: ing, fotos } = S.detalle;
  const f = [];
  if (!ing.tarea) f.push('Tarea a realizar');
  if (!ing.integrantes.length) f.push('Al menos un integrante');
  if (ing.lat == null) f.push('Ubicación GPS');
  const cats = new Set(fotos.map((x) => x.categoria));
  for (const c of S.config.categorias) if (c.obligatoria && !cats.has(c.id)) f.push(`Foto: ${c.titulo}`);
  const sinMarcar = S.config.declaraciones.filter((x) => !ing.declaraciones[x.id]).length;
  if (sinMarcar) f.push(`${sinMarcar} declaración${sinMarcar > 1 ? 'es' : ''} sin confirmar`);
  return f;
}

function htmlCategoria(c, n) {
  const { fotos } = S.detalle;
  const propias = fotos.filter((f) => f.categoria === c.id);
  const subiendo = S.subidas.filter((s) => s.categoria === c.id);
  const completa = propias.length > 0;
  return `<div class="categoria ${completa ? 'completa' : ''}" id="cat-${c.id}">
    <div class="cab"><span class="num">${completa ? I.check(16) : n}</span>
      <div><div class="tit">${h(c.titulo)}${c.obligatoria ? '' : '<span class="opcional">Opcional</span>'}</div><p class="ayuda">${h(c.ayuda)}</p></div></div>
    ${propias.length || subiendo.length ? `<div class="fotos">
      ${propias.map((f) => `<div class="miniatura"><img src="${f.url}" alt="" loading="lazy" data-ver="${f.id}"><button type="button" class="borrar" data-borrar="${f.id}" title="Borrar">×</button></div>`).join('')}
      ${subiendo.map((s) => `<div class="miniatura ${s.estado === 'error' ? 'error' : 'subiendo'}"><img src="${s.url}" alt="">${s.estado === 'error' ? `<button type="button" class="reintentar" data-reintentar="${s.tmp}">Reintentar</button>` : ''}</div>`).join('')}
    </div>` : ''}
    <div class="acciones-foto">
      <label class="boton oscuro">${I.camara(20)} Sacar foto<input type="file" accept="image/*" capture="environment" hidden data-cat="${c.id}" data-origen="camara"></label>
      <label class="boton linea" title="Elegir de la galería">${I.imagen(20)}<input type="file" accept="image/*" multiple hidden data-cat="${c.id}" data-origen="galeria"></label>
    </div>
  </div>`;
}
function pintarCategoria(catId) {
  const el = document.getElementById(`cat-${catId}`);
  if (!el) return;
  const idx = S.config.categorias.findIndex((c) => c.id === catId);
  el.outerHTML = htmlCategoria(S.config.categorias[idx], idx + 1);
  pintarEnvio();
}
function pintarEnvio() {
  const el = document.getElementById('barra-envio');
  if (!el) return;
  const obligatorias = S.config.categorias.filter((c) => c.obligatoria);
  const hechas = obligatorias.filter((c) => S.detalle.fotos.some((f) => f.categoria === c.id)).length;
  const falt = faltantesLocales();
  const subiendo = S.subidas.some((s) => s.estado === 'subiendo');
  const errores = S.subidas.some((s) => s.estado === 'error');
  el.innerHTML = `
    <div class="fila" style="justify-content:space-between"><b>Fotos obligatorias: ${hechas} de ${obligatorias.length}</b><span class="chico">${S.detalle.fotos.length} fotos subidas</span></div>
    <div class="progreso"><div style="width:${Math.round((hechas / obligatorias.length) * 100)}%"></div></div>
    ${subiendo ? '<p class="chico">Subiendo fotos…</p>' : errores ? '<p class="chico" style="color:var(--rojo)">Hay fotos que no se subieron: tocá "Reintentar".</p>' : ''}
    <button type="button" class="boton ${falt.length ? '' : 'verde'} ancho grande" data-accion="enviar" ${subiendo ? 'disabled' : ''}>${I.enviar(20)} ${S.detalle.ingreso.estado === 'rechazado' ? 'Reenviar' : 'Enviar'} a Higiene y Seguridad</button>
    ${falt.length ? `<p class="chico" style="text-align:center;margin:.4rem 0 0">Falta: ${h(falt.slice(0, 3).join(' · '))}${falt.length > 3 ? ` y ${falt.length - 3} más` : ''}</p>` : ''}`;
}

function vistaIngresoEditable() {
  const { ingreso: ing } = S.detalle;
  const decl = S.config.declaraciones;
  $app.innerHTML = `
    <div class="angosto">
      <a class="volver" href="#/">${I.atras(18)} Volver</a>
      <div class="encabezado"><div><h1>${h(ing.codigo_sitio)} ${chip(ing.estado)}</h1><p>Paso 2 de 2 · Fotos de EPP y declaración</p></div></div>
      ${ing.estado === 'rechazado' ? `<div class="alerta rojo">${I.x(22)}<div><b>Rechazado por ${h(ing.auditado_por_nombre || 'Higiene y Seguridad')}</b> (${fmt.hora(ing.auditado_en)})<br>${h(ing.observacion || '')}<br><span class="chico">Corregí lo indicado y volvé a enviar.</span></div></div>` : ''}
      <div class="alerta ambar">${I.escudo(22)}<div><b>No suban a la torre</b> hasta que Higiene y Seguridad apruebe el inicio de obra.</div></div>

      <section class="tarjeta" id="tarjeta-datos">
        <div class="fila" style="justify-content:space-between"><h2 style="margin:0">Datos del ingreso</h2><button type="button" class="boton chico linea" data-accion="editar-datos">Editar</button></div>
        <div id="resumen-datos">${htmlResumenDatos(ing)}</div>
        <form id="form-datos" hidden novalidate style="margin-top:1rem">${htmlFormDatos(ing)}
          <div class="fila"><button class="boton primario" type="submit">Guardar cambios</button><button type="button" class="boton linea" data-accion="cancelar-datos">Cancelar</button></div></form>
        <div id="bloque-gps" style="margin-top:1rem">${htmlUbicacionEditable(ing)}</div>
      </section>

      <section class="tarjeta">
        <h2>Fotos de EPP y seguridad</h2>
        <p class="chico">Sacá las fotos en el momento, en el sitio. Cada foto queda sellada con fecha, hora y ubicación.</p>
        <div id="categorias">${S.config.categorias.map((c, i) => htmlCategoria(c, i + 1)).join('')}</div>
      </section>

      <section class="tarjeta">
        <h2>Declaración del jefe de cuadrilla</h2>
        <form id="form-decl">${decl.map((x) => `<label class="check ${ing.declaraciones[x.id] ? 'marcado' : ''}"><input type="checkbox" name="${x.id}" ${ing.declaraciones[x.id] ? 'checked' : ''}><span>${h(x.texto)}</span></label>`).join('')}</form>
      </section>

      <div class="barra-envio" id="barra-envio"></div>
      ${ing.estado === 'borrador' ? `<p style="text-align:center"><button type="button" class="boton chico linea" data-accion="borrar-ingreso" style="color:var(--rojo)">Descartar este borrador</button></p>` : ''}
    </div>`;
  pintarEnvio();
  const formDatos = document.getElementById('form-datos');
  conectarFormDatos(formDatos);
  iniciarGeo(() => { const b = document.getElementById('bloque-gps'); if (b) b.innerHTML = htmlUbicacionEditable(S.detalle.ingreso); });

  formDatos.onsubmit = async (ev) => {
    ev.preventDefault();
    const datos = leerFormDatos(formDatos);
    if (!datos.codigo_sitio) return toast('Falta el código del sitio', 'error');
    try {
      const r = await api(`/api/ingresos/${ing.id}`, { method: 'PATCH', json: datos });
      S.detalle.ingreso = r.ingreso;
      document.getElementById('resumen-datos').innerHTML = htmlResumenDatos(r.ingreso);
      document.querySelector('.encabezado h1').innerHTML = `${h(r.ingreso.codigo_sitio)} ${chip(r.ingreso.estado)}`;
      formDatos.hidden = true;
      document.getElementById('resumen-datos').hidden = false;
      pintarEnvio();
      toast('Datos guardados', 'ok');
    } catch (e) { toast(e.message, 'error'); }
  };

  document.getElementById('form-decl').onchange = async (ev) => {
    const form = ev.currentTarget;
    ev.target.closest('.check')?.classList.toggle('marcado', ev.target.checked);
    const declaraciones = Object.fromEntries(S.config.declaraciones.map((x) => [x.id, form[x.id].checked]));
    S.detalle.ingreso.declaraciones = declaraciones;
    pintarEnvio();
    try { await api(`/api/ingresos/${ing.id}`, { method: 'PATCH', json: { declaraciones } }); } catch (e) { toast(e.message, 'error'); }
  };

  $app.onchange = (ev) => {
    const input = ev.target;
    if (input.type === 'file' && input.files?.length) {
      agregarFotos([...input.files], input.dataset.cat, input.dataset.origen);
      input.value = '';
    }
  };
  $app.onclick = async (ev) => {
    const t = ev.target;
    const ver = t.closest('[data-ver]');
    if (ver) return abrirVisor(S.detalle.fotos, S.detalle.fotos.findIndex((f) => String(f.id) === ver.dataset.ver));
    const borrar = t.closest('[data-borrar]');
    if (borrar) {
      if (!confirm('¿Borrar esta foto?')) return;
      try {
        await api(`/api/fotos/${borrar.dataset.borrar}`, { method: 'DELETE' });
        const f = S.detalle.fotos.find((x) => String(x.id) === borrar.dataset.borrar);
        S.detalle.fotos = S.detalle.fotos.filter((x) => x !== f);
        pintarCategoria(f.categoria);
      } catch (e) { toast(e.message, 'error'); }
      return;
    }
    const re = t.closest('[data-reintentar]');
    if (re) { const s = S.subidas.find((x) => String(x.tmp) === re.dataset.reintentar); if (s) subir(s); return; }
    const accion = t.closest('[data-accion]')?.dataset.accion;
    if (accion === 'editar-datos') { formDatos.hidden = false; document.getElementById('resumen-datos').hidden = true; }
    if (accion === 'cancelar-datos') { formDatos.hidden = true; document.getElementById('resumen-datos').hidden = false; }
    if (accion === 'reintentar-gps') { detenerGeo(); S.geo.error = null; iniciarGeo(() => { const b = document.getElementById('bloque-gps'); if (b) b.innerHTML = htmlUbicacionEditable(S.detalle.ingreso); }); }
    if (accion === 'actualizar-ubicacion' || accion === 'guardar-ubicacion') {
      const p = S.geo.pos;
      if (!p) return toast('Todavía no hay señal GPS', 'error');
      try {
        const r = await api(`/api/ingresos/${ing.id}`, { method: 'PATCH', json: { lat: p.lat, lng: p.lng, precision_m: p.precision } });
        S.detalle.ingreso = r.ingreso;
        document.getElementById('bloque-gps').innerHTML = htmlUbicacionEditable(r.ingreso);
        pintarEnvio();
        toast('Ubicación guardada', 'ok');
      } catch (e) { toast(e.message, 'error'); }
    }
    if (accion === 'enviar') enviarIngreso();
    if (accion === 'borrar-ingreso') {
      if (!confirm('¿Descartar este borrador y sus fotos?')) return;
      try { await api(`/api/ingresos/${ing.id}`, { method: 'DELETE' }); location.hash = '#/'; } catch (e) { toast(e.message, 'error'); }
    }
  };
}
function htmlResumenDatos(ing) {
  return `<dl class="datos">
    <div><dt>Sitio</dt><dd>${h(ing.codigo_sitio)}${ing.sitio_nombre ? ` · ${h(ing.sitio_nombre)}` : ''}</dd></div>
    <div><dt>Empresa</dt><dd>${h(ing.empresa || '—')}</dd></div>
    <div><dt>Tarea</dt><dd>${h(ing.tarea || '—')}</dd></div>
    <div><dt>Integrantes</dt><dd>${ing.integrantes.length ? ing.integrantes.map((x) => h(x.nombre) + (x.sube ? ' ▲' : '')).join(', ') : '—'}</dd></div>
  </dl>`;
}
function htmlUbicacionEditable(ing) {
  if (ing.lat != null) {
    const lejos = ing.lejos_del_sitio ? `<div class="alerta rojo" style="margin-top:.5rem">La ubicación está a ${fmt.distancia(ing.distancia_sitio_m)} del sitio registrado. Si ya estás en el sitio, tocá "Actualizar".</div>` : '';
    return htmlUbicacion(ing) + lejos;
  }
  const p = S.geo.pos;
  return htmlUbicacion() + (p ? `<button type="button" class="boton primario ancho" data-accion="guardar-ubicacion">${I.gps(20)} Guardar esta ubicación</button>` : '');
}

function lineasSello(catId) {
  const ing = S.detalle.ingreso;
  const p = S.geo.pos;
  const ahora = new Date().toLocaleString('es-AR', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return [
    `${ing.codigo_sitio} · ${categoria(catId).titulo}`,
    `${ahora} · ${ing.empresa || ''}`.trim(),
    p ? `GPS ${p.lat.toFixed(5)}, ${p.lng.toFixed(5)} ±${p.precision} m` : 'GPS: sin señal',
  ];
}
function agregarFotos(files, catId, origen) {
  for (const file of files) {
    const s = { tmp: ++secuencia, categoria: catId, origen, file, url: URL.createObjectURL(file), estado: 'subiendo', ingresoId: S.detalle.ingreso.id };
    S.subidas.push(s);
    subir(s);
  }
  pintarCategoria(catId);
}
async function subir(s) {
  s.estado = 'subiendo';
  pintarCategoria(s.categoria);
  try {
    if (!s.blob) {
      s.pos = S.geo.pos;
      s.blob = await procesarFoto(s.file, lineasSello(s.categoria));
    }
    const p = new URLSearchParams({ categoria: s.categoria, origen: s.origen, tomada: String(s.file.lastModified || Date.now()) });
    if (s.pos) { p.set('lat', s.pos.lat); p.set('lng', s.pos.lng); p.set('precision', s.pos.precision); }
    const r = await api(`/api/ingresos/${s.ingresoId}/fotos?${p}`, { method: 'POST', body: s.blob, headers: { 'Content-Type': 'image/jpeg' } });
    S.subidas = S.subidas.filter((x) => x !== s);
    URL.revokeObjectURL(s.url);
    if (S.detalle?.ingreso.id === s.ingresoId) S.detalle.fotos.push(r.foto);
  } catch (e) {
    s.estado = 'error';
    toast(e.message, 'error');
  }
  if (S.detalle?.ingreso.id === s.ingresoId) pintarCategoria(s.categoria);
}
async function enviarIngreso() {
  const falt = faltantesLocales();
  if (falt.length) {
    toast(`Falta completar: ${falt[0]}${falt.length > 1 ? ` (y ${falt.length - 1} más)` : ''}`, 'error');
    const primera = S.config.categorias.find((c) => c.obligatoria && !S.detalle.fotos.some((f) => f.categoria === c.id));
    document.getElementById(primera ? `cat-${primera.id}` : 'form-decl')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  if (!confirm('¿Enviar a Higiene y Seguridad? Después no vas a poder modificarlo salvo que lo rechacen.')) return;
  try {
    await api(`/api/ingresos/${S.detalle.ingreso.id}/enviar`, { method: 'POST' });
    toast('Enviado. Esperá la aprobación antes de subir.', 'ok');
    vistaIngreso(S.detalle.ingreso.id);
  } catch (e) {
    toast(e.datos?.faltantes ? `Falta: ${e.datos.faltantes.join(' · ')}` : e.message, 'error');
  }
}

function vistaIngresoLectura() {
  const { ingreso: ing, fotos, eventos, historial_sitio: previos, puede_auditar: auditar } = S.detalle;
  const esDueno = ing.creado_por === S.usuario.id;
  const deGaleria = fotos.filter((f) => f.origen === 'galeria').length;
  const viejas = fotos.filter((f) => f.foto_vieja).length;
  const resultado = {
    pendiente: `<b>Esperando auditoría de Higiene y Seguridad</b><p>Enviado ${fmt.hace(ing.enviado_en)} (${fmt.hora(ing.enviado_en)}). ${esDueno ? 'No suban a la torre todavía.' : ''}</p>`,
    aprobado: `<b>${I.check(22)} INICIO DE OBRA AUTORIZADO</b><p>Por ${h(ing.auditado_por_nombre)} · ${fmt.fechaHora(ing.auditado_en)}${ing.observacion ? `<br>${h(ing.observacion)}` : ''}</p>`,
    rechazado: `<b>INICIO DE OBRA RECHAZADO</b><p>${h(ing.observacion || '')}<br>Por ${h(ing.auditado_por_nombre)} · ${fmt.fechaHora(ing.auditado_en)}</p>`,
    finalizado: `<b>Tareas finalizadas</b><p>${fmt.fechaHora(ing.finalizado_en)}${ing.nota_cierre ? ` · ${h(ing.nota_cierre)}` : ''}</p>`,
    borrador: '<b>Borrador</b><p>Todavía no fue enviado a auditoría.</p>',
  }[ing.estado];
  const porCat = S.config.categorias.map((c) => ({ c, fs: fotos.filter((f) => f.categoria === c.id) }));
  const mapa = ing.lat != null
    ? `<iframe class="mapa" loading="lazy" title="Mapa" src="https://www.openstreetmap.org/export/embed.html?bbox=${ing.lng - 0.004},${ing.lat - 0.0025},${ing.lng + 0.004},${ing.lat + 0.0025}&layer=mapnik&marker=${ing.lat},${ing.lng}"></iframe>
       <p class="chico" style="margin-top:.4rem"><a href="https://www.google.com/maps?q=${ing.lat},${ing.lng}" target="_blank" rel="noopener">Abrir en Google Maps</a></p>`
    : '<p class="chico">Sin ubicación registrada.</p>';

  $app.innerHTML = `
    <a class="volver" href="#/">${I.atras(18)} Volver</a>
    <div class="encabezado"><div><h1>${h(ing.codigo_sitio)}${ing.sitio_nombre ? ` · ${h(ing.sitio_nombre)}` : ''} ${chip(ing.estado)}</h1>
      <p>${h(ing.empresa || '')} · ${h(ing.creado_por_nombre)} · creado ${fmt.fechaHora(ing.creado_en)}</p></div></div>
    <div class="resultado ${h(ing.estado)}">${resultado}</div>
    <div class="columnas">
      <div>
        ${auditar && (ing.lejos_del_sitio || deGaleria || viejas) ? `<div class="alerta rojo"><div><b>Revisar con atención:</b><ul style="margin:.3rem 0 0;padding-left:1.1rem">
          ${ing.lejos_del_sitio ? `<li>La ubicación está a <b>${fmt.distancia(ing.distancia_sitio_m)}</b> del sitio registrado.</li>` : ''}
          ${deGaleria ? `<li>${deGaleria} foto(s) cargadas desde la galería, no sacadas en el momento.</li>` : ''}
          ${viejas ? `<li>${viejas} foto(s) tomadas más de ${S.config.foto_vieja_min} min antes de crear el ingreso.</li>` : ''}</ul></div></div>` : ''}
        <section class="tarjeta">
          <h2>Datos</h2>
          <dl class="datos">
            <div><dt>Tarea</dt><dd>${h(ing.tarea || '—')}</dd></div>
            <div><dt>Empresa</dt><dd>${h(ing.empresa || '—')}</dd></div>
            <div><dt>Ubicación</dt><dd class="mono">${fmt.coords(ing.lat, ing.lng)}${ing.precision_m ? ` · ±${Math.round(ing.precision_m)} m` : ''}</dd></div>
            <div><dt>Distancia al sitio registrado</dt><dd>${ing.distancia_sitio_m == null ? 'Sitio sin coordenadas cargadas' : `<span style="color:${ing.lejos_del_sitio ? 'var(--rojo)' : 'var(--verde)'}">${fmt.distancia(ing.distancia_sitio_m)}</span>`}</dd></div>
            ${ing.sitio?.altura_m ? `<div><dt>Altura de torre</dt><dd>${ing.sitio.altura_m} m</dd></div>` : ''}
            <div><dt>Enviado</dt><dd>${fmt.fechaHora(ing.enviado_en)}</dd></div>
          </dl>
          <h3 style="margin-top:1rem">Integrantes (${ing.integrantes.length})</h3>
          <ul class="integrantes">${ing.integrantes.map((x) => `<li><span>${h(x.nombre)}${x.dni ? ` <span class="chico">DNI ${h(x.dni)}</span>` : ''}</span>${x.sube ? '<span class="etiqueta-sube">SUBE</span>' : '<span class="chico">en tierra</span>'}</li>`).join('')}</ul>
          <h3 style="margin-top:1rem">Declaraciones</h3>
          ${S.config.declaraciones.map((x) => `<div class="chico" style="color:var(--tinta);padding:.2rem 0">${ing.declaraciones[x.id] ? '✅' : '❌'} ${h(x.texto)}</div>`).join('')}
        </section>
        <section class="tarjeta">
          <h2>Fotos de EPP (${fotos.length})</h2>
          <div class="cats-lectura">${porCat.map(({ c, fs }) => (fs.length || c.obligatoria) ? `<div class="cat-lectura${fs.length > 1 ? ' doble' : ''}"><h3>${h(c.titulo)} ${fs.length ? `<span class="chico">(${fs.length})</span>` : '<span class="marca-alerta">SIN FOTO</span>'}</h3>
            ${fs.length ? `<div class="fotos grandes">${fs.map((f) => `<button type="button" class="miniatura" data-ver="${f.id}"><img src="${f.url}" alt="${h(c.titulo)}" loading="lazy">${f.origen === 'galeria' || f.foto_vieja ? `<span class="marca-alerta">${f.foto_vieja ? 'ANTIGUA' : 'GALERÍA'}</span>` : ''}</button>`).join('')}</div>` : ''}</div>` : '').join('')}</div>
        </section>
      </div>
      <aside class="lateral">
        ${auditar ? `<section class="tarjeta panel-auditoria">
          <h2>${I.escudo(20)} Auditoría</h2>
          <p class="chico">Revisá las fotos y decidí si la cuadrilla puede iniciar la obra.</p>
          <label for="obs">Observaciones ${'<span class="chico">(obligatorio si rechazás)</span>'}</label>
          <textarea id="obs" placeholder="Ej: falta foto del barbijo abrochado del segundo operario"></textarea>
          <div class="decision">
            <button type="button" class="boton rojo grande" data-accion="rechazar">${I.x(20)} Rechazar</button>
            <button type="button" class="boton verde grande" data-accion="aprobar">${I.check(20)} Aprobar</button>
          </div>
        </section>` : ''}
        ${esDueno && ing.estado === 'aprobado' ? `<section class="tarjeta"><h2>Fin de tareas</h2><p class="chico">Cuando todos estén en tierra y el sitio quede ordenado:</p>
          <textarea id="nota" placeholder="Nota de cierre (opcional)"></textarea>
          <button type="button" class="boton oscuro ancho" style="margin-top:.6rem" data-accion="finalizar">Finalizar tareas · cuadrilla en tierra</button></section>` : ''}
        <section class="tarjeta"><h2>Ubicación</h2>${mapa}</section>
        <section class="tarjeta"><h2>Historial del ingreso</h2>
          <ul class="linea-tiempo">${eventos.map((e) => `<li class="${h(e.tipo)}"><b>${h(NOMBRE_EVENTO[e.tipo] || e.tipo)}</b><span class="chico">${fmt.fechaHora(e.fecha)} · ${h(e.usuario_nombre || '')}</span>${e.detalle ? `<span class="chico">${h(e.detalle)}</span>` : ''}</li>`).join('')}</ul>
        </section>
        ${previos.length ? `<section class="tarjeta"><h2>Ingresos anteriores en ${h(ing.codigo_sitio)}</h2>
          <div class="lista">${previos.map((p) => `<a class="item ${h(p.estado)}" href="#/ingreso/${p.id}" style="box-shadow:none;border:1px solid var(--linea)"><div>${fmt.fechaHora(p.creado_en)}<div class="chico">${h(p.empresa || '')} · ${h(p.creado_por_nombre)}</div></div><div>${chip(p.estado)}</div></a>`).join('')}</div></section>` : ''}
      </aside>
    </div>`;

  $app.onclick = async (ev) => {
    const ver = ev.target.closest('[data-ver]');
    if (ver) return abrirVisor(fotos, fotos.findIndex((f) => String(f.id) === ver.dataset.ver));
    const accion = ev.target.closest('[data-accion]')?.dataset.accion;
    if (accion === 'aprobar' || accion === 'rechazar') {
      const observacion = document.getElementById('obs').value.trim();
      if (accion === 'rechazar' && !observacion) { toast('Escribí el motivo del rechazo para que la cuadrilla lo corrija', 'error'); document.getElementById('obs').focus(); return; }
      if (!confirm(accion === 'aprobar' ? `¿Aprobar el inicio de obra en ${ing.codigo_sitio}?` : `¿Rechazar el inicio de obra en ${ing.codigo_sitio}?`)) return;
      try {
        await api(`/api/ingresos/${ing.id}/auditar`, { method: 'POST', json: { decision: accion === 'aprobar' ? 'aprobado' : 'rechazado', observacion } });
        toast(accion === 'aprobar' ? 'Inicio de obra aprobado' : 'Ingreso rechazado', 'ok');
        actualizarResumen();
        vistaIngreso(ing.id);
      } catch (e) { toast(e.message, 'error'); }
    }
    if (accion === 'finalizar') {
      if (!confirm('¿Confirmás que todos están en tierra y las tareas terminaron?')) return;
      try {
        await api(`/api/ingresos/${ing.id}/finalizar`, { method: 'POST', json: { nota: document.getElementById('nota').value } });
        toast('Tareas finalizadas', 'ok');
        vistaIngreso(ing.id);
      } catch (e) { toast(e.message, 'error'); }
    }
  };
  // La cuadrilla ve el resultado de la auditoría sin recargar
  if (ing.estado === 'pendiente') {
    cada(10000, async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const d = await api(`/api/ingresos/${ing.id}`);
        if (d.ingreso.estado !== 'pendiente') {
          if (esDueno && 'vibrate' in navigator) navigator.vibrate([200, 100, 200]);
          vistaIngreso(ing.id, { silencioso: true });
        }
      } catch { /* sin red */ }
    });
  }
}

// ─── Visor de fotos ──────────────────────────────────────────────────────────
function abrirVisor(lista, inicio) {
  if (!lista.length || inicio < 0) return;
  const v = document.getElementById('visor');
  let i = inicio;
  const pintar = () => {
    const f = lista[i];
    const alertas = [f.origen === 'galeria' ? 'Cargada desde galería' : 'Sacada con la cámara', f.foto_vieja ? '⚠ Tomada antes del ingreso' : '', f.distancia_ingreso_m > 300 ? `⚠ a ${fmt.distancia(f.distancia_ingreso_m)} del punto del ingreso` : ''].filter(Boolean);
    v.innerHTML = `
      <div class="arriba"><b>${h(categoria(f.categoria).titulo)} · ${i + 1}/${lista.length}</b><button type="button" class="cerrar" data-v="cerrar" aria-label="Cerrar">×</button></div>
      <div class="imagen"><img src="${f.url}" alt="">
        ${lista.length > 1 ? '<button type="button" class="nav ant" data-v="ant" aria-label="Anterior">‹</button><button type="button" class="nav sig" data-v="sig" aria-label="Siguiente">›</button>' : ''}</div>
      <div class="info"><span>Tomada: ${fmt.fechaHora(f.tomada_en)}</span><span>Subida: ${fmt.fechaHora(f.subida_en)}</span>
        <span class="mono">GPS: ${fmt.coords(f.lat, f.lng)}${f.precision_m ? ` ±${Math.round(f.precision_m)} m` : ''}</span>${alertas.map((a) => `<span>${h(a)}</span>`).join('')}</div>`;
  };
  const mover = (d) => { i = (i + d + lista.length) % lista.length; pintar(); };
  const cerrar = () => { v.hidden = true; v.innerHTML = ''; document.removeEventListener('keydown', teclas); document.body.style.overflow = ''; };
  const teclas = (e) => { if (e.key === 'Escape') cerrar(); if (e.key === 'ArrowLeft') mover(-1); if (e.key === 'ArrowRight') mover(1); };
  v.onclick = (e) => {
    const a = e.target.closest('[data-v]')?.dataset.v;
    if (a === 'cerrar') cerrar();
    else if (a === 'ant') mover(-1);
    else if (a === 'sig') mover(1);
    else if (e.target.classList.contains('imagen')) cerrar();
  };
  let x0 = null;
  v.ontouchstart = (e) => { x0 = e.touches[0].clientX; };
  v.ontouchend = (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) mover(dx < 0 ? 1 : -1); x0 = null; };
  document.addEventListener('keydown', teclas);
  document.body.style.overflow = 'hidden';
  v.hidden = false;
  pintar();
}

// ─── Administración ──────────────────────────────────────────────────────────
async function vistaAdmin(pestana) {
  cargando();
  const pest = `<div class="pestanas"><a href="#/admin" class="${pestana === 'usuarios' ? 'activo' : ''}">Usuarios</a><a href="#/admin/sitios" class="${pestana === 'sitios' ? 'activo' : ''}">Sitios</a></div>`;
  if (pestana === 'usuarios') {
    const { usuarios } = await api('/api/usuarios');
    $app.innerHTML = `
      <div class="encabezado"><div><h1>Administración</h1><p>Usuarios de cuadrillas, técnicos de Higiene y Seguridad y administradores.</p></div></div>${pest}
      <section class="tarjeta"><h2>Nuevo usuario</h2>
        <form id="form-usuario" class="grilla-2" autocomplete="off">
          <div class="campo"><label>Usuario</label><input type="text" name="usuario" required autocapitalize="none" placeholder="ej: jperez"></div>
          <div class="campo"><label>Nombre</label><input type="text" name="nombre" required placeholder="Juan Pérez"></div>
          <div class="campo"><label>Rol</label><select name="rol">${Object.entries(NOMBRE_ROL).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
          <div class="campo"><label>Empresa (cuadrillas)</label><input type="text" name="empresa" placeholder="Contratista SRL"></div>
          <div class="campo"><label>Teléfono</label><input type="tel" name="telefono"></div>
          <div class="campo"><label>Contraseña inicial</label><input type="text" name="pass" required minlength="6"></div>
          <div><button class="boton primario" type="submit">Crear usuario</button></div>
        </form></section>
      <section class="tarjeta"><h2>Usuarios (${usuarios.length})</h2><div class="tabla-scroll"><table class="tabla">
        <thead><tr><th>Usuario</th><th>Nombre</th><th>Rol</th><th>Empresa</th><th>Estado</th><th></th></tr></thead>
        <tbody>${usuarios.map((u) => `<tr style="${u.activo ? '' : 'opacity:.5'}"><td><b>${h(u.usuario)}</b></td><td>${h(u.nombre)}</td><td>${h(NOMBRE_ROL[u.rol])}</td><td>${h(u.empresa || '—')}</td>
          <td>${u.activo ? 'Activo' : 'Inactivo'}</td>
          <td style="white-space:nowrap"><button class="boton chico linea" data-clave="${u.id}">Cambiar clave</button>
          ${u.id !== S.usuario.id ? `<button class="boton chico linea" data-activo="${u.id}" data-valor="${u.activo ? 0 : 1}">${u.activo ? 'Desactivar' : 'Activar'}</button>` : ''}</td></tr>`).join('')}</tbody></table></div></section>`;
    document.getElementById('form-usuario').onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        await api('/api/usuarios', { method: 'POST', json: Object.fromEntries(new FormData(ev.target)) });
        toast('Usuario creado', 'ok');
        vistaAdmin('usuarios');
      } catch (e) { toast(e.message, 'error'); }
    };
    $app.onclick = async (ev) => {
      const c = ev.target.closest('[data-clave]');
      if (c) {
        const pass = prompt('Nueva contraseña (mínimo 6 caracteres):');
        if (!pass) return;
        try { await api(`/api/usuarios/${c.dataset.clave}`, { method: 'PATCH', json: { pass } }); toast('Contraseña cambiada', 'ok'); } catch (e) { toast(e.message, 'error'); }
      }
      const a = ev.target.closest('[data-activo]');
      if (a) {
        try { await api(`/api/usuarios/${a.dataset.activo}`, { method: 'PATCH', json: { activo: a.dataset.valor === '1' } }); vistaAdmin('usuarios'); } catch (e) { toast(e.message, 'error'); }
      }
    };
    return;
  }
  const { sitios } = await api('/api/sitios');
  $app.innerHTML = `
    <div class="encabezado"><div><h1>Administración</h1><p>Sitios registrados: con coordenadas, el sistema avisa si una cuadrilla se loguea lejos de la torre.</p></div></div>${pest}
    <section class="tarjeta"><h2>Cargar / actualizar sitio</h2>
      <form id="form-sitio" class="grilla-2" autocomplete="off">
        <div class="campo"><label>Código</label><input type="text" name="codigo" required class="codigo-input" placeholder="COR-0004"></div>
        <div class="campo"><label>Nombre</label><input type="text" name="nombre"></div>
        <div class="campo"><label>Dirección</label><input type="text" name="direccion"></div>
        <div class="campo"><label>Altura de torre (m)</label><input type="number" name="altura_m" step="0.1" inputmode="decimal"></div>
        <div class="campo"><label>Latitud</label><input type="number" name="lat" step="any" inputmode="decimal" placeholder="-31.4135"></div>
        <div class="campo"><label>Longitud</label><input type="number" name="lng" step="any" inputmode="decimal" placeholder="-64.1811"></div>
        <div class="fila"><button class="boton primario" type="submit">Guardar sitio</button><button class="boton linea" type="button" data-accion="mi-ubicacion">${I.gps(18)} Usar mi ubicación</button></div>
      </form></section>
    <section class="tarjeta"><h2>Sitios (${sitios.length})</h2><div class="tabla-scroll"><table class="tabla">
      <thead><tr><th>Código</th><th>Nombre</th><th>Dirección</th><th>Coordenadas</th><th>Altura</th><th></th></tr></thead>
      <tbody>${sitios.map((s) => `<tr><td><b>${h(s.codigo)}</b></td><td>${h(s.nombre || '—')}</td><td>${h(s.direccion || '—')}</td><td class="mono">${fmt.coords(s.lat, s.lng)}</td><td>${s.altura_m ? s.altura_m + ' m' : '—'}</td>
        <td style="white-space:nowrap"><button class="boton chico linea" data-editar='${h(JSON.stringify(s))}'>Editar</button> <button class="boton chico linea" data-borrar-sitio="${s.id}">Borrar</button></td></tr>`).join('') || '<tr><td colspan="6" class="chico">No hay sitios cargados.</td></tr>'}</tbody></table></div></section>`;
  const form = document.getElementById('form-sitio');
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    try {
      await api('/api/sitios', { method: 'POST', json: Object.fromEntries(new FormData(form)) });
      toast('Sitio guardado', 'ok');
      vistaAdmin('sitios');
    } catch (e) { toast(e.message, 'error'); }
  };
  $app.onclick = async (ev) => {
    const ed = ev.target.closest('[data-editar]');
    if (ed) {
      const s = JSON.parse(ed.dataset.editar);
      for (const k of ['codigo', 'nombre', 'direccion', 'altura_m', 'lat', 'lng']) form[k].value = s[k] ?? '';
      form.scrollIntoView({ behavior: 'smooth' });
    }
    const b = ev.target.closest('[data-borrar-sitio]');
    if (b && confirm('¿Borrar este sitio? Los ingresos registrados no se borran.')) {
      try { await api(`/api/sitios/${b.dataset.borrarSitio}`, { method: 'DELETE' }); vistaAdmin('sitios'); } catch (e) { toast(e.message, 'error'); }
    }
    if (ev.target.closest('[data-accion=mi-ubicacion]')) {
      if (!navigator.geolocation) return toast('Sin GPS disponible', 'error');
      toast('Obteniendo ubicación…');
      navigator.geolocation.getCurrentPosition(
        (p) => { form.lat.value = p.coords.latitude.toFixed(6); form.lng.value = p.coords.longitude.toFixed(6); toast(`Ubicación cargada (±${Math.round(p.coords.accuracy)} m)`, 'ok'); },
        (e) => toast(mensajeGeo(e), 'error'),
        { enableHighAccuracy: true, timeout: 20000 },
      );
    }
  };
}

render();
