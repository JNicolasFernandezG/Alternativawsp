(function () {
  'use strict';

  var STORAGE_BATCH_KEY = 'asistodo_wame_batch_v1';
  var STORAGE_QUEUE_KEY = 'asistodo_wame_queue_v2';
  var STORAGE_VARIANTS_KEY = 'asistodo_wame_variants_v3';
  var STORAGE_NAME_ORDER_KEY = 'asistodo_wame_name_order_v2';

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
    queue: [],
    uploading: false
  };

  var eventSource = null;
  var toastTimer = null;
  var draggedBatchId = null;

  var el = {
    alertBanner: document.getElementById('alertBanner'),
    fileInput: document.getElementById('fileInput'),
    liveBadge: document.getElementById('liveBadge'),
    liveBadgeText: document.getElementById('liveBadgeText'),
    btnSampleExcel: document.getElementById('btnSampleExcel'),
    btnAddExcel: document.getElementById('btnAddExcel'),
    btnLogout: document.getElementById('btnLogout'),

    indRunningValue: document.getElementById('indRunningValue'),
    indRunningSub: document.getElementById('indRunningSub'),
    indNextValue: document.getElementById('indNextValue'),
    indNextSub: document.getElementById('indNextSub'),
    indWaitingValue: document.getElementById('indWaitingValue'),
    indWaitingSub: document.getElementById('indWaitingSub'),

    emptyQueueCard: document.getElementById('emptyQueueCard'),
    emptyDropzone: document.getElementById('emptyDropzone'),
    queueBoard: document.getElementById('queueBoard'),

    activeStatusChip: document.getElementById('activeStatusChip'),
    activeBatchContainer: document.getElementById('activeBatchContainer'),
    btnClearQueue: document.getElementById('btnClearQueue'),

    waitingCountBadge: document.getElementById('waitingCountBadge'),
    waitingQueueList: document.getElementById('waitingQueueList'),
    emptyWaitingState: document.getElementById('emptyWaitingState'),

    completedSection: document.getElementById('completedSection'),
    completedCountBadge: document.getElementById('completedCountBadge'),
    btnClearCompleted: document.getElementById('btnClearCompleted'),
    completedQueueList: document.getElementById('completedQueueList'),

    uploadResultModal: document.getElementById('uploadResultModal'),
    uploadSuccessAnim: document.getElementById('uploadSuccessAnim'),
    uploadModalTitle: document.getElementById('uploadModalTitle'),
    uploadModalSubtitle: document.getElementById('uploadModalSubtitle'),
    btnCloseUploadModal: document.getElementById('btnCloseUploadModal'),
    btnAcceptUploadModal: document.getElementById('btnAcceptUploadModal'),
    uploadSummaryChips: document.getElementById('uploadSummaryChips'),
    uploadAllCleanBox: document.getElementById('uploadAllCleanBox'),
    uploadDiffNotice: document.getElementById('uploadDiffNotice'),
    uploadDiffHeading: document.getElementById('uploadDiffHeading'),
    uploadDiffDesc: document.getElementById('uploadDiffDesc'),
    uploadDiffTabs: document.getElementById('uploadDiffTabs'),
    tabModifiedPhones: document.getElementById('tabModifiedPhones'),
    tabInvalidPhones: document.getElementById('tabInvalidPhones'),
    tabModifiedCount: document.getElementById('tabModifiedCount'),
    tabInvalidCount: document.getElementById('tabInvalidCount'),
    uploadDiffTableWrap: document.getElementById('uploadDiffTableWrap'),
    uploadDiffTbody: document.getElementById('uploadDiffTbody'),

    toast: document.getElementById('toast')
  };

  var currentUploadReport = null;

  function loadStoredVariants() {
    try {
      var raw = localStorage.getItem(STORAGE_VARIANTS_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch (_) {}
    return Templates.DEFAULT_VARIANTS.slice();
  }

  function loadStoredNameOrder() {
    try {
      return Templates.normalizeNameOrder(localStorage.getItem(STORAGE_NAME_ORDER_KEY));
    } catch (_) {}
    return 'apellido_nombre';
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
    } catch (_) {}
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
    } catch (_) {}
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

  function formatDateTime(isoString) {
    if (!isoString) return '';
    try {
      var d = new Date(isoString);
      return d.toLocaleString('es-AR', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (_) {
      return '';
    }
  }

  function apiFetch(url, options) {
    var opts = Object.assign({
      credentials: 'same-origin',
      headers: { 'Accept': 'application/json' }
    }, options || {});

    if (opts.body && typeof opts.body === 'object' && !(opts.body instanceof FormData)) {
      opts.headers = Object.assign({}, opts.headers, { 'Content-Type': 'application/json' });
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

  function fetchServerState() {
    if (!state.serverMode) return Promise.resolve();
    return apiFetch('/api/state', { method: 'GET' })
      .then(function (data) {
        if (!data) return;
        if (typeof data.revision === 'number') state.revision = data.revision;
        if (Array.isArray(data.variants) && data.variants.length > 0) {
          state.variants = data.variants;
        } else {
          state.variants = Templates.DEFAULT_VARIANTS.slice();
        }
        state.nameOrder = Templates.normalizeNameOrder(data.nameOrder);
        state.queue = Array.isArray(data.queue) ? data.queue : [];
        if (typeof data.clients === 'number') {
          setLiveBadgeState(true, data.clients);
        }
        renderAll();
      })
      .catch(function (err) {
        if (err && err.message !== 'SESSION_EXPIRED') {
          showAlert('No se pudo sincronizar la cola con el servidor: ' + err.message);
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
      if (typeof payload.revision === 'number' && payload.revision <= state.revision) return;
      if (typeof payload.revision === 'number') state.revision = payload.revision;
      if (Array.isArray(payload.queue)) {
        state.queue = payload.queue;
        renderAll();
      } else {
        fetchServerState();
      }
    });

    eventSource.addEventListener('state_refresh', function (evt) {
      var payload = {};
      try { payload = JSON.parse(evt.data || '{}'); } catch (_) {}
      if (typeof payload.revision === 'number' && payload.revision <= state.revision) return;
      if (payload.activityEntry && payload.activityEntry.summary) {
        showToast(payload.activityEntry.summary);
      }
      fetchServerState();
    });

    eventSource.onerror = function () {
      setLiveBadgeState(false);
    };
  }

  function buildContactItem(rawContact, index, prevVariantIndex, batchUid, auditCollector) {
    var phoneInfo = Phone.normalizeArgentinaPhone(rawContact.telefonoRaw);
    var variantIndex = Templates.pickRandomIndex(state.variants.length, prevVariantIndex);
    var template = state.variants[variantIndex] || '';
    var message = Templates.renderMessage(template, rawContact, state.nameOrder);
    var waUrl = phoneInfo.valid ? Templates.buildWaMeUrl(phoneInfo.normalized, message) : '';
    var uid = batchUid || (Date.now() + '_' + Math.floor(Math.random() * 100000));

    if (auditCollector) {
      if (phoneInfo.valid && phoneInfo.modified) {
        auditCollector.modified.push({
          fileName: auditCollector.fileName,
          excelRow: rawContact.excelRow,
          nombre: rawContact.nombre,
          apellido: rawContact.apellido,
          raw: rawContact.telefonoRaw,
          normalized: phoneInfo.normalized,
          displayNew: Phone.formatDisplayPhone(phoneInfo.normalized),
          rule: phoneInfo.modificationSummary || 'Normalizado según reglas vigentes'
        });
      } else if (!phoneInfo.valid) {
        auditCollector.invalid.push({
          fileName: auditCollector.fileName,
          excelRow: rawContact.excelRow,
          nombre: rawContact.nombre,
          apellido: rawContact.apellido,
          raw: rawContact.telefonoRaw || '(vacío)',
          reason: phoneInfo.reason || 'Formato no reconocido'
        });
      }
    }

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
      reader.onload = function (evt) { resolve(evt.target.result); };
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
    if (state.uploading) {
      showToast('Esperá a que termine la carga actual.');
      return;
    }

    state.uploading = true;
    showAlert('');

    var addedCount = 0;
    var totalContacts = 0;
    var validContacts = 0;
    var firstAddedName = '';
    var firstAddedRole = '';
    var modifiedEntries = [];
    var invalidEntries = [];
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
            var fileAudit = {
              fileName: result.fileName,
              modified: [],
              invalid: []
            };
            var items = result.contacts.map(function (contact, idx) {
              var item = buildContactItem(contact, idx, prevVariant, batchUid, fileAudit);
              prevVariant = item.variantIndex;
              return item;
            });
            var fileValidCount = items.filter(function (it) { return it.phoneValid; }).length;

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
                if (Array.isArray(resp.queue)) state.queue = resp.queue;
                addedCount += 1;
                totalContacts += items.length;
                validContacts += fileValidCount;
                Array.prototype.push.apply(modifiedEntries, fileAudit.modified);
                Array.prototype.push.apply(invalidEntries, fileAudit.invalid);
                if (!firstAddedName) {
                  firstAddedName = result.fileName;
                  firstAddedRole = resp.addedBatch ? resp.addedBatch.queueRole : '';
                }
              });
            }

            var addedLocal = enqueueBatchLocally(newBatch);
            addedCount += 1;
            totalContacts += items.length;
            validContacts += fileValidCount;
            Array.prototype.push.apply(modifiedEntries, fileAudit.modified);
            Array.prototype.push.apply(invalidEntries, fileAudit.invalid);
            if (!firstAddedName) {
              firstAddedName = result.fileName;
              firstAddedRole = addedLocal.status === 'active' ? 'active' : 'queued';
            }
          })
          .catch(function (err) {
            if (err && err.message === 'SESSION_EXPIRED') throw err;
            errors.push(file.name + ': ' + (err && err.message ? err.message : 'Error al leer el archivo.'));
          });
      });
    });

    chain
      .catch(function () {})
      .finally(function () {
        state.uploading = false;
        el.fileInput.value = '';
        if (addedCount > 0) {
          renderAll();
          openUploadResultModal({
            addedCount: addedCount,
            totalContacts: totalContacts,
            validContacts: validContacts,
            firstAddedName: firstAddedName,
            firstAddedRole: firstAddedRole,
            modifiedEntries: modifiedEntries,
            invalidEntries: invalidEntries
          });
        }
        if (errors.length > 0) {
          showAlert('Algunos archivos no se pudieron cargar: ' + errors.join(' | '));
        }
      });
  }

  function reorderQueuedBatches(orderedIds) {
    if (!Array.isArray(orderedIds) || orderedIds.length <= 1) return;

    if (state.serverMode) {
      apiFetch('/api/batches/reorder', {
        method: 'POST',
        body: { orderedIds: orderedIds }
      }).then(function (resp) {
        if (typeof resp.revision === 'number') state.revision = resp.revision;
        if (Array.isArray(resp.queue)) state.queue = resp.queue;
        renderAll();
        if (resp.activityEntry && resp.activityEntry.summary) {
          showToast(resp.activityEntry.summary);
        }
      }).catch(function (err) {
        if (err && err.message !== 'SESSION_EXPIRED') {
          showToast('Error al reordenar la cola: ' + err.message);
          fetchServerState();
        }
      });
      return;
    }

    var queued = sortLocalBatches(
      state.localBatches.filter(function (b) { return b.status === 'queued'; })
    );
    var byId = {};
    queued.forEach(function (b) { byId[b.id] = b; });

    var nextSeq = [];
    var seen = {};
    orderedIds.forEach(function (id) {
      if (byId[id] && !seen[id]) {
        seen[id] = true;
        nextSeq.push(byId[id]);
      }
    });
    queued.forEach(function (b) {
      if (!seen[b.id]) {
        seen[b.id] = true;
        nextSeq.push(b);
      }
    });

    for (var i = 0; i < nextSeq.length; i++) {
      nextSeq[i].queueOrder = 100 + i * 10;
    }
    reconcileLocalQueue();
    saveStoredLocalBatches();
    renderAll();
    if (nextSeq[0]) {
      showToast('Orden actualizado · Siguiente: "' + nextSeq[0].fileName + '"');
    }
  }

  function moveBatchById(batchId, direction) {
    var activeEntry = state.queue.find(function (q) { return q.status === 'active'; }) || null;
    var queuedIds = state.queue
      .filter(function (q) { return q.status === 'queued'; })
      .map(function (q) { return q.id; });

    // Bajar el lote en ejecución -> lo pausa y ejecuta el Siguiente
    if (activeEntry && activeEntry.id === batchId) {
      if (direction === 'down' && queuedIds.length > 0) {
        activateBatchById(queuedIds[0]);
      }
      return;
    }

    var idx = queuedIds.indexOf(batchId);
    if (idx === -1) return;

    if (direction === 'top') {
      if (idx === 0) return;
      queuedIds.splice(idx, 1);
      queuedIds.unshift(batchId);
      reorderQueuedBatches(queuedIds);
      return;
    }

    // Subir el primer lote en espera (Siguiente) -> pausa el actual en ejecución y activa este
    if (direction === 'up' && idx === 0) {
      activateBatchById(batchId);
      return;
    }

    var swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= queuedIds.length) return;
    var tmp = queuedIds[idx];
    queuedIds[idx] = queuedIds[swapIdx];
    queuedIds[swapIdx] = tmp;
    reorderQueuedBatches(queuedIds);
  }

  function activateBatchById(batchId) {
    if (state.serverMode) {
      apiFetch('/api/batches/' + encodeURIComponent(batchId) + '/activate', {
        method: 'POST',
        body: {}
      }).then(function (resp) {
        if (typeof resp.revision === 'number') state.revision = resp.revision;
        if (Array.isArray(resp.queue)) state.queue = resp.queue;
        renderAll();
        if (resp.pausedBatch && resp.batch) {
          showToast('Pausado "' + resp.pausedBatch.fileName + '" (' + resp.pausedBatch.sentCount + ' env., ' + resp.pausedBatch.pendingCount + ' pend.) · En ejecución: "' + resp.batch.fileName + '"');
        } else if (resp.batch) {
          showToast('Ahora en ejecución: "' + resp.batch.fileName + '"');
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

    var currentActive = state.localBatches.find(function (b) { return b.status === 'active'; });
    var otherQueued = sortLocalBatches(
      state.localBatches.filter(function (b) {
        return b.status === 'queued' && b.id !== target.id && (!currentActive || b.id !== currentActive.id);
      })
    );

    var pausedInfo = null;
    var nextQueuedList = [];
    if (currentActive && currentActive.id !== target.id) {
      var activeCounts = computeBatchCounts(currentActive);
      if (activeCounts.pendingCount === 0) {
        currentActive.status = 'completed';
        currentActive.completedAt = new Date().toISOString();
      } else {
        currentActive.status = 'queued';
        currentActive.completedAt = null;
        nextQueuedList.push(currentActive);
        pausedInfo = {
          fileName: currentActive.fileName,
          sentCount: activeCounts.sentCount,
          pendingCount: activeCounts.pendingCount
        };
      }
    }

    otherQueued.forEach(function (q) { nextQueuedList.push(q); });

    target.status = 'active';
    target.completedAt = null;
    target.queueOrder = 10;
    for (var i = 0; i < nextQueuedList.length; i++) {
      nextQueuedList[i].queueOrder = 20 + i * 10;
    }

    reconcileLocalQueue();
    saveStoredLocalBatches();
    renderAll();
    if (pausedInfo) {
      showToast('Pausado "' + pausedInfo.fileName + '" (' + pausedInfo.sentCount + ' env., ' + pausedInfo.pendingCount + ' pend.) · En ejecución: "' + target.fileName + '"');
    } else {
      showToast('Ahora en ejecución: "' + target.fileName + '"');
    }
  }

  function deleteBatchById(batchId) {
    var entry = state.queue.find(function (q) { return q.id === batchId; });
    var name = entry ? entry.fileName : 'este lote';
    var promptMsg = entry && entry.queueRole === 'active' && entry.sentCount > 0 && entry.pendingCount > 0
      ? ('¿Eliminar el lote en ejecución "' + name + '" (' + entry.sentCount + ' enviados, ' + entry.pendingCount + ' pendientes)? El siguiente lote en cola pasará a ejecutarse.')
      : ('¿Eliminar "' + name + '" de la cola?');

    if (!window.confirm(promptMsg)) return;

    if (state.serverMode) {
      apiFetch('/api/batches/' + encodeURIComponent(batchId), { method: 'DELETE' })
        .then(function (resp) {
          if (typeof resp.revision === 'number') state.revision = resp.revision;
          if (Array.isArray(resp.queue)) state.queue = resp.queue;
          showAlert('');
          renderAll();
          if (resp.promotedBatch) {
            showToast('Eliminado "' + name + '" · En ejecución: "' + resp.promotedBatch.fileName + '"');
          } else {
            showToast('Se eliminó "' + name + '" de la cola.');
          }
        })
        .catch(function (err) {
          if (err && err.message !== 'SESSION_EXPIRED') {
            showToast('Error al eliminar el lote: ' + err.message);
          }
        });
      return;
    }

    var wasActive = Boolean(entry && entry.status === 'active');
    state.localBatches = state.localBatches.filter(function (b) { return b.id !== batchId; });
    reconcileLocalQueue();
    saveStoredLocalBatches();
    showAlert('');
    renderAll();
    var nextActive = state.queue.find(function (q) { return q.status === 'active'; });
    if (wasActive && nextActive) {
      showToast('Eliminado "' + name + '" · En ejecución: "' + nextActive.fileName + '"');
    } else {
      showToast('Se eliminó "' + name + '" de la cola.');
    }
  }

  function clearCompletedBatches() {
    if (state.serverMode) {
      apiFetch('/api/batches/completed', { method: 'DELETE' })
        .then(function (resp) {
          if (typeof resp.revision === 'number') state.revision = resp.revision;
          if (Array.isArray(resp.queue)) state.queue = resp.queue;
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
    if (state.queue.length === 0) return;
    if (!window.confirm('¿Vaciar toda la cola y eliminar los ' + state.queue.length + ' archivos Excel cargados?')) {
      return;
    }

    if (state.serverMode) {
      apiFetch('/api/batch', { method: 'DELETE' })
        .then(function (resp) {
          if (typeof resp.revision === 'number') state.revision = resp.revision;
          state.queue = [];
          showAlert('');
          renderAll();
          showToast('Cola vaciada en todas las PCs.');
        })
        .catch(function (err) {
          if (err && err.message !== 'SESSION_EXPIRED') {
            showToast('Error al vaciar la cola: ' + err.message);
          }
        });
      return;
    }

    state.localBatches = [];
    state.queue = [];
    saveStoredLocalBatches();
    showAlert('');
    renderAll();
    showToast('Cola vaciada.');
  }

  function buildStatsRow(entry) {
    var validTotal = Number(entry.pendingCount || 0) + Number(entry.sentCount || 0);
    var pct = validTotal > 0 ? Math.round((Number(entry.sentCount || 0) / validTotal) * 100) : 0;

    var subRow = document.createElement('div');
    subRow.className = 'queue-item-sub';

    var countsSpan = document.createElement('span');
    var parts = [
      entry.totalCount + ' contactos',
      entry.sentCount + '/' + validTotal + ' enviados',
      entry.pendingCount + ' pendientes'
    ];
    if (entry.errorCount > 0) {
      parts.push(entry.errorCount + (entry.errorCount === 1 ? ' inválido' : ' inválidos'));
    }
    if (entry.loadedAt) {
      parts.push('Cargado ' + formatDateTime(entry.loadedAt));
    }
    countsSpan.textContent = parts.join(' · ');
    subRow.appendChild(countsSpan);

    var miniBar = document.createElement('div');
    miniBar.className = 'queue-mini-bar queue-mini-bar-wide';
    miniBar.title = pct + '% completado';
    var miniFill = document.createElement('div');
    miniFill.className = 'queue-mini-fill';
    miniFill.style.width = pct + '%';
    miniBar.appendChild(miniFill);
    subRow.appendChild(miniBar);

    var pctSpan = document.createElement('span');
    pctSpan.className = 'queue-pct';
    pctSpan.textContent = pct + '%';
    subRow.appendChild(pctSpan);

    return subRow;
  }

  function clearDragIndicators() {
    document.querySelectorAll('.queue-item.drag-over-top, .queue-item.drag-over-bottom, .queue-item.dragging, .active-drop-target.drag-over-active').forEach(function (node) {
      node.classList.remove('drag-over-top', 'drag-over-bottom', 'dragging', 'drag-over-active');
    });
  }

  function renderActiveBatch(activeEntry, hasQueued) {
    el.activeBatchContainer.innerHTML = '';
    el.activeBatchContainer.classList.add('active-drop-target');

    if (!activeEntry) {
      el.activeStatusChip.className = 'queue-badge queue-badge-completed';
      el.activeStatusChip.textContent = 'Sin lote activo';
      var emptyDiv = document.createElement('div');
      emptyDiv.className = 'queue-empty-inline';
      emptyDiv.textContent = 'No hay ningún archivo Excel en ejecución actualmente.';
      el.activeBatchContainer.appendChild(emptyDiv);
      return;
    }

    var isFinished = activeEntry.pendingCount === 0 && activeEntry.sentCount > 0;
    el.activeStatusChip.className = isFinished
      ? 'queue-badge queue-badge-completed'
      : 'queue-badge queue-badge-active';
    el.activeStatusChip.textContent = isFinished ? '✓ 100% completado' : '● En ejecución';

    var card = document.createElement('div');
    card.className = 'queue-item ' + (isFinished ? 'queue-item-completed' : 'queue-item-active');

    var mainDiv = document.createElement('div');
    mainDiv.className = 'queue-item-main';

    var posSpan = document.createElement('span');
    posSpan.className = 'queue-pos queue-pos-active';
    posSpan.textContent = '#1';
    posSpan.title = 'Lote actualmente en ejecución';
    mainDiv.appendChild(posSpan);

    var infoDiv = document.createElement('div');
    infoDiv.className = 'queue-item-info';

    var topRow = document.createElement('div');
    topRow.className = 'queue-item-top';

    var badge = document.createElement('span');
    badge.className = isFinished ? 'queue-badge queue-badge-completed' : 'queue-badge queue-badge-active';
    badge.textContent = isFinished ? '✓ Completado (en pantalla)' : '● En ejecución';
    topRow.appendChild(badge);

    var nameSpan = document.createElement('span');
    nameSpan.className = 'queue-item-name';
    nameSpan.textContent = activeEntry.fileName;
    topRow.appendChild(nameSpan);

    if (activeEntry.sheetName) {
      var sheetChip = document.createElement('span');
      sheetChip.className = 'meta-chip';
      sheetChip.textContent = 'Hoja: ' + activeEntry.sheetName;
      topRow.appendChild(sheetChip);
    }

    infoDiv.appendChild(topRow);
    infoDiv.appendChild(buildStatsRow(activeEntry));
    mainDiv.appendChild(infoDiv);
    card.appendChild(mainDiv);

    var actionsDiv = document.createElement('div');
    actionsDiv.className = 'queue-item-actions';

    if (hasQueued) {
      var pauseDownBtn = document.createElement('button');
      pauseDownBtn.type = 'button';
      pauseDownBtn.className = 'btn btn-secondary btn-sm';
      pauseDownBtn.textContent = '↓ Pausar';
      pauseDownBtn.title = 'Pausar este lote donde quedó (pasa a Siguiente) y ejecutar el próximo';
      pauseDownBtn.addEventListener('click', function () {
        moveBatchById(activeEntry.id, 'down');
      });
      actionsDiv.appendChild(pauseDownBtn);
    }

    var delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-danger-ghost btn-sm';
    delBtn.textContent = 'Eliminar';
    delBtn.title = 'Eliminar lote en ejecución (si hay siguiente, pasará a ejecutarse)';
    delBtn.addEventListener('click', function () {
      deleteBatchById(activeEntry.id);
    });
    actionsDiv.appendChild(delBtn);

    card.appendChild(actionsDiv);
    el.activeBatchContainer.appendChild(card);
  }

  function renderWaitingQueue(queuedEntries) {
    el.waitingCountBadge.textContent = queuedEntries.length + ' en espera';
    el.waitingQueueList.innerHTML = '';

    if (queuedEntries.length === 0) {
      el.emptyWaitingState.classList.remove('hidden');
      return;
    }
    el.emptyWaitingState.classList.add('hidden');

    var hasActive = state.queue.some(function (q) { return q.status === 'active'; });
    var fragment = document.createDocumentFragment();
    queuedEntries.forEach(function (entry, idx) {
      var isNext = idx === 0;
      var isPaused = entry.sentCount > 0 && entry.pendingCount > 0;
      var li = document.createElement('li');
      li.className = 'queue-item queue-item-draggable ' + (isNext ? 'queue-item-next' : 'queue-item-waiting');
      li.setAttribute('draggable', 'true');
      li.setAttribute('data-batch-id', String(entry.id));

      li.addEventListener('dragstart', function (e) {
        if (e.target && e.target.closest && e.target.closest('button')) {
          e.preventDefault();
          return;
        }
        draggedBatchId = entry.id;
        li.classList.add('dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', 'batch:' + entry.id);
        }
      });

      li.addEventListener('dragend', function () {
        draggedBatchId = null;
        clearDragIndicators();
      });

      li.addEventListener('dragover', function (e) {
        if (draggedBatchId === null || draggedBatchId === entry.id) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        var rect = li.getBoundingClientRect();
        var after = (e.clientY - rect.top) > (rect.height / 2);
        li.classList.toggle('drag-over-bottom', after);
        li.classList.toggle('drag-over-top', !after);
      });

      li.addEventListener('dragleave', function () {
        li.classList.remove('drag-over-top', 'drag-over-bottom');
      });

      li.addEventListener('drop', function (e) {
        if (draggedBatchId === null || draggedBatchId === entry.id) return;
        e.preventDefault();
        e.stopPropagation();
        var rect = li.getBoundingClientRect();
        var insertAfter = (e.clientY - rect.top) > (rect.height / 2);

        var ids = queuedEntries.map(function (q) { return q.id; });
        var fromIdx = ids.indexOf(draggedBatchId);
        if (fromIdx === -1) {
          draggedBatchId = null;
          clearDragIndicators();
          return;
        }
        ids.splice(fromIdx, 1);
        var targetIdx = ids.indexOf(entry.id);
        if (targetIdx === -1) {
          draggedBatchId = null;
          clearDragIndicators();
          return;
        }
        ids.splice(insertAfter ? targetIdx + 1 : targetIdx, 0, draggedBatchId);

        draggedBatchId = null;
        clearDragIndicators();
        reorderQueuedBatches(ids);
      });

      var mainDiv = document.createElement('div');
      mainDiv.className = 'queue-item-main';

      var handleSpan = document.createElement('span');
      handleSpan.className = 'drag-handle';
      handleSpan.textContent = '⋮⋮';
      handleSpan.title = 'Arrastrá para mover según importancia (o soltalo arriba para ejecutar ahora)';
      handleSpan.setAttribute('aria-hidden', 'true');
      mainDiv.appendChild(handleSpan);

      var posSpan = document.createElement('span');
      posSpan.className = 'queue-pos';
      posSpan.textContent = '#' + (idx + 2);
      posSpan.title = isNext ? 'Siguiente en ejecutarse' : ('Posición #' + (idx + 2) + ' en la cola');
      mainDiv.appendChild(posSpan);

      var infoDiv = document.createElement('div');
      infoDiv.className = 'queue-item-info';

      var topRow = document.createElement('div');
      topRow.className = 'queue-item-top';

      var badge = document.createElement('span');
      badge.className = isNext ? 'queue-badge queue-badge-next' : 'queue-badge queue-badge-waiting';
      badge.textContent = isNext ? '➜ Siguiente' : '⏳ En cola de espera';
      topRow.appendChild(badge);

      if (isPaused) {
        var pausedBadge = document.createElement('span');
        pausedBadge.className = 'queue-badge queue-badge-paused';
        pausedBadge.textContent = '⏸ Pausado';
        pausedBadge.title = 'Retomará desde el próximo contacto pendiente (' + entry.sentCount + ' ya enviados)';
        topRow.appendChild(pausedBadge);
      }

      var nameSpan = document.createElement('span');
      nameSpan.className = 'queue-item-name';
      nameSpan.textContent = entry.fileName;
      topRow.appendChild(nameSpan);

      if (entry.sheetName) {
        var sheetChip = document.createElement('span');
        sheetChip.className = 'meta-chip';
        sheetChip.textContent = 'Hoja: ' + entry.sheetName;
        topRow.appendChild(sheetChip);
      }

      infoDiv.appendChild(topRow);
      infoDiv.appendChild(buildStatsRow(entry));
      mainDiv.appendChild(infoDiv);
      li.appendChild(mainDiv);

      var actionsDiv = document.createElement('div');
      actionsDiv.className = 'queue-item-actions';

      function bindSafeActionBtn(btn, handler) {
        btn.setAttribute('draggable', 'false');
        btn.addEventListener('mousedown', function (e) {
          e.stopPropagation();
        });
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          handler();
        });
      }

      if (idx > 0) {
        var topBtn = document.createElement('button');
        topBtn.type = 'button';
        topBtn.className = 'btn btn-secondary btn-sm';
        topBtn.textContent = '⇈ Al frente';
        topBtn.title = 'Mover al primer lugar de la cola (Siguiente)';
        bindSafeActionBtn(topBtn, function () {
          moveBatchById(entry.id, 'top');
        });
        actionsDiv.appendChild(topBtn);
      }

      var upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'icon-btn';
      upBtn.textContent = '↑';
      upBtn.title = (idx === 0 && hasActive)
        ? 'Pausar el lote en ejecución y pasar este a En ejecución'
        : 'Subir prioridad';
      upBtn.setAttribute('aria-label', 'Subir prioridad de ' + entry.fileName);
      upBtn.disabled = idx === 0 && !hasActive;
      bindSafeActionBtn(upBtn, function () {
        moveBatchById(entry.id, 'up');
      });
      actionsDiv.appendChild(upBtn);

      var downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'icon-btn';
      downBtn.textContent = '↓';
      downBtn.title = 'Bajar prioridad';
      downBtn.setAttribute('aria-label', 'Bajar prioridad de ' + entry.fileName);
      downBtn.disabled = idx === queuedEntries.length - 1;
      bindSafeActionBtn(downBtn, function () {
        moveBatchById(entry.id, 'down');
      });
      actionsDiv.appendChild(downBtn);

      var runBtn = document.createElement('button');
      runBtn.type = 'button';
      runBtn.className = 'btn btn-whatsapp-outline btn-sm';
      runBtn.textContent = 'Ejecutar ahora';
      runBtn.title = 'Pausar el lote actual donde quedó y ejecutar este Excel ahora';
      bindSafeActionBtn(runBtn, function () {
        activateBatchById(entry.id);
      });
      actionsDiv.appendChild(runBtn);

      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger-ghost btn-sm';
      delBtn.textContent = 'Eliminar';
      delBtn.title = 'Eliminar "' + entry.fileName + '" de la cola';
      bindSafeActionBtn(delBtn, function () {
        deleteBatchById(entry.id);
      });
      actionsDiv.appendChild(delBtn);

      li.appendChild(actionsDiv);
      fragment.appendChild(li);
    });

    el.waitingQueueList.appendChild(fragment);
  }

  function renderCompletedQueue(completedEntries) {
    if (completedEntries.length === 0) {
      el.completedSection.classList.add('hidden');
      return;
    }

    el.completedSection.classList.remove('hidden');
    el.completedCountBadge.textContent = String(completedEntries.length);
    el.completedQueueList.innerHTML = '';

    var fragment = document.createDocumentFragment();
    completedEntries.forEach(function (entry) {
      var li = document.createElement('li');
      li.className = 'queue-item queue-item-completed';

      var mainDiv = document.createElement('div');
      mainDiv.className = 'queue-item-main';

      var posSpan = document.createElement('span');
      posSpan.className = 'queue-pos';
      posSpan.textContent = '✓';
      mainDiv.appendChild(posSpan);

      var infoDiv = document.createElement('div');
      infoDiv.className = 'queue-item-info';

      var topRow = document.createElement('div');
      topRow.className = 'queue-item-top';

      var badge = document.createElement('span');
      badge.className = 'queue-badge queue-badge-completed';
      badge.textContent = '✓ Completado';
      topRow.appendChild(badge);

      var nameSpan = document.createElement('span');
      nameSpan.className = 'queue-item-name';
      nameSpan.textContent = entry.fileName;
      topRow.appendChild(nameSpan);

      if (entry.completedAt) {
        var doneChip = document.createElement('span');
        doneChip.className = 'meta-chip';
        doneChip.textContent = 'Fin ' + formatDateTime(entry.completedAt);
        topRow.appendChild(doneChip);
      }

      infoDiv.appendChild(topRow);
      infoDiv.appendChild(buildStatsRow(entry));
      mainDiv.appendChild(infoDiv);
      li.appendChild(mainDiv);

      var actionsDiv = document.createElement('div');
      actionsDiv.className = 'queue-item-actions';

      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger-ghost btn-sm';
      delBtn.textContent = 'Eliminar';
      delBtn.addEventListener('click', function () {
        deleteBatchById(entry.id);
      });
      actionsDiv.appendChild(delBtn);

      li.appendChild(actionsDiv);
      fragment.appendChild(li);
    });

    el.completedQueueList.appendChild(fragment);
  }

  function renderIndicators(activeEntry, nextEntry, waitingEntries) {
    if (activeEntry) {
      el.indRunningValue.textContent = activeEntry.fileName;
      el.indRunningValue.title = activeEntry.fileName;
      var validActive = Number(activeEntry.pendingCount || 0) + Number(activeEntry.sentCount || 0);
      el.indRunningSub.textContent = activeEntry.pendingCount === 0 && activeEntry.sentCount > 0
        ? ('100% completado (' + activeEntry.sentCount + '/' + validActive + ')')
        : (activeEntry.pendingCount + ' pendientes · ' + activeEntry.sentCount + '/' + validActive + ' enviados');
    } else {
      el.indRunningValue.textContent = 'Ninguno';
      el.indRunningValue.title = '';
      el.indRunningSub.textContent = 'Sin lote activo';
    }

    if (nextEntry) {
      el.indNextValue.textContent = nextEntry.fileName;
      el.indNextValue.title = nextEntry.fileName;
      el.indNextSub.textContent = nextEntry.pendingCount + ' pendientes listos para arrancar';
    } else {
      el.indNextValue.textContent = 'Sin siguiente';
      el.indNextValue.title = '';
      el.indNextSub.textContent = 'Agregá otro Excel para dejarlo listo';
    }

    if (waitingEntries.length > 0) {
      var waitingPending = waitingEntries.reduce(function (acc, item) {
        return acc + Number(item.pendingCount || 0);
      }, 0);
      el.indWaitingValue.textContent = waitingEntries.length + (waitingEntries.length === 1 ? ' archivo más' : ' archivos más');
      el.indWaitingValue.title = waitingEntries.map(function (w) { return w.fileName; }).join(', ');
      el.indWaitingSub.textContent = waitingPending + ' contactos pendientes detrás del siguiente';
    } else if (nextEntry) {
      el.indWaitingValue.textContent = '0 adicionales';
      el.indWaitingValue.title = '';
      el.indWaitingSub.textContent = 'Solo queda el lote Siguiente';
    } else {
      el.indWaitingValue.textContent = '0 archivos';
      el.indWaitingValue.title = '';
      el.indWaitingSub.textContent = 'Cola de espera vacía';
    }
  }

  function renderAll() {
    var queue = Array.isArray(state.queue) ? state.queue : [];
    var activeEntry = queue.find(function (q) { return q.queueRole === 'active'; }) || null;
    var queuedEntries = queue.filter(function (q) { return q.status === 'queued'; });
    var nextEntry = queuedEntries[0] || null;
    var waitingEntries = queuedEntries.slice(1);
    var completedEntries = queue.filter(function (q) { return q.status === 'completed'; });

    renderIndicators(activeEntry, nextEntry, waitingEntries);

    if (queue.length === 0) {
      el.emptyQueueCard.classList.remove('hidden');
      el.queueBoard.classList.add('hidden');
      return;
    }

    el.emptyQueueCard.classList.add('hidden');
    el.queueBoard.classList.remove('hidden');
    el.btnClearQueue.classList.toggle('hidden', queue.length <= 1);

    renderActiveBatch(activeEntry, queuedEntries.length > 0);
    renderWaitingQueue(queuedEntries);
    renderCompletedQueue(completedEntries);
  }

  function bindActiveBatchDropTarget() {
    if (!el.activeBatchContainer) return;
    el.activeBatchContainer.addEventListener('dragover', function (e) {
      if (draggedBatchId === null) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      el.activeBatchContainer.classList.add('drag-over-active');
    });
    el.activeBatchContainer.addEventListener('dragleave', function (e) {
      if (!el.activeBatchContainer.contains(e.relatedTarget)) {
        el.activeBatchContainer.classList.remove('drag-over-active');
      }
    });
    el.activeBatchContainer.addEventListener('drop', function (e) {
      if (draggedBatchId === null) return;
      e.preventDefault();
      e.stopPropagation();
      var targetId = draggedBatchId;
      draggedBatchId = null;
      clearDragIndicators();
      activateBatchById(targetId);
    });
  }

  function bindFileDropTarget(node) {
    if (!node) return;
    node.addEventListener('click', function () {
      el.fileInput.click();
    });
    node.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        el.fileInput.click();
      }
    });
    node.addEventListener('dragover', function (e) {
      if (draggedBatchId !== null) return;
      if (e.dataTransfer && e.dataTransfer.types && Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') !== -1) {
        e.preventDefault();
        node.classList.add('dragover');
      }
    });
    node.addEventListener('dragleave', function (e) {
      if (!node.contains(e.relatedTarget)) {
        node.classList.remove('dragover');
      }
    });
    node.addEventListener('drop', function (e) {
      if (draggedBatchId !== null) return;
      e.preventDefault();
      node.classList.remove('dragover');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handleFiles(e.dataTransfer.files);
      }
    });
  }

  function closeUploadResultModal() {
    if (!el.uploadResultModal) return;
    el.uploadResultModal.classList.add('hidden');
    if (el.uploadSuccessAnim) {
      el.uploadSuccessAnim.classList.remove('is-animating');
    }
    currentUploadReport = null;
  }

  function renderUploadDiffTab(tabName) {
    if (!currentUploadReport || !el.uploadDiffTbody) return;
    var report = currentUploadReport;
    var activeTab = tabName === 'invalid' && report.invalidEntries.length > 0
      ? 'invalid'
      : (report.modifiedEntries.length > 0 ? 'modified' : 'invalid');
    report.activeTab = activeTab;

    if (el.tabModifiedPhones) {
      el.tabModifiedPhones.classList.toggle('active', activeTab === 'modified');
    }
    if (el.tabInvalidPhones) {
      el.tabInvalidPhones.classList.toggle('active', activeTab === 'invalid');
    }

    if (activeTab === 'modified') {
      el.uploadDiffHeading.textContent =
        'Números erróneos encontrados y modificados mediante estandarización heurística (' + report.modifiedEntries.length + ')';
      el.uploadDiffDesc.textContent =
        'Conforme a las reglas establecidas de depuración y homologación telefónica (549 + característica + abonado), ante las irregularidades detectadas en el archivo original se procedió automáticamente a la reconversión de cada número para habilitar su envío por WhatsApp:';
    } else {
      el.uploadDiffHeading.textContent =
        'Números irrecuperables detectados tras la validación algorítmica (' + report.invalidEntries.length + ')';
      el.uploadDiffDesc.textContent =
        'Los siguientes registros presentaban inconsistencias de formato que no pudieron ser reconvertidas según las reglas vigentes y quedaron marcados como teléfono inválido:';
    }

    el.uploadDiffTbody.innerHTML = '';
    var rows = activeTab === 'modified' ? report.modifiedEntries : report.invalidEntries;
    var multiFile = report.addedCount > 1;
    var fragment = document.createDocumentFragment();

    rows.forEach(function (entry) {
      var tr = document.createElement('tr');

      var tdInfo = document.createElement('td');
      var nameDiv = document.createElement('div');
      nameDiv.className = 'diff-contact-title';
      var fullName = state.nameOrder === 'nombre_apellido'
        ? ((entry.nombre || '') + ' ' + (entry.apellido || '')).trim()
        : ((entry.apellido || '') + ' ' + (entry.nombre || '')).trim();
      nameDiv.textContent = fullName || '(Sin nombre)';
      tdInfo.appendChild(nameDiv);

      var subDiv = document.createElement('div');
      subDiv.className = 'diff-contact-sub';
      subDiv.textContent = multiFile
        ? (entry.fileName + ' · Fila #' + entry.excelRow)
        : ('Fila Excel #' + entry.excelRow);
      tdInfo.appendChild(subDiv);
      tr.appendChild(tdInfo);

      var tdOld = document.createElement('td');
      var oldSpan = document.createElement('span');
      oldSpan.className = 'diff-phone-old';
      oldSpan.textContent = entry.raw || '(vacío)';
      tdOld.appendChild(oldSpan);
      tr.appendChild(tdOld);

      var tdArrow = document.createElement('td');
      tdArrow.className = 'col-arrow';
      tdArrow.textContent = '→';
      tr.appendChild(tdArrow);

      var tdNew = document.createElement('td');
      if (activeTab === 'modified') {
        var newSpan = document.createElement('span');
        newSpan.className = 'diff-phone-new';
        newSpan.textContent = entry.normalized;
        if (entry.displayNew && entry.displayNew !== entry.normalized) {
          newSpan.title = entry.displayNew;
        }
        tdNew.appendChild(newSpan);

        if (entry.rule) {
          var ruleDiv = document.createElement('div');
          ruleDiv.className = 'diff-rule-note';
          ruleDiv.textContent = entry.rule;
          tdNew.appendChild(ruleDiv);
        }
      } else {
        var invSpan = document.createElement('span');
        invSpan.className = 'diff-phone-invalid';
        invSpan.textContent = 'No recuperable';
        tdNew.appendChild(invSpan);

        if (entry.reason) {
          var reasonDiv = document.createElement('div');
          reasonDiv.className = 'diff-rule-note';
          reasonDiv.textContent = entry.reason;
          tdNew.appendChild(reasonDiv);
        }
      }
      tr.appendChild(tdNew);

      fragment.appendChild(tr);
    });

    el.uploadDiffTbody.appendChild(fragment);
    if (el.uploadDiffTableWrap) {
      el.uploadDiffTableWrap.scrollTop = 0;
    }
  }

  function openUploadResultModal(report) {
    if (!el.uploadResultModal || !report) return;
    currentUploadReport = report;

    el.uploadModalTitle.textContent = 'Carga exitosa';
    if (report.addedCount === 1) {
      var roleText = report.firstAddedRole === 'active'
        ? 'pasó a En ejecución'
        : 'ingresó en la cola de espera';
      el.uploadModalSubtitle.textContent =
        'El archivo "' + report.firstAddedName + '" ' + roleText + ' con ' + report.totalContacts + ' contactos.';
    } else {
      el.uploadModalSubtitle.textContent =
        'Se incorporaron ' + report.addedCount + ' archivos Excel a la cola con ' + report.totalContacts + ' contactos en total.';
    }

    el.uploadSummaryChips.innerHTML = '';
    var kpis = [
      { cls: 'upload-kpi-card', label: 'Contactos cargados', value: report.totalContacts },
      { cls: 'upload-kpi-card kpi-ok', label: 'Válidos WhatsApp', value: report.validContacts },
      {
        cls: report.modifiedEntries.length > 0 ? 'upload-kpi-card kpi-mod' : 'upload-kpi-card',
        label: 'Números modificados',
        value: report.modifiedEntries.length
      }
    ];
    if (report.invalidEntries.length > 0) {
      kpis.push({
        cls: 'upload-kpi-card kpi-err',
        label: 'Irrecuperables',
        value: report.invalidEntries.length
      });
    }
    kpis.forEach(function (k) {
      var card = document.createElement('div');
      card.className = k.cls;
      var lbl = document.createElement('span');
      lbl.className = 'kpi-label';
      lbl.textContent = k.label;
      var val = document.createElement('strong');
      val.className = 'kpi-value';
      val.textContent = String(k.value);
      card.appendChild(lbl);
      card.appendChild(val);
      el.uploadSummaryChips.appendChild(card);
    });

    var hasModified = report.modifiedEntries.length > 0;
    var hasInvalid = report.invalidEntries.length > 0;

    if (!hasModified && !hasInvalid) {
      el.uploadAllCleanBox.classList.remove('hidden');
      el.uploadDiffNotice.classList.add('hidden');
      el.uploadDiffTabs.classList.add('hidden');
      el.uploadDiffTableWrap.classList.add('hidden');
    } else {
      el.uploadAllCleanBox.classList.add('hidden');
      el.uploadDiffNotice.classList.remove('hidden');
      el.uploadDiffTableWrap.classList.remove('hidden');

      if (hasModified && hasInvalid) {
        el.uploadDiffTabs.classList.remove('hidden');
        el.tabModifiedCount.textContent = String(report.modifiedEntries.length);
        el.tabInvalidCount.textContent = String(report.invalidEntries.length);
      } else {
        el.uploadDiffTabs.classList.add('hidden');
      }

      renderUploadDiffTab(hasModified ? 'modified' : 'invalid');
    }

    el.uploadResultModal.classList.remove('hidden');
    if (el.uploadSuccessAnim) {
      el.uploadSuccessAnim.classList.remove('is-animating');
      void el.uploadSuccessAnim.offsetWidth;
      el.uploadSuccessAnim.classList.add('is-animating');
    }
    if (el.btnAcceptUploadModal) {
      el.btnAcceptUploadModal.focus();
    }
  }

  // Event listeners
  if (el.btnCloseUploadModal) {
    el.btnCloseUploadModal.addEventListener('click', closeUploadResultModal);
  }
  if (el.btnAcceptUploadModal) {
    el.btnAcceptUploadModal.addEventListener('click', closeUploadResultModal);
  }
  if (el.tabModifiedPhones) {
    el.tabModifiedPhones.addEventListener('click', function () {
      renderUploadDiffTab('modified');
    });
  }
  if (el.tabInvalidPhones) {
    el.tabInvalidPhones.addEventListener('click', function () {
      renderUploadDiffTab('invalid');
    });
  }
  if (el.uploadResultModal) {
    el.uploadResultModal.addEventListener('click', function (e) {
      if (e.target === el.uploadResultModal) {
        closeUploadResultModal();
      }
    });
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && el.uploadResultModal && !el.uploadResultModal.classList.contains('hidden')) {
      closeUploadResultModal();
    }
  });

  if (el.btnSampleExcel) {
    el.btnSampleExcel.addEventListener('click', function () {
      Excel.downloadSampleExcel();
    });
  }

  el.btnAddExcel.addEventListener('click', function () {
    el.fileInput.click();
  });

  el.fileInput.addEventListener('change', function (e) {
    if (e.target.files && e.target.files.length > 0) {
      handleFiles(e.target.files);
    }
  });

  bindFileDropTarget(el.emptyDropzone);
  bindActiveBatchDropTarget();

  el.btnClearCompleted.addEventListener('click', clearCompletedBatches);
  el.btnClearQueue.addEventListener('click', clearEntireQueue);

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
      // Modo localStorage sin servidor
    });
  }

  reconcileLocalQueue();
  renderAll();
  initServerIntegration();
})();
