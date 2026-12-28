(function () {
  'use strict';

  var STORAGE_BATCH_KEY = 'asistodo_wame_batch_v1';
  var STORAGE_VARIANTS_KEY = 'asistodo_wame_variants_v3';
  var STORAGE_OPEN_MODE_KEY = 'asistodo_wame_open_mode_v1';
  var STORAGE_ADB_URL_KEY = 'asistodo_wame_adb_url_v1';
  var STORAGE_ADB_PACKAGE_KEY = 'asistodo_wame_adb_pkg_v1';
  var STORAGE_ADB_ALT_NEXT_KEY = 'asistodo_wame_adb_alt_next_v1';
  var STORAGE_ADB_DEVICE_KEY = 'asistodo_wame_adb_device_v1';

  var DEFAULT_ADB_URL = 'http://127.0.0.1:8787';
  var DEFAULT_ADB_PACKAGE = 'com.whatsapp';
  var ALLOWED_ADB_PACKAGES = ['com.whatsapp', 'com.whatsapp.w4b', 'alternate'];
  var ADB_HEALTH_POLL_MS = 10000;
  var ADB_REQUEST_TIMEOUT_MS = 15000;

  var Templates = window.AsistodoTemplates;
  var Phone = window.AsistodoPhone;
  var Excel = window.AsistodoExcel;

  var state = {
    serverMode: false,
    revision: 0,
    connectedClients: 1,
    variants: loadStoredVariants(),
    batch: loadStoredBatch(),
    activity: [],
    openMode: loadStoredOpenMode(),
    adbUrl: loadStoredAdbUrl(),
    adbPackage: loadStoredAdbPackage(),
    adbAlternateNext: loadStoredAdbAltNext(),
    adbDevice: loadStoredAdbDevice(),
    adbDevices: [],
    adbNextLabel: '',
    adbLastRound: [],
    adbLastRoundPkg: '',
    adbStatus: {
      level: 'idle',
      text: 'Verificando puente ADB...',
      detail: ''
    },
    adbBusy: false,
    adbRoundBusy: false,
    adbBusyItemId: null,
    filter: 'all',
    search: ''
  };

  var eventSource = null;
  var claimingNext = false;

  // DOM references
  var el = {
    alertBanner: document.getElementById('alertBanner'),
    fileInput: document.getElementById('fileInput'),
    uploadSection: document.getElementById('uploadSection'),
    dropzone: document.getElementById('dropzone'),
    workspaceSection: document.getElementById('workspaceSection'),

    liveBadge: document.getElementById('liveBadge'),
    liveBadgeText: document.getElementById('liveBadgeText'),

    fileNameLabel: document.getElementById('fileNameLabel'),
    sheetNameBadge: document.getElementById('sheetNameBadge'),
    detectedColsLabel: document.getElementById('detectedColsLabel'),

    statTotal: document.getElementById('statTotal'),
    statPending: document.getElementById('statPending'),
    statSent: document.getElementById('statSent'),
    statError: document.getElementById('statError'),
    progressBar: document.getElementById('progressBar'),
    progressText: document.getElementById('progressText'),

    openModeSelect: document.getElementById('openModeSelect'),
    adbPanel: document.getElementById('adbPanel'),
    adbStatusDot: document.getElementById('adbStatusDot'),
    adbStatusText: document.getElementById('adbStatusText'),
    adbStatusDetail: document.getElementById('adbStatusDetail'),
    btnAdbCheck: document.getElementById('btnAdbCheck'),
    adbDeviceSelect: document.getElementById('adbDeviceSelect'),
    adbUrlInput: document.getElementById('adbUrlInput'),
    adbPackageSelect: document.getElementById('adbPackageSelect'),
    adbRoundSummary: document.getElementById('adbRoundSummary'),
    searchInput: document.getElementById('searchInput'),
    btnOpenRound: document.getElementById('btnOpenRound'),
    btnOpenNext: document.getElementById('btnOpenNext'),
    contactsTbody: document.getElementById('contactsTbody'),
    emptyFilterState: document.getElementById('emptyFilterState'),

    activitySection: document.getElementById('activitySection'),
    activityCountBadge: document.getElementById('activityCountBadge'),
    activityLatestText: document.getElementById('activityLatestText'),
    activityList: document.getElementById('activityList'),

    btnSampleExcel: document.getElementById('btnSampleExcel'),
    btnOpenTemplates: document.getElementById('btnOpenTemplates'),
    btnLogout: document.getElementById('btnLogout'),
    variantCountBadge: document.getElementById('variantCountBadge'),
    btnReloadFile: document.getElementById('btnReloadFile'),
    btnRerollPending: document.getElementById('btnRerollPending'),
    btnClearBatch: document.getElementById('btnClearBatch'),

    templatesModal: document.getElementById('templatesModal'),
    templatesTextarea: document.getElementById('templatesTextarea'),
    modalVariantCount: document.getElementById('modalVariantCount'),
    btnCloseModal: document.getElementById('btnCloseModal'),
    btnCancelModal: document.getElementById('btnCancelModal'),
    btnSaveTemplates: document.getElementById('btnSaveTemplates'),
    btnStripDoc: document.getElementById('btnStripDoc'),
    btnRestoreDefaults: document.getElementById('btnRestoreDefaults'),

    toast: document.getElementById('toast')
  };

  var toastTimer = null;
  var adbPollTimer = null;

  function loadStoredOpenMode() {
    try {
      var mode = localStorage.getItem(STORAGE_OPEN_MODE_KEY);
      if (mode === 'desktop' || mode === 'wame' || mode === 'web' || mode === 'adb') {
        return mode;
      }
    } catch (_) {
      // Ignore storage errors
    }
    return 'wame';
  }

  function saveStoredOpenMode() {
    try {
      localStorage.setItem(STORAGE_OPEN_MODE_KEY, state.openMode);
    } catch (_) {
      // Ignore storage errors
    }
  }

  function normalizeAdbUrl(rawUrl) {
    var val = String(rawUrl || '').trim();
    if (!val) return DEFAULT_ADB_URL;
    if (!/^https?:\/\//i.test(val)) {
      val = 'http://' + val;
    }
    try {
      var parsed = new URL(val);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return null;
      }
      if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
        return null;
      }
      return parsed.origin;
    } catch (_) {
      return null;
    }
  }

  function loadStoredAdbUrl() {
    try {
      var stored = localStorage.getItem(STORAGE_ADB_URL_KEY);
      var normalized = normalizeAdbUrl(stored);
      if (normalized) return normalized;
    } catch (_) {
      // Ignore storage errors
    }
    return DEFAULT_ADB_URL;
  }

  function saveStoredAdbUrl() {
    try {
      localStorage.setItem(STORAGE_ADB_URL_KEY, state.adbUrl);
    } catch (_) {
      // Ignore storage errors
    }
  }

  function loadStoredAdbPackage() {
    try {
      var pkg = localStorage.getItem(STORAGE_ADB_PACKAGE_KEY);
      if (ALLOWED_ADB_PACKAGES.indexOf(pkg) !== -1) {
        return pkg;
      }
    } catch (_) {
      // Ignore storage errors
    }
    return DEFAULT_ADB_PACKAGE;
  }

  function saveStoredAdbPackage() {
    try {
      localStorage.setItem(STORAGE_ADB_PACKAGE_KEY, state.adbPackage);
    } catch (_) {
      // Ignore storage errors
    }
  }

  function loadStoredAdbAltNext() {
    try {
      var pkg = localStorage.getItem(STORAGE_ADB_ALT_NEXT_KEY);
      if (pkg === 'com.whatsapp' || pkg === 'com.whatsapp.w4b') {
        return pkg;
      }
    } catch (_) {
      // Ignore storage errors
    }
    return 'com.whatsapp';
  }

  function saveStoredAdbAltNext() {
    try {
      localStorage.setItem(STORAGE_ADB_ALT_NEXT_KEY, state.adbAlternateNext);
    } catch (_) {
      // Ignore storage errors
    }
  }

  function resolveTargetAdbPackage() {
    if (state.adbPackage === 'alternate') {
      return state.adbAlternateNext === 'com.whatsapp.w4b' ? 'com.whatsapp.w4b' : 'com.whatsapp';
    }
    return state.adbPackage === 'com.whatsapp.w4b' ? 'com.whatsapp.w4b' : 'com.whatsapp';
  }

  function formatAdbPackageShort(pkg) {
    return pkg === 'com.whatsapp.w4b' ? 'Business' : 'Normal';
  }

  function advanceAdbAlternatePackage(usedPkg) {
    if (state.adbPackage !== 'alternate') return;
    state.adbAlternateNext = usedPkg === 'com.whatsapp' ? 'com.whatsapp.w4b' : 'com.whatsapp';
    saveStoredAdbAltNext();
  }

  function loadStoredAdbDevice() {
    try {
      var dev = localStorage.getItem(STORAGE_ADB_DEVICE_KEY);
      if (dev && /^[A-Za-z0-9._:-]+$/.test(dev)) {
        return dev;
      }
    } catch (_) {
      // Ignore storage errors
    }
    return 'auto';
  }

  function saveStoredAdbDevice() {
    try {
      localStorage.setItem(STORAGE_ADB_DEVICE_KEY, state.adbDevice || 'auto');
    } catch (_) {
      // Ignore storage errors
    }
  }

  function loadStoredVariants() {
    try {
      var raw = localStorage.getItem(STORAGE_VARIANTS_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch (_) {
      // Ignore storage errors
    }
    return Templates.DEFAULT_VARIANTS.slice();
  }

  function saveStoredVariants() {
    if (state.serverMode) return;
    try {
      localStorage.setItem(STORAGE_VARIANTS_KEY, JSON.stringify(state.variants));
    } catch (_) {
      // Ignore storage errors
    }
  }

  function loadStoredBatch() {
    try {
      var raw = localStorage.getItem(STORAGE_BATCH_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.items)) {
          return parsed;
        }
      }
    } catch (_) {
      // Ignore storage errors
    }
    return null;
  }

  function saveStoredBatch() {
    if (state.serverMode) return;
    try {
      if (state.batch) {
        localStorage.setItem(STORAGE_BATCH_KEY, JSON.stringify(state.batch));
      } else {
        localStorage.removeItem(STORAGE_BATCH_KEY);
      }
    } catch (_) {
      // Ignore storage errors
    }
  }

  function showToast(message) {
    el.toast.textContent = message;
    el.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.toast.classList.add('hidden');
    }, 2800);
  }

  function showAlert(message) {
    if (!message) {
      el.alertBanner.textContent = '';
      el.alertBanner.classList.add('hidden');
      return;
    }
    el.alertBanner.textContent = message;
    el.alertBanner.classList.remove('hidden');
  }

  function formatTime(isoString) {
    if (!isoString) return '';
    try {
      var d = new Date(isoString);
      return d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch (_) {
      return '';
    }
  }

  function formatShortTime(isoString) {
    if (!isoString) return '';
    try {
      var d = new Date(isoString);
      return d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
    } catch (_) {
      return '';
    }
  }

  function apiFetch(url, options) {
    var opts = Object.assign({
      credentials: 'same-origin',
      headers: {
        'Accept': 'application/json'
      }
    }, options || {});

    if (opts.body && typeof opts.body === 'object' && !(opts.body instanceof FormData)) {
      opts.headers = Object.assign({}, opts.headers, {
        'Content-Type': 'application/json'
      });
      opts.body = JSON.stringify(opts.body);
    }

    return fetch(url, opts).then(function (res) {
      if (res.status === 401) {
        window.location.replace('/login');
        throw new Error('SESSION_EXPIRED');
      }
      if (!res.ok) {
        return res.json().catch(function () { return {}; }).then(function (errBody) {
          throw new Error((errBody && errBody.error) || ('Error del servidor (' + res.status + ')'));
        });
      }
      return res.json();
    });
  }

  function setLiveBadgeState(connected, clientsCount) {
    if (!el.liveBadge || !state.serverMode) return;
    el.liveBadge.classList.remove('hidden');
    if (typeof clientsCount === 'number' && clientsCount >= 1) {
      state.connectedClients = clientsCount;
    }

    if (connected) {
      el.liveBadge.classList.remove('reconnecting');
      el.liveBadgeText.textContent = state.connectedClients > 1
        ? 'En vivo · ' + state.connectedClients + ' PCs'
        : 'En vivo';
    } else {
      el.liveBadge.classList.add('reconnecting');
      el.liveBadgeText.textContent = 'Reconectando...';
    }
  }

  function prependActivity(entry) {
    if (!entry || !entry.id) return;
    var exists = state.activity.some(function (a) { return a.id === entry.id; });
    if (exists) return;
    state.activity.unshift(entry);
    if (state.activity.length > 30) {
      state.activity = state.activity.slice(0, 30);
    }
  }

  function applyServerFullState(data) {
    if (!data) return;
    if (typeof data.revision === 'number') {
      state.revision = data.revision;
    }
    if (Array.isArray(data.variants) && data.variants.length > 0) {
      state.variants = data.variants;
    } else {
      state.variants = Templates.DEFAULT_VARIANTS.slice();
    }
    state.batch = data.batch || null;
    state.activity = Array.isArray(data.activity) ? data.activity : [];
    if (typeof data.clients === 'number') {
      setLiveBadgeState(true, data.clients);
    }
    renderAll();
  }

  function fetchServerState() {
    if (!state.serverMode) return Promise.resolve();
    return apiFetch('/api/state', { method: 'GET' })
      .then(function (data) {
        applyServerFullState(data);
      })
      .catch(function (err) {
        if (err && err.message !== 'SESSION_EXPIRED') {
          showAlert('No se pudo sincronizar con el servidor: ' + err.message);
        }
      });
  }

  function connectSse() {
    if (!state.serverMode || typeof window.EventSource === 'undefined') return;
    if (eventSource) {
      try { eventSource.close(); } catch (_) {}
      eventSource = null;
    }

    eventSource = new EventSource('/api/events');

    eventSource.addEventListener('ready', function (evt) {
      var payload = {};
      try { payload = JSON.parse(evt.data || '{}'); } catch (_) {}
      setLiveBadgeState(true, payload.clients);
      if (typeof payload.revision === 'number' && payload.revision > state.revision) {
        fetchServerState();
      }
    });

    eventSource.addEventListener('presence', function (evt) {
      try {
        var payload = JSON.parse(evt.data || '{}');
        setLiveBadgeState(true, payload.clients);
      } catch (_) {}
    });

    eventSource.addEventListener('item_updated', function (evt) {
      var payload;
      try { payload = JSON.parse(evt.data || '{}'); } catch (_) { return; }

      if (typeof payload.revision === 'number' && payload.revision <= state.revision) {
        return;
      }

      if (typeof payload.revision === 'number') {
        state.revision = payload.revision;
      }

      var updated = payload.item;
      if (updated && state.batch && Array.isArray(state.batch.items)) {
        var idx = state.batch.items.findIndex(function (x) { return x.id === updated.id; });
        if (idx !== -1) {
          state.batch.items[idx] = updated;
        } else {
          fetchServerState();
          return;
        }
      }

      if (payload.activityEntry) {
        prependActivity(payload.activityEntry);
        showToast(payload.activityEntry.summary);
      }

      renderAll();

      if (updated) {
        var rowEl = document.querySelector('tr[data-id="' + updated.id + '"]');
        if (rowEl) {
          rowEl.classList.add('row-highlight');
        }
      }
    });

    eventSource.addEventListener('state_refresh', function (evt) {
      var payload = {};
      try { payload = JSON.parse(evt.data || '{}'); } catch (_) {}

      if (typeof payload.revision === 'number' && payload.revision <= state.revision) {
        return;
      }

      if (payload.activityEntry && payload.activityEntry.summary) {
        showToast(payload.activityEntry.summary);
      }
      fetchServerState();
    });

    eventSource.onerror = function () {
      setLiveBadgeState(false);
    };
  }

  function buildContactItem(rawContact, index, prevVariantIndex) {
    var phoneInfo = Phone.normalizeArgentinaPhone(rawContact.telefonoRaw);
    var variantIndex = Templates.pickRandomIndex(state.variants.length, prevVariantIndex);
    var template = state.variants[variantIndex] || '';
    var message = Templates.renderMessage(template, rawContact);
    var waUrl = phoneInfo.valid ? Templates.buildWaMeUrl(phoneInfo.normalized, message) : '';

    return {
      id: 'c_' + index + '_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
      excelRow: rawContact.excelRow,
      nombre: rawContact.nombre,
      apellido: rawContact.apellido,
      telefonoRaw: rawContact.telefonoRaw,
      phoneValid: phoneInfo.valid,
      phoneNormalized: phoneInfo.normalized,
      phoneNote: phoneInfo.note || '',
      phoneReason: phoneInfo.reason || '',
      variantIndex: variantIndex,
      message: message,
      waUrl: waUrl,
      status: phoneInfo.valid ? 'pending' : 'error',
      sentAt: null
    };
  }

  function handleFile(file) {
    if (!file) return;
    showAlert('');

    var reader = new FileReader();
    reader.onload = function (evt) {
      try {
        var result = Excel.parseWorkbook(evt.target.result, file.name);
        if (result.contacts.length === 0) {
          showAlert('El archivo se leyó correctamente pero no contiene filas de contactos.');
          return;
        }

        var prevVariant = -1;
        var items = result.contacts.map(function (contact, idx) {
          var item = buildContactItem(contact, idx, prevVariant);
          prevVariant = item.variantIndex;
          return item;
        });

        var newBatch = {
          fileName: result.fileName,
          sheetName: result.sheetName,
          detectedColumns: result.detectedColumns,
          loadedAt: new Date().toISOString(),
          items: items
        };

        state.filter = 'all';
        state.search = '';
        state.adbLastRound = [];
        el.searchInput.value = '';

        if (state.serverMode) {
          apiFetch('/api/batch', {
            method: 'POST',
            body: newBatch
          }).then(function (resp) {
            if (typeof resp.revision === 'number') state.revision = resp.revision;
            state.batch = resp.batch;
            if (resp.activityEntry) prependActivity(resp.activityEntry);
            renderAll();
            showToast('Se cargaron ' + items.length + ' contactos (sincronizado con todas las PCs).');
          }).catch(function (err) {
            if (err && err.message !== 'SESSION_EXPIRED') {
              showAlert('No se pudo guardar la lista en el servidor: ' + err.message);
            }
          });
        } else {
          state.batch = newBatch;
          saveStoredBatch();
          renderAll();
          showToast('Se cargaron ' + items.length + ' contactos desde ' + result.fileName);
        }
      } catch (err) {
        showAlert(err && err.message ? err.message : 'No se pudo leer el archivo Excel.');
      } finally {
        el.fileInput.value = '';
      }
    };

    reader.onerror = function () {
      showAlert('Ocurrió un error al leer el archivo seleccionado.');
      el.fileInput.value = '';
    };

    reader.readAsArrayBuffer(file);
  }

  function rerollItemVariant(itemId) {
    if (!state.batch) return;
    var item = state.batch.items.find(function (x) { return x.id === itemId; });
    if (!item) return;

    var nextIdx = Templates.pickRandomIndex(state.variants.length, item.variantIndex);
    var nextMessage = Templates.renderMessage(state.variants[nextIdx], item);
    var nextWaUrl = item.phoneValid ? Templates.buildWaMeUrl(item.phoneNormalized, nextMessage) : '';

    if (state.serverMode) {
      apiFetch('/api/items/' + encodeURIComponent(item.id), {
        method: 'PATCH',
        body: {
          variantIndex: nextIdx,
          message: nextMessage,
          waUrl: nextWaUrl
        }
      }).then(function (resp) {
        if (typeof resp.revision === 'number') state.revision = resp.revision;
        if (resp.item) {
          var pos = state.batch.items.findIndex(function (x) { return x.id === resp.item.id; });
          if (pos !== -1) state.batch.items[pos] = resp.item;
        }
        if (resp.activityEntry) prependActivity(resp.activityEntry);
        renderAll();
      }).catch(function (err) {
        if (err && err.message !== 'SESSION_EXPIRED') {
          showToast('Error al cambiar variante: ' + err.message);
        }
      });
      return;
    }

    item.variantIndex = nextIdx;
    item.message = nextMessage;
    item.waUrl = nextWaUrl;
    saveStoredBatch();
    renderAll();
  }

  function rerollAllPending() {
    if (!state.batch) return;
    var prev = -1;
    var updates = [];

    state.batch.items.forEach(function (item) {
      if (item.status === 'pending') {
        var nextIdx = Templates.pickRandomIndex(state.variants.length, prev);
        prev = nextIdx;
        var nextMessage = Templates.renderMessage(state.variants[nextIdx], item);
        var nextWaUrl = item.phoneValid ? Templates.buildWaMeUrl(item.phoneNormalized, nextMessage) : '';
        updates.push({
          id: item.id,
          variantIndex: nextIdx,
          message: nextMessage,
          waUrl: nextWaUrl
        });
        if (!state.serverMode) {
          item.variantIndex = nextIdx;
          item.message = nextMessage;
          item.waUrl = nextWaUrl;
        }
      }
    });

    if (updates.length === 0) {
      showToast('No hay contactos pendientes para re-sortear.');
      return;
    }

    if (state.serverMode) {
      apiFetch('/api/batch/reroll', {
        method: 'POST',
        body: { updates: updates }
      }).then(function (resp) {
        if (typeof resp.revision === 'number') state.revision = resp.revision;
        if (resp.batch) state.batch = resp.batch;
        if (resp.activityEntry) prependActivity(resp.activityEntry);
        renderAll();
        showToast('Se re-sortearon las variantes de ' + (resp.count || updates.length) + ' pendientes.');
      }).catch(function (err) {
        if (err && err.message !== 'SESSION_EXPIRED') {
          showToast('Error al re-sortear: ' + err.message);
        }
      });
      return;
    }

    saveStoredBatch();
    renderAll();
    showToast('Se re-sortearon las variantes de ' + updates.length + ' pendientes.');
  }

  function updateItemStatusOnServer(itemId, nextStatus, keepalive) {
    return apiFetch('/api/items/' + encodeURIComponent(itemId), {
      method: 'PATCH',
      keepalive: Boolean(keepalive),
      body: { status: nextStatus }
    }).then(function (resp) {
      if (typeof resp.revision === 'number') state.revision = resp.revision;
      if (resp.item && state.batch) {
        var pos = state.batch.items.findIndex(function (x) { return x.id === resp.item.id; });
        if (pos !== -1) state.batch.items[pos] = resp.item;
      }
      if (resp.activityEntry) prependActivity(resp.activityEntry);
      renderAll();
    }).catch(function (err) {
      if (err && err.message !== 'SESSION_EXPIRED') {
        showToast('Error al actualizar estado: ' + err.message);
        fetchServerState();
      }
    });
  }

  function markItemSent(itemId) {
    if (!state.batch) return;
    var item = state.batch.items.find(function (x) { return x.id === itemId; });
    if (!item || !item.phoneValid) return;

    item.status = 'sent';
    item.sentAt = new Date().toISOString();

    if (state.serverMode) {
      renderAll();
      updateItemStatusOnServer(itemId, 'sent', true);
      return;
    }

    saveStoredBatch();
    renderAll();
  }

  function toggleItemStatus(itemId) {
    if (!state.batch) return;
    var item = state.batch.items.find(function (x) { return x.id === itemId; });
    if (!item || !item.phoneValid) return;

    var nextStatus = item.status === 'sent' ? 'pending' : 'sent';

    if (state.serverMode) {
      updateItemStatusOnServer(itemId, nextStatus, false);
      return;
    }

    if (nextStatus === 'pending') {
      item.status = 'pending';
      item.sentAt = null;
    } else {
      item.status = 'sent';
      item.sentAt = new Date().toISOString();
    }
    saveStoredBatch();
    renderAll();
  }

  function getItemActionUrl(item) {
    if (!item || !item.phoneValid) return '';
    return Templates.buildWhatsAppUrl(item.phoneNormalized, item.message, state.openMode);
  }

  function setAdbStatus(level, text, detail) {
    state.adbStatus = {
      level: level || 'idle',
      text: text || '',
      detail: detail || ''
    };
    renderAdbPanel();
  }

  function renderAdbPanel() {
    if (!el.adbPanel) return;

    var isAdb = state.openMode === 'adb';
    el.adbPanel.classList.toggle('hidden', !isAdb);
    if (!isAdb) return;

    if (el.adbUrlInput && document.activeElement !== el.adbUrlInput) {
      el.adbUrlInput.value = state.adbUrl;
    }
    if (el.adbPackageSelect) {
      el.adbPackageSelect.value = state.adbPackage;
    }
    if (el.adbDeviceSelect) {
      var prevVal = state.adbDevice || 'auto';
      el.adbDeviceSelect.innerHTML = '';

      var autoOpt = document.createElement('option');
      autoOpt.value = 'auto';
      autoOpt.textContent = state.adbDevices.length > 1 && state.adbNextLabel
        ? ('Rotar automáticamente (sig: ' + state.adbNextLabel + ')')
        : 'Rotar automáticamente';
      el.adbDeviceSelect.appendChild(autoOpt);

      var foundSelected = prevVal === 'auto';
      state.adbDevices.forEach(function (dev, idx) {
        var opt = document.createElement('option');
        opt.value = dev.serial;
        var label = dev.label || ('CEL_' + String(idx + 1).padStart(2, '0'));
        var desc = label + (dev.model ? (' · ' + dev.model) : '') + ' (' + dev.serial + ')';
        opt.textContent = desc;
        el.adbDeviceSelect.appendChild(opt);
        if (dev.serial === prevVal) {
          foundSelected = true;
        }
      });

      if (!foundSelected && prevVal !== 'auto') {
        var offlineOpt = document.createElement('option');
        offlineOpt.value = prevVal;
        offlineOpt.textContent = prevVal + ' (desconectado)';
        el.adbDeviceSelect.appendChild(offlineOpt);
      }

      el.adbDeviceSelect.value = prevVal;
    }

    if (el.adbStatusDot) {
      el.adbStatusDot.className = 'adb-dot adb-dot-' + state.adbStatus.level;
    }
    if (el.adbStatusText) {
      el.adbStatusText.textContent = state.adbStatus.text;
    }
    if (el.adbStatusDetail) {
      el.adbStatusDetail.textContent = state.adbStatus.detail;
    }

    if (el.adbRoundSummary) {
      if (!state.adbLastRound || state.adbLastRound.length === 0) {
        el.adbRoundSummary.classList.add('hidden');
        el.adbRoundSummary.innerHTML = '';
      } else {
        el.adbRoundSummary.classList.remove('hidden');
        el.adbRoundSummary.innerHTML = '';

        var titleSpan = document.createElement('span');
        titleSpan.className = 'adb-round-title';
        titleSpan.textContent = state.adbLastRoundPkg
          ? ('Última ronda (' + formatAdbPackageShort(state.adbLastRoundPkg) + '):')
          : 'Última ronda:';
        el.adbRoundSummary.appendChild(titleSpan);

        state.adbLastRound.forEach(function (entry) {
          var chip = document.createElement('span');
          chip.className = entry.ok ? 'adb-round-chip' : 'adb-round-chip adb-round-chip-err';
          var who = entry.name || entry.phone || '';
          var prefix = entry.label || entry.serial || 'Cel';
          chip.textContent = entry.ok
            ? (prefix + ' → ' + who)
            : (prefix + ' ✗ ' + who);
          if (entry.error) {
            chip.title = entry.error;
          }
          el.adbRoundSummary.appendChild(chip);
        });
      }
    }
  }

  function fetchWithTimeout(url, options, timeoutMs) {
    if (typeof AbortController === 'undefined') {
      return fetch(url, options);
    }
    var controller = new AbortController();
    var timer = setTimeout(function () {
      controller.abort();
    }, timeoutMs || ADB_REQUEST_TIMEOUT_MS);

    var merged = Object.assign({}, options, { signal: controller.signal });
    return fetch(url, merged).finally(function () {
      clearTimeout(timer);
    });
  }

  function formatAdbDevicesSummary(authorized) {
    if (!authorized || authorized.length === 0) return '';
    return authorized.map(function (d, idx) {
      var lbl = d.label || ('CEL_' + String(idx + 1).padStart(2, '0'));
      return d.model ? (lbl + ' (' + d.model + ')') : (lbl + ' (' + d.serial + ')');
    }).join(' · ');
  }

  function checkAdbHealth(showFeedback) {
    if (state.openMode !== 'adb') return Promise.resolve(null);

    if (showFeedback) {
      setAdbStatus('idle', 'Verificando puente ADB...', state.adbUrl);
    }

    return fetchWithTimeout(state.adbUrl + '/health', {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit'
    }, 6000)
      .then(function (res) {
        return res.json().catch(function () { return null; }).then(function (data) {
          return { ok: res.ok, data: data };
        });
      })
      .then(function (result) {
        var data = result.data;
        if (!result.ok || !data) {
          state.adbDevices = [];
          state.adbNextLabel = '';
          setAdbStatus('error', 'Puente ADB con error', 'Respuesta inválida desde ' + state.adbUrl);
          renderStats();
          return null;
        }

        if (!data.adbFound) {
          state.adbDevices = [];
          state.adbNextLabel = '';
          setAdbStatus('error', 'Puente activo · ADB no encontrado', data.error || 'Verificá scrcpy / adb.exe en Windows');
          renderStats();
          return data;
        }

        var devices = Array.isArray(data.devices) ? data.devices : [];
        var authorized = devices.filter(function (d) {
          return d && (d.authorized === true || d.state === 'device');
        });
        var unauthorized = devices.filter(function (d) {
          return d && d.state === 'unauthorized';
        });

        state.adbDevices = authorized;
        state.adbNextLabel = data.nextLabel || (authorized[0] && (authorized[0].label || 'CEL_01')) || '';

        if (authorized.length > 0) {
          var summary = formatAdbDevicesSummary(authorized);
          var title = authorized.length === 1
            ? 'Puente activo · 1 celular USB conectado'
            : ('Puente activo · ' + authorized.length + ' celulares USB conectados');
          setAdbStatus('ok', title, summary);
        } else if (unauthorized.length > 0) {
          setAdbStatus(
            'warn',
            'Puente activo · Celular no autorizado',
            'Aceptá "Permitir depuración por USB" en la pantalla del teléfono.'
          );
        } else {
          setAdbStatus(
            'warn',
            'Puente activo · Sin celular USB',
            'Conectá el celular por cable USB con Depuración USB activada.'
          );
        }
        renderStats();
        return data;
      })
      .catch(function () {
        state.adbDevices = [];
        state.adbNextLabel = '';
        setAdbStatus(
          'error',
          'Puente ADB desconectado',
          'Iniciá puente-adb\\iniciar_puente_adb.bat en esta PC (' + state.adbUrl + ')'
        );
        renderStats();
        return null;
      });
  }

  function syncAdbPolling() {
    if (adbPollTimer) {
      clearInterval(adbPollTimer);
      adbPollTimer = null;
    }
    if (state.openMode === 'adb') {
      checkAdbHealth(true);
      adbPollTimer = setInterval(function () {
        if (state.openMode === 'adb' && !document.hidden && !state.adbBusy && !state.adbRoundBusy) {
          checkAdbHealth(false);
        }
      }, ADB_HEALTH_POLL_MS);
    }
  }

  function revertClaimedItemsOnServer(itemIds) {
    if (!state.serverMode || !Array.isArray(itemIds) || itemIds.length === 0) {
      return Promise.resolve();
    }
    var chain = Promise.resolve();
    itemIds.forEach(function (id) {
      chain = chain.then(function () {
        return updateItemStatusOnServer(id, 'pending', false);
      });
    });
    return chain;
  }

  function openWhatsAppViaAdb(item, shouldScroll, preClaimed) {
    if (!item || !item.phoneValid || !item.phoneNormalized) return;
    if (state.adbBusy || state.adbRoundBusy) {
      showToast('Esperá a que termine de abrirse el chat actual en el celular.');
      return;
    }

    state.adbBusy = true;
    state.adbBusyItemId = item.id;
    showAlert('');
    renderStats();
    renderTable();

    var targetPkg = resolveTargetAdbPackage();

    fetchWithTimeout(state.adbUrl + '/open', {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        phone: item.phoneNormalized,
        text: item.message,
        package: targetPkg,
        serial: state.adbDevice || 'auto'
      })
    }, ADB_REQUEST_TIMEOUT_MS)
      .then(function (res) {
        return res.json().catch(function () { return null; }).then(function (data) {
          return { ok: res.ok, status: res.status, data: data };
        });
      })
      .then(function (result) {
        state.adbBusy = false;
        state.adbBusyItemId = null;

        if (result.ok && result.data && result.data.ok !== false) {
          if (result.data.nextLabel) {
            state.adbNextLabel = result.data.nextLabel;
          }
          if (state.adbPackage === 'alternate') {
            var firstSerial = state.adbDevices && state.adbDevices[0] ? state.adbDevices[0].serial : '';
            var wrappedCycle = !firstSerial ||
              state.adbDevices.length <= 1 ||
              (state.adbDevice && state.adbDevice !== 'auto') ||
              (result.data.nextSerial && result.data.nextSerial === firstSerial);
            if (wrappedCycle) {
              advanceAdbAlternatePackage(targetPkg);
            }
          }
          var usedLabel = result.data.label || result.data.device || 'celular';
          if (state.adbDevices.length <= 1 && result.data.device) {
            setAdbStatus('ok', 'Puente activo · 1 celular USB conectado', usedLabel + ' (' + result.data.device + ')');
          } else {
            renderAdbPanel();
          }

          if (!preClaimed) {
            markItemSent(item.id);
          } else {
            renderAll();
          }

          if (shouldScroll) {
            highlightRow(item.id);
          }

          var fullName = (item.nombre + ' ' + item.apellido).trim() || item.phoneNormalized;
          var pkgLabel = state.adbPackage === 'alternate' ? (' [' + formatAdbPackageShort(targetPkg) + ']') : '';
          showToast('Chat abierto en ' + usedLabel + pkgLabel + ' para ' + fullName);
          return;
        }

        var errMsg = (result.data && result.data.error)
          ? result.data.error
          : ('El puente ADB respondió con error (HTTP ' + result.status + ').');
        showAlert('No se pudo abrir en el celular USB: ' + errMsg);
        showToast(errMsg);
        var rollback = preClaimed ? revertClaimedItemsOnServer([item.id]) : Promise.resolve();
        rollback.finally(function () {
          renderAll();
          checkAdbHealth(false);
        });
      })
      .catch(function (err) {
        state.adbBusy = false;
        state.adbBusyItemId = null;
        var isTimeout = err && err.name === 'AbortError';
        var msg = isTimeout
          ? ('El puente ADB en ' + state.adbUrl + ' tardó demasiado en responder.')
          : ('No se pudo conectar con el puente ADB en ' + state.adbUrl + '. Verificá que iniciar_puente_adb.bat esté abierto en tu PC.');
        showAlert(msg);
        showToast('Puente ADB sin respuesta.');
        var rollback = preClaimed ? revertClaimedItemsOnServer([item.id]) : Promise.resolve();
        rollback.finally(function () {
          renderAll();
          checkAdbHealth(false);
        });
      });
  }

  function claimMultiplePendingOnServer(count) {
    var claimed = [];
    var chain = Promise.resolve();

    function claimOne() {
      return apiFetch('/api/items/claim-next', {
        method: 'POST',
        body: {}
      }).then(function (resp) {
        if (typeof resp.revision === 'number') state.revision = resp.revision;
        if (!resp.item) return false;
        var item = resp.item;
        if (state.batch && Array.isArray(state.batch.items)) {
          var pos = state.batch.items.findIndex(function (x) { return x.id === item.id; });
          if (pos !== -1) state.batch.items[pos] = item;
        }
        if (resp.activityEntry) prependActivity(resp.activityEntry);
        claimed.push(item);
        return true;
      });
    }

    var exhausted = false;
    for (var i = 0; i < count; i++) {
      chain = chain.then(function () {
        if (exhausted) return;
        return claimOne().then(function (gotOne) {
          if (!gotOne) exhausted = true;
        });
      });
    }

    return chain.then(function () {
      return claimed;
    });
  }

  function openRoundViaAdb() {
    if (!state.batch || state.openMode !== 'adb' || state.adbBusy || state.adbRoundBusy || claimingNext) {
      return;
    }

    var localPending = state.batch.items.filter(function (item) {
      return item.status === 'pending' && item.phoneValid && item.phoneNormalized;
    });
    if (localPending.length === 0) {
      showToast('No quedan contactos pendientes válidos.');
      return;
    }

    state.adbRoundBusy = true;
    state.adbBusy = true;
    showAlert('');
    renderStats();
    renderTable();

    function unlockRound() {
      state.adbRoundBusy = false;
      state.adbBusy = false;
      renderAll();
    }

    checkAdbHealth(false).then(function (healthData) {
      if (!healthData || !healthData.adbFound) {
        showAlert('No se pudo iniciar la ronda: verificá que puente-adb\\iniciar_puente_adb.bat esté activo en esta PC.');
        showToast('Puente ADB no disponible.');
        unlockRound();
        return;
      }

      var authorized = state.adbDevices || [];
      if (authorized.length === 0) {
        showAlert('No hay celulares Android autorizados conectados por USB para iniciar la ronda.');
        showToast('Sin celulares USB conectados.');
        unlockRound();
        return;
      }

      var freshPending = state.batch.items.filter(function (item) {
        return item.status === 'pending' && item.phoneValid && item.phoneNormalized;
      });
      if (freshPending.length === 0) {
        showToast('No quedan contactos pendientes válidos.');
        unlockRound();
        return;
      }

      var targetCount = Math.min(authorized.length, freshPending.length);
      var preparePromise = state.serverMode
        ? claimMultiplePendingOnServer(targetCount)
        : Promise.resolve(freshPending.slice(0, targetCount));

      return preparePromise.then(function (roundItems) {
        if (!roundItems || roundItems.length === 0) {
          showToast('No quedan contactos pendientes válidos.');
          unlockRound();
          return;
        }

        var itemById = {};
        roundItems.forEach(function (it) {
          itemById[it.id] = it;
        });

        var targetPkg = resolveTargetAdbPackage();
        var payload = {
          package: targetPkg,
          items: roundItems.map(function (it) {
            return {
              id: it.id,
              phone: it.phoneNormalized,
              text: it.message
            };
          })
        };

        var roundTimeoutMs = Math.min(120000, Math.max(25000, roundItems.length * 10000));

        return fetchWithTimeout(state.adbUrl + '/open-round', {
          method: 'POST',
          mode: 'cors',
          credentials: 'omit',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(payload)
        }, roundTimeoutMs)
          .then(function (res) {
            return res.json().catch(function () { return null; }).then(function (data) {
              return { ok: res.ok, status: res.status, data: data };
            });
          })
          .then(function (result) {
            var data = result.data;
            if (!data || !Array.isArray(data.results)) {
              var errText = (data && data.error)
                ? data.error
                : ('El puente ADB no soporta /open-round o devolvió error (HTTP ' + result.status + '). Reiniciá iniciar_puente_adb.bat con la versión actualizada.');
              showAlert('Error en la ronda ADB: ' + errText);
              showToast('Error al abrir la ronda.');
              return revertClaimedItemsOnServer(roundItems.map(function (x) { return x.id; })).finally(function () {
                unlockRound();
                checkAdbHealth(false);
              });
            }

            var handledIds = {};
            var failedIds = [];
            var summaryEntries = [];
            var okLabels = [];
            var firstOpenedId = null;
            var nowIso = new Date().toISOString();

            data.results.forEach(function (r) {
              var it = itemById[r.id];
              var fullName = it ? ((it.nombre + ' ' + it.apellido).trim() || it.phoneNormalized) : (r.phone || '');
              if (r.id) handledIds[r.id] = true;

              if (r.ok) {
                if (!firstOpenedId && r.id) firstOpenedId = r.id;
                if (r.label) okLabels.push(r.label);
                if (!state.serverMode && it) {
                  it.status = 'sent';
                  it.sentAt = nowIso;
                }
                summaryEntries.push({
                  label: r.label || r.serial || 'CEL',
                  serial: r.serial || '',
                  name: fullName,
                  phone: r.phone || '',
                  ok: true,
                  error: ''
                });
              } else {
                if (r.id) failedIds.push(r.id);
                summaryEntries.push({
                  label: r.label || r.serial || 'CEL',
                  serial: r.serial || '',
                  name: fullName,
                  phone: r.phone || '',
                  ok: false,
                  error: r.error || 'Error al abrir WhatsApp'
                });
              }
            });

            // Reversion defensiva si algun contacto reclamado no vino en results
            roundItems.forEach(function (it) {
              if (!handledIds[it.id]) {
                failedIds.push(it.id);
              }
            });

            if (!state.serverMode) {
              saveStoredBatch();
            }

            state.adbLastRound = summaryEntries;
            state.adbLastRoundPkg = targetPkg;
            state.adbNextLabel = (state.adbDevices[0] && state.adbDevices[0].label) || 'CEL_01';

            var openedCount = okLabels.length;
            var failedCount = failedIds.length;
            if (openedCount > 0) {
              advanceAdbAlternatePackage(targetPkg);
            }

            return revertClaimedItemsOnServer(failedIds).finally(function () {
              unlockRound();
              if (firstOpenedId) {
                highlightRow(firstOpenedId);
              }
              var pkgTag = formatAdbPackageShort(targetPkg);
              if (openedCount > 0 && failedCount === 0) {
                var rangeText = okLabels.length > 1
                  ? (okLabels[0] + ' a ' + okLabels[okLabels.length - 1])
                  : okLabels[0];
                showToast('Ronda ' + pkgTag + ' lista: ' + openedCount + '/' + roundItems.length + ' (' + rangeText + '). Presioná Enter en cada ventana.');
              } else if (openedCount > 0) {
                showAlert('Ronda ' + pkgTag + ' parcial: se abrieron ' + openedCount + ' de ' + roundItems.length + ' celulares. Los ' + failedCount + ' con error volvieron a Pendiente.');
                showToast('Ronda parcial: ' + openedCount + ' OK, ' + failedCount + ' con error.');
              } else {
                showAlert('No se pudo abrir ningún chat en la ronda (' + pkgTag + '). Verificá que los celulares estén desbloqueados con WhatsApp instalado.');
                showToast('La ronda falló en todos los celulares.');
              }
            });
          })
          .catch(function (err) {
            var isTimeout = err && err.name === 'AbortError';
            var msg = isTimeout
              ? ('La ronda en ' + state.adbUrl + ' tardó demasiado en responder.')
              : ('No se pudo conectar con el puente ADB en ' + state.adbUrl + '.');
            showAlert(msg);
            showToast('Error de conexión con puente ADB.');
            return revertClaimedItemsOnServer(roundItems.map(function (x) { return x.id; })).finally(function () {
              unlockRound();
              checkAdbHealth(false);
            });
          });
      });
    }).catch(function (err) {
      if (err && err.message !== 'SESSION_EXPIRED') {
        showAlert('Error al preparar la ronda: ' + err.message);
        showToast('Error al preparar la ronda.');
      }
      unlockRound();
    });
  }

  function openWhatsAppForItem(item) {
    if (state.openMode === 'adb') {
      openWhatsAppViaAdb(item, false, false);
      return;
    }

    var url = getItemActionUrl(item);
    if (!url) return;

    if (state.openMode === 'desktop') {
      var link = document.createElement('a');
      link.href = url;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return;
    }

    var win = window.open(url, '_blank', 'noopener,noreferrer');
    if (!win) {
      var a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  }

  function highlightRow(itemId) {
    var rowEl = document.querySelector('tr[data-id="' + itemId + '"]');
    if (rowEl) {
      rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      rowEl.classList.add('row-highlight');
    }
  }

  function openNextPending() {
    if (!state.batch || claimingNext || state.adbBusy || state.adbRoundBusy) return;
    var localNext = state.batch.items.find(function (item) {
      return item.status === 'pending' && item.phoneValid && item.phoneNormalized;
    });

    if (!localNext) {
      showToast('No quedan contactos pendientes válidos.');
      return;
    }

    if (state.openMode === 'adb' && !state.serverMode) {
      openWhatsAppViaAdb(localNext, true, false);
      return;
    }

    if (state.serverMode) {
      claimingNext = true;
      el.btnOpenNext.disabled = true;
      if (el.btnOpenRound) el.btnOpenRound.disabled = true;

      apiFetch('/api/items/claim-next', {
        method: 'POST',
        body: { preferredId: localNext.id }
      }).then(function (resp) {
        if (typeof resp.revision === 'number') state.revision = resp.revision;
        if (!resp.item) {
          fetchServerState();
          showToast('No quedan contactos pendientes válidos.');
          return;
        }

        var claimed = resp.item;
        var pos = state.batch.items.findIndex(function (x) { return x.id === claimed.id; });
        if (pos !== -1) state.batch.items[pos] = claimed;
        if (resp.activityEntry) prependActivity(resp.activityEntry);

        if (state.openMode === 'adb') {
          openWhatsAppViaAdb(claimed, true, true);
          return;
        }

        openWhatsAppForItem(claimed);
        renderAll();
        highlightRow(claimed.id);

        var fullName = (claimed.nombre + ' ' + claimed.apellido).trim() || claimed.phoneNormalized;
        showToast('WhatsApp preparado para ' + fullName);
      }).catch(function (err) {
        if (err && err.message !== 'SESSION_EXPIRED') {
          showToast('Error al tomar el siguiente contacto: ' + err.message);
          fetchServerState();
        }
      }).finally(function () {
        claimingNext = false;
        renderStats();
      });
      return;
    }

    openWhatsAppForItem(localNext);
    localNext.status = 'sent';
    localNext.sentAt = new Date().toISOString();
    saveStoredBatch();
    renderAll();
    highlightRow(localNext.id);

    var fullName = (localNext.nombre + ' ' + localNext.apellido).trim() || localNext.phoneNormalized;
    showToast('WhatsApp preparado para ' + fullName);
  }

  function copyText(text, label) {
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        showToast(label + ' copiado al portapapeles.');
      }).catch(function () {
        fallbackCopy(text, label);
      });
    } else {
      fallbackCopy(text, label);
    }
  }

  function fallbackCopy(text, label) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(label + ' copiado al portapapeles.');
    } catch (_) {
      showToast('No se pudo copiar automáticamente.');
    }
    document.body.removeChild(ta);
  }

  function getFilteredItems() {
    if (!state.batch) return [];
    var query = state.search.trim().toLowerCase();

    return state.batch.items.filter(function (item) {
      if (state.filter !== 'all' && item.status !== state.filter) {
        return false;
      }
      if (!query) return true;

      var haystack = [
        item.nombre,
        item.apellido,
        item.telefonoRaw,
        item.phoneNormalized,
        item.message
      ].join(' ').toLowerCase();

      return haystack.indexOf(query) !== -1;
    });
  }

  function renderStats() {
    var items = state.batch ? state.batch.items : [];
    var total = items.length;
    var pending = 0;
    var sent = 0;
    var errors = 0;

    items.forEach(function (item) {
      if (item.status === 'pending') pending += 1;
      else if (item.status === 'sent') sent += 1;
      else errors += 1;
    });

    el.statTotal.textContent = String(total);
    el.statPending.textContent = String(pending);
    el.statSent.textContent = String(sent);
    el.statError.textContent = String(errors);

    var validTotal = pending + sent;
    var pct = validTotal > 0 ? Math.round((sent / validTotal) * 100) : 0;
    el.progressBar.style.width = pct + '%';
    el.progressText.textContent = sent + ' de ' + validTotal + ' válidos enviados (' + pct + '%)';

    el.btnOpenNext.disabled = pending === 0 || claimingNext || state.adbBusy || state.adbRoundBusy;
    if (state.adbRoundBusy) {
      el.btnOpenNext.textContent = 'Ronda en curso...';
    } else if (state.adbBusy) {
      el.btnOpenNext.textContent = 'Abriendo en celular...';
    } else {
      el.btnOpenNext.textContent = pending > 0
        ? 'Abrir siguiente pendiente (' + pending + ')'
        : 'Todos los pendientes enviados';
    }

    if (el.btnOpenRound) {
      var isAdb = state.openMode === 'adb';
      el.btnOpenRound.classList.toggle('hidden', !isAdb);
      if (isAdb) {
        var devCount = state.adbDevices ? state.adbDevices.length : 0;
        var roundCount = Math.min(devCount, pending);
        var altPrefix = state.adbPackage === 'alternate'
          ? (' · ' + formatAdbPackageShort(resolveTargetAdbPackage()))
          : '';
        el.btnOpenRound.disabled = roundCount === 0 || claimingNext || state.adbBusy || state.adbRoundBusy;
        if (state.adbRoundBusy) {
          el.btnOpenRound.textContent = 'Abriendo ronda...';
        } else if (devCount === 0) {
          el.btnOpenRound.textContent = 'Abrir ronda (sin celulares)';
        } else if (pending === 0) {
          el.btnOpenRound.textContent = 'Abrir ronda (0 pendientes)';
        } else if (roundCount === 1) {
          el.btnOpenRound.textContent = 'Abrir ronda' + altPrefix + ' (1 celular)';
        } else {
          el.btnOpenRound.textContent = 'Abrir ronda' + altPrefix + ' (' + roundCount + ' celulares)';
        }
      }
    }
  }

  function renderFilterPills() {
    var pills = document.querySelectorAll('.filter-pill');
    pills.forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-filter') === state.filter);
    });
  }

  function renderTable() {
    var filtered = getFilteredItems();
    el.contactsTbody.innerHTML = '';

    if (filtered.length === 0) {
      el.emptyFilterState.classList.remove('hidden');
      return;
    }
    el.emptyFilterState.classList.add('hidden');

    var fragment = document.createDocumentFragment();
    var allItems = state.batch.items;

    filtered.forEach(function (item) {
      var position = allItems.indexOf(item) + 1;
      var tr = document.createElement('tr');
      tr.setAttribute('data-id', item.id);
      if (item.status === 'sent') tr.classList.add('row-sent');
      if (item.status === 'error') tr.classList.add('row-error');

      // #
      var tdNum = document.createElement('td');
      tdNum.className = 'col-num';
      tdNum.textContent = String(position);
      tr.appendChild(tdNum);

      // Contacto
      var tdContact = document.createElement('td');
      tdContact.className = 'col-contact';
      var nameDiv = document.createElement('div');
      nameDiv.className = 'contact-name';
      var fullName = (item.nombre + ' ' + item.apellido).trim();
      nameDiv.textContent = fullName || '(Sin nombre ni apellido)';
      tdContact.appendChild(nameDiv);

      var metaDiv = document.createElement('div');
      metaDiv.className = 'contact-meta';
      metaDiv.textContent = 'Fila Excel #' + item.excelRow;
      tdContact.appendChild(metaDiv);
      tr.appendChild(tdContact);

      // Teléfono
      var tdPhone = document.createElement('td');
      tdPhone.className = 'col-phone';
      if (item.phoneValid) {
        var normDiv = document.createElement('div');
        normDiv.className = 'phone-normalized';
        normDiv.textContent = Phone.formatDisplayPhone(item.phoneNormalized);
        normDiv.title = 'wa.me/' + item.phoneNormalized;
        tdPhone.appendChild(normDiv);

        var rawDiv = document.createElement('div');
        rawDiv.className = 'phone-raw';
        rawDiv.textContent = 'wa.me/' + item.phoneNormalized;
        tdPhone.appendChild(rawDiv);

        if (item.phoneNote) {
          var noteDiv = document.createElement('div');
          noteDiv.className = 'phone-note';
          noteDiv.textContent = item.phoneNote;
          tdPhone.appendChild(noteDiv);
        }
      } else {
        var errDiv = document.createElement('div');
        errDiv.className = 'phone-error';
        errDiv.textContent = item.phoneReason || 'Teléfono inválido';
        tdPhone.appendChild(errDiv);

        if (item.telefonoRaw) {
          var rawErr = document.createElement('div');
          rawErr.className = 'phone-raw';
          rawErr.textContent = 'Original: ' + item.telefonoRaw;
          tdPhone.appendChild(rawErr);
        }
      }
      tr.appendChild(tdPhone);

      // Mensaje
      var tdMsg = document.createElement('td');
      tdMsg.className = 'col-msg';
      var msgDiv = document.createElement('div');
      msgDiv.className = 'msg-text';
      msgDiv.textContent = item.message;
      tdMsg.appendChild(msgDiv);

      var msgFooter = document.createElement('div');
      msgFooter.className = 'msg-footer';

      var vTag = document.createElement('span');
      vTag.className = 'variant-tag';
      vTag.textContent = 'Variante #' + (item.variantIndex + 1);
      msgFooter.appendChild(vTag);

      var rerollBtn = document.createElement('button');
      rerollBtn.type = 'button';
      rerollBtn.className = 'icon-btn';
      rerollBtn.title = 'Cambiar variante al azar';
      rerollBtn.setAttribute('aria-label', 'Cambiar variante al azar');
      rerollBtn.textContent = '↻';
      rerollBtn.addEventListener('click', function () {
        rerollItemVariant(item.id);
      });
      msgFooter.appendChild(rerollBtn);

      if (item.phoneValid) {
        var copyLinkBtn = document.createElement('button');
        copyLinkBtn.type = 'button';
        copyLinkBtn.className = 'icon-btn';
        copyLinkBtn.title = 'Copiar enlace wa.me';
        copyLinkBtn.setAttribute('aria-label', 'Copiar enlace wa.me');
        copyLinkBtn.textContent = '🔗';
        copyLinkBtn.addEventListener('click', function () {
          copyText(item.waUrl, 'Enlace wa.me');
        });
        msgFooter.appendChild(copyLinkBtn);
      }

      tdMsg.appendChild(msgFooter);
      tr.appendChild(tdMsg);

      // Estado
      var tdStatus = document.createElement('td');
      tdStatus.className = 'col-status';
      var statusBtn = document.createElement('button');
      statusBtn.type = 'button';
      if (item.status === 'sent') {
        statusBtn.className = 'status-badge status-sent';
        statusBtn.textContent = 'Enviado';
        statusBtn.title = 'Clic para marcar como pendiente';
        statusBtn.addEventListener('click', function () {
          toggleItemStatus(item.id);
        });
      } else if (item.status === 'pending') {
        statusBtn.className = 'status-badge status-pending';
        statusBtn.textContent = 'Pendiente';
        statusBtn.title = 'Clic para marcar como enviado';
        statusBtn.addEventListener('click', function () {
          toggleItemStatus(item.id);
        });
      } else {
        statusBtn.className = 'status-badge status-error';
        statusBtn.textContent = 'Error';
        statusBtn.disabled = true;
      }
      tdStatus.appendChild(statusBtn);

      if (item.sentAt) {
        var timeSpan = document.createElement('span');
        timeSpan.className = 'status-time';
        timeSpan.textContent = formatShortTime(item.sentAt);
        tdStatus.appendChild(timeSpan);
      }
      tr.appendChild(tdStatus);

      // Acción
      var tdAction = document.createElement('td');
      tdAction.className = 'col-action';
      var stack = document.createElement('div');
      stack.className = 'action-stack';

      if (item.phoneValid) {
        if (state.openMode === 'adb') {
          var adbBtn = document.createElement('button');
          adbBtn.type = 'button';
          adbBtn.className = item.status === 'sent'
            ? 'btn btn-whatsapp-outline btn-sm'
            : 'btn btn-whatsapp btn-sm';
          adbBtn.disabled = state.adbBusy;
          if (state.adbBusy && state.adbBusyItemId === item.id) {
            adbBtn.textContent = 'Abriendo...';
          } else {
            adbBtn.textContent = item.status === 'sent' ? 'Volver a abrir' : 'Abrir en celular';
          }
          adbBtn.addEventListener('click', function () {
            openWhatsAppViaAdb(item, false);
          });
          stack.appendChild(adbBtn);
        } else {
          var waLink = document.createElement('a');
          waLink.href = getItemActionUrl(item);
          if (state.openMode !== 'desktop') {
            waLink.target = '_blank';
            waLink.rel = 'noopener noreferrer';
          }
          waLink.className = item.status === 'sent'
            ? 'btn btn-whatsapp-outline btn-sm'
            : 'btn btn-whatsapp btn-sm';
          waLink.textContent = item.status === 'sent' ? 'Volver a abrir' : 'Abrir WhatsApp';
          waLink.addEventListener('click', function (e) {
            if (!e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) {
              e.preventDefault();
              openWhatsAppForItem(item);
            }
            markItemSent(item.id);
          });
          stack.appendChild(waLink);
        }
      } else {
        var disabledSpan = document.createElement('span');
        disabledSpan.className = 'contact-meta';
        disabledSpan.textContent = 'Corregir en Excel';
        stack.appendChild(disabledSpan);
      }

      tdAction.appendChild(stack);
      tr.appendChild(tdAction);

      fragment.appendChild(tr);
    });

    el.contactsTbody.appendChild(fragment);
  }

  function renderActivity() {
    if (!el.activitySection) return;
    if (!state.serverMode || !state.activity || state.activity.length === 0) {
      el.activitySection.classList.add('hidden');
      return;
    }

    el.activitySection.classList.remove('hidden');
    el.activityCountBadge.textContent = String(state.activity.length);
    el.activityLatestText.textContent = 'Último evento: ' + formatTime(state.activity[0].createdAt);

    el.activityList.innerHTML = '';
    var fragment = document.createDocumentFragment();

    state.activity.forEach(function (entry) {
      var li = document.createElement('li');
      li.className = 'activity-item';
      if (entry.eventType === 'item_sent') li.classList.add('activity-sent');
      else if (entry.eventType === 'item_pending') li.classList.add('activity-pending');
      else if (entry.eventType === 'batch_loaded' || entry.eventType === 'batch_cleared') li.classList.add('activity-batch');

      var timeSpan = document.createElement('span');
      timeSpan.className = 'activity-time';
      timeSpan.textContent = formatTime(entry.createdAt);
      li.appendChild(timeSpan);

      var textSpan = document.createElement('span');
      textSpan.className = 'activity-text';
      textSpan.textContent = entry.summary;
      li.appendChild(textSpan);

      fragment.appendChild(li);
    });

    el.activityList.appendChild(fragment);
  }

  function renderAll() {
    el.variantCountBadge.textContent = String(state.variants.length);
    if (el.openModeSelect) {
      el.openModeSelect.value = state.openMode;
    }

    renderActivity();

    if (!state.batch) {
      el.uploadSection.classList.remove('hidden');
      el.workspaceSection.classList.add('hidden');
      return;
    }

    el.uploadSection.classList.add('hidden');
    el.workspaceSection.classList.remove('hidden');

    el.fileNameLabel.textContent = state.batch.fileName;
    el.sheetNameBadge.textContent = 'Hoja: ' + state.batch.sheetName;

    var cols = state.batch.detectedColumns || {};
    el.detectedColsLabel.textContent =
      'Columnas detectadas → Nombre: "' + (cols.nombre || 'nombre') +
      '" · Apellido: "' + (cols.apellido || 'apellido') +
      '" · Teléfono: "' + (cols.telefono || 'telefono') + '"';

    renderStats();
    renderFilterPills();
    renderAdbPanel();
    renderTable();
  }

  // Modal helpers
  function updateModalVariantCount() {
    var list = Templates.parseVariants(el.templatesTextarea.value);
    el.modalVariantCount.textContent = list.length + (list.length === 1 ? ' variante detectada' : ' variantes detectadas');
  }

  function openTemplatesModal() {
    el.templatesTextarea.value = Templates.serializeVariants(state.variants);
    updateModalVariantCount();
    el.templatesModal.classList.remove('hidden');
    el.templatesTextarea.focus();
  }

  function closeTemplatesModal() {
    el.templatesModal.classList.add('hidden');
  }

  function saveTemplatesFromModal() {
    var parsed = Templates.parseVariants(el.templatesTextarea.value).map(Templates.stripDocumentoPlaceholder).filter(Boolean);
    if (parsed.length === 0) {
      showToast('Ingresá al menos una variante de mensaje.');
      return;
    }

    var pendingUpdates = [];
    if (state.batch) {
      var prev = -1;
      state.batch.items.forEach(function (item) {
        if (item.status === 'pending') {
          var nextIdx = Templates.pickRandomIndex(parsed.length, prev);
          prev = nextIdx;
          var nextMsg = Templates.renderMessage(parsed[nextIdx], item);
          var nextWaUrl = item.phoneValid ? Templates.buildWaMeUrl(item.phoneNormalized, nextMsg) : '';
          pendingUpdates.push({
            id: item.id,
            variantIndex: nextIdx,
            message: nextMsg,
            waUrl: nextWaUrl
          });
          if (!state.serverMode) {
            item.variantIndex = nextIdx;
            item.message = nextMsg;
            item.waUrl = nextWaUrl;
          }
        }
      });
    }

    if (state.serverMode) {
      apiFetch('/api/variants', {
        method: 'PUT',
        body: {
          variants: parsed,
          pendingUpdates: pendingUpdates
        }
      }).then(function (resp) {
        if (typeof resp.revision === 'number') state.revision = resp.revision;
        state.variants = resp.variants || parsed;
        if (resp.batch) state.batch = resp.batch;
        if (resp.activityEntry) prependActivity(resp.activityEntry);
        closeTemplatesModal();
        renderAll();
        showToast('Se guardaron ' + state.variants.length + ' variantes para todas las PCs.');
      }).catch(function (err) {
        if (err && err.message !== 'SESSION_EXPIRED') {
          showToast('Error al guardar variantes: ' + err.message);
        }
      });
      return;
    }

    state.variants = parsed;
    saveStoredVariants();
    saveStoredBatch();
    closeTemplatesModal();
    renderAll();
    showToast('Se guardaron ' + parsed.length + ' variantes.');
  }

  // Event listeners
  el.dropzone.addEventListener('click', function () {
    el.fileInput.click();
  });

  el.dropzone.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      el.fileInput.click();
    }
  });

  el.dropzone.addEventListener('dragover', function (e) {
    e.preventDefault();
    el.dropzone.classList.add('dragover');
  });

  el.dropzone.addEventListener('dragleave', function () {
    el.dropzone.classList.remove('dragover');
  });

  el.dropzone.addEventListener('drop', function (e) {
    e.preventDefault();
    el.dropzone.classList.remove('dragover');
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFile(e.dataTransfer.files[0]);
    }
  });

  el.fileInput.addEventListener('change', function (e) {
    if (e.target.files && e.target.files.length > 0) {
      handleFile(e.target.files[0]);
    }
  });

  el.btnReloadFile.addEventListener('click', function () {
    el.fileInput.click();
  });

  el.btnRerollPending.addEventListener('click', rerollAllPending);

  el.btnClearBatch.addEventListener('click', function () {
    if (!state.batch) return;

    if (state.serverMode) {
      apiFetch('/api/batch', { method: 'DELETE' }).then(function (resp) {
        if (typeof resp.revision === 'number') state.revision = resp.revision;
        state.batch = null;
        state.adbLastRound = [];
        if (resp.activityEntry) prependActivity(resp.activityEntry);
        showAlert('');
        renderAll();
        showToast('Lista limpiada en todas las PCs.');
      }).catch(function (err) {
        if (err && err.message !== 'SESSION_EXPIRED') {
          showToast('Error al limpiar la lista: ' + err.message);
        }
      });
      return;
    }

    state.batch = null;
    state.adbLastRound = [];
    saveStoredBatch();
    showAlert('');
    renderAll();
    showToast('Lista limpiada.');
  });

  el.btnSampleExcel.addEventListener('click', function () {
    Excel.downloadSampleExcel();
  });

  el.btnOpenNext.addEventListener('click', openNextPending);

  if (el.btnOpenRound) {
    el.btnOpenRound.addEventListener('click', openRoundViaAdb);
  }

  if (el.openModeSelect) {
    el.openModeSelect.addEventListener('change', function (e) {
      state.openMode = e.target.value || 'wame';
      saveStoredOpenMode();
      renderStats();
      renderAdbPanel();
      renderTable();
      syncAdbPolling();
    });
  }

  if (el.btnAdbCheck) {
    el.btnAdbCheck.addEventListener('click', function () {
      checkAdbHealth(true);
    });
  }

  if (el.adbDeviceSelect) {
    el.adbDeviceSelect.addEventListener('change', function (e) {
      var val = String(e.target.value || 'auto').trim();
      if (val !== 'auto' && !/^[A-Za-z0-9._:-]+$/.test(val)) {
        val = 'auto';
      }
      state.adbDevice = val;
      saveStoredAdbDevice();
    });
  }

  if (el.adbUrlInput) {
    el.adbUrlInput.addEventListener('change', function () {
      var normalized = normalizeAdbUrl(el.adbUrlInput.value);
      if (!normalized) {
        el.adbUrlInput.value = state.adbUrl;
        showToast('URL inválida. Usá http://127.0.0.1:8787 o http://localhost:PUERTO.');
        return;
      }
      state.adbUrl = normalized;
      el.adbUrlInput.value = normalized;
      saveStoredAdbUrl();
      checkAdbHealth(true);
    });
  }

  if (el.adbPackageSelect) {
    el.adbPackageSelect.addEventListener('change', function (e) {
      var pkg = e.target.value;
      if (ALLOWED_ADB_PACKAGES.indexOf(pkg) !== -1) {
        state.adbPackage = pkg;
        saveStoredAdbPackage();
        renderStats();
        renderAdbPanel();
      }
    });
  }

  el.searchInput.addEventListener('input', function (e) {
    state.search = e.target.value || '';
    renderTable();
  });

  document.querySelectorAll('.filter-pill').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.filter = btn.getAttribute('data-filter') || 'all';
      renderFilterPills();
      renderTable();
    });
  });

  // Modal events
  el.btnOpenTemplates.addEventListener('click', openTemplatesModal);
  el.btnCloseModal.addEventListener('click', closeTemplatesModal);
  el.btnCancelModal.addEventListener('click', closeTemplatesModal);
  el.btnSaveTemplates.addEventListener('click', saveTemplatesFromModal);

  el.templatesTextarea.addEventListener('input', updateModalVariantCount);

  el.btnStripDoc.addEventListener('click', function () {
    var list = Templates.parseVariants(el.templatesTextarea.value).map(Templates.stripDocumentoPlaceholder).filter(Boolean);
    el.templatesTextarea.value = Templates.serializeVariants(list);
    updateModalVariantCount();
    showToast('Se quitaron las referencias a {{documento}}.');
  });

  el.btnRestoreDefaults.addEventListener('click', function () {
    el.templatesTextarea.value = Templates.serializeVariants(Templates.DEFAULT_VARIANTS);
    updateModalVariantCount();
    showToast('Se cargaron las ' + Templates.DEFAULT_VARIANTS.length + ' variantes originales.');
  });

  el.templatesModal.addEventListener('click', function (e) {
    if (e.target === el.templatesModal) {
      closeTemplatesModal();
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !el.templatesModal.classList.contains('hidden')) {
      closeTemplatesModal();
    }
  });

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && state.serverMode) {
      fetchServerState();
    }
  });

  // Session detection, logout & realtime server bootstrap
  function initServerIntegration() {
    if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return;

    fetch('/api/me', {
      method: 'GET',
      credentials: 'same-origin',
      headers: { 'Accept': 'application/json' }
    }).then(function (res) {
      if (!res.ok) return null;
      return res.json();
    }).then(function (info) {
      if (!info || !info.authenticated) return;

      if (el.btnLogout) {
        el.btnLogout.classList.remove('hidden');
        el.btnLogout.addEventListener('click', function () {
          el.btnLogout.disabled = true;
          if (eventSource) {
            try { eventSource.close(); } catch (_) {}
          }
          fetch('/api/logout', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Accept': 'application/json' }
          }).finally(function () {
            window.location.replace('/login');
          });
        });
      }

      if (info.realtime) {
        state.serverMode = true;
        setLiveBadgeState(false);
        fetchServerState().then(function () {
          connectSse();
        });
      }
    }).catch(function () {
      // Sin backend auth (modo abrir_app.bat / local): continuar con localStorage
    });
  }

  // Initial render
  renderAll();
  syncAdbPolling();
  initServerIntegration();
})();
