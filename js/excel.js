(function (global) {
  'use strict';

  var COLUMN_ALIASES = {
    apellido: ['apellido', 'apellidos', 'last name', 'lastname', 'surname', 'ape'],
    nombre: ['nombre', 'nombres', 'first name', 'firstname', 'name', 'nom'],
    telefono: [
      'telefono', 'telefonos', 'tel', 'celular', 'celulares', 'cel',
      'whatsapp', 'wsp', 'wa', 'movil', 'moviles', 'phone', 'numero', 'nro telefono', 'nro tel'
    ]
  };

  function normalizeHeader(value) {
    return String(value === null || value === undefined ? '' : value)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function matchField(normalizedHeader) {
    if (!normalizedHeader) return null;

    var fields = ['apellido', 'nombre', 'telefono'];
    for (var i = 0; i < fields.length; i++) {
      var field = fields[i];
      var aliases = COLUMN_ALIASES[field];
      for (var j = 0; j < aliases.length; j++) {
        if (normalizedHeader === aliases[j]) {
          return field;
        }
      }
    }

    // Fallback: partial match (e.g. "telefono celular", "apellido titular", "nombre cliente")
    for (var k = 0; k < fields.length; k++) {
      var f = fields[k];
      var list = COLUMN_ALIASES[f];
      for (var m = 0; m < list.length; m++) {
        var alias = list[m];
        if (alias.length >= 4 && normalizedHeader.indexOf(alias) !== -1) {
          return f;
        }
      }
    }

    return null;
  }

  function cellToCleanString(value) {
    if (value === null || value === undefined) return '';
    if (typeof value === 'number') {
      if (!isFinite(value)) return '';
      // Avoid scientific notation for integer phone numbers
      if (Math.floor(value) === value) {
        return value.toFixed(0);
      }
      return String(value).trim();
    }
    return String(value).replace(/\s+/g, ' ').trim();
  }

  function detectHeaderRow(rows) {
    var maxScan = Math.min(rows.length, 15);
    var bestRowIndex = -1;
    var bestMap = null;
    var bestScore = 0;

    for (var r = 0; r < maxScan; r++) {
      var row = rows[r];
      if (!Array.isArray(row)) continue;

      var map = { apellido: -1, nombre: -1, telefono: -1 };
      var matchedHeaders = {};
      for (var c = 0; c < row.length; c++) {
        var norm = normalizeHeader(row[c]);
        var field = matchField(norm);
        if (field && map[field] === -1) {
          map[field] = c;
          matchedHeaders[field] = String(row[c] || '').trim();
        }
      }

      var score =
        (map.apellido !== -1 ? 1 : 0) +
        (map.nombre !== -1 ? 1 : 0) +
        (map.telefono !== -1 ? 1 : 0);

      if (score > bestScore) {
        bestScore = score;
        bestRowIndex = r;
        bestMap = { indices: map, labels: matchedHeaders };
        if (score === 3) break;
      }
    }

    return {
      rowIndex: bestRowIndex,
      score: bestScore,
      map: bestMap
    };
  }

  function parseWorkbook(arrayBuffer, fileName) {
    if (typeof global.XLSX === 'undefined') {
      throw new Error('No se encontró la librería SheetJS (vendor/xlsx.full.min.js).');
    }

    var workbook = global.XLSX.read(arrayBuffer, {
      type: 'array',
      raw: true
    });

    if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
      throw new Error('El archivo no contiene hojas.');
    }

    // Try sheets in order until finding one with all 3 required columns
    var chosenSheetName = workbook.SheetNames[0];
    var chosenRows = [];
    var chosenDetection = null;

    for (var s = 0; s < workbook.SheetNames.length; s++) {
      var sheetName = workbook.SheetNames[s];
      var sheet = workbook.Sheets[sheetName];
      var rows = global.XLSX.utils.sheet_to_json(sheet, {
        header: 1,
        defval: '',
        blankrows: false
      });

      var detection = detectHeaderRow(rows);
      if (!chosenDetection || detection.score > chosenDetection.score) {
        chosenSheetName = sheetName;
        chosenRows = rows;
        chosenDetection = detection;
      }
      if (detection.score === 3) break;
    }

    if (!chosenDetection || !chosenDetection.map) {
      throw new Error('No se encontraron encabezados válidos en el archivo.');
    }

    var idx = chosenDetection.map.indices;
    var missing = [];
    if (idx.apellido === -1) missing.push('apellido');
    if (idx.nombre === -1) missing.push('nombre');
    if (idx.telefono === -1) missing.push('telefono');

    if (missing.length > 0) {
      throw new Error(
        'Faltan las siguientes columnas obligatorias: ' + missing.join(', ') +
        '. El archivo debe incluir apellido, nombre y telefono (en cualquier orden).'
      );
    }

    var contacts = [];
    var ignoredEmptyRows = 0;

    for (var r = chosenDetection.rowIndex + 1; r < chosenRows.length; r++) {
      var row = chosenRows[r];
      if (!Array.isArray(row)) continue;

      var apellido = cellToCleanString(row[idx.apellido]);
      var nombre = cellToCleanString(row[idx.nombre]);
      var telefonoRaw = cellToCleanString(row[idx.telefono]);

      if (!apellido && !nombre && !telefonoRaw) {
        ignoredEmptyRows += 1;
        continue;
      }

      contacts.push({
        excelRow: r + 1,
        apellido: apellido,
        nombre: nombre,
        telefonoRaw: telefonoRaw
      });
    }

    return {
      fileName: fileName || 'archivo.xlsx',
      sheetName: chosenSheetName,
      detectedColumns: chosenDetection.map.labels,
      contacts: contacts,
      ignoredEmptyRows: ignoredEmptyRows
    };
  }

  function downloadSampleExcel() {
    if (typeof global.XLSX === 'undefined') return;
    var sampleData = [
      {
        telefono: '11 7656-0109',
        apellido: 'Pérez',
        nombre: 'Juan',
        observacion: 'Columna extra (se ignora automáticamente)'
      },
      {
        telefono: '0351 15 612-3456',
        apellido: 'Gómez',
        nombre: 'María Laura',
        observacion: 'Otra columna extra'
      },
      {
        telefono: '+54 9 11 4567-8901',
        apellido: 'Rodríguez',
        nombre: 'Carlos',
        observacion: ''
      }
    ];

    var ws = global.XLSX.utils.json_to_sheet(sampleData);
    ws['!cols'] = [{ wch: 20 }, { wch: 16 }, { wch: 18 }, { wch: 36 }];
    var wb = global.XLSX.utils.book_new();
    global.XLSX.utils.book_append_sheet(wb, ws, 'Contactos');
    global.XLSX.writeFile(wb, 'ejemplo_contactos_asistodo.xlsx');
  }

  global.AsistodoExcel = {
    parseWorkbook: parseWorkbook,
    downloadSampleExcel: downloadSampleExcel
  };
})(typeof window !== 'undefined' ? window : globalThis);
