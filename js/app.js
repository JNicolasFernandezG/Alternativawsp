(function () {
  'use strict';

  var STORAGE_BATCH_KEY = 'asistodo_wame_batch_v1';
  var STORAGE_VARIANTS_KEY = 'asistodo_wame_variants_v1';
  var STORAGE_OPEN_MODE_KEY = 'asistodo_wame_open_mode_v1';

  var Templates = window.AsistodoTemplates;
  var Phone = window.AsistodoPhone;
  var Excel = window.AsistodoExcel;

  var state = {
    variants: loadStoredVariants(),
    batch: loadStoredBatch(),
    openMode: loadStoredOpenMode(),
    filter: 'all',
    search: ''
  };

  // DOM references
  var el = {
    alertBanner: document.getElementById('alertBanner'),
    fileInput: document.getElementById('fileInput'),
    uploadSection: document.getElementById('uploadSection'),
    dropzone: document.getElementById('dropzone'),
    workspaceSection: document.getElementById('workspaceSection'),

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
    searchInput: document.getElementById('searchInput'),
    btnOpenNext: document.getElementById('btnOpenNext'),
    contactsTbody: document.getElementById('contactsTbody'),
    emptyFilterState: document.getElementById('emptyFilterState'),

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

  function loadStoredOpenMode() {
    try {
      var mode = localStorage.getItem(STORAGE_OPEN_MODE_KEY);
      if (mode === 'desktop' || mode === 'wame' || mode === 'web') {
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
    }, 2600);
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
      return d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
    } catch (_) {
      return '';
    }
  }

  function buildContactItem(rawContact, index, prevVariantIndex) {
    var phoneInfo = Phone.normalizeArgentinaPhone(rawContact.telefonoRaw);
    var variantIndex = Templates.pickRandomIndex(state.variants.length, prevVariantIndex);
    var template = state.variants[variantIndex] || '';
    var message = Templates.renderMessage(template, rawContact);
    var waUrl = phoneInfo.valid ? Templates.buildWaMeUrl(phoneInfo.normalized, message) : '';

    return {
      id: 'c_' + index + '_' + Date.now(),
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

        state.batch = {
          fileName: result.fileName,
          sheetName: result.sheetName,
          detectedColumns: result.detectedColumns,
          loadedAt: new Date().toISOString(),
          items: items
        };
        state.filter = 'all';
        state.search = '';
        el.searchInput.value = '';

        saveStoredBatch();
        renderAll();
        showToast('Se cargaron ' + items.length + ' contactos desde ' + result.fileName);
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
    item.variantIndex = nextIdx;
    item.message = Templates.renderMessage(state.variants[nextIdx], item);
    item.waUrl = item.phoneValid ? Templates.buildWaMeUrl(item.phoneNormalized, item.message) : '';

    saveStoredBatch();
    renderAll();
  }

  function rerollAllPending() {
    if (!state.batch) return;
    var prev = -1;
    var count = 0;
    state.batch.items.forEach(function (item) {
      if (item.status === 'pending') {
        var nextIdx = Templates.pickRandomIndex(state.variants.length, prev);
        prev = nextIdx;
        item.variantIndex = nextIdx;
        item.message = Templates.renderMessage(state.variants[nextIdx], item);
        item.waUrl = item.phoneValid ? Templates.buildWaMeUrl(item.phoneNormalized, item.message) : '';
        count += 1;
      }
    });
    saveStoredBatch();
    renderAll();
    showToast('Se re-sortearon las variantes de ' + count + ' pendientes.');
  }

  function markItemSent(itemId) {
    if (!state.batch) return;
    var item = state.batch.items.find(function (x) { return x.id === itemId; });
    if (!item || !item.phoneValid) return;

    item.status = 'sent';
    item.sentAt = new Date().toISOString();
    saveStoredBatch();
    renderAll();
  }

  function toggleItemStatus(itemId) {
    if (!state.batch) return;
    var item = state.batch.items.find(function (x) { return x.id === itemId; });
    if (!item || !item.phoneValid) return;

    if (item.status === 'sent') {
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

  function openWhatsAppForItem(item) {
    var url = getItemActionUrl(item);
    if (!url) return;

    if (state.openMode === 'desktop') {
      // Protocolo whatsapp:// abre directamente dentro de la misma ventana de WhatsApp Desktop
      var link = document.createElement('a');
      link.href = url;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return;
    }

    // En navegador, wa.me y web.whatsapp.com envían Cross-Origin-Opener-Policy,
    // por lo que el navegador no permite reutilizar esa ventana desde una página local.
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

  function openNextPending() {
    if (!state.batch) return;
    var nextItem = state.batch.items.find(function (item) {
      return item.status === 'pending' && item.phoneValid && item.phoneNormalized;
    });

    if (!nextItem) {
      showToast('No quedan contactos pendientes válidos.');
      return;
    }

    openWhatsAppForItem(nextItem);
    nextItem.status = 'sent';
    nextItem.sentAt = new Date().toISOString();
    saveStoredBatch();
    renderAll();

    // Highlight the row if visible
    var rowEl = document.querySelector('tr[data-id="' + nextItem.id + '"]');
    if (rowEl) {
      rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      rowEl.classList.add('row-highlight');
    }

    var fullName = (nextItem.nombre + ' ' + nextItem.apellido).trim() || nextItem.phoneNormalized;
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

    el.btnOpenNext.disabled = pending === 0;
    el.btnOpenNext.textContent = pending > 0
      ? 'Abrir siguiente pendiente (' + pending + ')'
      : 'Todos los pendientes enviados';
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
        timeSpan.textContent = formatTime(item.sentAt);
        tdStatus.appendChild(timeSpan);
      }
      tr.appendChild(tdStatus);

      // Acción
      var tdAction = document.createElement('td');
      tdAction.className = 'col-action';
      var stack = document.createElement('div');
      stack.className = 'action-stack';

      if (item.phoneValid) {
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

  function renderAll() {
    el.variantCountBadge.textContent = String(state.variants.length);
    if (el.openModeSelect) {
      el.openModeSelect.value = state.openMode;
    }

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

    state.variants = parsed;
    saveStoredVariants();

    // Update pending items with new variants
    if (state.batch) {
      var prev = -1;
      state.batch.items.forEach(function (item) {
        if (item.status === 'pending') {
          var nextIdx = Templates.pickRandomIndex(state.variants.length, prev);
          prev = nextIdx;
          item.variantIndex = nextIdx;
          item.message = Templates.renderMessage(state.variants[nextIdx], item);
          item.waUrl = item.phoneValid ? Templates.buildWaMeUrl(item.phoneNormalized, item.message) : '';
        }
      });
      saveStoredBatch();
    }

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
    state.batch = null;
    saveStoredBatch();
    showAlert('');
    renderAll();
    showToast('Lista limpiada.');
  });

  el.btnSampleExcel.addEventListener('click', function () {
    Excel.downloadSampleExcel();
  });

  el.btnOpenNext.addEventListener('click', openNextPending);

  if (el.openModeSelect) {
    el.openModeSelect.addEventListener('change', function (e) {
      state.openMode = e.target.value || 'wame';
      saveStoredOpenMode();
      renderTable();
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
    showToast('Se cargaron las 50 variantes originales.');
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

  // Session detection & logout (visible only when served by the auth backend)
  function initAuthControls() {
    if (!el.btnLogout) return;
    if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return;

    fetch('/api/me', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'same-origin'
    })
      .then(function (res) {
        if (!res.ok) return null;
        return res.json().catch(function () { return null; });
      })
      .then(function (data) {
        if (data && data.authenticated) {
          el.btnLogout.classList.remove('hidden');
          if (data.username) {
            el.btnLogout.title = 'Sesión iniciada como ' + data.username;
          }
        }
      })
      .catch(function () {
        // En modo local sin backend (abrir_app.bat) el botón permanece oculto
      });

    el.btnLogout.addEventListener('click', function () {
      el.btnLogout.disabled = true;
      fetch('/api/logout', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        credentials: 'same-origin'
      })
        .catch(function () {})
        .finally(function () {
          window.location.replace('/login');
        });
    });
  }

  // Initial render
  renderAll();
  initAuthControls();
})();
