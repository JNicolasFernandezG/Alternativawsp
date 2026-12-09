# Alternativawsp · Generador wa.me para Asistodo

Aplicación web local (sin servidor, sin Docker ni instalación) para cargar un archivo Excel de contactos y preparar enlaces directos `https://wa.me/...` con variantes de mensajes elegidas automáticamente.

## Cómo usar

1. Hacé doble clic en **`abrir_app.bat`** (levanta un servidor local en `http://127.0.0.1:4173` usando PowerShell nativo de Windows, sin instalar nada, y abre el navegador automáticamente).
   - *(También podés abrir [`index.html`](index.html) directo con doble clic, pero con `abrir_app.bat` Chrome/Edge te permite marcar "Permitir siempre abrir WhatsApp" una sola vez para usar con RPA).*
2. Arrastrá o seleccioná un archivo `.xlsx`, `.xls` o `.csv` que incluya las columnas **`apellido`**, **`nombre`** y **`telefono`** (sin importar el orden, las mayúsculas/tildes ni si hay otras columnas extra).
3. La app:
   - Detecta automáticamente las 3 columnas e ignora el resto.
   - Normaliza los teléfonos de Argentina al formato `549...` (limpiando `+`, espacios, guiones, `0` inicial y `15`).
   - Asigna al azar una de las **50 variantes** de mensaje a cada contacto (sin repetir dos seguidas) completando `{{nombre}}` y `{{apellido}}`.
   - Genera el enlace `wa.me` listo para abrir.
4. Hacé clic en **Abrir WhatsApp** en cada fila (o usá **Abrir siguiente pendiente**) para abrir el chat con el mensaje precargado y marcar automáticamente el contacto como **Enviado**.

## Estructura

- `index.html` — Panel principal (incluye botón **Cerrar sesión** cuando se sirve con Docker/Node).
- `login.html` y `js/login.js` — Pantalla de inicio de sesión.
- `styles.css` — Estilos del panel y del login.
- `js/templates.js` — 50 variantes predeterminadas (sin `{{documento}}`), renderizado y armado de `wa.me`.
- `js/phone.js` — Normalización de números telefónicos argentinos a `549...`.
- `js/excel.js` — Lectura de archivos Excel/CSV y detección flexible de columnas.
- `js/app.js` — Interfaz interactiva, filtros, seguimiento Enviado/Pendiente y persistencia en `localStorage`.
- `vendor/xlsx.full.min.js` — SheetJS incluido localmente para funcionar 100% offline.
- `server/server.js` — Servidor Node.js sin dependencias externas con login por `.env`, cookies `HttpOnly` firmadas (HMAC-SHA256), headers de seguridad y rate limit ante intentos fallidos.
- `Dockerfile`, `docker-compose.yml` y `.env.example` — Empaquetado en contenedor `node:22-alpine` sin root escuchando en el puerto `8084`.

## Despliegue con Docker (puerto 8084)

1. Copiá `.env.example` a `.env` (o editá el `.env` existente) con `AUTH_USER`, `AUTH_PASS` y un `SESSION_SECRET` aleatorio.
2. Levantá el contenedor:

```bash
docker compose up -d --build
```

La app queda escuchando en `http://<host>:8084` (redirige a `/login` si no hay sesión activa y responde `200 ok` en `/healthz` para el healthcheck).

- Si el Nginx de entrada (router/proxy reverso) corre en la **misma máquina**, podés cambiar el mapeo en `docker-compose.yml` a `"127.0.0.1:8084:8080"`.
- Cuando el Nginx de entrada sirve HTTPS y reenvía el header `X-Forwarded-Proto: https`, la cookie de sesión activa automáticamente el flag `Secure` (`COOKIE_SECURE=auto`).
