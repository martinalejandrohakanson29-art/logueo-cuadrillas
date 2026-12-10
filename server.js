'use strict';
// Celltrex · Control de Ingresos y EPP: ingreso a sitio con fotos de seguridad y auditoría de Higiene y Seguridad.
// Un solo proceso: API + archivos estáticos. Datos en SQLite y fotos en disco, todo bajo DATA_DIR.

const express = require('express');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const FOTOS_DIR = path.join(DATA_DIR, 'fotos');
const SESION_DIAS = 30;
const FOTO_MAX_BYTES = 10 * 1024 * 1024;
const FOTO_VIEJA_MIN = 30; // una foto tomada más de 30 min antes de crear el ingreso se marca al auditor
const LEJOS_SITIO_M = 300; // más lejos que esto del sitio registrado se marca al auditor

fs.mkdirSync(FOTOS_DIR, { recursive: true });

// ─── Configuración del checklist ─────────────────────────────────────────────
const CATEGORIAS = [
  { id: 'cuadrilla', titulo: 'Cuadrilla completa con EPP', ayuda: 'Todos los integrantes juntos con casco, arnés y ropa de trabajo, con la torre de fondo.', obligatoria: true },
  { id: 'arnes', titulo: 'Arnés de cuerpo completo', ayuda: 'Una foto por cada integrante que sube: arnés colocado y ajustado (pecho y piernas).', obligatoria: true },
  { id: 'casco', titulo: 'Casco con barbijo abrochado', ayuda: 'Casco de altura con el barbijo (barbuquejo) abrochado.', obligatoria: true },
  { id: 'cabo_vida', titulo: 'Doble cabo de vida con absorbedor', ayuda: 'Mosquetones con traba, absorbedor de energía y estado de las cintas.', obligatoria: true },
  { id: 'linea_vida', titulo: 'Línea de vida / anticaídas de la torre', ayuda: 'Línea de vida vertical de la torre y el carro anticaídas (salvacaídas) colocado.', obligatoria: true },
  { id: 'anclaje', titulo: 'Atado a la torre', ayuda: 'Operario enganchado a la línea de vida o a un punto de anclaje de la torre antes de subir.', obligatoria: true },
  { id: 'area', titulo: 'Área señalizada y vallada', ayuda: 'Base de la torre delimitada (zona de caída de objetos) y cartelería.', obligatoria: true },
  { id: 'rescate', titulo: 'Kit de rescate, botiquín y extintor', ayuda: 'Equipo de rescate en altura, botiquín y extintor disponibles en el sitio.', obligatoria: true },
  { id: 'clima', titulo: 'Condiciones climáticas', ayuda: 'Cielo y viento en el momento (anemómetro si tienen).', obligatoria: false },
  { id: 'otros', titulo: 'Otras (permiso de trabajo, ATS, herramientas)', ayuda: 'Permiso de trabajo, ATS firmado, herramientas, etc.', obligatoria: false },
];
const DECLARACIONES = [
  { id: 'art', texto: 'Todos los integrantes tienen ART vigente y están habilitados para trabajo en altura.' },
  { id: 'ats', texto: 'Se hizo el análisis de riesgos (ATS) de la tarea con toda la cuadrilla.' },
  { id: 'inspeccion', texto: 'Arneses, cabos, mosquetones y anticaídas fueron revisados antes de usar y están en buen estado.' },
  { id: 'clima', texto: 'Clima apto: sin tormenta eléctrica ni lluvia, viento menor a 40 km/h.' },
  { id: 'tierra', texto: 'Queda al menos una persona en tierra durante toda la tarea, con teléfono.' },
  { id: 'rescate', texto: 'Hay un plan de rescate y la cuadrilla sabe cómo actuar ante una emergencia.' },
];
const CAT_IDS = new Set(CATEGORIAS.map((c) => c.id));
const ESTADOS = ['borrador', 'pendiente', 'rechazado', 'aprobado', 'finalizado'];
const ROLES = ['cuadrilla', 'auditor', 'admin'];

// ─── Base de datos ───────────────────────────────────────────────────────────
const db = new DatabaseSync(path.join(DATA_DIR, 'logueo.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY,
  usuario TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nombre TEXT NOT NULL,
  rol TEXT NOT NULL,
  empresa TEXT,
  telefono TEXT,
  pass_hash TEXT NOT NULL,
  activo INTEGER NOT NULL DEFAULT 1,
  creado_en TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sesiones (
  token TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  expira TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sitios (
  id INTEGER PRIMARY KEY,
  codigo TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nombre TEXT,
  direccion TEXT,
  lat REAL,
  lng REAL,
  altura_m REAL,
  creado_en TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ingresos (
  id INTEGER PRIMARY KEY,
  codigo_sitio TEXT NOT NULL COLLATE NOCASE,
  empresa TEXT,
  tarea TEXT,
  integrantes TEXT NOT NULL DEFAULT '[]',
  declaraciones TEXT NOT NULL DEFAULT '{}',
  lat REAL,
  lng REAL,
  precision_m REAL,
  ubicacion_en TEXT,
  estado TEXT NOT NULL DEFAULT 'borrador',
  creado_por INTEGER NOT NULL REFERENCES usuarios(id),
  creado_en TEXT NOT NULL,
  enviado_en TEXT,
  auditado_por INTEGER REFERENCES usuarios(id),
  auditado_en TEXT,
  observacion TEXT,
  finalizado_en TEXT,
  nota_cierre TEXT
);
CREATE INDEX IF NOT EXISTS ingresos_estado ON ingresos(estado);
CREATE INDEX IF NOT EXISTS ingresos_sitio ON ingresos(codigo_sitio);
CREATE TABLE IF NOT EXISTS fotos (
  id INTEGER PRIMARY KEY,
  ingreso_id INTEGER NOT NULL REFERENCES ingresos(id) ON DELETE CASCADE,
  categoria TEXT NOT NULL,
  archivo TEXT NOT NULL,
  bytes INTEGER,
  lat REAL,
  lng REAL,
  precision_m REAL,
  tomada_en TEXT,
  origen TEXT,
  subida_en TEXT NOT NULL,
  subida_por INTEGER REFERENCES usuarios(id)
);
CREATE INDEX IF NOT EXISTS fotos_ingreso ON fotos(ingreso_id);
CREATE TABLE IF NOT EXISTS eventos (
  id INTEGER PRIMARY KEY,
  ingreso_id INTEGER NOT NULL REFERENCES ingresos(id) ON DELETE CASCADE,
  usuario_id INTEGER REFERENCES usuarios(id),
  tipo TEXT NOT NULL,
  detalle TEXT,
  fecha TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS eventos_ingreso ON eventos(ingreso_id);
`);

const ahora = () => new Date().toISOString();
const q = (sql) => db.prepare(sql);

// ─── Contraseñas y sesiones ──────────────────────────────────────────────────
function hashPass(pass) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pass, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}
function verificarPass(pass, guardado) {
  const [, salt, hash] = String(guardado).split('$');
  if (!salt || !hash) return false;
  const calc = crypto.scryptSync(pass, salt, 64);
  const esperado = Buffer.from(hash, 'hex');
  return esperado.length === calc.length && crypto.timingSafeEqual(calc, esperado);
}

function crearUsuario({ usuario, nombre, rol, empresa = null, telefono = null, pass }) {
  const r = q('INSERT INTO usuarios (usuario, nombre, rol, empresa, telefono, pass_hash, creado_en) VALUES (?,?,?,?,?,?,?)')
    .run(usuario, nombre, rol, empresa, telefono, hashPass(pass), ahora());
  return Number(r.lastInsertRowid);
}

// Primer arranque: crea el admin (y usuarios/sitios de demo si DEMO_PASS está definido).
function sembrar() {
  const hay = q('SELECT COUNT(*) n FROM usuarios').get().n;
  if (hay > 0) return;
  const adminUser = process.env.ADMIN_USER || 'admin';
  let adminPass = process.env.ADMIN_PASS;
  if (!adminPass) {
    adminPass = crypto.randomBytes(9).toString('base64url');
    console.log(`[inicio] ADMIN_PASS no definido. Contraseña generada para "${adminUser}": ${adminPass}`);
  }
  crearUsuario({ usuario: adminUser, nombre: 'Administrador', rol: 'admin', pass: adminPass });
  const demo = process.env.DEMO_PASS;
  if (demo) {
    crearUsuario({ usuario: 'cuadrilla1', nombre: 'Jefe de cuadrilla (demo)', rol: 'cuadrilla', empresa: 'Montajes Demo SRL', pass: demo });
    crearUsuario({ usuario: 'cuadrilla2', nombre: 'Cuadrilla Norte (demo)', rol: 'cuadrilla', empresa: 'Torres del Centro SA', pass: demo });
    crearUsuario({ usuario: 'hys', nombre: 'Técnico HyS (demo)', rol: 'auditor', pass: demo });
    const s = q('INSERT INTO sitios (codigo, nombre, direccion, lat, lng, altura_m, creado_en) VALUES (?,?,?,?,?,?,?)');
    s.run('COR-0001', 'Córdoba Centro', 'Av. Colón 500, Córdoba', -31.4135, -64.1811, 45, ahora());
    s.run('COR-0002', 'Villa Carlos Paz', 'Ruta 20 km 30', -31.4241, -64.4978, 60, ahora());
    s.run('COR-0003', 'Río Cuarto Norte', 'Ruta 8 y Av. España', -33.1102, -64.3500, 72, ahora());
    console.log('[inicio] Usuarios de demo creados: cuadrilla1, cuadrilla2, hys (contraseña = DEMO_PASS)');
  }
}
sembrar();

function nuevaSesion(usuarioId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expira = new Date(Date.now() + SESION_DIAS * 864e5).toISOString();
  q('INSERT INTO sesiones (token, usuario_id, expira) VALUES (?,?,?)').run(token, usuarioId, expira);
  return token;
}
function leerCookie(req, nombre) {
  const c = req.headers.cookie || '';
  for (const parte of c.split(';')) {
    const [k, ...v] = parte.trim().split('=');
    if (k === nombre) return decodeURIComponent(v.join('='));
  }
  return null;
}
function setCookieSesion(req, res, token, maxAgeSeg) {
  const seguro = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeg}${seguro}`);
}

// ─── Helpers de dominio ──────────────────────────────────────────────────────
function distanciaM(lat1, lng1, lat2, lng2) {
  if ([lat1, lng1, lat2, lng2].some((v) => v == null)) return null;
  const R = 6371000;
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}
function num(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function texto(v, max = 500) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim().slice(0, max);
  return s || null;
}
function evento(ingresoId, usuarioId, tipo, detalle = null) {
  q('INSERT INTO eventos (ingreso_id, usuario_id, tipo, detalle, fecha) VALUES (?,?,?,?,?)').run(ingresoId, usuarioId, tipo, detalle, ahora());
}
function parseJSON(s, def) {
  try { return JSON.parse(s); } catch { return def; }
}

const SQL_INGRESO = `
SELECT i.*, u.nombre AS creado_por_nombre, u.empresa AS creado_por_empresa, a.nombre AS auditado_por_nombre,
       s.nombre AS sitio_nombre, s.direccion AS sitio_direccion, s.lat AS sitio_lat, s.lng AS sitio_lng, s.altura_m AS sitio_altura_m,
       (SELECT COUNT(*) FROM fotos f WHERE f.ingreso_id = i.id) AS cant_fotos
FROM ingresos i
JOIN usuarios u ON u.id = i.creado_por
LEFT JOIN usuarios a ON a.id = i.auditado_por
LEFT JOIN sitios s ON s.codigo = i.codigo_sitio`;

function armarIngreso(r) {
  if (!r) return null;
  const integrantes = parseJSON(r.integrantes, []);
  const declaraciones = parseJSON(r.declaraciones, {});
  const distancia = distanciaM(r.lat, r.lng, r.sitio_lat, r.sitio_lng);
  return {
    ...r,
    integrantes,
    declaraciones,
    sitio: r.sitio_lat != null || r.sitio_nombre ? { nombre: r.sitio_nombre, direccion: r.sitio_direccion, lat: r.sitio_lat, lng: r.sitio_lng, altura_m: r.sitio_altura_m } : null,
    distancia_sitio_m: distancia,
    lejos_del_sitio: distancia != null && distancia > LEJOS_SITIO_M,
  };
}
function obtenerIngreso(id) {
  return armarIngreso(q(`${SQL_INGRESO} WHERE i.id = ?`).get(id));
}
function puedeVer(u, ing) {
  return u.rol !== 'cuadrilla' || ing.creado_por === u.id;
}
function puedeEditar(u, ing) {
  return ing.creado_por === u.id && (ing.estado === 'borrador' || ing.estado === 'rechazado');
}
function faltantesParaEnviar(ing, fotos) {
  const f = [];
  if (!ing.codigo_sitio) f.push('Código de sitio');
  if (!ing.tarea) f.push('Tarea a realizar');
  if (!ing.integrantes.length) f.push('Al menos un integrante');
  if (ing.lat == null || ing.lng == null) f.push('Ubicación GPS');
  for (const d of DECLARACIONES) if (!ing.declaraciones[d.id]) f.push(`Declaración: ${d.texto}`);
  const porCat = new Set(fotos.map((x) => x.categoria));
  for (const c of CATEGORIAS) if (c.obligatoria && !porCat.has(c.id)) f.push(`Foto: ${c.titulo}`);
  return f;
}
function armarFoto(f, ing) {
  const vieja = f.tomada_en && ing.creado_en && new Date(ing.creado_en) - new Date(f.tomada_en) > FOTO_VIEJA_MIN * 60000;
  const distancia = distanciaM(f.lat, f.lng, ing.lat, ing.lng);
  return { ...f, archivo: undefined, url: `/api/fotos/${f.id}`, foto_vieja: Boolean(vieja), distancia_ingreso_m: distancia };
}

// ─── App ─────────────────────────────────────────────────────────────────────
const app = express();
app.set('trust proxy', 1); // detrás de Traefik (Coolify)
app.disable('x-powered-by');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self)');
  next();
});

app.get('/health', (req, res) => res.json({ ok: true }));

app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders(res, p) {
    if (p.endsWith('.html') || p.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache');
  },
}));

// Toda llamada que modifica algo debe traer X-App (fuerza preflight CORS: protege contra CSRF).
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.get('X-App') !== '1') return res.status(403).json({ error: 'Solicitud no permitida' });
  res.setHeader('Cache-Control', 'no-store');
  next();
});
app.use('/api', express.json({ limit: '200kb' }));

// Sesión
app.use('/api', (req, res, next) => {
  const token = leerCookie(req, 'sid');
  if (token) {
    const s = q(`SELECT u.id, u.usuario, u.nombre, u.rol, u.empresa, s.expira FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
                 WHERE s.token = ? AND u.activo = 1`).get(token);
    if (s && s.expira > ahora()) {
      req.usuario = { id: s.id, usuario: s.usuario, nombre: s.nombre, rol: s.rol, empresa: s.empresa };
      req.token = token;
    }
  }
  next();
});
const auth = (...roles) => (req, res, next) => {
  if (!req.usuario) return res.status(401).json({ error: 'Sesión vencida. Volvé a ingresar.' });
  if (roles.length && !roles.includes(req.usuario.rol)) return res.status(403).json({ error: 'No tenés permiso para esto.' });
  next();
};

// Límite simple de intentos de login por IP
const intentos = new Map();
function bloqueado(ip) {
  const r = intentos.get(ip);
  if (!r) return false;
  if (Date.now() - r.desde > 15 * 60000) { intentos.delete(ip); return false; }
  return r.n >= 10;
}
function fallo(ip) {
  const r = intentos.get(ip) || { n: 0, desde: Date.now() };
  r.n++;
  intentos.set(ip, r);
}

app.post('/api/login', (req, res) => {
  const ip = req.ip;
  if (bloqueado(ip)) return res.status(429).json({ error: 'Demasiados intentos. Esperá 15 minutos.' });
  const usuario = texto(req.body?.usuario, 60);
  const pass = String(req.body?.pass || '');
  const u = usuario && q('SELECT * FROM usuarios WHERE usuario = ? AND activo = 1').get(usuario);
  if (!u || !verificarPass(pass, u.pass_hash)) {
    fallo(ip);
    return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
  }
  intentos.delete(ip);
  q('DELETE FROM sesiones WHERE expira < ?').run(ahora());
  const token = nuevaSesion(u.id);
  setCookieSesion(req, res, token, SESION_DIAS * 86400);
  res.json({ usuario: { id: u.id, usuario: u.usuario, nombre: u.nombre, rol: u.rol, empresa: u.empresa } });
});

app.post('/api/logout', (req, res) => {
  if (req.token) q('DELETE FROM sesiones WHERE token = ?').run(req.token);
  setCookieSesion(req, res, '', 0);
  res.json({ ok: true });
});

app.get('/api/yo', (req, res) => res.json({ usuario: req.usuario || null }));

app.get('/api/config', (req, res) => res.json({ categorias: CATEGORIAS, declaraciones: DECLARACIONES, lejos_sitio_m: LEJOS_SITIO_M, foto_vieja_min: FOTO_VIEJA_MIN }));

// ─── Sitios ──────────────────────────────────────────────────────────────────
app.get('/api/sitios', auth(), (req, res) => {
  res.json({ sitios: q('SELECT * FROM sitios ORDER BY codigo').all() });
});
app.get('/api/sitios/:codigo', auth(), (req, res) => {
  const s = q('SELECT * FROM sitios WHERE codigo = ?').get(req.params.codigo);
  if (!s) return res.status(404).json({ error: 'Sitio no registrado' });
  res.json({ sitio: s });
});
app.post('/api/sitios', auth('admin'), (req, res) => {
  const codigo = texto(req.body?.codigo, 40)?.toUpperCase();
  if (!codigo) return res.status(400).json({ error: 'Falta el código' });
  const datos = [texto(req.body.nombre, 120), texto(req.body.direccion, 200), num(req.body.lat), num(req.body.lng), num(req.body.altura_m)];
  const existe = q('SELECT id FROM sitios WHERE codigo = ?').get(codigo);
  if (existe) q('UPDATE sitios SET nombre=?, direccion=?, lat=?, lng=?, altura_m=? WHERE id=?').run(...datos, existe.id);
  else q('INSERT INTO sitios (codigo, nombre, direccion, lat, lng, altura_m, creado_en) VALUES (?,?,?,?,?,?,?)').run(codigo, ...datos, ahora());
  res.json({ sitio: q('SELECT * FROM sitios WHERE codigo = ?').get(codigo) });
});
app.delete('/api/sitios/:id', auth('admin'), (req, res) => {
  q('DELETE FROM sitios WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// ─── Usuarios (admin) ────────────────────────────────────────────────────────
app.get('/api/usuarios', auth('admin'), (req, res) => {
  res.json({ usuarios: q('SELECT id, usuario, nombre, rol, empresa, telefono, activo, creado_en FROM usuarios ORDER BY rol, nombre').all() });
});
app.post('/api/usuarios', auth('admin'), (req, res) => {
  const b = req.body || {};
  const usuario = texto(b.usuario, 60);
  const nombre = texto(b.nombre, 120);
  const pass = String(b.pass || '');
  if (!usuario || !/^[a-zA-Z0-9._-]+$/.test(usuario)) return res.status(400).json({ error: 'Usuario inválido (letras, números, punto, guion)' });
  if (!nombre) return res.status(400).json({ error: 'Falta el nombre' });
  if (!ROLES.includes(b.rol)) return res.status(400).json({ error: 'Rol inválido' });
  if (pass.length < 6) return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres' });
  if (q('SELECT 1 FROM usuarios WHERE usuario = ?').get(usuario)) return res.status(409).json({ error: 'Ese usuario ya existe' });
  const id = crearUsuario({ usuario, nombre, rol: b.rol, empresa: texto(b.empresa, 120), telefono: texto(b.telefono, 40), pass });
  res.json({ id });
});
app.patch('/api/usuarios/:id', auth('admin'), (req, res) => {
  const id = Number(req.params.id);
  const u = q('SELECT * FROM usuarios WHERE id = ?').get(id);
  if (!u) return res.status(404).json({ error: 'No existe' });
  const b = req.body || {};
  if (id === req.usuario.id && (b.activo === false || (b.rol && b.rol !== 'admin'))) return res.status(400).json({ error: 'No podés desactivarte ni quitarte el rol de admin' });
  if (b.rol !== undefined && !ROLES.includes(b.rol)) return res.status(400).json({ error: 'Rol inválido' });
  q('UPDATE usuarios SET nombre=?, rol=?, empresa=?, telefono=?, activo=? WHERE id=?').run(
    b.nombre !== undefined ? texto(b.nombre, 120) || u.nombre : u.nombre,
    b.rol ?? u.rol,
    b.empresa !== undefined ? texto(b.empresa, 120) : u.empresa,
    b.telefono !== undefined ? texto(b.telefono, 40) : u.telefono,
    b.activo !== undefined ? (b.activo ? 1 : 0) : u.activo,
    id,
  );
  if (b.pass) {
    if (String(b.pass).length < 6) return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres' });
    q('UPDATE usuarios SET pass_hash=? WHERE id=?').run(hashPass(String(b.pass)), id);
    q('DELETE FROM sesiones WHERE usuario_id=?').run(id);
  }
  if (b.activo === false) q('DELETE FROM sesiones WHERE usuario_id=?').run(id);
  res.json({ ok: true });
});

// ─── Ingresos ────────────────────────────────────────────────────────────────
app.get('/api/resumen', auth(), (req, res) => {
  const u = req.usuario;
  const filtro = u.rol === 'cuadrilla' ? 'WHERE creado_por = ?' : '';
  const args = u.rol === 'cuadrilla' ? [u.id] : [];
  const porEstado = Object.fromEntries(ESTADOS.map((e) => [e, 0]));
  for (const r of q(`SELECT estado, COUNT(*) n FROM ingresos ${filtro} GROUP BY estado`).all(...args)) porEstado[r.estado] = r.n;
  const hoy = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10); // día en Argentina (UTC-3)
  const desde = new Date(`${hoy}T03:00:00.000Z`).toISOString();
  const hoyAud = q(`SELECT estado, COUNT(*) n FROM ingresos WHERE auditado_en >= ? ${u.rol === 'cuadrilla' ? 'AND creado_por = ?' : ''} GROUP BY estado`).all(desde, ...args);
  res.json({ por_estado: porEstado, auditados_hoy: Object.fromEntries(hoyAud.map((r) => [r.estado, r.n])) });
});

app.get('/api/ingresos', auth(), (req, res) => {
  const u = req.usuario;
  const cond = [];
  const args = [];
  if (u.rol === 'cuadrilla') { cond.push('i.creado_por = ?'); args.push(u.id); }
  if (req.query.estado && ESTADOS.includes(req.query.estado)) { cond.push('i.estado = ?'); args.push(req.query.estado); }
  if (req.query.q) {
    cond.push('(i.codigo_sitio LIKE ? OR i.empresa LIKE ? OR i.tarea LIKE ? OR s.nombre LIKE ? OR u.nombre LIKE ?)');
    const like = `%${String(req.query.q).slice(0, 60)}%`;
    args.push(like, like, like, like, like);
  }
  if (req.query.desde) { cond.push('i.creado_en >= ?'); args.push(new Date(`${req.query.desde}T03:00:00Z`).toISOString()); }
  if (req.query.hasta) { cond.push('i.creado_en < ?'); args.push(new Date(new Date(`${req.query.hasta}T03:00:00Z`).getTime() + 864e5).toISOString()); }
  const orden = req.query.estado === 'pendiente' ? 'i.enviado_en ASC' : 'COALESCE(i.enviado_en, i.creado_en) DESC';
  const lim = Math.min(Number(req.query.limite) || 100, 500);
  const filas = q(`${SQL_INGRESO} ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY ${orden} LIMIT ${lim}`).all(...args);
  res.json({ ingresos: filas.map(armarIngreso) });
});

function validarCampos(b) {
  const out = {};
  if (b.codigo_sitio !== undefined) out.codigo_sitio = texto(b.codigo_sitio, 40)?.toUpperCase() || null;
  if (b.empresa !== undefined) out.empresa = texto(b.empresa, 120);
  if (b.tarea !== undefined) out.tarea = texto(b.tarea, 500);
  if (b.integrantes !== undefined) {
    const lista = Array.isArray(b.integrantes) ? b.integrantes : [];
    out.integrantes = JSON.stringify(lista.slice(0, 20).map((x) => ({
      nombre: texto(x?.nombre, 100), dni: texto(x?.dni, 20), sube: Boolean(x?.sube),
    })).filter((x) => x.nombre));
  }
  if (b.declaraciones !== undefined) {
    const d = {};
    for (const x of DECLARACIONES) d[x.id] = Boolean(b.declaraciones?.[x.id]);
    out.declaraciones = JSON.stringify(d);
  }
  if (b.lat !== undefined || b.lng !== undefined) {
    out.lat = num(b.lat);
    out.lng = num(b.lng);
    out.precision_m = num(b.precision_m);
    out.ubicacion_en = out.lat != null ? ahora() : null;
  }
  return out;
}

app.post('/api/ingresos', auth('cuadrilla', 'admin'), (req, res) => {
  const c = validarCampos(req.body || {});
  if (!c.codigo_sitio) return res.status(400).json({ error: 'Falta el código del sitio' });
  const r = q(`INSERT INTO ingresos (codigo_sitio, empresa, tarea, integrantes, declaraciones, lat, lng, precision_m, ubicacion_en, creado_por, creado_en)
               VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(
    c.codigo_sitio, c.empresa ?? req.usuario.empresa, c.tarea ?? null, c.integrantes ?? '[]', c.declaraciones ?? '{}',
    c.lat ?? null, c.lng ?? null, c.precision_m ?? null, c.ubicacion_en ?? null, req.usuario.id, ahora(),
  );
  const id = Number(r.lastInsertRowid);
  evento(id, req.usuario.id, 'creado', c.lat != null ? `Ubicación ${c.lat.toFixed(5)}, ${c.lng.toFixed(5)} (±${Math.round(c.precision_m || 0)} m)` : 'Sin ubicación');
  res.json({ ingreso: obtenerIngreso(id) });
});

function cargarIngreso(req, res) {
  const ing = obtenerIngreso(Number(req.params.id));
  if (!ing || !puedeVer(req.usuario, ing)) { res.status(404).json({ error: 'No encontrado' }); return null; }
  return ing;
}

app.get('/api/ingresos/:id', auth(), (req, res) => {
  const ing = cargarIngreso(req, res);
  if (!ing) return;
  const fotos = q('SELECT * FROM fotos WHERE ingreso_id = ? ORDER BY id').all(ing.id).map((f) => armarFoto(f, ing));
  const eventos = q(`SELECT e.*, u.nombre AS usuario_nombre FROM eventos e LEFT JOIN usuarios u ON u.id = e.usuario_id
                     WHERE e.ingreso_id = ? ORDER BY e.id`).all(ing.id);
  const previos = q(`SELECT i.id, i.estado, i.creado_en, i.empresa, u.nombre AS creado_por_nombre FROM ingresos i JOIN usuarios u ON u.id = i.creado_por
                     WHERE i.codigo_sitio = ? AND i.id <> ? ${req.usuario.rol === 'cuadrilla' ? 'AND i.creado_por = ' + req.usuario.id : ''}
                     ORDER BY i.id DESC LIMIT 10`).all(ing.codigo_sitio, ing.id);
  res.json({
    ingreso: ing, fotos, eventos, historial_sitio: previos,
    puede_editar: puedeEditar(req.usuario, ing),
    puede_auditar: ['auditor', 'admin'].includes(req.usuario.rol) && ing.estado === 'pendiente',
    faltantes: faltantesParaEnviar(ing, fotos),
  });
});

app.patch('/api/ingresos/:id', auth(), (req, res) => {
  const ing = cargarIngreso(req, res);
  if (!ing) return;
  if (!puedeEditar(req.usuario, ing)) return res.status(409).json({ error: 'Este ingreso ya no se puede modificar' });
  const c = validarCampos(req.body || {});
  if ('codigo_sitio' in c && !c.codigo_sitio) return res.status(400).json({ error: 'Falta el código del sitio' });
  const claves = Object.keys(c);
  if (claves.length) {
    q(`UPDATE ingresos SET ${claves.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...claves.map((k) => c[k]), ing.id);
    if (c.lat != null) evento(ing.id, req.usuario.id, 'ubicacion', `${c.lat.toFixed(5)}, ${c.lng.toFixed(5)} (±${Math.round(c.precision_m || 0)} m)`);
  }
  res.json({ ingreso: obtenerIngreso(ing.id) });
});

app.delete('/api/ingresos/:id', auth(), (req, res) => {
  const ing = cargarIngreso(req, res);
  if (!ing) return;
  if (ing.creado_por !== req.usuario.id || ing.estado !== 'borrador') return res.status(409).json({ error: 'Solo se pueden borrar borradores propios' });
  q('DELETE FROM ingresos WHERE id = ?').run(ing.id);
  fs.rmSync(path.join(FOTOS_DIR, String(ing.id)), { recursive: true, force: true });
  res.json({ ok: true });
});

function tipoImagen(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'webp';
  return null;
}

app.post('/api/ingresos/:id/fotos', auth(), express.raw({ type: 'image/*', limit: FOTO_MAX_BYTES }), (req, res) => {
  const ing = cargarIngreso(req, res);
  if (!ing) return;
  if (!puedeEditar(req.usuario, ing)) return res.status(409).json({ error: 'Este ingreso ya no admite fotos' });
  const categoria = String(req.query.categoria || '');
  if (!CAT_IDS.has(categoria)) return res.status(400).json({ error: 'Categoría inválida' });
  const buf = req.body;
  const ext = Buffer.isBuffer(buf) && tipoImagen(buf);
  if (!ext) return res.status(400).json({ error: 'El archivo no es una imagen válida' });
  const dir = path.join(FOTOS_DIR, String(ing.id));
  fs.mkdirSync(dir, { recursive: true });
  const archivo = `${String(ing.id)}/${crypto.randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(FOTOS_DIR, archivo), buf);
  let tomada = req.query.tomada ? new Date(Number(req.query.tomada) || String(req.query.tomada)) : null;
  if (!tomada || Number.isNaN(tomada.getTime())) tomada = null;
  const origen = req.query.origen === 'galeria' ? 'galeria' : 'camara';
  const r = q(`INSERT INTO fotos (ingreso_id, categoria, archivo, bytes, lat, lng, precision_m, tomada_en, origen, subida_en, subida_por)
               VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(
    ing.id, categoria, archivo, buf.length, num(req.query.lat), num(req.query.lng), num(req.query.precision),
    tomada ? tomada.toISOString() : null, origen, ahora(), req.usuario.id,
  );
  const f = q('SELECT * FROM fotos WHERE id = ?').get(Number(r.lastInsertRowid));
  res.json({ foto: armarFoto(f, ing) });
});

app.get('/api/fotos/:id', auth(), (req, res) => {
  const f = q('SELECT f.*, i.creado_por FROM fotos f JOIN ingresos i ON i.id = f.ingreso_id WHERE f.id = ?').get(Number(req.params.id));
  if (!f || (req.usuario.rol === 'cuadrilla' && f.creado_por !== req.usuario.id)) return res.status(404).end();
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.sendFile(path.join(FOTOS_DIR, f.archivo), (err) => { if (err && !res.headersSent) res.status(404).end(); });
});

app.delete('/api/fotos/:id', auth(), (req, res) => {
  const f = q('SELECT * FROM fotos WHERE id = ?').get(Number(req.params.id));
  if (!f) return res.status(404).json({ error: 'No encontrada' });
  const ing = obtenerIngreso(f.ingreso_id);
  if (!puedeEditar(req.usuario, ing)) return res.status(409).json({ error: 'No se puede borrar esta foto' });
  q('DELETE FROM fotos WHERE id = ?').run(f.id);
  fs.rmSync(path.join(FOTOS_DIR, f.archivo), { force: true });
  res.json({ ok: true });
});

app.post('/api/ingresos/:id/enviar', auth(), (req, res) => {
  const ing = cargarIngreso(req, res);
  if (!ing) return;
  if (!puedeEditar(req.usuario, ing)) return res.status(409).json({ error: 'Este ingreso ya fue enviado' });
  const fotos = q('SELECT categoria FROM fotos WHERE ingreso_id = ?').all(ing.id);
  const faltan = faltantesParaEnviar(ing, fotos);
  if (faltan.length) return res.status(400).json({ error: 'Faltan datos para enviar a auditoría', faltantes: faltan });
  const reenvio = ing.estado === 'rechazado';
  q("UPDATE ingresos SET estado = 'pendiente', enviado_en = ?, auditado_por = NULL, auditado_en = NULL WHERE id = ?").run(ahora(), ing.id);
  evento(ing.id, req.usuario.id, reenvio ? 'reenviado' : 'enviado', `${fotos.length} fotos`);
  res.json({ ingreso: obtenerIngreso(ing.id) });
});

app.post('/api/ingresos/:id/auditar', auth('auditor', 'admin'), (req, res) => {
  const ing = cargarIngreso(req, res);
  if (!ing) return;
  if (ing.estado !== 'pendiente') return res.status(409).json({ error: 'Este ingreso no está pendiente de auditoría' });
  const decision = req.body?.decision;
  const obs = texto(req.body?.observacion, 2000);
  if (!['aprobado', 'rechazado'].includes(decision)) return res.status(400).json({ error: 'Decisión inválida' });
  if (decision === 'rechazado' && !obs) return res.status(400).json({ error: 'Indicá el motivo del rechazo para que la cuadrilla lo corrija' });
  q('UPDATE ingresos SET estado = ?, auditado_por = ?, auditado_en = ?, observacion = ? WHERE id = ?').run(decision, req.usuario.id, ahora(), obs, ing.id);
  evento(ing.id, req.usuario.id, decision, obs);
  res.json({ ingreso: obtenerIngreso(ing.id) });
});

app.post('/api/ingresos/:id/finalizar', auth(), (req, res) => {
  const ing = cargarIngreso(req, res);
  if (!ing) return;
  const esDueno = ing.creado_por === req.usuario.id;
  if (!esDueno && req.usuario.rol === 'cuadrilla') return res.status(403).json({ error: 'No podés finalizar este ingreso' });
  if (ing.estado !== 'aprobado') return res.status(409).json({ error: 'Solo se finalizan obras aprobadas' });
  const nota = texto(req.body?.nota, 1000);
  q("UPDATE ingresos SET estado = 'finalizado', finalizado_en = ?, nota_cierre = ? WHERE id = ?").run(ahora(), nota, ing.id);
  evento(ing.id, req.usuario.id, 'finalizado', nota || 'Cuadrilla en tierra, tareas terminadas');
  res.json({ ingreso: obtenerIngreso(ing.id) });
});

app.use('/api', (req, res) => res.status(404).json({ error: 'No encontrado' }));
app.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'La foto es demasiado grande' });
  console.error(err);
  res.status(500).json({ error: 'Error interno' });
});

app.listen(PORT, () => console.log(`Ingresos y EPP escuchando en :${PORT} (datos en ${DATA_DIR})`));
