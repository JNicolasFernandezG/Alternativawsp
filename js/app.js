(function () {
  'use strict';

  var STORAGE_BATCH_KEY = 'asistodo_wame_batch_v1';
  var STORAGE_QUEUE_KEY = 'asistodo_wame_queue_v2';
  var STORAGE_VARIANTS_KEY = 'asistodo_wame_variants_v3';
  var STORAGE_NAME_ORDER_KEY = 'asistodo_wame_name_order_v1';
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
    nameOrder: loadStoredNameOrder(),
    localBatches: loadStoredLocalBatches(),
    batch: null,
    queue: [],
    viewingBatchId: null,
    viewedBatch: null,
    uploadingQueue: false,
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

    queueSection: document.getElementById('queueSection'),
    queueNavCount: document.getElementById('queueNavCount'),
    queueCountBadge: document.getElementById('queueCountBadge'),
    btnAddToQueue: document.getElementById('btnAddToQueue'),
    queueRunningLabel: document.getElementById('queueRunningLabel'),
    queueNextLabel: document.getElementById('queueNextLabel'),
    queueWaitingLabel: document.getElementById('queueWaitingLabel'),

    previewBanner: document.getElementById('previewBanner'),
    previewBannerText: document.getElementById('previewBannerText'),
    btnPreviewActivate: document.getElementById('btnPreviewActivate'),
    btnPreviewBack: document.getElementById('btnPreviewBack'),

    liveBadge: document.getElementById('liveBadge'),
    liveBadgeText: document.getElementById('liveBadgeText'),

    activeBatchRoleBadge: document.getElementById('activeBatchRoleBadge'),
    fileNameLabel: document.getElementById('fileNameLabel'),
    sheetNameBadge: document.getElementById('sheetNameBadge'),
    detectedColsLabel: document.getElementById('detectedColsLabel'),

    statTotal: document.getElementById('statTotal'),
    statPending: document.getElementById('statPending'),
    statSent: document.getElementById('statSent'),
    statError: document.getElementById('statError'),
    progressBar: document.getElementById('progressBar'),
    progressText: document.getElementById('progressText'),

    nameOrderSelect: document.getElementById('nameOrderSelect'),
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

    btnOpenTemplates: document.getElementById('btnOpenTemplates'),
    btnLogout: document.getElementById('btnLogout'),
    variantCountBadge: document.getElementById('variantCountBadge'),
    btnReloadFile: document.getElementById('btnReloadFile'),
    btnRerollPending: document.getElementById('btnRerollPending'),
    btnClearBatch: document.getElementById('btnClearBatch'),

    templatesModal: document.getElementById('templatesModal'),
    templatesTextarea: document.getElementById('templatesTextarea'),
    modalVariantCount: document.getElementById('modalVariantCount'),
    modalNameOrderSelect: document.getElementById('modalNameOrderSelect'),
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

  function loadStoredNameOrder() {
    try {
      return Templates.normalizeNameOrder(localStorage.getItem(STORAGE_NAME_ORDER_KEY));
    } catch (_) {
      // Ignore storage errors
    }
    return 'nombre_apellido';
  }

  function saveStoredNameOrder() {
    if (state.serverMode) return;
    try {
      localStorage.setItem(STORAGE_NAME_ORDER_KEY, state.nameOrder);
    } catch (_) {
      // Ignore storage errors
    }
  }

  function setNameOrder(nextOrder) {
    var normalized = Templates.normalizeNameOrder(nextOrder);
    if (normalized === state.nameOrder) {
      if (el.nameOrderSelect) el.nameOrderSelect.value = state.nameOrder;
      return;
    }

    var label = normalized === 'apellido_nombre' ? 'Apellido Nombre' : 'Nombre Apellido';

    if (state.serverMode) {
      if (el.nameOrderSelect) el.nameOrderSelect.disabled = true;
      apiFetch('/api/settings/name-order', {
        method: 'PUT',
        body: { nameOrder: normalized }
      }).then(function (resp) {
        if (typeof resp.revision === 'number') state.revision = resp.revision;
        state.nameOrder = Templates.normalizeNameOrder(resp.nameOrder || normalized);
        if (resp.batch !== undefined) state.batch = resp.batch;
        if (Array.isArray(resp.queue)) state.queue = resp.queue;
        if (resp.activityEntry) prependActivity(resp.activityEntry);
        syncViewedBatchAfterQueueUpdate();
        renderAll();
        var updatedCount = Number(resp.updatedCount || 0);
        showToast(updatedCount > 0
          ? ('Orden cambiado a "' + label + '" (' + updatedCount + ' pendientes actualizados).')
          : ('Orden cambiado a "' + label + '".'));
      }).catch(function (err) {
        if (err && err.message !== 'SESSION_EXPIRED') {
          showToast('Error al cambiar el orden del mensaje: ' + err.message);
          if (el.nameOrderSelect) el.nameOrderSelect.value = state.nameOrder;
        }
      }).finally(function () {
        if (el.nameOrderSelect) el.nameOrderSelect.disabled = false;
      });
      return;
    }

    state.nameOrder = normalized;
    saveStoredNameOrder();

    var localUpdated = 0;
    state.localBatches.forEach(function (batchObj) {
      if (batchObj.status !== 'active' && batchObj.status !== 'queued') return;
      batchObj.items.forEach(function (item) {
        if (item.status === 'pending') {
          var idx = Number.isFinite(Number(item.variantIndex)) && state.variants[Number(item.variantIndex)]
            ? Number(item.variantIndex)
            : 0;
          var tpl = state.variants[idx] || state.variants[0] || '';
          var nextMsg = Templates.renderMessage(tpl, item, state.nameOrder);
          item.message = nextMsg;
          item.waUrl = item.phoneValid ? Templates.buildWaMeUrl(item.phoneNormalized, nextMsg) : '';
          localUpdated += 1;
        }
      });
    });

    reconcileLocalQueue();
    saveStoredLocalBatches();
    renderAll();
    showToast(localUpdated > 0
      ? ('Orden cambiado a "' + label + '" (' + localUpdated + ' pendientes actualizados).')
      : ('Orden cambiado a "' + label + '".'));
  }

  function computeBatchCounts(batch) {
    var items = (batch && Array.isArray(batch.items)) ? batch.items : [];
    var pendingCount = 0;
    var sentCount = 0;
    var errorCount = 0;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || !it.phoneValid || it.status === 'error') {
        errorCount += 1;
      } else if (it.status === 'sent') {
        sentCount += 1;
      } else {
        pendingCount += 1;
      }
    }
    return {
      totalCount: items.length,
      pendingCount: pendingCount,
      sentCount: sentCount,
      errorCount: errorCount
    };
  }

  function loadStoredLocalBatches() {
    try {
      var rawQueue = localStorage.getItem(STORAGE_QUEUE_KEY);
      if (rawQueue) {
        var parsedQueue = JSON.parse(rawQueue);
        if (Array.isArray(parsedQueue)) {
          return parsedQueue.filter(function (b) { return b && Array.isArray(b.items); });
        }
      }
      var rawLegacy = localStorage.getItem(STORAGE_BATCH_KEY);
      if (rawLegacy) {
        var parsedLegacy = JSON.parse(rawLegacy);
        if (parsedLegacy && Array.isArray(parsedLegacy.items)) {
          return [Object.assign({
            id: 1,
            queueOrder: 1,
            status: 'active',
            completedAt: null
          }, parsedLegacy)];
        }
      }
    } catch (_) {
      // Ignore storage errors
    }
    return [];
  }

  function saveStoredLocalBatches() {
    if (state.serverMode) return;
    try {
      if (state.localBatches && state.localBatches.length > 0) {
        localStorage.setItem(STORAGE_QUEUE_KEY, JSON.stringify(state.localBatches));
      } else {
        localStorage.removeItem(STORAGE_QUEUE_KEY);
      }
      localStorage.removeItem(STORAGE_BATCH_KEY);
    } catch (_) {
      // Ignore storage errors
    }
  }

  function sortLocalBatches(list) {
    var rank = { active: 0, queued: 1, completed: 2 };
    return list.slice().sort(function (a, b) {
      var ra = rank[a.status] !== undefined ? rank[a.status] : 2;
      var rb = rank[b.status] !== undefined ? rank[b.status] : 2;
      if (ra !== rb) return ra - rb;
      var oa = Number(a.queueOrder || 0);
      var ob = Number(b.queueOrder || 0);
      if (oa !== ob) return oa - ob;
      return Number(a.id || 0) - Number(b.id || 0);
    });
  }

  function reconcileLocalQueue() {
    if (state.serverMode) return;
    var list = Array.isArray(state.localBatches) ? state.localBatches : [];
    var actives = list.filter(function (b) { return b.status === 'active'; });
    if (actives.length > 1) {
      actives = sortLocalBatches(actives);
      for (var i = 1; i < actives.length; i++) {
        actives[i].status = 'queued';
        actives[i].completedAt = null;
      }
    } else if (actives.length === 0) {
      var queuedList = sortLocalBatches(list.filter(function (b) { return b.status === 'queued'; }));
      if (queuedList.length > 0) {
        queuedList[0].status = 'active';
        queuedList[0].completedAt = null;
      }
    }

    var sorted = sortLocalBatches(list);
    state.localBatches = sorted;

    var activeBatch = sorted.find(function (b) { return b.status === 'active'; }) || null;
    state.batch = activeBatch;

    var queuedIdx = 0;
    state.queue = sorted.map(function (b) {
      var counts = computeBatchCounts(b);
      var queueRole = 'completed';
      var waitingPosition = null;
      if (b.status === 'active') {
        queueRole = 'active';
      } else if (b.status === 'queued') {
        if (queuedIdx === 0) {
          queueRole = 'next';
        } else {
          queueRole = 'waiting';
          waitingPosition = queuedIdx;
        }
        queuedIdx += 1;
      }
      return {
        id: b.id,
        fileName: b.fileName,
        sheetName: b.sheetName,
        detectedColumns: b.detectedColumns || {},
        loadedAt: b.loadedAt,
        queueOrder: b.queueOrder,
        status: b.status,
        completedAt: b.completedAt || null,
        queueRole: queueRole,
        waitingPosition: waitingPosition,
        totalCount: counts.totalCount,
        pendingCount: counts.pendingCount,
        sentCount: counts.sentCount,
        errorCount: counts.errorCount
      };
    });

    if (state.viewingBatchId !== null) {
      var foundViewed = sorted.find(function (b) { return b.id === state.viewingBatchId; }) || null;
      if (!foundViewed || (activeBatch && foundViewed.id === activeBatch.id)) {
        state.viewingBatchId = null;
        state.viewedBatch = null;
      } else {
        state.viewedBatch = foundViewed;
      }
    }
  }

  function maybeAdvanceLocalActiveBatch(batchId) {
    if (state.serverMode) return null;
    var activeBatch = state.localBatches.find(function (b) { return b.status === 'active'; });
    if (!activeBatch || activeBatch.id !== batchId) return null;
    var counts = computeBatchCounts(activeBatch);
    if (counts.pendingCount > 0) return null;
    var nextQueued = sortLocalBatches(
      state.localBatches.filter(function (b) { return b.status === 'queued'; })
    )[0];
    if (!nextQueued) return null;

    activeBatch.status = 'completed';
    activeBatch.completedAt = new Date().toISOString();
    nextQueued.status = 'active';
    nextQueued.completedAt = null;
    reconcileLocalQueue();
    return {
      finishedName: activeBatch.fileName,
      nextName: nextQueued.fileName
    };
  }

  function getDisplayedBatch() {
    if (
      state.viewingBatchId !== null &&
      state.viewedBatch &&
      (!state.batch || state.viewedBatch.id !== state.batch.id)
    ) {
      return state.viewedBatch;
    }
    if (state.batch) return state.batch;
    if (state.viewedBatch) return state.viewedBatch;
    return null;
  }

  function isViewingActiveBatch() {
    var displayed = getDisplayedBatch();
    return Boolean(state.batch && displayed && displayed.id === state.batch.id);
  }

  function getDisplayedQueueEntry() {
    var displayed = getDisplayedBatch();
    if (!displayed) return null;
    return state.queue.find(function (q) { return q.id === displayed.id; }) || null;
  }

  function getQueueRoleMeta(entry) {
    if (!entry) {
      return { text: 'En ejecución', cls: 'queue-badge-active', itemCls: 'queue-item-active' };
    }
    if (entry.queueRole === 'active') {
      if (entry.pendingCount === 0 && entry.totalCount > 0 && entry.sentCount > 0) {
        return { text: 'Completado (en pantalla)', cls: 'queue-badge-completed', itemCls: 'queue-item-completed' };
      }
      return { text: 'En ejecución', cls: 'queue-badge-active', itemCls: 'queue-item-active' };
    }
    if (entry.queueRole === 'next') {
      return { text: 'Siguiente', cls: 'queue-badge-next', itemCls: 'queue-item-next' };
    }
    if (entry.queueRole === 'waiting') {
      return { text: 'En cola de espera', cls: 'queue-badge-waiting', itemCls: 'queue-item-waiting' };
    }
    return { text: 'Completado', cls: 'queue-badge-completed', itemCls: 'queue-item-completed' };
  }

  function showToast(message) {
    el.toast.textContent = message;
    el.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.toast.classList.add('hidden');
    }, 3200);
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

  function syncViewedBatchAfterQueueUpdate() {
    if (state.viewingBatchId === null) return;
    if (state.batch && state.viewingBatchId === state.batch.id) {
      state.viewingBatchId = null;
      state.viewedBatch = null;
      return;
    }
    var stillExists = state.queue.some(function (q) { return q.id === state.viewingBatchId; });
    if (!stillExists) {
      state.viewingBatchId = null;
      state.viewedBatch = null;
      return;
    }
    if (state.serverMode) {
      var targetId = state.viewingBatchId;
      apiFetch('/api/batches/' + encodeURIComponent(targetId), { method: 'GET' })
        .then(function (resp) {
          if (state.viewingBatchId === targetId && resp && resp.batch) {
            state.viewedBatch = resp.batch;
            renderAll();
          }
        })
        .catch(function () {
          // Ignore background preview refresh error
        });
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
    state.nameOrder = Templates.normalizeNameOrder(data.nameOrder);
    state.batch = data.batch || null;
    state.queue = Array.isArray(data.queue) ? data.queue : [];
    state.activity = Array.isArray(data.activity) ? data.activity : [];
    if (typeof data.clients === 'number') {
      setLiveBadgeState(true, data.clients);
    }
    syncViewedBatchAfterQueueUpdate();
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

      if (Array.isArray(payload.queue)) {
        state.queue = payload.queue;
      }

      var updated = payload.item;
      var updatedLocally = false;
      if (updated && state.batch && Array.isArray(state.batch.items)) {
        var idx = state.batch.items.findIndex(function (x) { return x.id === updated.id; });
        if (idx !== -1) {
          state.batch.items[idx] = updated;
          updatedLocally = true;
        }
      }
      if (updated && state.viewedBatch && Array.isArray(state.viewedBatch.items)) {
        var vIdx = state.viewedBatch.items.findIndex(function (x) { return x.id === updated.id; });
        if (vIdx !== -1) {
          state.viewedBatch.items[vIdx] = updated;
          updatedLocally = true;
        }
      }

      if (updated && !updatedLocally && (!state.batch || updated.batchId === state.batch.id)) {
        fetchServerState();
        return;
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

  function buildContactItem(rawContact, index, prevVariantIndex, batchUid) {
    var phoneInfo = Phone.normalizeArgentinaPhone(rawContact.telefonoRaw);
    var variantIndex = Templates.pickRandomIndex(state.variants.length, prevVariantIndex);
    var template = state.variants[variantIndex] || '';
    var message = Templates.renderMessage(template, rawContact, state.nameOrder);
    var waUrl = phoneInfo.valid ? Templates.buildWaMeUrl(phoneInfo.normalized, message) : '';
    var uid = batchUid || (Date.now() + '_' + Math.floor(Math.random() * 100000));

    return {
      id: 'c_' + uid + '_' + index,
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

  function readFileAsArrayBuffer(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function (evt) {
        resolve(evt.target.result);
      };
      reader.onerror = function () {
        reject(new Error('Ocurrió un error al leer "' + (file && file.name ? file.name : 'archivo') + '".'));
      };
      reader.readAsArrayBuffer(file);
    });
  }

  function enqueueBatchLocally(newBatch) {
    var nextId = 1;
    var maxOrder = 0;
    for (var i = 0; i < state.localBatches.length; i++) {
      var b = state.localBatches[i];
      if (Number(b.id) >= nextId) nextId = Number(b.id) + 1;
      if (Number(b.queueOrder) > maxOrder) maxOrder = Number(b.queueOrder);
    }

    var incomingCounts = computeBatchCounts(newBatch);
    var activeBatch = state.localBatches.find(function (b) { return b.status === 'active'; }) || null;
    var initialStatus = 'queued';
    if (!activeBatch) {
      initialStatus = 'active';
    } else {
      var activeCounts = computeBatchCounts(activeBatch);
      if (activeCounts.pendingCount === 0 && incomingCounts.pendingCount > 0) {
        activeBatch.status = 'completed';
        activeBatch.completedAt = new Date().toISOString();
        initialStatus = 'active';
      }
    }

    var stored = Object.assign({}, newBatch, {
      id: nextId,
      queueOrder: maxOrder + 1,
      status: initialStatus,
      completedAt: null
    });
    state.localBatches.push(stored);
    reconcileLocalQueue();
    saveStoredLocalBatches();
    return stored;
  }

  function handleFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []).filter(Boolean);
    if (files.length === 0) return;
    if (state.uploadingQueue) {
      showToast('Esperá a que termine la carga actual de archivos Excel.');
      return;
    }

    state.uploadingQueue = true;
    showAlert('');

    var addedCount = 0;
    var totalContacts = 0;
    var firstAddedName = '';
    var firstAddedRole = '';
    var errors = [];

    var chain = Promise.resolve();
    files.forEach(function (file, fileIdx) {
      chain = chain.then(function () {
        return readFileAsArrayBuffer(file)
          .then(function (buffer) {
            var result = Excel.parseWorkbook(buffer, file.name);
            if (result.contacts.length === 0) {
              throw new Error('No contiene filas de contactos.');
            }

            var batchUid = Date.now() + '_' + fileIdx + '_' + Math.floor(Math.random() * 100000);
            var prevVariant = -1;
            var items = result.contacts.map(function (contact, idx) {
              var item = buildContactItem(contact, idx, prevVariant, batchUid);
              prevVariant = item.variantIndex;
              return item;
            });

            var newBatch = {
              fileName: result.fileName,
              sheetName: result.sheetName,
              detectedColumns: result.detectedColumns,
              loadedAt: new Date().toISOString(),
              nameOrder: state.nameOrder,
              items: items
            };

            if (state.serverMode) {
              return apiFetch('/api/batch', {
                method: 'POST',
                body: newBatch
              }).then(function (resp) {
                if (typeof resp.revision === 'number') state.revision = resp.revision;
                state.batch = resp.batch || null;
                if (Array.isArray(resp.queue)) state.queue = resp.queue;
                if (resp.activityEntry) prependActivity(resp.activityEntry);
                addedCount += 1;
                totalContacts += items.length;
                if (!firstAddedName) {
                  firstAddedName = result.fileName;
                  firstAddedRole = resp.addedBatch ? resp.addedBatch.queueRole : '';
                }
              });
            }

            var addedLocal = enqueueBatchLocally(newBatch);
            addedCount += 1;
            totalContacts += items.length;
            if (!firstAddedName) {
              firstAddedName = result.fileName;
              firstAddedRole = addedLocal.status === 'active' ? 'active' : 'queued';
            }
          })
          .catch(function (err) {
            if (err && err.message === 'SESSION_EXPIRED') {
              throw err;
            }
            var msg = err && err.message ? err.message : 'No se pudo leer el archivo.';
            errors.push(file.name + ': ' + msg);
          });
      });
    });

    chain
      .catch(function () {
        // SESSION_EXPIRED already redirected
      })
      .finally(function () {
        state.uploadingQueue = false;
        el.fileInput.value = '';

        if (addedCount > 0) {
          if (!state.viewingBatchId) {
            state.filter = 'all';
            state.search = '';
            if (el.searchInput) el.searchInput.value = '';
          }
          renderAll();

          if (addedCount === 1) {
            var suffix = firstAddedRole === 'active'
              ? ' en ejecución'
              : ' a la cola de espera';
            showToast('Se agregó "' + firstAddedName + '"' + suffix + ' (' + totalContacts + ' contactos).');
          } else {
            showToast('Se sumaron ' + addedCount + ' archivos Excel a la cola (' + totalContacts + ' contactos en total).');
          }
        }

        if (errors.length > 0) {
          showAlert('Algunos archivos no se pudieron cargar: ' + errors.join(' | '));
        }
      });
  }

  function viewBatchById(batchId) {
    if (state.batch && batchId === state.batch.id) {
      state.viewingBatchId = null;
      state.viewedBatch = null;
      state.filter = 'all';
      state.search = '';
      if (el.searchInput) el.searchInput.value = '';
      renderAll();
      return;
    }

    if (state.serverMode) {
      apiFetch('/api/batches/' + encodeURIComponent(batchId), { method: 'GET' })
        .then(function (resp) {
          if (!resp || !resp.batch) return;
          state.viewingBatchId = batchId;
          state.viewedBatch = resp.batch;
          state.filter = 'all';
          state.search = '';
          if (el.searchInput) el.searchInput.value = '';
          renderAll();
        })
        .catch(function (err) {
          if (err && err.message !== 'SESSION_EXPIRED') {
            showToast('No se pudo cargar el lote: ' + err.message);
          }
        });
      return;
    }

    var localFound = state.localBatches.find(function (b) { return b.id === batchId; });
    if (!localFound) return;
    state.viewingBatchId = batchId;
    state.viewedBatch = localFound;
    state.filter = 'all';
    state.search = '';
    if (el.searchInput) el.searchInput.value = '';
    renderAll();
  }

  function activateBatchById(batchId) {
    if (state.serverMode) {
      apiFetch('/api/batches/' + encodeURIComponent(batchId) + '/activate', {
        method: 'POST',
        body: {}
      }).then(function (resp) {
        if (typeof resp.revision === 'number') state.revision = resp.revision;
        state.batch = resp.batch || null;
        if (Array.isArray(resp.queue)) state.queue = resp.queue;
        state.viewingBatchId = null;
        state.viewedBatch = null;
        state.adbLastRound = [];
        state.filter = 'all';
        state.search = '';
        if (el.searchInput) el.searchInput.value = '';
        if (resp.activityEntry) prependActivity(resp.activityEntry);
        renderAll();
        if (state.batch) {
          showToast('Ahora en ejecución: "' + state.batch.fileName + '"');
        }
      }).catch(function (err) {
        if (err && err.message !== 'SESSION_EXPIRED') {
          showToast('No se pudo activar el lote: ' + err.message);
        }
      });
      return;
    }

    var target = state.localBatches.find(function (b) { return b.id === batchId; });
    if (!target || target.status === 'active') return;
    var targetCounts = computeBatchCounts(target);
    if (target.status === 'completed' && targetCounts.pendingCount === 0) {
      showToast('El lote ya está completado.');
      return;
    }

    var queuedOrders = state.localBatches
      .filter(function (b) { return b.status === 'queued'; })
      .map(function (b) { return Number(b.queueOrder || 0); });
    var minOrder = queuedOrders.length > 0 ? Math.min.apply(null, queuedOrders) : Number(target.queueOrder || 1);

    var currentActive = state.localBatches.find(function (b) { return b.status === 'active'; });
    if (currentActive && currentActive.id !== target.id) {
      var activeCounts = computeBatchCounts(currentActive);
      if (activeCounts.pendingCount === 0) {
        currentActive.status = 'completed';
        currentActive.completedAt = new Date().toISOString();
      } else {
        currentActive.status = 'queued';
        currentActive.completedAt = null;
        currentActive.queueOrder = minOrder - 1;
      }
    }

    target.status = 'active';
    target.completedAt = null;
    target.queueOrder = minOrder - 2;
    state.viewingBatchId = null;
    state.viewedBatch = null;
    state.adbLastRound = [];
    reconcileLocalQueue();
    saveStoredLocalBatches();
    renderAll();
    showToast('Ahora en ejecución: "' + target.fileName + '"');
  }

  function moveBatchById(batchId, direction) {
    if (state.serverMode) {
      apiFetch('/api/batches/' + encodeURIComponent(batchId) + '/move', {
        method: 'POST',
        body: { direction: direction }
      }).then(function (resp) {
        if (typeof resp.revision === 'number') state.revision = resp.revision;
        if (resp.batch !== undefined) state.batch = resp.batch;
        if (Array.isArray(resp.queue)) state.queue = resp.queue;
        if (resp.activityEntry) prependActivity(resp.activityEntry);
        renderAll();
      }).catch(function (err) {
        if (err && err.message !== 'SESSION_EXPIRED') {
          showToast('No se pudo reordenar el lote: ' + err.message);
        }
      });
      return;
    }

    var queued = sortLocalBatches(
      state.localBatches.filter(function (b) { return b.status === 'queued'; })
    );
    var idx = queued.findIndex(function (b) { return b.id === batchId; });
    if (idx === -1) return;
    var swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= queued.length) return;

    var tmp = queued[idx];
    queued[idx] = queued[swapIdx];
    queued[swapIdx] = tmp;

    for (var i = 0; i < queued.length; i++) {
      queued[i].queueOrder = 100 + i * 10;
    }
    reconcileLocalQueue();
    saveStoredLocalBatches();
    renderAll();
  }

  function deleteBatchById(batchId) {
    var entry = state.queue.find(function (q) { return q.id === batchId; });
    var name = entry ? entry.fileName : 'este lote';
    var promptMsg = entry && entry.queueRole === 'active' && entry.sentCount > 0 && entry.pendingCount > 0
      ? ('¿Eliminar el lote en ejecución "' + name + '" (' + entry.sentCount + ' enviados, ' + entry.pendingCount + ' pendientes)? El siguiente lote en cola pasará a ejecutarse.')
      : ('¿Eliminar "' + name + '" de la cola?');

    if (!window.confirm(promptMsg)) {
      return;
    }

    if (state.serverMode) {
      apiFetch('/api/batches/' + encodeURIComponent(batchId), {
        method: 'DELETE'
      }).then(function (resp) {
        var prevActiveId = state.batch ? state.batch.id : null;
        if (typeof resp.revision === 'number') state.revision = resp.revision;
        state.batch = resp.batch || null;
        if (Array.isArray(resp.queue)) state.queue = resp.queue;
        if (state.viewingBatchId === batchId || (state.batch && state.viewingBatchId === state.batch.id)) {
          state.viewingBatchId = null;
          state.viewedBatch = null;
        }
        if ((state.batch ? state.batch.id : null) !== prevActiveId) {
          state.adbLastRound = [];
        }
        if (resp.activityEntry) prependActivity(resp.activityEntry);
        showAlert('');
        renderAll();
        if (resp.promotedBatch) {
          showToast('Eliminado "' + name + '" · En ejecución: "' + resp.promotedBatch.fileName + '"');
        } else {
          showToast('Se eliminó "' + name + '" de la cola.');
        }
      }).catch(function (err) {
        if (err && err.message !== 'SESSION_EXPIRED') {
          showToast('Error al eliminar el lote: ' + err.message);
        }
      });
      return;
    }

    var wasActive = Boolean(state.batch && state.batch.id === batchId);
    state.localBatches = state.localBatches.filter(function (b) { return b.id !== batchId; });
    if (state.viewingBatchId === batchId) {
      state.viewingBatchId = null;
      state.viewedBatch = null;
    }
    reconcileLocalQueue();
    if (wasActive) {
      state.adbLastRound = [];
    }
    saveStoredLocalBatches();
    showAlert('');
    renderAll();
    if (wasActive && state.batch) {
      showToast('Eliminado "' + name + '" · En ejecución: "' + state.batch.fileName + '"');
    } else {
      showToast('Se eliminó "' + name + '" de la cola.');
    }
  }

  function clearCompletedBatches() {
    if (state.serverMode) {
      apiFetch('/api/batches/completed', { method: 'DELETE' })
        .then(function (resp) {
          if (typeof resp.revision === 'number') state.revision = resp.revision;
          state.batch = resp.batch || null;
          if (Array.isArray(resp.queue)) state.queue = resp.queue;
          syncViewedBatchAfterQueueUpdate();
          if (resp.activityEntry) prependActivity(resp.activityEntry);
          renderAll();
          if (resp.deletedCount > 0) {
            showToast('Se limpiaron ' + resp.deletedCount + (resp.deletedCount === 1 ? ' lote completado.' : ' lotes completados.'));
          }
        })
        .catch(function (err) {
          if (err && err.message !== 'SESSION_EXPIRED') {
            showToast('Error al limpiar completados: ' + err.message);
          }
        });
      return;
    }

    var before = state.localBatches.length;
    state.localBatches = state.localBatches.filter(function (b) { return b.status !== 'completed'; });
    var removed = before - state.localBatches.length;
    reconcileLocalQueue();
    saveStoredLocalBatches();
    renderAll();
    if (removed > 0) {
      showToast('Se limpiaron ' + removed + (removed === 1 ? ' lote completado.' : ' lotes completados.'));
    }
  }

  function clearEntireQueue() {
    if (state.queue.length === 0 && !state.batch) return;
    if (!window.confirm('¿Vaciar toda la cola y eliminar los ' + state.queue.length + ' archivos Excel cargados?')) {
      return;
    }

    if (state.serverMode) {
      apiFetch('/api/batch', { method: 'DELETE' }).then(function (resp) {
        if (typeof resp.revision === 'number') state.revision = resp.revision;
        state.batch = null;
        state.queue = [];
        state.viewingBatchId = null;
        state.viewedBatch = null;
        state.adbLastRound = [];
        if (resp.activityEntry) prependActivity(resp.activityEntry);
        showAlert('');
        renderAll();
        showToast('Cola vaciada en todas las PCs.');
      }).catch(function (err) {
        if (err && err.message !== 'SESSION_EXPIRED') {
          showToast('Error al vaciar la cola: ' + err.message);
        }
      });
      return;
    }

    state.localBatches = [];
    state.batch = null;
    state.queue = [];
    state.viewingBatchId = null;
    state.viewedBatch = null;
    state.adbLastRound = [];
    saveStoredLocalBatches();
    showAlert('');
    renderAll();
    showToast('Cola vaciada.');
  }

  function rerollItemVariant(itemId) {
    var displayed = getDisplayedBatch();
    if (!displayed) return;
    var item = displayed.items.find(function (x) { return x.id === itemId; });
    if (!item) return;

    var nextIdx = Templates.pickRandomIndex(state.variants.length, item.variantIndex);
    var nextMessage = Templates.renderMessage(state.variants[nextIdx], item, state.nameOrder);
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
        if (Array.isArray(resp.queue)) state.queue = resp.queue;
        if (resp.item) {
          var pos = displayed.items.findIndex(function (x) { return x.id === resp.item.id; });
          if (pos !== -1) displayed.items[pos] = resp.item;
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
    saveStoredLocalBatches();
    renderAll();
  }

  function rerollAllPending() {
    var displayed = getDisplayedBatch();
    if (!displayed) return;
    var prev = -1;
    var updates = [];

    displayed.items.forEach(function (item) {
      if (item.status === 'pending') {
        var nextIdx = Templates.pickRandomIndex(state.variants.length, prev);
        prev = nextIdx;
        var nextMessage = Templates.renderMessage(state.variants[nextIdx], item, state.nameOrder);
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
        if (resp.batch !== undefined) state.batch = resp.batch;
        if (Array.isArray(resp.queue)) state.queue = resp.queue;
        if (!isViewingActiveBatch()) {
          updates.forEach(function (u) {
            var it = displayed.items.find(function (x) { return x.id === u.id; });
            if (it) {
              it.variantIndex = u.variantIndex;
              it.message = u.message;
              it.waUrl = u.waUrl;
            }
          });
        }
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

    saveStoredLocalBatches();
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
      if (Array.isArray(resp.queue)) state.queue = resp.queue;
      if (resp.item) {
        if (state.batch && Array.isArray(state.batch.items)) {
          var pos = state.batch.items.findIndex(function (x) { return x.id === resp.item.id; });
          if (pos !== -1) state.batch.items[pos] = resp.item;
        }
        if (state.viewedBatch && Array.isArray(state.viewedBatch.items)) {
          var vPos = state.viewedBatch.items.findIndex(function (x) { return x.id === resp.item.id; });
          if (vPos !== -1) state.viewedBatch.items[vPos] = resp.item;
        }
      }
      if ((resp.batchAdvanced || resp.queueChanged) && resp.batch !== undefined) {
        state.batch = resp.batch;
        if (resp.batchAdvanced) {
          state.adbLastRound = [];
        }
        syncViewedBatchAfterQueueUpdate();
      }
      if (resp.activityEntry) prependActivity(resp.activityEntry);
      renderAll();
      if (resp.batchAdvanced && state.batch) {
        showToast('Lote completado · Ahora en ejecución: "' + state.batch.fileName + '"');
      }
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

    var adv = maybeAdvanceLocalActiveBatch(state.batch.id);
    if (!adv) {
      reconcileLocalQueue();
    } else {
      state.adbLastRound = [];
    }
    saveStoredLocalBatches();
    renderAll();
    if (adv) {
      showToast('Lote "' + adv.finishedName + '" completado · Ahora en ejecución: "' + adv.nextName + '"');
    }
  }

  function toggleItemStatus(itemId) {
    var displayed = getDisplayedBatch();
    if (!displayed) return;
    var entry = getDisplayedQueueEntry();
    if (entry && entry.status === 'queued') {
      showToast('Este lote está en cola de espera. Activalo para modificar envíos.');
      return;
    }
    var item = displayed.items.find(function (x) { return x.id === itemId; });
    if (!item || !item.phoneValid) return;

    var nextStatus = item.status === 'sent' ? 'pending' : 'sent';

    if (state.serverMode) {
      updateItemStatusOnServer(itemId, nextStatus, false);
      return;
    }

    if (nextStatus === 'pending') {
      item.status = 'pending';
      item.sentAt = null;
      if (displayed.status === 'completed') {
        var activeNow = state.localBatches.find(function (b) { return b.status === 'active'; });
        if (!activeNow) {
          displayed.status = 'active';
          displayed.completedAt = null;
        } else {
          var activeCounts = computeBatchCounts(activeNow);
          if (activeCounts.sentCount === 0 && Number(displayed.queueOrder) < Number(activeNow.queueOrder)) {
            activeNow.status = 'queued';
            displayed.status = 'active';
            displayed.completedAt = null;
          } else {
            displayed.status = 'queued';
            displayed.completedAt = null;
          }
        }
      }
      reconcileLocalQueue();
    } else {
      item.status = 'sent';
      item.sentAt = new Date().toISOString();
      var adv = maybeAdvanceLocalActiveBatch(displayed.id);
      if (!adv) {
        reconcileLocalQueue();
      } else {
        state.adbLastRound = [];
        showToast('Lote "' + adv.finishedName + '" completado · Ahora en ejecución: "' + adv.nextName + '"');
      }
    }
    saveStoredLocalBatches();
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

  function claimMultiplePendingOnServer(count, targetBatchId) {
    var claimed = [];
    var advancedBatch = null;
    var chain = Promise.resolve();

    function claimOne() {
      return apiFetch('/api/items/claim-next', {
        method: 'POST',
        body: targetBatchId ? { batchId: targetBatchId } : {}
      }).then(function (resp) {
        if (typeof resp.revision === 'number') state.revision = resp.revision;
        if (Array.isArray(resp.queue)) state.queue = resp.queue;
        if (!resp.item) return false;
        var item = resp.item;
        if (state.batch && Array.isArray(state.batch.items)) {
          var pos = state.batch.items.findIndex(function (x) { return x.id === item.id; });
          if (pos !== -1) state.batch.items[pos] = item;
        }
        if (resp.batchAdvanced && resp.batch) {
          advancedBatch = resp.batch;
        }
        if (resp.activityEntry) prependActivity(resp.activityEntry);
        claimed.push(item);
        return !resp.batchAdvanced;
      });
    }

    var exhausted = false;
    for (var i = 0; i < count; i++) {
      chain = chain.then(function () {
        if (exhausted) return;
        return claimOne().then(function (canContinue) {
          if (!canContinue) exhausted = true;
        });
      });
    }

    return chain.then(function () {
      return {
        claimed: claimed,
        advancedBatch: advancedBatch
      };
    });
  }

  function openRoundViaAdb() {
    if (!state.batch || !isViewingActiveBatch() || state.openMode !== 'adb' || state.adbBusy || state.adbRoundBusy || claimingNext) {
      return;
    }

    var activeBatchId = state.batch.id;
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
        ? claimMultiplePendingOnServer(targetCount, activeBatchId)
        : Promise.resolve({ claimed: freshPending.slice(0, targetCount), advancedBatch: null });

      return preparePromise.then(function (claimResult) {
        var roundItems = claimResult && Array.isArray(claimResult.claimed) ? claimResult.claimed : [];
        var serverAdvancedBatch = claimResult ? claimResult.advancedBatch : null;
        if (roundItems.length === 0) {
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

            var localAdv = null;
            if (!state.serverMode) {
              localAdv = maybeAdvanceLocalActiveBatch(activeBatchId);
              if (!localAdv) reconcileLocalQueue();
              saveStoredLocalBatches();
            }

            state.adbLastRound = summaryEntries;
            state.adbLastRoundPkg = targetPkg;
            state.adbNextLabel = (state.adbDevices[0] && state.adbDevices[0].label) || 'CEL_01';

            var openedCount = okLabels.length;
            var failedCount = failedIds.length;
            if (openedCount > 0) {
              advanceAdbAlternatePackage(targetPkg);
            }

            if (state.serverMode && failedCount === 0 && serverAdvancedBatch) {
              state.batch = serverAdvancedBatch;
            }

            return revertClaimedItemsOnServer(failedIds).finally(function () {
              unlockRound();
              if (firstOpenedId && !serverAdvancedBatch && !localAdv) {
                highlightRow(firstOpenedId);
              }
              var pkgTag = formatAdbPackageShort(targetPkg);
              var nextName = (failedCount === 0 && serverAdvancedBatch && serverAdvancedBatch.fileName)
                || (localAdv && localAdv.nextName)
                || '';
              if (openedCount > 0 && failedCount === 0) {
                var rangeText = okLabels.length > 1
                  ? (okLabels[0] + ' a ' + okLabels[okLabels.length - 1])
                  : okLabels[0];
                var baseMsg = 'Ronda ' + pkgTag + ' lista: ' + openedCount + '/' + roundItems.length + ' (' + rangeText + ').';
                showToast(nextName
                  ? (baseMsg + ' Lote completado · En ejecución: "' + nextName + '"')
                  : (baseMsg + ' Presioná Enter en cada ventana.'));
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
    if (!state.batch || !isViewingActiveBatch() || claimingNext || state.adbBusy || state.adbRoundBusy) return;
    var activeBatchId = state.batch.id;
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
        body: { preferredId: localNext.id, batchId: activeBatchId }
      }).then(function (resp) {
        if (typeof resp.revision === 'number') state.revision = resp.revision;
        if (Array.isArray(resp.queue)) state.queue = resp.queue;
        if (!resp.item) {
          fetchServerState();
          showToast('No quedan contactos pendientes válidos.');
          return;
        }

        var claimed = resp.item;
        var pos = state.batch.items.findIndex(function (x) { return x.id === claimed.id; });
        if (pos !== -1) state.batch.items[pos] = claimed;
        if (resp.batchAdvanced && resp.batch) {
          state.batch = resp.batch;
          state.adbLastRound = [];
        }
        if (resp.activityEntry) prependActivity(resp.activityEntry);

        if (state.openMode === 'adb') {
          openWhatsAppViaAdb(claimed, !resp.batchAdvanced, true);
          return;
        }

        openWhatsAppForItem(claimed);
        renderAll();
        if (!resp.batchAdvanced) {
          highlightRow(claimed.id);
        }

        var fullName = (claimed.nombre + ' ' + claimed.apellido).trim() || claimed.phoneNormalized;
        if (resp.batchAdvanced && state.batch) {
          showToast('WhatsApp preparado para ' + fullName + ' · Lote completado, en ejecución: "' + state.batch.fileName + '"');
        } else {
          showToast('WhatsApp preparado para ' + fullName);
        }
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
    var adv = maybeAdvanceLocalActiveBatch(activeBatchId);
    if (!adv) {
      reconcileLocalQueue();
    } else {
      state.adbLastRound = [];
    }
    saveStoredLocalBatches();
    renderAll();
    if (!adv) {
      highlightRow(localNext.id);
    }

    var fullName = (localNext.nombre + ' ' + localNext.apellido).trim() || localNext.phoneNormalized;
    if (adv) {
      showToast('WhatsApp preparado para ' + fullName + ' · Lote completado, en ejecución: "' + adv.nextName + '"');
    } else {
      showToast('WhatsApp preparado para ' + fullName);
    }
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
    var displayed = getDisplayedBatch();
    if (!displayed) return [];
    var query = state.search.trim().toLowerCase();

    return displayed.items.filter(function (item) {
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

  function renderQueue() {
    var queue = Array.isArray(state.queue) ? state.queue : [];
    if (el.queueNavCount) {
      el.queueNavCount.textContent = String(queue.length);
    }
    if (!el.queueSection) return;
    if (queue.length === 0) {
      el.queueSection.classList.add('hidden');
      return;
    }

    el.queueSection.classList.remove('hidden');

    var activeEntry = queue.find(function (q) { return q.queueRole === 'active'; }) || null;
    var nextEntry = queue.find(function (q) { return q.queueRole === 'next'; }) || null;
    var waitingEntries = queue.filter(function (q) { return q.queueRole === 'waiting'; });
    var queuedEntries = queue.filter(function (q) { return q.status === 'queued'; });
    var completedEntries = queue.filter(function (q) { return q.status === 'completed'; });

    if (el.queueCountBadge) {
      el.queueCountBadge.textContent = queue.length + (queue.length === 1 ? ' lote' : ' lotes');
    }

    if (el.btnClearCompleted) {
      el.btnClearCompleted.classList.toggle('hidden', completedEntries.length === 0);
    }
    if (el.btnClearQueue) {
      el.btnClearQueue.classList.toggle('hidden', queue.length <= 1);
    }

    if (el.queueRunningLabel) {
      if (activeEntry) {
        if (activeEntry.pendingCount === 0 && activeEntry.sentCount > 0) {
          el.queueRunningLabel.textContent = activeEntry.fileName + ' (100% completado)';
        } else {
          el.queueRunningLabel.textContent = activeEntry.fileName + ' (' + activeEntry.pendingCount + ' pend.)';
        }
        el.queueRunningLabel.title = activeEntry.fileName;
      } else {
        el.queueRunningLabel.textContent = 'Ninguno en ejecución';
        el.queueRunningLabel.title = '';
      }
    }

    if (el.queueNextLabel) {
      if (nextEntry) {
        el.queueNextLabel.textContent = nextEntry.fileName + ' (' + nextEntry.pendingCount + ' pend.)';
        el.queueNextLabel.title = nextEntry.fileName;
      } else {
        el.queueNextLabel.textContent = 'Sin siguiente en cola';
        el.queueNextLabel.title = '';
      }
    }

    if (el.queueWaitingLabel) {
      if (waitingEntries.length > 0) {
        var waitingPending = waitingEntries.reduce(function (acc, item) {
          return acc + Number(item.pendingCount || 0);
        }, 0);
        el.queueWaitingLabel.textContent =
          waitingEntries.length +
          (waitingEntries.length === 1 ? ' archivo más' : ' archivos más') +
          ' (' + waitingPending + ' pend.)';
        el.queueWaitingLabel.title = waitingEntries.map(function (w) { return w.fileName; }).join(', ');
      } else if (nextEntry) {
        el.queueWaitingLabel.textContent = '0 detrás del siguiente';
        el.queueWaitingLabel.title = '';
      } else {
        el.queueWaitingLabel.textContent = '0 en espera';
        el.queueWaitingLabel.title = '';
      }
    }

    if (!el.queueList) return;
    el.queueList.innerHTML = '';

    var displayed = getDisplayedBatch();
    var displayedId = displayed ? displayed.id : null;
    var fragment = document.createDocumentFragment();
    var orderNum = 0;

    queue.forEach(function (entry) {
      var meta = getQueueRoleMeta(entry);
      var isViewed = displayedId === entry.id;
      var li = document.createElement('li');
      li.className = 'queue-item ' + meta.itemCls + (isViewed && queue.length > 1 ? ' queue-item-viewing' : '');

      var mainDiv = document.createElement('div');
      mainDiv.className = 'queue-item-main';

      var posSpan = document.createElement('span');
      posSpan.className = 'queue-pos';
      if (entry.status === 'completed') {
        posSpan.textContent = '✓';
        posSpan.title = 'Lote completado';
      } else {
        orderNum += 1;
        posSpan.textContent = '#' + orderNum;
        posSpan.title = 'Posición #' + orderNum + ' en la cola';
      }
      mainDiv.appendChild(posSpan);

      var infoDiv = document.createElement('div');
      infoDiv.className = 'queue-item-info';

      var topRow = document.createElement('div');
      topRow.className = 'queue-item-top';

      var roleBadge = document.createElement('span');
      roleBadge.className = 'queue-badge ' + meta.cls;
      if (entry.queueRole === 'active' && !(entry.pendingCount === 0 && entry.sentCount > 0)) {
        roleBadge.textContent = '● ' + meta.text;
      } else if (entry.queueRole === 'next') {
        roleBadge.textContent = '➜ ' + meta.text;
      } else if (entry.queueRole === 'waiting') {
        roleBadge.textContent = '⏳ ' + meta.text;
      } else {
        roleBadge.textContent = '✓ ' + meta.text;
      }
      topRow.appendChild(roleBadge);

      var nameSpan = document.createElement('span');
      nameSpan.className = 'queue-item-name';
      nameSpan.textContent = entry.fileName;
      topRow.appendChild(nameSpan);

      if (entry.sheetName) {
        var sheetChip = document.createElement('span');
        sheetChip.className = 'meta-chip';
        sheetChip.textContent = entry.sheetName;
        topRow.appendChild(sheetChip);
      }

      if (isViewed && queue.length > 1) {
        var viewingBadge = document.createElement('span');
        viewingBadge.className = 'queue-badge queue-badge-viewing';
        viewingBadge.textContent = 'Viendo';
        topRow.appendChild(viewingBadge);
      }

      infoDiv.appendChild(topRow);

      var validTotal = Number(entry.pendingCount || 0) + Number(entry.sentCount || 0);
      var pct = validTotal > 0 ? Math.round((Number(entry.sentCount || 0) / validTotal) * 100) : 0;

      var subRow = document.createElement('div');
      subRow.className = 'queue-item-sub';

      var countsSpan = document.createElement('span');
      var statsParts = [
        entry.sentCount + '/' + validTotal + ' enviados',
        entry.pendingCount + ' pendientes'
      ];
      if (entry.errorCount > 0) {
        statsParts.push(entry.errorCount + (entry.errorCount === 1 ? ' inválido' : ' inválidos'));
      }
      countsSpan.textContent = statsParts.join(' · ');
      subRow.appendChild(countsSpan);

      var miniBar = document.createElement('div');
      miniBar.className = 'queue-mini-bar';
      miniBar.title = pct + '% completado';
      var miniFill = document.createElement('div');
      miniFill.className = 'queue-mini-fill';
      miniFill.style.width = pct + '%';
      miniBar.appendChild(miniFill);
      subRow.appendChild(miniBar);

      infoDiv.appendChild(subRow);
      mainDiv.appendChild(infoDiv);
      li.appendChild(mainDiv);

      var actionsDiv = document.createElement('div');
      actionsDiv.className = 'queue-item-actions';

      if (entry.status === 'queued') {
        var queuedPos = queuedEntries.findIndex(function (q) { return q.id === entry.id; });

        var upBtn = document.createElement('button');
        upBtn.type = 'button';
        upBtn.className = 'icon-btn';
        upBtn.textContent = '↑';
        upBtn.title = 'Subir prioridad en la cola';
        upBtn.setAttribute('aria-label', 'Subir prioridad de ' + entry.fileName);
        upBtn.disabled = queuedPos <= 0;
        upBtn.addEventListener('click', function () {
          moveBatchById(entry.id, 'up');
        });
        actionsDiv.appendChild(upBtn);

        var downBtn = document.createElement('button');
        downBtn.type = 'button';
        downBtn.className = 'icon-btn';
        downBtn.textContent = '↓';
        downBtn.title = 'Bajar prioridad en la cola';
        downBtn.setAttribute('aria-label', 'Bajar prioridad de ' + entry.fileName);
        downBtn.disabled = queuedPos === -1 || queuedPos >= queuedEntries.length - 1;
        downBtn.addEventListener('click', function () {
          moveBatchById(entry.id, 'down');
        });
        actionsDiv.appendChild(downBtn);

        var runBtn = document.createElement('button');
        runBtn.type = 'button';
        runBtn.className = 'btn btn-whatsapp-outline btn-sm';
        runBtn.textContent = 'Ejecutar';
        runBtn.title = 'Poner este Excel en ejecución ahora';
        runBtn.addEventListener('click', function () {
          activateBatchById(entry.id);
        });
        actionsDiv.appendChild(runBtn);
      }

      var viewBtn = document.createElement('button');
      viewBtn.type = 'button';
      viewBtn.className = 'btn btn-secondary btn-sm';
      viewBtn.textContent = isViewed ? 'Viendo' : 'Ver';
      viewBtn.disabled = isViewed;
      viewBtn.title = isViewed ? 'Mostrando contactos de este lote' : 'Ver contactos de este Excel';
      viewBtn.addEventListener('click', function () {
        viewBatchById(entry.id);
      });
      actionsDiv.appendChild(viewBtn);

      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger-ghost btn-sm';
      delBtn.textContent = 'Eliminar';
      delBtn.title = 'Eliminar "' + entry.fileName + '" de la cola';
      delBtn.addEventListener('click', function () {
        deleteBatchById(entry.id);
      });
      actionsDiv.appendChild(delBtn);

      li.appendChild(actionsDiv);
      fragment.appendChild(li);
    });

    el.queueList.appendChild(fragment);
  }

  function renderStats() {
    var displayed = getDisplayedBatch();
    var viewingActive = isViewingActiveBatch();
    var items = displayed ? displayed.items : [];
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

    el.btnOpenNext.disabled = !viewingActive || pending === 0 || claimingNext || state.adbBusy || state.adbRoundBusy;
    if (!viewingActive) {
      el.btnOpenNext.textContent = 'Vista previa (no en ejecución)';
    } else if (state.adbRoundBusy) {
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
        el.btnOpenRound.disabled = !viewingActive || roundCount === 0 || claimingNext || state.adbBusy || state.adbRoundBusy;
        if (!viewingActive) {
          el.btnOpenRound.textContent = 'Abrir ronda (lote en cola)';
        } else if (state.adbRoundBusy) {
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
    var displayed = getDisplayedBatch();
    var viewingActive = isViewingActiveBatch();
    var displayedEntry = getDisplayedQueueEntry();
    var isQueuedPreview = Boolean(displayedEntry && displayedEntry.status === 'queued');
    var filtered = getFilteredItems();
    el.contactsTbody.innerHTML = '';

    if (!displayed || filtered.length === 0) {
      el.emptyFilterState.classList.remove('hidden');
      return;
    }
    el.emptyFilterState.classList.add('hidden');

    var fragment = document.createDocumentFragment();
    var allItems = displayed.items;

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
        if (isQueuedPreview) {
          statusBtn.disabled = true;
          statusBtn.title = 'Lote en cola de espera';
        } else {
          statusBtn.title = 'Clic para marcar como pendiente';
          statusBtn.addEventListener('click', function () {
            toggleItemStatus(item.id);
          });
        }
      } else if (item.status === 'pending') {
        statusBtn.className = 'status-badge status-pending';
        statusBtn.textContent = 'Pendiente';
        if (isQueuedPreview) {
          statusBtn.disabled = true;
          statusBtn.title = 'Lote en cola de espera';
        } else {
          statusBtn.title = 'Clic para marcar como enviado';
          statusBtn.addEventListener('click', function () {
            toggleItemStatus(item.id);
          });
        }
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

      if (!item.phoneValid) {
        var disabledSpan = document.createElement('span');
        disabledSpan.className = 'contact-meta';
        disabledSpan.textContent = 'Corregir en Excel';
        stack.appendChild(disabledSpan);
      } else if (!viewingActive) {
        var previewSpan = document.createElement('span');
        previewSpan.className = 'contact-meta';
        previewSpan.textContent = isQueuedPreview ? 'En cola de espera' : 'Lote completado';
        stack.appendChild(previewSpan);
      } else if (state.openMode === 'adb') {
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
      else if (
        entry.eventType === 'batch_loaded' ||
        entry.eventType === 'batch_cleared' ||
        entry.eventType === 'batch_advanced' ||
        entry.eventType === 'batch_activated' ||
        entry.eventType === 'batch_reordered'
      ) {
        li.classList.add('activity-batch');
      }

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
    if (el.nameOrderSelect) {
      el.nameOrderSelect.value = state.nameOrder;
    }

    renderActivity();
    renderQueue();

    var displayed = getDisplayedBatch();
    if (!displayed) {
      el.uploadSection.classList.remove('hidden');
      el.workspaceSection.classList.add('hidden');
      return;
    }

    el.uploadSection.classList.add('hidden');
    el.workspaceSection.classList.remove('hidden');

    var displayedEntry = getDisplayedQueueEntry();
    var roleMeta = getQueueRoleMeta(displayedEntry);
    var viewingActive = isViewingActiveBatch();

    if (el.activeBatchRoleBadge) {
      el.activeBatchRoleBadge.className = 'queue-badge ' + roleMeta.cls;
      el.activeBatchRoleBadge.textContent = roleMeta.text;
    }

    if (el.previewBanner) {
      if (!viewingActive) {
        el.previewBanner.classList.remove('hidden');
        var activeInfo = state.batch
          ? (' El envío sigue ejecutándose sobre "' + state.batch.fileName + '".')
          : ' No hay ningún lote en ejecución actualmente.';
        el.previewBannerText.textContent =
          'Vista previa de "' + displayed.fileName + '" (' + roleMeta.text + ').' + activeInfo;
        if (el.btnPreviewActivate) {
          var canActivate = Boolean(displayedEntry && displayedEntry.status === 'queued');
          el.btnPreviewActivate.classList.toggle('hidden', !canActivate);
        }
        if (el.btnPreviewBack) {
          el.btnPreviewBack.classList.toggle('hidden', !state.batch);
        }
      } else {
        el.previewBanner.classList.add('hidden');
      }
    }

    el.fileNameLabel.textContent = displayed.fileName;
    el.sheetNameBadge.textContent = 'Hoja: ' + displayed.sheetName;

    var cols = displayed.detectedColumns || {};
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
    if (el.modalNameOrderSelect) {
      el.modalNameOrderSelect.value = state.nameOrder;
    }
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

    var nextOrder = el.modalNameOrderSelect
      ? Templates.normalizeNameOrder(el.modalNameOrderSelect.value)
      : state.nameOrder;

    var variantsUnchanged = parsed.length === state.variants.length &&
      parsed.every(function (v, idx) { return v === state.variants[idx]; });

    if (variantsUnchanged && nextOrder !== state.nameOrder) {
      closeTemplatesModal();
      setNameOrder(nextOrder);
      return;
    }

    var pendingUpdates = [];
    if (state.serverMode) {
      if (state.batch) {
        var prev = -1;
        state.batch.items.forEach(function (item) {
          if (item.status === 'pending') {
            var nextIdx = Templates.pickRandomIndex(parsed.length, prev);
            prev = nextIdx;
            var nextMsg = Templates.renderMessage(parsed[nextIdx], item, nextOrder);
            var nextWaUrl = item.phoneValid ? Templates.buildWaMeUrl(item.phoneNormalized, nextMsg) : '';
            pendingUpdates.push({
              id: item.id,
              variantIndex: nextIdx,
              message: nextMsg,
              waUrl: nextWaUrl
            });
          }
        });
      }

      apiFetch('/api/variants', {
        method: 'PUT',
        body: {
          variants: parsed,
          pendingUpdates: pendingUpdates,
          nameOrder: nextOrder
        }
      }).then(function (resp) {
        if (typeof resp.revision === 'number') state.revision = resp.revision;
        state.variants = resp.variants || parsed;
        state.nameOrder = Templates.normalizeNameOrder(resp.nameOrder || nextOrder);
        if (resp.batch !== undefined) state.batch = resp.batch;
        if (Array.isArray(resp.queue)) state.queue = resp.queue;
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

    state.localBatches.forEach(function (batchObj) {
      var prevLocal = -1;
      batchObj.items.forEach(function (item) {
        if (item.status === 'pending') {
          var nextIdx = Templates.pickRandomIndex(parsed.length, prevLocal);
          prevLocal = nextIdx;
          var nextMsg = Templates.renderMessage(parsed[nextIdx], item, nextOrder);
          var nextWaUrl = item.phoneValid ? Templates.buildWaMeUrl(item.phoneNormalized, nextMsg) : '';
          item.variantIndex = nextIdx;
          item.message = nextMsg;
          item.waUrl = nextWaUrl;
        }
      });
    });

    state.variants = parsed;
    state.nameOrder = nextOrder;
    saveStoredVariants();
    saveStoredNameOrder();
    reconcileLocalQueue();
    saveStoredLocalBatches();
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
      handleFiles(e.dataTransfer.files);
    }
  });

  if (el.queueSection) {
    el.queueSection.addEventListener('dragover', function (e) {
      if (e.dataTransfer && e.dataTransfer.types && Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') !== -1) {
        e.preventDefault();
        el.queueSection.classList.add('dragover');
      }
    });

    el.queueSection.addEventListener('dragleave', function (e) {
      if (!el.queueSection.contains(e.relatedTarget)) {
        el.queueSection.classList.remove('dragover');
      }
    });

    el.queueSection.addEventListener('drop', function (e) {
      e.preventDefault();
      el.queueSection.classList.remove('dragover');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handleFiles(e.dataTransfer.files);
      }
    });
  }

  el.fileInput.addEventListener('change', function (e) {
    if (e.target.files && e.target.files.length > 0) {
      handleFiles(e.target.files);
    }
  });

  el.btnReloadFile.addEventListener('click', function () {
    el.fileInput.click();
  });

  if (el.btnAddToQueue) {
    el.btnAddToQueue.addEventListener('click', function () {
      el.fileInput.click();
    });
  }

  if (el.btnClearCompleted) {
    el.btnClearCompleted.addEventListener('click', clearCompletedBatches);
  }

  if (el.btnClearQueue) {
    el.btnClearQueue.addEventListener('click', clearEntireQueue);
  }

  if (el.btnPreviewActivate) {
    el.btnPreviewActivate.addEventListener('click', function () {
      if (state.viewingBatchId !== null) {
        activateBatchById(state.viewingBatchId);
      }
    });
  }

  if (el.btnPreviewBack) {
    el.btnPreviewBack.addEventListener('click', function () {
      state.viewingBatchId = null;
      state.viewedBatch = null;
      state.filter = 'all';
      state.search = '';
      if (el.searchInput) el.searchInput.value = '';
      renderAll();
    });
  }

  el.btnRerollPending.addEventListener('click', rerollAllPending);

  el.btnClearBatch.addEventListener('click', function () {
    var displayed = getDisplayedBatch();
    if (!displayed) return;
    deleteBatchById(displayed.id);
  });

  el.btnOpenNext.addEventListener('click', openNextPending);

  if (el.btnOpenRound) {
    el.btnOpenRound.addEventListener('click', openRoundViaAdb);
  }

  if (el.nameOrderSelect) {
    el.nameOrderSelect.addEventListener('change', function (e) {
      setNameOrder(e.target.value);
    });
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

  window.addEventListener('storage', function (e) {
    if (state.serverMode) return;
    if (
      e.key === STORAGE_QUEUE_KEY ||
      e.key === STORAGE_BATCH_KEY ||
      e.key === STORAGE_VARIANTS_KEY ||
      e.key === STORAGE_NAME_ORDER_KEY
    ) {
      state.variants = loadStoredVariants();
      state.nameOrder = loadStoredNameOrder();
      state.localBatches = loadStoredLocalBatches();
      reconcileLocalQueue();
      renderAll();
    }
  });

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') {
      if (state.serverMode) {
        fetchServerState();
      } else {
        state.localBatches = loadStoredLocalBatches();
        reconcileLocalQueue();
        renderAll();
      }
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
  reconcileLocalQueue();
  renderAll();
  syncAdbPolling();
  initServerIntegration();
})();
