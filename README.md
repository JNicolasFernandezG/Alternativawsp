# Alternativawsp · Generador wa.me para Asistodo

Aplicación web hecha en **JavaScript** (HTML + CSS + JS vanilla) con un **mini backend opcional en Node.js sin dependencias externas**, diseñada para cargar planillas Excel/CSV de contactos y generar enlaces listos para abrir chats de WhatsApp con variantes de mensaje asignadas automáticamente.

Puede usarse **100% en local sin instalar nada** (vía PowerShell en Windows) o desplegarse en un servidor con **login, endurecimiento HTTP y Docker**.

---

## Arquitectura y tecnologías

- **Frontend (navegador)**: HTML5, CSS3 y JavaScript puro (sin frameworks ni compilación). Incluye [SheetJS](vendor/xlsx.full.min.js) localmente para leer/generar Excel 100% offline.
- **Mini backend ([`server/server.js`](server/server.js) + [`server/db.js`](server/db.js))**: servidor HTTP en **Node.js 24 puro** usando únicamente módulos nativos (`node:http`, `node:fs`, `node:path`, `node:crypto`, `node:zlib`, `node:sqlite`). Se encarga de:
  - Autenticación por credenciales en `.env` (`POST /api/login`, `POST /api/logout`, `GET /api/me`).
  - Sesiones con cookies `HttpOnly` + `SameSite=Lax` firmadas con **HMAC-SHA256**.
  - Persistencia compartida en **SQLite (`node:sqlite`, modo WAL)** del lote activo, estados `Pendiente`/`Enviado`, variantes editadas e historial de actividad reciente.
  - Sincronización en tiempo real entre múltiples PCs mediante **SSE (`GET /api/events`)** y toma atómica del siguiente pendiente (`POST /api/items/claim-next`) para evitar envíos duplicados.
  - Servir los archivos estáticos habilitados en lista blanca con compresión `gzip`.
  - Healthcheck en `GET /healthz`.
- **Modo local offline**: si se abre con `abrir_app.bat` o `index.html` sin el backend Node.js, la app sigue funcionando 100% en el navegador usando `localStorage`.
- **Dependencias**: **no requiere `npm install`** (no hay `package.json` ni `node_modules`).

---

## Funcionalidades principales

- Carga de archivos `.xlsx`, `.xls` o `.csv` (drag & drop o selector) y descarga de un **Excel de ejemplo**.
- Detección automática y flexible de las columnas **`apellido`**, **`nombre`** y **`telefono`** (sin importar el orden, mayúsculas, tildes ni columnas adicionales).
- Normalización automática de teléfonos argentinos al formato `549...` (limpia `+`, espacios, guiones, `0` inicial, `15` y prefijos duplicados).
- Asignación aleatoria de **100 variantes de mensaje** editables (60 de aviso de deuda/saldo, 20 de solicitud de contacto y 20 de continuidad de servicios, evitando repetir dos seguidas) completando `{{nombre}}` y `{{apellido}}`.
- Sincronización en vivo entre PCs (con indicador **En vivo** y registro de **Actividad reciente**).
- Cuatro modos de apertura de WhatsApp: **WhatsApp Desktop**, **`wa.me`** (pestaña nueva), **WhatsApp Web** y **Celular USB (ADB)** (abre el chat directo en un Android conectado por USB en la PC del operador sin abrir pestañas).
- Filtros (`Todos`, `Pendientes`, `Enviados`, `Con error`), buscador, botón **Abrir siguiente pendiente** y **Re-sortear pendientes**.

---

## Cómo ejecutar

### Opción 1 · Uso local en Windows (sin login ni instalación)

1. Hacé doble clic en **`abrir_app.bat`**.
2. Levanta un servidor local en `http://127.0.0.1:4173` usando PowerShell nativo de Windows (`scripts/server.ps1`) y abre el navegador automáticamente.
   - *(También podés abrir [`index.html`](index.html) directamente, pero usar `abrir_app.bat` permite marcar "Permitir siempre abrir WhatsApp" una sola vez en Chrome/Edge, ideal para flujos con RPA).*

### Opción 2 · Ejecución directa con Node.js (con login, sin `npm install`)

Requiere únicamente **Node.js** (v18 o superior; probado en Node 22).

1. Copiá `.env.example` a `.env` y configurá tus credenciales y secreto:
   ```bash
   cp .env.example .env
   ```
2. Iniciá el servidor:
   ```bash
   node server/server.js
   ```
3. Abrí `http://localhost:8080` (o el `PORT` configurado en `.env`).

### Opción 3 · Despliegue con Docker Compose (puerto 8084, recomendado para producción)

Requiere únicamente **Docker** y **Docker Compose**.

1. Copiá `.env.example` a `.env` y completá `AUTH_USER`, `AUTH_PASS` y `SESSION_SECRET`.
2. Construí y levantá el contenedor:
   ```bash
   docker compose up -d --build
   ```

La aplicación queda disponible en `http://<host>:8084` (redirige a `/login` si no hay sesión activa y expone `/healthz` devolviendo `200 ok`).

- Si el reverse proxy (Nginx) corre en la **misma máquina**, podés restringir el puerto en `docker-compose.yml` a `"127.0.0.1:8084:8080"`.
- Cuando Nginx termina HTTPS y reenvía `X-Forwarded-Proto: https`, la cookie activa automáticamente el atributo `Secure` (`COOKIE_SECURE=auto`).

### Modo Celular USB (ADB) en Windows (con `scrcpy`)

Cuando la app corre en un servidor Linux remoto y el operador tiene un celular Android conectado por USB a su PC Windows (por ejemplo usando `scrcpy` + Depuración por USB):

1. En la PC Windows, ejecutá **`puente-adb\iniciar_puente_adb.bat`** (levanta un puente HTTP local solo en `127.0.0.1:8787`, sin dependencias, y detecta automáticamente `adb.exe` en el `PATH` o en WinGet `scrcpy`).
2. *(Opcional)* Abrí `scrcpy` para ver la pantalla del teléfono en Windows.
3. En la web de Alternativawsp, elegí **Abrir con: `Celular USB (ADB)`** y verificá que el indicador muestre **Celular USB conectado**.
4. Cada clic en **Abrir en celular** o **Abrir siguiente pendiente** abre el chat directo en WhatsApp del celular (`com.whatsapp` o `com.whatsapp.w4b`) y marca el contacto como **Enviado** únicamente si el puente responde `200 OK`.

Ver detalles completos en [`puente-adb/README.md`](puente-adb/README.md).

---

## Variables de entorno (`.env`)

| Variable | Requerida | Por defecto | Descripción |
| --- | :---: | --- | --- |
| `AUTH_USER` | Sí | — | Usuario habilitado para iniciar sesión. |
| `AUTH_PASS` | Sí | — | Contraseña del usuario. |
| `SESSION_SECRET` | Recomendada | Aleatorio en memoria | Clave larga (>= 16 caracteres) para firmar las cookies HMAC-SHA256. |
| `SESSION_TTL_HOURS` | No | `12` | Duración de la sesión en horas (rango permitido: `1` a `720`). |
| `COOKIE_SECURE` | No | `auto` | Atributo `Secure` de la cookie (`auto`, `true` o `false`). |
| `PORT` | No | `8080` | Puerto interno donde escucha Node.js (Docker mapea `8084:8080`). |
| `HOST` | No | `0.0.0.0` | Interfaz de red donde escucha el servidor. |

---

## Seguridad implementada

- **Servidor HTTP endurecido (fail-closed)**:
  - Lista blanca explícita de recursos servibles (`ASSET_MANIFEST`); archivos internos (`.env`, `server/`, `Dockerfile`, etc.) nunca se exponen.
  - Respuestas opacas `404` sin cuerpo ante rutas sospechosas, dotfiles o intentos de *path traversal*.
  - Validación de credenciales en tiempo constante (`crypto.timingSafeEqual`).
  - *Rate limiting* en `/api/login` (máximo 10 intentos fallidos cada 15 minutos por IP).
  - Protección básica anti-CSRF verificando `Sec-Fetch-Site` y cookies `SameSite=Lax`.
  - Cabeceras de seguridad: `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` y `Permissions-Policy`.
- **Contenedor Docker endurecido**:
  - Imagen liviana `node:22-alpine` ejecutada con usuario sin privilegios (`appuser`).
  - Sistema de archivos en modo solo lectura (`read_only: true`), `tmpfs` acotado en `/tmp`, `cap_drop: ALL`, `no-new-privileges: true` y límites de CPU/RAM (`0.50` CPU / `256M` RAM).

---

## Despliegue automático (CI/CD)

El repositorio incluye [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) para desplegar automáticamente al hacer `push` a `main` (o manualmente con `workflow_dispatch`) mediante un **runner `self-hosted`** en el servidor Linux:

1. Actualizá `DEPLOY_DIR` en `.github/workflows/deploy.yml` con la ruta real del repositorio en el servidor.
2. Configurá el secreto `ENV_PROD` en GitHub Actions con el contenido completo del archivo `.env`.
3. En cada despliegue, el workflow sincroniza `origin/main`, escribe `.env` temporalmente con permisos `600`, ejecuta `docker compose up -d --build --remove-orphans`, elimina `.env` del disco mediante `trap` al finalizar y limpia imágenes obsoletas.

---

## Estructura del proyecto

- `index.html` — Panel principal (muestra **Cerrar sesión** cuando se ejecuta detrás de Node/Docker).
- `login.html` y `js/login.js` — Pantalla y lógica de inicio de sesión.
- `styles.css` — Estilos del panel principal y del login.
- `js/templates.js` — 50 variantes predeterminadas, renderizado de plantillas y armado de enlaces de WhatsApp.
- `js/phone.js` — Normalización de números telefónicos argentinos a `549...`.
- `js/excel.js` — Lectura/generación de archivos Excel/CSV y detección flexible de columnas.
- `js/app.js` — Interfaz interactiva, filtros, seguimiento Enviado/Pendiente y persistencia en `localStorage`.
- `vendor/xlsx.full.min.js` — SheetJS empaquetado localmente para funcionar sin internet.
- `server/server.js` — Mini backend Node.js sin dependencias externas (auth, cookies firmadas, headers y hardening HTTP).
- `abrir_app.bat` y `scripts/server.ps1` — Lanzador local para Windows basado en PowerShell sin instalación.
- `puente-adb/` (`iniciar_puente_adb.bat`, `puente_adb.ps1`, `README.md`) — Puente HTTP local (`127.0.0.1:8787`) para abrir chats directamente en un celular Android conectado por USB vía ADB.
- `Dockerfile`, `docker-compose.yml`, `.dockerignore` y `.env.example` — Configuración de contenedor y variables de entorno.
- `.github/workflows/deploy.yml` — Pipeline de despliegue automático con GitHub Actions y Docker Compose.
