# Puente ADB local para Windows (`puente-adb`)

Puente HTTP liviano en **PowerShell nativo de Windows** (sin instalar Node.js ni dependencias externas) para que **Alternativawsp** —incluso corriendo en un servidor Linux remoto— pueda abrir chats directamente en el **WhatsApp del celular Android conectado por USB** en la PC del operador.

## Requisitos en la PC Windows del operador

- Celular Android conectado por cable USB con **Depuración por USB** activada y autorizada.
- **`scrcpy`** instalado (por ejemplo vía WinGet: `winget install Genymobile.scrcpy`), que incluye `adb.exe`.
  - Si `adb.exe` está en el `PATH`, se usa directamente.
  - Si no está en el `PATH`, el puente lo busca automáticamente en `%LOCALAPPDATA%\Microsoft\WinGet\Packages\Genymobile.scrcpy*\scrcpy-win64*\adb.exe`.
- **WhatsApp** (`com.whatsapp`) o **WhatsApp Business** (`com.whatsapp.w4b`) instalado en el celular.

## Cómo usar junto con `scrcpy`

1. Conectá el celular por USB y aceptá el cartel **Permitir depuración por USB** en la pantalla del teléfono.
2. *(Opcional, recomendado)* Abrí **`scrcpy`** en Windows para ver y controlar la pantalla del celular desde la PC:
   ```powershell
   scrcpy
   ```
3. Hacé doble clic en **`iniciar_puente_adb.bat`** (o ejecutá `powershell -ExecutionPolicy Bypass -File .\puente_adb.ps1`).
   - Queda escuchando **solo en local** en `http://127.0.0.1:8787` (nunca en `0.0.0.0`).
   - En la consola te muestra si detectó `adb.exe` y el serial del celular conectado.
4. En el navegador, abrí **Alternativawsp**, cargá tu Excel y elegí en **Abrir con:** la opción **`Celular USB (ADB)`**.
5. Verificá que el indicador muestre **Puente activo · Celular USB conectado** (punto verde).
6. Hacé clic en **Abrir en celular** o **Abrir siguiente pendiente**: el chat se abre directamente en el WhatsApp del teléfono con el mensaje precargado y solo se marca como **Enviado** si el puente responde `200 OK`.

## Endpoints locales (`http://127.0.0.1:8787`)

- **`GET /health`**: ejecuta `adb devices` y devuelve:
  ```json
  {
    "ok": true,
    "adbFound": true,
    "adbPath": "C:\\...\\adb.exe",
    "devices": [{ "serial": "...", "state": "device", "authorized": true }],
    "authorizedCount": 1
  }
  ```
- **`POST /open`**: recibe JSON:
  ```json
  {
    "phone": "5491122334455",
    "text": "Hola Juan Pérez, ¿cómo estás?\nTe escribimos de Asistodo.",
    "package": "com.whatsapp"
  }
  ```
  - Valida `phone` (`^\d{8,16}$`) y lista blanca de `package` (`com.whatsapp` o `com.whatsapp.w4b`).
  - Codifica `text` con percent-encoding UTF-8 estricto (RFC 3986) para preservar tildes, `ñ`, comillas, signos `¿?`, `&` y saltos de línea (`%0A`) sin romper `adb shell`.
  - Ejecuta `adb -s <serial> shell am start -a android.intent.action.VIEW -p <package> -d '<url>'`.
  - Devuelve `200 OK` si abrió el chat, o `400` / `503` con detalle si falta el celular o está sin autorizar.

## Solución de problemas

- **Puente ADB desconectado**: dejá abierta la ventana de `iniciar_puente_adb.bat` mientras usás la app.
- **Celular no autorizado (`unauthorized`)**: desbloqueá el celular y tocá **Permitir** en el aviso de Depuración por USB (marcá *"Permitir siempre desde esta computadora"*).
- **Cambiar el puerto por defecto (`8787`)**: podés iniciar `iniciar_puente_adb.bat -Port 8790` y actualizar la URL en el campo **Puente local** de la web (`http://127.0.0.1:8790`).
