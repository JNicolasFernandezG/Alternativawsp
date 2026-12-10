'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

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
      loaded_at TEXT NOT NULL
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

  db.exec(`INSERT OR IGNORE INTO app_meta (key, value) VALUES ('revision', '1');`);

  const stmtGetMeta = db.prepare('SELECT value FROM app_meta WHERE key = ?');
  const stmtSetMeta = db.prepare(
    'INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  const stmtGetBatch = db.prepare(
    'SELECT id, file_name, sheet_name, detected_columns_json, loaded_at FROM batches ORDER BY id DESC LIMIT 1'
  );
  const stmtDeleteBatches = db.prepare('DELETE FROM batches');
  const stmtInsertBatch = db.prepare(
    'INSERT INTO batches (file_name, sheet_name, detected_columns_json, loaded_at) VALUES (?, ?, ?, ?)'
  );
  const stmtGetContacts = db.prepare(`
    SELECT id, excel_row, nombre, apellido, telefono_raw, phone_valid,
           phone_normalized, phone_note, phone_reason, variant_index,
           message, wa_url, status, sent_at
    FROM contacts
    WHERE batch_id = ?
    ORDER BY position ASC
  `);
  const stmtGetContactById = db.prepare(`
    SELECT id, excel_row, nombre, apellido, telefono_raw, phone_valid,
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

  function mapContactRow(row) {
    if (!row) return null;
    return {
      id: row.id,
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
    const row = stmtGetMeta.get('variants_v2');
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

  function getActiveBatch() {
    const batchRow = stmtGetBatch.get();
    if (!batchRow) return null;

    let detectedColumns = {};
    try {
      detectedColumns = JSON.parse(batchRow.detected_columns_json || '{}');
    } catch (_) {
      detectedColumns = {};
    }

    const contacts = stmtGetContacts.all(batchRow.id).map(mapContactRow);
    return {
      id: batchRow.id,
      fileName: batchRow.file_name,
      sheetName: batchRow.sheet_name,
      detectedColumns,
      loadedAt: batchRow.loaded_at,
      items: contacts
    };
  }

  function getRecentActivity() {
    return stmtGetActivity.all(RETURNED_ACTIVITY_LIMIT).map(mapActivityRow);
  }

  function getFullState() {
    return {
      revision: getRevision(),
      variants: getStoredVariants(),
      batch: getActiveBatch(),
      activity: getRecentActivity()
    };
  }

  function formatContactName(item) {
    const full = `${item.nombre || ''} ${item.apellido || ''}`.trim();
    return full || item.phoneNormalized || item.telefonoRaw || `Fila #${item.excelRow}`;
  }

  function replaceBatch(batchInput) {
    return runTransaction(() => {
      const loadedAt = new Date().toISOString();
      const fileName = String(batchInput.fileName || 'archivo.xlsx').slice(0, 200);
      const sheetName = String(batchInput.sheetName || 'Hoja1').slice(0, 120);
      const detectedColumns = batchInput.detectedColumns && typeof batchInput.detectedColumns === 'object'
        ? batchInput.detectedColumns
        : {};
      const items = Array.isArray(batchInput.items) ? batchInput.items : [];

      stmtDeleteBatches.run();
      const inserted = stmtInsertBatch.run(
        fileName,
        sheetName,
        JSON.stringify(detectedColumns),
        loadedAt
      );
      const batchId = Number(inserted.lastInsertRowid);

      let validCount = 0;
      for (let i = 0; i < items.length; i++) {
        const raw = items[i] || {};
        const phoneValid = Boolean(raw.phoneValid);
        if (phoneValid) validCount += 1;
        const status = phoneValid
          ? (raw.status === 'sent' ? 'sent' : 'pending')
          : 'error';
        const sentAt = status === 'sent' ? (raw.sentAt || loadedAt) : null;
        const id = typeof raw.id === 'string' && raw.id.trim()
          ? raw.id.trim().slice(0, 80)
          : `c_${batchId}_${i}`;

        stmtInsertContact.run(
          id,
          batchId,
          i,
          Number.isFinite(Number(raw.excelRow)) ? Number(raw.excelRow) : i + 2,
          String(raw.nombre || '').slice(0, 200),
          String(raw.apellido || '').slice(0, 200),
          String(raw.telefonoRaw || '').slice(0, 120),
          phoneValid ? 1 : 0,
          String(raw.phoneNormalized || '').slice(0, 32),
          String(raw.phoneNote || '').slice(0, 200),
          String(raw.phoneReason || '').slice(0, 200),
          Number.isFinite(Number(raw.variantIndex)) ? Number(raw.variantIndex) : 0,
          String(raw.message || '').slice(0, 4000),
          String(raw.waUrl || '').slice(0, 8000),
          status,
          sentAt
        );
      }

      const activityEntry = recordActivity(
        'batch_loaded',
        `Se cargó "${fileName}" (${items.length} contactos, ${validCount} válidos)`
      );
      const revision = bumpRevision();
      return {
        revision,
        batch: getActiveBatch(),
        activityEntry
      };
    });
  }

  function clearBatch() {
    return runTransaction(() => {
      const existing = stmtGetBatch.get();
      stmtDeleteBatches.run();
      const summary = existing
        ? `Se limpió la lista "${existing.file_name}"`
        : 'Se limpió la lista activa';
      const activityEntry = recordActivity('batch_cleared', summary);
      const revision = bumpRevision();
      return {
        revision,
        batch: null,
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
          activityEntry: null
        };
      }

      const updated = mapContactRow(stmtGetContactById.get(itemId));
      const activityEntry = recordActivity(eventType, activitySummary);
      const revision = bumpRevision();

      return {
        revision,
        item: updated,
        activityEntry
      };
    });
  }

  function claimNextPending(preferredId) {
    return runTransaction(() => {
      const batchRow = stmtGetBatch.get();
      if (!batchRow) {
        return { revision: getRevision(), item: null, activityEntry: null };
      }

      let candidate = null;
      if (typeof preferredId === 'string' && preferredId.trim()) {
        candidate = stmtCheckPreferredPending.get(batchRow.id, preferredId.trim());
      }
      if (!candidate) {
        candidate = stmtFindNextPending.get(batchRow.id);
      }
      if (!candidate) {
        return { revision: getRevision(), item: null, activityEntry: null };
      }

      const now = new Date().toISOString();
      stmtUpdateContactStatus.run('sent', now, candidate.id);
      const updated = mapContactRow(stmtGetContactById.get(candidate.id));
      const displayName = formatContactName(updated);
      const activityEntry = recordActivity(
        'item_sent',
        `${displayName} abierto y marcado como Enviado`
      );
      const revision = bumpRevision();

      return {
        revision,
        item: updated,
        activityEntry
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
        activityEntry
      };
    });
  }

  function saveVariants(variantsList, pendingUpdates) {
    return runTransaction(() => {
      const cleaned = variantsList
        .map((v) => String(v || '').trim())
        .filter(Boolean);

      stmtSetMeta.run('variants_v2', JSON.stringify(cleaned));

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

      const activityEntry = recordActivity(
        'variants_updated',
        `Se guardaron ${cleaned.length} variantes compartidas`
      );
      const revision = bumpRevision();
      return {
        revision,
        variants: cleaned,
        batch: getActiveBatch(),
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
    replaceBatch,
    clearBatch,
    updateItem,
    claimNextPending,
    bulkUpdateItemVariants,
    saveVariants,
    close
  };
}

module.exports = {
  createStore
};
