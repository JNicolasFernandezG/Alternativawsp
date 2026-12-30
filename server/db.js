'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

require(path.join(__dirname, '..', 'js', 'templates.js'));
const Templates = globalThis.AsistodoTemplates;

const MAX_ACTIVITY_ENTRIES = 100;
const RETURNED_ACTIVITY_LIMIT = 30;

function createStore(dbPath) {
  const resolvedPath = path.resolve(dbPath);
  const dir = path.dirname(resolvedPath);
  fs.mkdirSync(dir, { recursive: true });

  const db = new DatabaseSync(resolvedPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      file_name TEXT NOT NULL,
      sheet_name TEXT NOT NULL,
      detected_columns_json TEXT NOT NULL,
      loaded_at TEXT NOT NULL,
      queue_order INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'queued',
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS contacts (
      id TEXT PRIMARY KEY,
      batch_id INTEGER NOT NULL,
      position INTEGER NOT NULL,
      excel_row INTEGER NOT NULL,
      nombre TEXT NOT NULL,
      apellido TEXT NOT NULL,
      telefono_raw TEXT NOT NULL,
      phone_valid INTEGER NOT NULL,
      phone_normalized TEXT NOT NULL,
      phone_note TEXT NOT NULL,
      phone_reason TEXT NOT NULL,
      variant_index INTEGER NOT NULL,
      message TEXT NOT NULL,
      wa_url TEXT NOT NULL,
      status TEXT NOT NULL,
      sent_at TEXT,
      FOREIGN KEY (batch_id) REFERENCES batches(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_contacts_batch_pos
      ON contacts(batch_id, position);

    CREATE TABLE IF NOT EXISTS activity_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  // Migración segura para bases SQLite existentes previas a la cola de lotes
  const batchCols = new Set(
    db.prepare('PRAGMA table_info(batches)').all().map((c) => c.name)
  );
  if (!batchCols.has('queue_order')) {
    db.exec('ALTER TABLE batches ADD COLUMN queue_order INTEGER NOT NULL DEFAULT 0;');
  }
  if (!batchCols.has('status')) {
    db.exec("ALTER TABLE batches ADD COLUMN status TEXT NOT NULL DEFAULT 'queued';");
  }
  if (!batchCols.has('completed_at')) {
    db.exec('ALTER TABLE batches ADD COLUMN completed_at TEXT;');
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_batches_status_order
      ON batches(status, queue_order, id);
    UPDATE batches SET queue_order = id WHERE queue_order IS NULL OR queue_order <= 0;
    UPDATE batches SET status = 'queued' WHERE status IS NULL OR status NOT IN ('active', 'queued', 'completed');
    INSERT OR IGNORE INTO app_meta (key, value) VALUES ('revision', '1');
  `);

  const stmtGetMeta = db.prepare('SELECT value FROM app_meta WHERE key = ?');
  const stmtSetMeta = db.prepare(
    'INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  const stmtGetActiveBatches = db.prepare(`
    SELECT id, file_name, sheet_name, detected_columns_json, loaded_at, queue_order, status, completed_at
    FROM batches
    WHERE status = 'active'
    ORDER BY queue_order ASC, id ASC
  `);
  const stmtGetActiveBatch = db.prepare(`
    SELECT id, file_name, sheet_name, detected_columns_json, loaded_at, queue_order, status, completed_at
    FROM batches
    WHERE status = 'active'
    ORDER BY queue_order ASC, id ASC
    LIMIT 1
  `);
  const stmtGetBatchRowById = db.prepare(`
    SELECT id, file_name, sheet_name, detected_columns_json, loaded_at, queue_order, status, completed_at
    FROM batches
    WHERE id = ?
  `);
  const stmtGetQueuedBatches = db.prepare(`
    SELECT id, file_name, sheet_name, detected_columns_json, loaded_at, queue_order, status, completed_at
    FROM batches
    WHERE status = 'queued'
    ORDER BY queue_order ASC, id ASC
  `);
  const stmtGetFirstQueuedBatch = db.prepare(`
    SELECT id, file_name, sheet_name, detected_columns_json, loaded_at, queue_order, status, completed_at
    FROM batches
    WHERE status = 'queued'
    ORDER BY queue_order ASC, id ASC
    LIMIT 1
  `);
  const stmtGetMaxQueueOrder = db.prepare(
    'SELECT COALESCE(MAX(queue_order), 0) AS max_order FROM batches'
  );
  const stmtGetMinQueuedOrder = db.prepare(
    "SELECT MIN(queue_order) AS min_order FROM batches WHERE status = 'queued'"
  );
  const stmtInsertBatch = db.prepare(`
    INSERT INTO batches (file_name, sheet_name, detected_columns_json, loaded_at, queue_order, status, completed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const stmtSetBatchStatus = db.prepare(
    'UPDATE batches SET status = ?, completed_at = ? WHERE id = ?'
  );
  const stmtSetBatchOrder = db.prepare(
    'UPDATE batches SET queue_order = ? WHERE id = ?'
  );
  const stmtDeleteBatches = db.prepare('DELETE FROM batches');
  const stmtDeleteBatchById = db.prepare('DELETE FROM batches WHERE id = ?');
  const stmtDeleteCompletedBatches = db.prepare(
    "DELETE FROM batches WHERE status = 'completed'"
  );
  const stmtGetBatchCounts = db.prepare(`
    SELECT
      COUNT(id) AS total_count,
      SUM(CASE WHEN status = 'pending' AND phone_valid = 1 AND phone_normalized <> '' THEN 1 ELSE 0 END) AS pending_count,
      SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent_count,
      SUM(CASE WHEN status = 'error' OR phone_valid = 0 THEN 1 ELSE 0 END) AS error_count
    FROM contacts
    WHERE batch_id = ?
  `);
  const stmtGetQueueSummary = db.prepare(`
    SELECT
      b.id,
      b.file_name,
      b.sheet_name,
      b.detected_columns_json,
      b.loaded_at,
      b.queue_order,
      b.status,
      b.completed_at,
      COUNT(c.id) AS total_count,
      SUM(CASE WHEN c.status = 'pending' AND c.phone_valid = 1 AND c.phone_normalized <> '' THEN 1 ELSE 0 END) AS pending_count,
      SUM(CASE WHEN c.status = 'sent' THEN 1 ELSE 0 END) AS sent_count,
      SUM(CASE WHEN c.status = 'error' OR c.phone_valid = 0 THEN 1 ELSE 0 END) AS error_count
    FROM batches b
    LEFT JOIN contacts c ON c.batch_id = b.id
    GROUP BY b.id
    ORDER BY
      CASE b.status
        WHEN 'active' THEN 0
        WHEN 'queued' THEN 1
        ELSE 2
      END ASC,
      b.queue_order ASC,
      b.id ASC
  `);
  const stmtGetContacts = db.prepare(`
    SELECT id, batch_id, excel_row, nombre, apellido, telefono_raw, phone_valid,
           phone_normalized, phone_note, phone_reason, variant_index,
           message, wa_url, status, sent_at
    FROM contacts
    WHERE batch_id = ?
    ORDER BY position ASC
  `);
  const stmtGetContactById = db.prepare(`
    SELECT id, batch_id, excel_row, nombre, apellido, telefono_raw, phone_valid,
           phone_normalized, phone_note, phone_reason, variant_index,
           message, wa_url, status, sent_at
    FROM contacts
    WHERE id = ?
  `);
  const stmtInsertContact = db.prepare(`
    INSERT INTO contacts (
      id, batch_id, position, excel_row, nombre, apellido, telefono_raw,
      phone_valid, phone_normalized, phone_note, phone_reason,
      variant_index, message, wa_url, status, sent_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const stmtUpdateContactStatus = db.prepare(
    'UPDATE contacts SET status = ?, sent_at = ? WHERE id = ?'
  );
  const stmtUpdateContactVariant = db.prepare(
    'UPDATE contacts SET variant_index = ?, message = ?, wa_url = ? WHERE id = ?'
  );
  const stmtGetOpenPendingContacts = db.prepare(`
    SELECT c.id, c.nombre, c.apellido, c.phone_valid, c.phone_normalized, c.variant_index
    FROM contacts c
    INNER JOIN batches b ON b.id = c.batch_id
    WHERE c.status = 'pending' AND b.status IN ('active', 'queued')
    ORDER BY c.batch_id ASC, c.position ASC
  `);
  const stmtUpdateContactMessage = db.prepare(
    'UPDATE contacts SET message = ?, wa_url = ? WHERE id = ?'
  );
  const stmtFindNextPending = db.prepare(`
    SELECT id
    FROM contacts
    WHERE batch_id = ? AND status = 'pending' AND phone_valid = 1 AND phone_normalized <> ''
    ORDER BY position ASC
    LIMIT 1
  `);
  const stmtCheckPreferredPending = db.prepare(`
    SELECT id
    FROM contacts
    WHERE batch_id = ? AND id = ? AND status = 'pending' AND phone_valid = 1 AND phone_normalized <> ''
    LIMIT 1
  `);
  const stmtInsertActivity = db.prepare(
    'INSERT INTO activity_log (event_type, summary, created_at) VALUES (?, ?, ?)'
  );
  const stmtTrimActivity = db.prepare(`
    DELETE FROM activity_log
    WHERE id NOT IN (
      SELECT id FROM activity_log ORDER BY id DESC LIMIT ?
    )
  `);
  const stmtGetActivity = db.prepare(
    'SELECT id, event_type, summary, created_at FROM activity_log ORDER BY id DESC LIMIT ?'
  );

  function reconcileActiveBatch() {
    const actives = stmtGetActiveBatches.all();
    if (actives.length > 1) {
      for (let i = 1; i < actives.length; i++) {
        stmtSetBatchStatus.run('queued', null, actives[i].id);
      }
      return null;
    }
    if (actives.length === 1) {
      return null;
    }
    const nextQueued = stmtGetFirstQueuedBatch.get();
    if (!nextQueued) return null;
    stmtSetBatchStatus.run('active', null, nextQueued.id);
    return stmtGetBatchRowById.get(nextQueued.id);
  }

  // Asegurar estado consistente al arrancar (incluyendo DB migradas)
  reconcileActiveBatch();

  function getRevision() {
    const row = stmtGetMeta.get('revision');
    const parsed = row ? Number.parseInt(row.value, 10) : 1;
    return Number.isFinite(parsed) ? parsed : 1;
  }

  function bumpRevision() {
    const next = getRevision() + 1;
    stmtSetMeta.run('revision', String(next));
    return next;
  }

  function parseDetectedColumns(jsonText) {
    try {
      return JSON.parse(jsonText || '{}');
    } catch (_) {
      return {};
    }
  }

  function getBatchCounts(batchId) {
    const row = stmtGetBatchCounts.get(batchId) || {};
    return {
      totalCount: Number(row.total_count || 0),
      pendingCount: Number(row.pending_count || 0),
      sentCount: Number(row.sent_count || 0),
      errorCount: Number(row.error_count || 0)
    };
  }

  function mapContactRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      batchId: row.batch_id,
      excelRow: row.excel_row,
      nombre: row.nombre,
      apellido: row.apellido,
      telefonoRaw: row.telefono_raw,
      phoneValid: Boolean(row.phone_valid),
      phoneNormalized: row.phone_normalized,
      phoneNote: row.phone_note,
      phoneReason: row.phone_reason,
      variantIndex: row.variant_index,
      message: row.message,
      waUrl: row.wa_url,
      status: row.status,
      sentAt: row.sent_at || null
    };
  }

  function mapActivityRow(row) {
    return {
      id: row.id,
      eventType: row.event_type,
      summary: row.summary,
      createdAt: row.created_at
    };
  }

  function recordActivity(eventType, summary) {
    const now = new Date().toISOString();
    const res = stmtInsertActivity.run(String(eventType), String(summary), now);
    stmtTrimActivity.run(MAX_ACTIVITY_ENTRIES);
    return {
      id: Number(res.lastInsertRowid),
      eventType: String(eventType),
      summary: String(summary),
      createdAt: now
    };
  }

  function runTransaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch (_) {
        // Ignore rollback error
      }
      throw err;
    }
  }

  function getStoredVariants() {
    const row = stmtGetMeta.get('variants_v3');
    if (!row) return null;
    try {
      const parsed = JSON.parse(row.value);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    } catch (_) {
      // Ignore malformed JSON
    }
    return null;
  }

  function getEffectiveVariants() {
    return getStoredVariants() || Templates.DEFAULT_VARIANTS;
  }

  function getNameOrder() {
    const row = stmtGetMeta.get('name_order');
    return Templates.normalizeNameOrder(row ? row.value : 'apellido_nombre');
  }

  function rerenderOpenPendingForNameOrder(order, variantsOverride) {
    const variants = Array.isArray(variantsOverride) && variantsOverride.length > 0
      ? variantsOverride
      : getEffectiveVariants();
    const pendingRows = stmtGetOpenPendingContacts.all();
    let updatedCount = 0;

    for (const row of pendingRows) {
      const idx = Number.isFinite(Number(row.variant_index)) && variants[Number(row.variant_index)]
        ? Number(row.variant_index)
        : 0;
      const template = variants[idx] || variants[0] || '';
      const nextMessage = Templates.renderMessage(
        template,
        { nombre: row.nombre, apellido: row.apellido },
        order
      );
      const nextWaUrl = row.phone_valid && row.phone_normalized
        ? Templates.buildWaMeUrl(row.phone_normalized, nextMessage)
        : '';
      stmtUpdateContactMessage.run(
        nextMessage.slice(0, 4000),
        nextWaUrl.slice(0, 8000),
        row.id
      );
      updatedCount += 1;
    }

    return updatedCount;
  }

  // Asegurar que por defecto el orden de mensaje sea Apellido Nombre (incluyendo pendientes ya cargados)
  if (!stmtGetMeta.get('name_order_default_v1')) {
    runTransaction(() => {
      stmtSetMeta.run('name_order', 'apellido_nombre');
      stmtSetMeta.run('name_order_default_v1', '1');
      rerenderOpenPendingForNameOrder('apellido_nombre');
    });
  }

  function buildBatchObject(batchRow) {
    if (!batchRow) return null;
    const contacts = stmtGetContacts.all(batchRow.id).map(mapContactRow);
    return {
      id: batchRow.id,
      fileName: batchRow.file_name,
      sheetName: batchRow.sheet_name,
      detectedColumns: parseDetectedColumns(batchRow.detected_columns_json),
      loadedAt: batchRow.loaded_at,
      queueOrder: batchRow.queue_order,
      status: batchRow.status,
      completedAt: batchRow.completed_at || null,
      items: contacts
    };
  }

  function getActiveBatch() {
    const batchRow = stmtGetActiveBatch.get();
    return buildBatchObject(batchRow);
  }

  function getBatchById(batchId) {
    const batchRow = stmtGetBatchRowById.get(batchId);
    return buildBatchObject(batchRow);
  }

  function getQueueSummary() {
    const rows = stmtGetQueueSummary.all();
    let queuedIdx = 0;

    return rows.map((row) => {
      const totalCount = Number(row.total_count || 0);
      const pendingCount = Number(row.pending_count || 0);
      const sentCount = Number(row.sent_count || 0);
      const errorCount = Number(row.error_count || 0);

      let queueRole = 'completed';
      let waitingPosition = null;

      if (row.status === 'active') {
        queueRole = 'active';
      } else if (row.status === 'queued') {
        if (queuedIdx === 0) {
          queueRole = 'next';
        } else {
          queueRole = 'waiting';
          waitingPosition = queuedIdx;
        }
        queuedIdx += 1;
      }

      return {
        id: row.id,
        fileName: row.file_name,
        sheetName: row.sheet_name,
        detectedColumns: parseDetectedColumns(row.detected_columns_json),
        loadedAt: row.loaded_at,
        queueOrder: row.queue_order,
        status: row.status,
        completedAt: row.completed_at || null,
        queueRole,
        waitingPosition,
        totalCount,
        pendingCount,
        sentCount,
        errorCount
      };
    });
  }

  function getRecentActivity() {
    return stmtGetActivity.all(RETURNED_ACTIVITY_LIMIT).map(mapActivityRow);
  }

  function getFullState() {
    return {
      revision: getRevision(),
      variants: getStoredVariants(),
      nameOrder: getNameOrder(),
      batch: getActiveBatch(),
      queue: getQueueSummary(),
      activity: getRecentActivity()
    };
  }

  function formatContactName(item) {
    const full = `${item.nombre || ''} ${item.apellido || ''}`.trim();
    return full || item.phoneNormalized || item.telefonoRaw || `Fila #${item.excelRow}`;
  }

  function maybeAutoAdvanceActiveBatch(batchId) {
    const activeRow = stmtGetActiveBatch.get();
    if (!activeRow || activeRow.id !== batchId) {
      return { advanced: false };
    }
    const counts = getBatchCounts(activeRow.id);
    if (counts.pendingCount > 0) {
      return { advanced: false };
    }
    const nextQueued = stmtGetFirstQueuedBatch.get();
    if (!nextQueued) {
      return { advanced: false };
    }

    const now = new Date().toISOString();
    stmtSetBatchStatus.run('completed', now, activeRow.id);
    stmtSetBatchStatus.run('active', null, nextQueued.id);

    const advanceActivity = recordActivity(
      'batch_advanced',
      `Lote "${activeRow.file_name}" completado · En ejecución: "${nextQueued.file_name}"`
    );

    return {
      advanced: true,
      finishedBatch: activeRow,
      nextBatch: nextQueued,
      advanceActivity
    };
  }

  function enqueueBatch(batchInput) {
    return runTransaction(() => {
      const loadedAt = new Date().toISOString();
      const fileName = String(batchInput.fileName || 'archivo.xlsx').slice(0, 200);
      const sheetName = String(batchInput.sheetName || 'Hoja1').slice(0, 120);
      const detectedColumns = batchInput.detectedColumns && typeof batchInput.detectedColumns === 'object'
        ? batchInput.detectedColumns
        : {};
      const items = Array.isArray(batchInput.items) ? batchInput.items : [];

      let validCount = 0;
      let incomingPendingCount = 0;
      for (let i = 0; i < items.length; i++) {
        const raw = items[i] || {};
        const phoneValid = Boolean(raw.phoneValid);
        if (phoneValid) {
          validCount += 1;
          if (raw.status !== 'sent' && String(raw.phoneNormalized || '').trim()) {
            incomingPendingCount += 1;
          }
        }
      }

      const activeRow = stmtGetActiveBatch.get();
      const nextOrder = Number((stmtGetMaxQueueOrder.get() || {}).max_order || 0) + 1;

      let initialStatus = 'queued';
      if (!activeRow) {
        initialStatus = 'active';
      } else {
        const activeCounts = getBatchCounts(activeRow.id);
        if (activeCounts.pendingCount === 0 && incomingPendingCount > 0) {
          stmtSetBatchStatus.run('completed', loadedAt, activeRow.id);
          initialStatus = 'active';
        }
      }

      const inserted = stmtInsertBatch.run(
        fileName,
        sheetName,
        JSON.stringify(detectedColumns),
        loadedAt,
        nextOrder,
        initialStatus,
        null
      );
      const batchId = Number(inserted.lastInsertRowid);

      const currentNameOrder = getNameOrder();
      const incomingNameOrder = batchInput.nameOrder
        ? Templates.normalizeNameOrder(batchInput.nameOrder)
        : null;
      const needsOrderRerender = incomingNameOrder !== currentNameOrder;
      const effectiveVariants = needsOrderRerender ? getEffectiveVariants() : null;

      for (let i = 0; i < items.length; i++) {
        const raw = items[i] || {};
        const phoneValid = Boolean(raw.phoneValid);
        const status = phoneValid
          ? (raw.status === 'sent' ? 'sent' : 'pending')
          : 'error';
        const sentAt = status === 'sent' ? (raw.sentAt || loadedAt) : null;
        // ID único por lote y fila para evitar colisiones entre múltiples Excel
        const id = `c_${batchId}_${i}`;
        const nombre = String(raw.nombre || '').slice(0, 200);
        const apellido = String(raw.apellido || '').slice(0, 200);
        const phoneNormalized = String(raw.phoneNormalized || '').slice(0, 32);
        const variantIdx = Number.isFinite(Number(raw.variantIndex)) ? Number(raw.variantIndex) : 0;

        let messageText = String(raw.message || '');
        let waUrlText = String(raw.waUrl || '');
        if (needsOrderRerender && status !== 'sent' && effectiveVariants && effectiveVariants.length > 0) {
          const tpl = effectiveVariants[variantIdx] || effectiveVariants[0] || '';
          messageText = Templates.renderMessage(tpl, { nombre, apellido }, currentNameOrder);
          waUrlText = phoneValid && phoneNormalized
            ? Templates.buildWaMeUrl(phoneNormalized, messageText)
            : '';
        }

        stmtInsertContact.run(
          id,
          batchId,
          i,
          Number.isFinite(Number(raw.excelRow)) ? Number(raw.excelRow) : i + 2,
          nombre,
          apellido,
          String(raw.telefonoRaw || '').slice(0, 120),
          phoneValid ? 1 : 0,
          phoneNormalized,
          String(raw.phoneNote || '').slice(0, 200),
          String(raw.phoneReason || '').slice(0, 200),
          variantIdx,
          messageText.slice(0, 4000),
          waUrlText.slice(0, 8000),
          status,
          sentAt
        );
      }

      const activitySummary = initialStatus === 'active'
        ? `Se cargó "${fileName}" en ejecución (${items.length} contactos, ${validCount} válidos)`
        : `Se agregó "${fileName}" a la cola de espera (${items.length} contactos, ${validCount} válidos)`;
      const activityEntry = recordActivity('batch_loaded', activitySummary);
      const revision = bumpRevision();
      const queue = getQueueSummary();
      const addedBatch = queue.find((b) => b.id === batchId) || null;

      return {
        revision,
        addedBatch,
        batch: getActiveBatch(),
        queue,
        activityEntry
      };
    });
  }

  function deleteBatch(batchId) {
    return runTransaction(() => {
      const target = stmtGetBatchRowById.get(batchId);
      if (!target) return null;

      stmtDeleteBatchById.run(batchId);
      const promoted = target.status === 'active' ? reconcileActiveBatch() : null;

      const summary = promoted
        ? `Se eliminó "${target.file_name}" · En ejecución: "${promoted.file_name}"`
        : `Se eliminó "${target.file_name}" de la cola`;
      const activityEntry = recordActivity('batch_cleared', summary);
      const revision = bumpRevision();

      return {
        revision,
        deletedId: target.id,
        promotedBatch: promoted ? { id: promoted.id, fileName: promoted.file_name } : null,
        batch: getActiveBatch(),
        queue: getQueueSummary(),
        activityEntry
      };
    });
  }

  function activateBatchInternal(target) {
    const currentActive = stmtGetActiveBatch.get();
    const otherQueued = stmtGetQueuedBatches
      .all()
      .filter((b) => b.id !== target.id && (!currentActive || b.id !== currentActive.id));

    let pausedBatch = null;
    const nextQueuedList = [];

    if (currentActive && currentActive.id !== target.id) {
      const activeCounts = getBatchCounts(currentActive.id);
      if (activeCounts.pendingCount === 0) {
        stmtSetBatchStatus.run('completed', new Date().toISOString(), currentActive.id);
      } else {
        stmtSetBatchStatus.run('queued', null, currentActive.id);
        nextQueuedList.push(currentActive);
        pausedBatch = {
          id: currentActive.id,
          fileName: currentActive.file_name,
          sentCount: activeCounts.sentCount,
          pendingCount: activeCounts.pendingCount
        };
      }
    }

    for (const q of otherQueued) {
      nextQueuedList.push(q);
    }

    // Re-numerar siempre con valores positivos (10 activo, 20, 30, ... en cola)
    stmtSetBatchStatus.run('active', null, target.id);
    stmtSetBatchOrder.run(10, target.id);
    for (let i = 0; i < nextQueuedList.length; i++) {
      stmtSetBatchOrder.run(20 + i * 10, nextQueuedList[i].id);
    }

    const summary = pausedBatch
      ? `Se pausó "${pausedBatch.fileName}" (${pausedBatch.sentCount} enviados, ${pausedBatch.pendingCount} pend.) · En ejecución: "${target.file_name}"`
      : `Se puso en ejecución "${target.file_name}"`;
    const activityEntry = recordActivity('batch_activated', summary);
    const revision = bumpRevision();

    return {
      revision,
      pausedBatch,
      batch: getActiveBatch(),
      queue: getQueueSummary(),
      activityEntry
    };
  }

  function activateBatch(batchId) {
    return runTransaction(() => {
      const target = stmtGetBatchRowById.get(batchId);
      if (!target) return null;

      if (target.status === 'active') {
        return {
          unchanged: true,
          revision: getRevision(),
          pausedBatch: null,
          batch: getActiveBatch(),
          queue: getQueueSummary(),
          activityEntry: null
        };
      }

      const targetCounts = getBatchCounts(target.id);
      if (target.status === 'completed' && targetCounts.pendingCount === 0) {
        return { completed: true };
      }

      return activateBatchInternal(target);
    });
  }

  function moveBatchInQueue(batchId, direction) {
    return runTransaction(() => {
      const currentActive = stmtGetActiveBatch.get();
      const queued = stmtGetQueuedBatches.all();

      // Bajar el lote actualmente en ejecución: lo pausa y pasa al Siguiente
      if (currentActive && currentActive.id === batchId) {
        if (direction === 'down' && queued.length > 0) {
          return activateBatchInternal(queued[0]);
        }
        return {
          unchanged: true,
          revision: getRevision(),
          batch: getActiveBatch(),
          queue: getQueueSummary(),
          activityEntry: null
        };
      }

      const idx = queued.findIndex((b) => b.id === batchId);
      if (idx === -1) {
        return { notQueued: true };
      }

      // Subir el primer lote en espera (Siguiente): pausa el actual en ejecución y lo activa
      if (direction === 'up' && idx === 0) {
        return activateBatchInternal(queued[0]);
      }

      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= queued.length) {
        return {
          unchanged: true,
          revision: getRevision(),
          batch: getActiveBatch(),
          queue: getQueueSummary(),
          activityEntry: null
        };
      }

      // Re-numerar de forma limpia y permutar los dos lotes adyacentes
      const reordered = queued.slice();
      const tmp = reordered[idx];
      reordered[idx] = reordered[swapIdx];
      reordered[swapIdx] = tmp;

      if (currentActive) {
        stmtSetBatchOrder.run(10, currentActive.id);
      }
      for (let i = 0; i < reordered.length; i++) {
        stmtSetBatchOrder.run(20 + i * 10, reordered[i].id);
      }

      const label = direction === 'up' ? 'hacia arriba' : 'hacia abajo';
      const activityEntry = recordActivity(
        'batch_reordered',
        `Se movió "${tmp.file_name}" ${label} en la cola`
      );
      const revision = bumpRevision();

      return {
        revision,
        batch: getActiveBatch(),
        queue: getQueueSummary(),
        activityEntry
      };
    });
  }

  function reorderQueuedBatches(orderedIds) {
    return runTransaction(() => {
      const queued = stmtGetQueuedBatches.all();
      if (queued.length <= 1) {
        return {
          unchanged: true,
          revision: getRevision(),
          batch: getActiveBatch(),
          queue: getQueueSummary(),
          activityEntry: null
        };
      }

      const byId = new Map(queued.map((b) => [b.id, b]));
      const seen = new Set();
      const nextSequence = [];

      if (Array.isArray(orderedIds)) {
        for (const rawId of orderedIds) {
          const id = Number.parseInt(rawId, 10);
          if (byId.has(id) && !seen.has(id)) {
            seen.add(id);
            nextSequence.push(byId.get(id));
          }
        }
      }

      // Conservar de forma defensiva cualquier lote nuevo que no viniera en orderedIds
      for (const b of queued) {
        if (!seen.has(b.id)) {
          seen.add(b.id);
          nextSequence.push(b);
        }
      }

      const changed = nextSequence.some((b, idx) => b.id !== queued[idx].id);
      if (!changed) {
        return {
          unchanged: true,
          revision: getRevision(),
          batch: getActiveBatch(),
          queue: getQueueSummary(),
          activityEntry: null
        };
      }

      const currentActive = stmtGetActiveBatch.get();
      if (currentActive) {
        stmtSetBatchOrder.run(10, currentActive.id);
      }
      for (let i = 0; i < nextSequence.length; i++) {
        stmtSetBatchOrder.run(20 + i * 10, nextSequence[i].id);
      }

      const nextFirst = nextSequence[0];
      const activityEntry = recordActivity(
        'batch_reordered',
        `Se actualizó el orden de la cola · Siguiente: "${nextFirst.file_name}"`
      );
      const revision = bumpRevision();

      return {
        revision,
        batch: getActiveBatch(),
        queue: getQueueSummary(),
        activityEntry
      };
    });
  }

  function clearCompletedBatches() {
    return runTransaction(() => {
      const res = stmtDeleteCompletedBatches.run();
      const deletedCount = Number(res.changes || 0);
      if (deletedCount === 0) {
        return {
          revision: getRevision(),
          deletedCount: 0,
          batch: getActiveBatch(),
          queue: getQueueSummary(),
          activityEntry: null
        };
      }

      const label = deletedCount === 1 ? '1 lote completado' : `${deletedCount} lotes completados`;
      const activityEntry = recordActivity('batch_cleared', `Se limpiaron ${label}`);
      const revision = bumpRevision();

      return {
        revision,
        deletedCount,
        batch: getActiveBatch(),
        queue: getQueueSummary(),
        activityEntry
      };
    });
  }

  function clearBatch() {
    return runTransaction(() => {
      const existing = stmtGetQueueSummary.all();
      stmtDeleteBatches.run();
      const summary = existing.length > 1
        ? `Se vació la cola completa (${existing.length} lotes)`
        : existing.length === 1
          ? `Se limpió la lista "${existing[0].file_name}"`
          : 'Se limpió la cola de lotes';
      const activityEntry = recordActivity('batch_cleared', summary);
      const revision = bumpRevision();
      return {
        revision,
        batch: null,
        queue: [],
        activityEntry
      };
    });
  }

  function updateItem(itemId, patch) {
    return runTransaction(() => {
      const current = mapContactRow(stmtGetContactById.get(itemId));
      if (!current) return null;

      let activitySummary = '';
      let eventType = 'item_updated';
      let batchAdvanced = false;
      let queueChanged = false;
      let advanceActivity = null;
      const displayName = formatContactName(current);

      if (patch.status === 'sent' || patch.status === 'pending') {
        if (!current.phoneValid) {
          return { invalid: true };
        }
        const nextSentAt = patch.status === 'sent' ? new Date().toISOString() : null;
        stmtUpdateContactStatus.run(patch.status, nextSentAt, itemId);
        if (patch.status === 'sent') {
          eventType = 'item_sent';
          activitySummary = `${displayName} marcado como Enviado`;
        } else {
          eventType = 'item_pending';
          activitySummary = `${displayName} vuelto a Pendiente`;
        }
      }

      if (
        patch.variantIndex !== undefined &&
        typeof patch.message === 'string'
      ) {
        const nextVariantIdx = Number.isFinite(Number(patch.variantIndex))
          ? Number(patch.variantIndex)
          : current.variantIndex;
        const nextWaUrl = typeof patch.waUrl === 'string' ? patch.waUrl : current.waUrl;
        stmtUpdateContactVariant.run(
          nextVariantIdx,
          patch.message.slice(0, 4000),
          nextWaUrl.slice(0, 8000),
          itemId
        );
        if (!activitySummary) {
          eventType = 'item_rerolled';
          activitySummary = `Se cambió la variante (#${nextVariantIdx + 1}) para ${displayName}`;
        }
      }

      if (!activitySummary) {
        return {
          revision: getRevision(),
          item: current,
          queue: getQueueSummary(),
          batchAdvanced: false,
          queueChanged: false,
          batch: null,
          activityEntry: null
        };
      }

      const updated = mapContactRow(stmtGetContactById.get(itemId));
      const activityEntry = recordActivity(eventType, activitySummary);

      if (patch.status === 'sent') {
        const adv = maybeAutoAdvanceActiveBatch(current.batchId);
        if (adv.advanced) {
          batchAdvanced = true;
          advanceActivity = adv.advanceActivity;
        }
      } else if (patch.status === 'pending') {
        const ownerBatch = stmtGetBatchRowById.get(current.batchId);
        if (ownerBatch && ownerBatch.status === 'completed') {
          const activeRow = stmtGetActiveBatch.get();
          if (!activeRow) {
            stmtSetBatchStatus.run('active', null, ownerBatch.id);
          } else {
            const activeCounts = getBatchCounts(activeRow.id);
            if (activeCounts.sentCount === 0 && ownerBatch.queue_order < activeRow.queue_order) {
              stmtSetBatchStatus.run('queued', null, activeRow.id);
              stmtSetBatchStatus.run('active', null, ownerBatch.id);
            } else {
              stmtSetBatchStatus.run('queued', null, ownerBatch.id);
            }
          }
          queueChanged = true;
        }
      }

      const revision = bumpRevision();
      const queue = getQueueSummary();

      return {
        revision,
        item: updated,
        queue,
        batchAdvanced,
        queueChanged,
        batch: (batchAdvanced || queueChanged) ? getActiveBatch() : null,
        activityEntry: advanceActivity || activityEntry
      };
    });
  }

  function claimNextPending(preferredId, targetBatchId) {
    return runTransaction(() => {
      const batchRow = stmtGetActiveBatch.get();
      if (!batchRow) {
        return {
          revision: getRevision(),
          item: null,
          queue: getQueueSummary(),
          batchAdvanced: false,
          batch: null,
          activityEntry: null
        };
      }

      if (
        targetBatchId !== undefined &&
        targetBatchId !== null &&
        Number(targetBatchId) !== batchRow.id
      ) {
        return {
          revision: getRevision(),
          item: null,
          batchMismatch: true,
          queue: getQueueSummary(),
          batchAdvanced: false,
          batch: getActiveBatch(),
          activityEntry: null
        };
      }

      let candidate = null;
      if (typeof preferredId === 'string' && preferredId.trim()) {
        candidate = stmtCheckPreferredPending.get(batchRow.id, preferredId.trim());
      }
      if (!candidate) {
        candidate = stmtFindNextPending.get(batchRow.id);
      }
      if (!candidate) {
        return {
          revision: getRevision(),
          item: null,
          queue: getQueueSummary(),
          batchAdvanced: false,
          batch: getActiveBatch(),
          activityEntry: null
        };
      }

      const now = new Date().toISOString();
      stmtUpdateContactStatus.run('sent', now, candidate.id);
      const updated = mapContactRow(stmtGetContactById.get(candidate.id));
      const displayName = formatContactName(updated);
      const activityEntry = recordActivity(
        'item_sent',
        `${displayName} abierto y marcado como Enviado`
      );

      const adv = maybeAutoAdvanceActiveBatch(batchRow.id);
      const revision = bumpRevision();
      const queue = getQueueSummary();

      return {
        revision,
        item: updated,
        queue,
        batchAdvanced: Boolean(adv.advanced),
        batch: adv.advanced ? getActiveBatch() : null,
        activityEntry: adv.advanceActivity || activityEntry
      };
    });
  }

  function bulkUpdateItemVariants(updates, eventType, summary) {
    return runTransaction(() => {
      let count = 0;
      for (const u of updates) {
        if (!u || typeof u.id !== 'string' || typeof u.message !== 'string') continue;
        const idx = Number.isFinite(Number(u.variantIndex)) ? Number(u.variantIndex) : 0;
        const waUrl = typeof u.waUrl === 'string' ? u.waUrl : '';
        const res = stmtUpdateContactVariant.run(
          idx,
          u.message.slice(0, 4000),
          waUrl.slice(0, 8000),
          u.id
        );
        if (res.changes > 0) count += 1;
      }

      const activityEntry = recordActivity(
        eventType || 'batch_rerolled',
        summary || `Se re-sortearon las variantes de ${count} pendientes`
      );
      const revision = bumpRevision();
      return {
        revision,
        count,
        batch: getActiveBatch(),
        queue: getQueueSummary(),
        activityEntry
      };
    });
  }

  function setNameOrder(nextOrder) {
    return runTransaction(() => {
      const normalized = Templates.normalizeNameOrder(nextOrder);
      const current = getNameOrder();
      if (normalized === current) {
        return {
          unchanged: true,
          revision: getRevision(),
          nameOrder: current,
          updatedCount: 0,
          batch: getActiveBatch(),
          queue: getQueueSummary(),
          activityEntry: null
        };
      }

      stmtSetMeta.run('name_order', normalized);
      const updatedCount = rerenderOpenPendingForNameOrder(normalized);
      const label = normalized === 'apellido_nombre' ? 'Apellido Nombre' : 'Nombre Apellido';
      const suffix = updatedCount > 0 ? ` (${updatedCount} pendientes actualizados)` : '';
      const activityEntry = recordActivity(
        'settings_updated',
        `Orden en mensaje cambiado a "${label}"${suffix}`
      );
      const revision = bumpRevision();

      return {
        unchanged: false,
        revision,
        nameOrder: normalized,
        updatedCount,
        batch: getActiveBatch(),
        queue: getQueueSummary(),
        activityEntry
      };
    });
  }

  function saveVariants(variantsList, pendingUpdates, nextNameOrder) {
    return runTransaction(() => {
      const cleaned = variantsList
        .map((v) => String(v || '').trim())
        .filter(Boolean);

      stmtSetMeta.run('variants_v3', JSON.stringify(cleaned));

      let effectiveOrder = getNameOrder();
      if (nextNameOrder === 'nombre_apellido' || nextNameOrder === 'apellido_nombre') {
        effectiveOrder = nextNameOrder;
        stmtSetMeta.run('name_order', effectiveOrder);
      }

      if (Array.isArray(pendingUpdates) && pendingUpdates.length > 0) {
        for (const u of pendingUpdates) {
          if (!u || typeof u.id !== 'string' || typeof u.message !== 'string') continue;
          const idx = Number.isFinite(Number(u.variantIndex)) ? Number(u.variantIndex) : 0;
          const waUrl = typeof u.waUrl === 'string' ? u.waUrl : '';
          stmtUpdateContactVariant.run(
            idx,
            u.message.slice(0, 4000),
            waUrl.slice(0, 8000),
            u.id
          );
        }
      }

      // Asegurar que los lotes en cola también reflejen las variantes y el orden vigente
      rerenderOpenPendingForNameOrder(effectiveOrder, cleaned);

      const orderLabel = effectiveOrder === 'apellido_nombre' ? 'Apellido Nombre' : 'Nombre Apellido';
      const activityEntry = recordActivity(
        'variants_updated',
        `Se guardaron ${cleaned.length} variantes compartidas (orden: ${orderLabel})`
      );
      const revision = bumpRevision();
      return {
        revision,
        variants: cleaned,
        nameOrder: effectiveOrder,
        batch: getActiveBatch(),
        queue: getQueueSummary(),
        activityEntry
      };
    });
  }

  function close() {
    try {
      db.close();
    } catch (_) {
      // Ignore close error
    }
  }

  return {
    dbPath: resolvedPath,
    getFullState,
    getBatchById,
    enqueueBatch,
    replaceBatch: enqueueBatch,
    deleteBatch,
    activateBatch,
    moveBatchInQueue,
    reorderQueuedBatches,
    clearCompletedBatches,
    clearBatch,
    updateItem,
    claimNextPending,
    bulkUpdateItemVariants,
    setNameOrder,
    saveVariants,
    close
  };
}

module.exports = {
  createStore
};
