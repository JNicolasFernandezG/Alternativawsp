# Puente ADB local Multi-Celular para Windows (`puente-adb`)

Puente HTTP liviano en **PowerShell nativo de Windows** (sin instalar Node.js ni dependencias externas) para que **Alternativawsp** —incluso corriendo en un servidor Linux remoto— pueda abrir chats directamente en **1 o múltiples celulares Android conectados por USB** (hasta 10+ mediante un hub USB con fuente de alimentación propia).

## Requisitos en la PC Windows del operador

- 1 o más celulares Android conectados por cable USB (recomendado: **hub USB 3.0 con alimentación externa** si conectás varios) con **Depuración por USB** activada y autorizada (*Permitir siempre desde esta computadora*).
- En WhatsApp de cada celular: **Ajustes → Chats → activar "Enter para enviar"** (para que el RPA pueda enviar presionando `Enter` en cada ventana).
- **`scrcpy`** instalado (por ejemplo vía WinGet: `winget install Genymobile.scrcpy`), que incluye `adb.exe` y `scrcpy.exe`.
  - Si `adb.exe` / `scrcpy.exe` están en el `PATH`, se usan directamente.
  - Si no, los scripts los buscan automáticamente en `%LOCALAPPDATA%\Microsoft\WinGet\Packages\Genymobile.scrcpy*`.
- **WhatsApp** (`com.whatsapp`) o **WhatsApp Business** (`com.whatsapp.w4b`) instalado en cada celular.

## Cómo usar con múltiples celulares (`1 clic de ronda + N Enter`)

1. Conectá todos los celulares por USB y aceptá **Permitir depuración por USB** en cada pantalla.
2. *(Opcional)* Si querés fijar qué número de serie corresponde exactamente a `CEL_01`, `CEL_02`, etc., copiá `celulares.example.txt` como `celulares.txt` y listá un serial por línea. Si no lo creás, se ordenan automáticamente por serial (`CEL_01`, `CEL_02`, ..., `CEL_NN`) igual en ambos scripts.
3. Hacé doble clic en **`abrir_celulares_scrcpy.bat`**:
   - Abre automáticamente una ventana de `scrcpy` por cada celular conectado en grilla ordenada con título fijo **`CEL_01`**, **`CEL_02`**, ..., **`CEL_NN`**, con `--stay-awake` (evita que se bloqueen durante la espera de 1 hora) y consumo liviano (`720p @ 15fps`).
   - Si ya había ventanas abiertas, solo abre las faltantes.
4. Hacé doble clic en **`iniciar_puente_adb.bat`**:
   - Escucha **solo en local** en `http://127.0.0.1:8787` (nunca en `0.0.0.0`) y muestra la lista ordenada `CEL_01..CEL_NN`.
5. En el navegador, abrí **Alternativawsp**, cargá tu Excel y elegí **Abrir con: `Celular USB (ADB)`**.
6. Verificá que el indicador muestre **Puente activo · N celulares USB conectados**.
7. **Flujo del RPA por cada hora:**
   - Hacé **1 clic en `Abrir ronda (N celulares)`**: toma `N` contactos pendientes distintos y abre el #1 en `CEL_01`, el #2 en `CEL_02`, ..., el #N en `CEL_NN` (nunca abre el mismo contacto en dos celulares; si un celular falla, solo ese contacto vuelve a `Pendiente`).
   - Recorré las ventanas `CEL_01` → `Enter` → pausa 3s → `CEL_02` → `Enter` → pausa 3s ... → `CEL_NN` → `Enter`.
   - Esperá ~1 hora (idealmente con variación aleatoria, ej. 55–70 min) y repetí.
   - *(Si cada celular tiene 2 chips con **WhatsApp Normal + WhatsApp Business**, elegí en **App Android: `Alternar Normal ↔ Business (auto)`** para que el 1.º clic en `Abrir ronda` abra `Normal` en todos los celulares y el 2.º clic cambie solo a `Business`; tu RPA solo repite la misma secuencia dos veces por hora sin tocar el desplegable).*

*(También sigue disponible el botón **Abrir siguiente pendiente** 1 a 1 con rotación automática o seleccionando un celular específico en **Celular (1 a 1)**.)*

## Endpoints locales (`http://127.0.0.1:8787`)

- **`GET /health`**: ejecuta `adb devices -l`, ordena determinísticamente los celulares autorizados como `CEL_01..CEL_NN` y devuelve:
  ```json
  {
    "ok": true,
    "adbFound": true,
    "adbPath": "C:\\...\\adb.exe",
    "devices": [
      { "serial": "R58N...", "state": "device", "authorized": true, "label": "CEL_01", "model": "SM A145M" }
    ],
    "authorizedCount": 1,
    "nextSerial": "R58N...",
    "nextLabel": "CEL_01"
  }
  ```
- **`POST /open`**: abre 1 chat en un celular específico (`serial`) o rotando automáticamente (`"auto"`):
  ```json
  {
    "phone": "5491122334455",
    "text": "Hola Juan Pérez, ¿cómo estás?",
    "package": "com.whatsapp",
    "serial": "auto"
  }
  ```
- **`POST /open-round`**: abre **1 contacto distinto en cada celular conectado** (`CEL_01` a `CEL_NN`) en una sola llamada:
  ```json
  {
    "package": "com.whatsapp",
    "items": [
      { "id": "c_0_...", "phone": "5491122334455", "text": "Mensaje para contacto 1" },
      { "id": "c_1_...", "phone": "5491133445566", "text": "Mensaje para contacto 2" }
    ]
  }
  ```
  - Ejecuta `adb -s <serial> shell am start ...` únicamente sobre el celular asignado a cada contacto.
  - Devuelve `openedCount`, `failedCount` y el detalle por contacto en `results` para que la web marque como `Enviado` solo los exitosos y devuelva a `Pendiente` cualquier fallo.
- **`POST /reset-turn`**: reinicia el contador de rotación 1 a 1 a `CEL_01`.

## Solución de problemas

- **Puente ADB desconectado**: dejá abierta la ventana de `iniciar_puente_adb.bat` mientras usás la app.
- **Celular no autorizado (`unauthorized`)**: desbloqueá el celular y tocá **Permitir** en el aviso de Depuración por USB (marcá *"Permitir siempre desde esta computadora"*).
- **Cambiar el puerto por defecto (`8787`)**: podés iniciar `iniciar_puente_adb.bat -Port 8790` y actualizar la URL en el campo **Puente local** de la web (`http://127.0.0.1:8790`).
