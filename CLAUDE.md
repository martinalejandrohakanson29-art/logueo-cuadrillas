# Celltrex · Control de Ingresos y EPP — contexto para Claude

Propuesta para una empresa que instala antenas en altura con cuadrillas tercerizadas: después de un accidente grave
(caída de un operario, dic-2026) la empresa madre quiere prescindir del servicio. El sistema demuestra control de
seguridad: cada cuadrilla, al llegar al sitio, se loguea, carga código de sitio + GPS + integrantes + fotos de los
elementos de seguridad, y un técnico de Higiene y Seguridad aprueba o rechaza el inicio de obra.
Hablar en español rioplatense (voseo). Ver `README.md` para el flujo funcional.

## Arquitectura

| Archivo | Qué hace |
|---|---|
| `server.js` | Express + SQLite nativo (`node:sqlite`). API, sesiones (cookie `sid`), permisos, fotos en disco. Checklist de fotos (`CATEGORIAS`) y declaraciones (`DECLARACIONES`) se editan acá. |
| `public/app.js` | SPA sin build, rutas por hash. Comprime fotos en el navegador (1600 px, JPEG) con sello de sitio/fecha/GPS. |
| `public/styles.css` | Mobile-first; en < 760 px el menú pasa a barra inferior. |
| `public/img/` | Logos: `celltrex.png` / `celltrex-blanco.png` (empresa que instala, dueña del sistema), `claro.png` (cliente), íconos de la app y favicon (hoja de Celltrex). Fuentes: `D:\claude\Celltrex\logo_color.png` y `logo.jfif`. |

- Estados: `borrador → pendiente → aprobado → finalizado`; `pendiente → rechazado → (corrige) pendiente`.
- Toda llamada no-GET a `/api` exige el header `X-App: 1` (anti-CSRF). Las fotos se suben como cuerpo crudo `image/*`.
- Alertas al auditor: ubicación a más de 300 m del sitio registrado, fotos de galería, fotos tomadas > 30 min antes del ingreso.
- Primer arranque con base vacía: crea `admin` (`ADMIN_PASS`) y, si existe `DEMO_PASS`, usuarios `cuadrilla1`, `cuadrilla2`, `hys` y 3 sitios de demo.

## Deploy

- Online: **https://controlcelletrex.site** (dominio propio comprado en DonWeb el 10-dic-2026; DNS en DonWeb con registros A `@` y `www` → 187.77.224.120). En Coolify `www` redirige al dominio sin www. No usar revolucionmotos.tech para este proyecto. El GPS del navegador exige HTTPS.
- `https://cuadrillas.187.77.224.120.sslip.io` sigue configurado como alias, pero **no usarlo para compartir**: muchos DNS de proveedores, antivirus y redes de empresa bloquean sslip.io y en esos dispositivos no abre.
- Coolify 4.x en `http://100.117.232.31:8000` (solo por Tailscale). Proyecto `logueo-cuadrillas`, app uuid `5rkggkbr92joq5etqv2qgtjo`,
  volumen persistente `/data` (base SQLite + fotos). Contraseñas en las variables `ADMIN_PASS` y `DEMO_PASS` de Coolify; **nunca en el repo** (es público).
- Token de API en `.coolify-token` (gitignored). No hay auto-deploy por push. Después de `git push`:
  `curl -X POST -H "Authorization: Bearer $(cat .coolify-token)" -H "Content-Type: application/json" http://100.117.232.31:8000/api/v1/deploy -d '{"uuid":"5rkggkbr92joq5etqv2qgtjo"}'`
- Local: `npm install` y `DEMO_PASS=demo123 ADMIN_PASS=admin123 npm run dev` (datos en `./data`).
- Al cambiar `app.js`/`styles.css`, subir el `?v=` en `public/index.html` para que los celulares no usen la versión en caché.

## Ideas para seguir (no hechas)

Aviso por WhatsApp al técnico HyS cuando entra un pendiente (Evolution API ya corre en el VPS), acta PDF de la
auditoría, foto de cierre obligatoria, legajo de operarios (vencimiento de ART, certificación de altura), modo sin señal.
