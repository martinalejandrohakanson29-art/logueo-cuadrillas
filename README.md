# Celltrex · Control de Ingresos y EPP

Sistema web para que cada cuadrilla de trabajo en altura **registre su ingreso al sitio** (código de sitio,
ubicación GPS, integrantes y fotos de los elementos de seguridad) y un **técnico de Higiene y Seguridad
apruebe o rechace el inicio de obra** antes de que nadie suba a la torre.

Funciona en celular (se instala como app desde el navegador) y en PC.

## Cómo funciona

1. **La cuadrilla llega al sitio** e ingresa con su usuario.
2. **Nuevo ingreso:** código del sitio, empresa, tarea e integrantes (marcando quiénes suben).
   La ubicación GPS se toma sola; si el sitio está registrado, avisa a qué distancia de la torre están.
3. **Fotos de seguridad** (checklist): cuadrilla con EPP, arnés, casco con barbijo, doble cabo de vida,
   línea de vida/anticaídas, atado a la torre, área vallada, kit de rescate, clima y otras.
   Cada foto se achica en el celular (sirve con poca señal) y queda **sellada con sitio, fecha, hora y GPS**.
4. **Declaración del jefe de cuadrilla** (ART, ATS, inspección de equipos, clima, persona en tierra, plan de rescate).
5. **Enviar a Higiene y Seguridad.** La cuadrilla ve "No suban a la torre" hasta que se apruebe.
6. **El técnico de HyS** ve la bandeja (se actualiza sola), revisa fotos, mapa e integrantes y **aprueba o rechaza**
   con observaciones. El sistema le marca: ubicación lejos del sitio, fotos cargadas de la galería y fotos
   tomadas antes del ingreso.
7. Si se rechaza, la cuadrilla corrige y reenvía. Si se aprueba, la cuadrilla lo ve al instante.
8. **Fin de tareas:** la cuadrilla marca cuando todos están en tierra.

Todo queda en el **historial** con línea de tiempo (quién hizo qué y cuándo) y el historial de cada sitio.

## Roles

| Rol | Qué hace |
|---|---|
| Cuadrilla | Crea ingresos, sube fotos, envía, finaliza. Solo ve los suyos. |
| Higiene y Seguridad | Bandeja de pendientes, aprueba/rechaza, ve todo el historial. |
| Administrador | Lo mismo que HyS + alta de usuarios y sitios (con coordenadas de la torre). |

## Técnico

- Node 22 + Express, SQLite nativo (`node:sqlite`), frontend sin build (`public/`).
- Datos y fotos en `DATA_DIR` (`/data` en el contenedor, volumen persistente).
- Variables: `ADMIN_USER` (def. `admin`), `ADMIN_PASS`, `DEMO_PASS` (si está, crea usuarios y sitios de demo
  en la primera ejecución), `PORT`, `DATA_DIR`.

```bash
npm install
DEMO_PASS=demo123 ADMIN_PASS=admin123 npm run dev   # http://localhost:3000
```

> El GPS del navegador solo funciona en `https` o en `localhost`.
