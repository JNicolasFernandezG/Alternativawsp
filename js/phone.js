(function (global) {
  'use strict';

  // Codigos de area argentinos de 3 digitos (los de 2 digitos son solo "11", el resto son de 4 digitos)
  var THREE_DIGIT_AREA_CODES = new Set([
    '220', '221', '223', '230', '236', '237', '249',
    '260', '261', '263', '264', '266', '280', '291',
    '294', '297', '298', '299',
    '336', '341', '342', '343', '345', '348', '351',
    '353', '358', '362', '364', '370', '376', '379',
    '380', '381', '383', '385', '387', '388'
  ]);

  function stripEmbedded15(national) {
    // 12 digits = area code + "15" + subscriber
    if (national.length !== 12) return { value: national, stripped: false };

    // Buenos Aires / AMBA: 11 + 15 + 8 digits
    if (national.indexOf('1115') === 0) {
      return { value: '11' + national.slice(4), stripped: true };
    }

    // 3-digit area code + 15 + 7 digits
    var area3 = national.slice(0, 3);
    if (THREE_DIGIT_AREA_CODES.has(area3) && national.slice(3, 5) === '15') {
      return { value: area3 + national.slice(5), stripped: true };
    }

    // 4-digit area code (starts with 2 or 3) + 15 + 6 digits
    var area4 = national.slice(0, 4);
    if ((area4[0] === '2' || area4[0] === '3') && national.slice(4, 6) === '15') {
      return { value: area4 + national.slice(6), stripped: true };
    }

    return { value: national, stripped: false };
  }

  function stripDuplicateAreaCode(national) {
    // AMBA duplicated: 11 + 11 + 8 digits (12 digits) or 11 + 011 + 8 digits (13 digits)
    // or 11 + 11 + 15 + 8 digits (14 digits)
    if (national.length === 14 && national.indexOf('111115') === 0) {
      return { value: '11' + national.slice(6), note: 'Se corrigió prefijo 11 duplicado y 15' };
    }
    if (national.length === 13 && national.indexOf('11011') === 0) {
      return { value: '11' + national.slice(5), note: 'Se corrigió prefijo 011 duplicado' };
    }
    if (national.length === 12 && national.indexOf('1111') === 0) {
      return { value: '11' + national.slice(4), note: 'Se corrigió prefijo 11 duplicado' };
    }

    // 3-digit area code duplicated: e.g. 351 + 351 + 7 digits (13 digits) or 351 + 0 + 351 + 7 (14 digits)
    var area3 = national.slice(0, 3);
    if (THREE_DIGIT_AREA_CODES.has(area3)) {
      if (national.length === 15 && national.slice(3, 8) === area3 + '15') {
        return { value: area3 + national.slice(8), note: 'Se corrigió característica ' + area3 + ' duplicada y 15' };
      }
      if (national.length === 14 && national.slice(3, 7) === '0' + area3) {
        return { value: area3 + national.slice(7), note: 'Se corrigió característica ' + area3 + ' duplicada' };
      }
      if (national.length === 13 && national.slice(3, 6) === area3) {
        return { value: area3 + national.slice(6), note: 'Se corrigió característica ' + area3 + ' duplicada' };
      }
    }

    // 4-digit area code duplicated: e.g. 2224 + 2224 + 6 digits (14 digits) or 2224 + 0 + 2224 + 6 (15 digits)
    var area4 = national.slice(0, 4);
    if (area4[0] === '2' || area4[0] === '3') {
      if (national.length === 16 && national.slice(4, 10) === area4 + '15') {
        return { value: area4 + national.slice(10), note: 'Se corrigió característica ' + area4 + ' duplicada y 15' };
      }
      if (national.length === 15 && national.slice(4, 9) === '0' + area4) {
        return { value: area4 + national.slice(9), note: 'Se corrigió característica ' + area4 + ' duplicada' };
      }
      if (national.length === 14 && national.slice(4, 8) === area4) {
        return { value: area4 + national.slice(8), note: 'Se corrigió característica ' + area4 + ' duplicada' };
      }
    }

    return { value: national, note: '' };
  }

  function normalizeSingleCandidate(rawCandidate) {
    var rawDigits = String(rawCandidate || '').replace(/\D+/g, '');
    var digits = rawDigits;
    if (!digits) {
      return { valid: false, normalized: '', modified: false, modificationSummary: '', reason: 'Teléfono vacío' };
    }

    var notes = [];
    var auditNotes = [];

    // Strip international exit prefix 00 (e.g. 00549..., 0011...)
    if (digits.indexOf('00') === 0 && digits.length >= 12) {
      digits = digits.slice(2);
      auditNotes.push('Se suprimió prefijo internacional 00');
    }

    var national = digits;
    var hadCountryPrefix = false;
    var hadMobile9AfterCountry = false;
    var countryStripCount = 0;

    // Strip Argentine country code (even if duplicated like 549549...)
    while (national.length >= 12 && (national.indexOf('549') === 0 || national.indexOf('54') === 0)) {
      if (national.indexOf('549') === 0 && national.length >= 13) {
        hadCountryPrefix = true;
        hadMobile9AfterCountry = true;
        countryStripCount += 1;
        national = national.slice(3);
      } else if (national.indexOf('54') === 0 && national.length >= 12) {
        hadCountryPrefix = true;
        countryStripCount += 1;
        national = national.slice(2);
        if (national[0] === '9' && national.length >= 11) {
          hadMobile9AfterCountry = true;
          national = national.slice(1);
        }
      } else {
        break;
      }
    }

    if (countryStripCount > 1) {
      auditNotes.push('Se depuró código de país 54 duplicado');
    }

    // Strip leading trunk 0(s) (e.g. 011..., 02224..., 0351...)
    var strippedZero = false;
    while (national[0] === '0' && national.length > 8) {
      national = national.slice(1);
      strippedZero = true;
    }
    if (strippedZero) {
      auditNotes.push('Se eliminó 0 inicial de larga distancia');
    }

    // Strip stray mobile "9" pasted without "54" (e.g. 91168776564, 92224456789)
    if (national.length >= 11 && national[0] === '9' &&
        (national[1] === '1' || national[1] === '2' || national[1] === '3')) {
      national = national.slice(1);
      auditNotes.push('Se corrigió 9 inicial sin código de país');
    }

    // Strip leading trunk 0 again in case input was 9011...
    var strippedZeroAfter9 = false;
    while (national[0] === '0' && national.length > 8) {
      national = national.slice(1);
      strippedZeroAfter9 = true;
    }
    if (strippedZeroAfter9 && !strippedZero) {
      auditNotes.push('Se eliminó 0 inicial tras prefijo móvil');
    }

    // Check duplicated area codes (e.g. 0111168776564 -> 111168776564 -> 1168776564)
    if (national.length >= 12) {
      var dupCheck = stripDuplicateAreaCode(national);
      if (dupCheck.note) {
        national = dupCheck.value;
        notes.push(dupCheck.note);
        auditNotes.push(dupCheck.note);
      }
    }

    // If national is 10 digits starting with "15" (AMBA shorthand like 15-7656-0109 or 5491576560109)
    if (national.length === 10 && national.indexOf('15') === 0) {
      national = '11' + national.slice(2);
      notes.push('Se reemplazó 15 inicial por 11');
      auditNotes.push('Se reemplazó 15 inicial por característica 11');
    }

    // Strip "15" placed right after area code (12 digits -> 10 digits)
    if (national.length === 12) {
      var res15 = stripEmbedded15(national);
      if (res15.stripped) {
        national = res15.value;
        auditNotes.push('Se eliminó 15 intermedio');
      }
    }

    // 8 digits without area code -> assume AMBA (11)
    if (!hadCountryPrefix && national.length === 8) {
      national = '11' + national;
      notes.push('Se asumió característica 11 (AMBA)');
      auditNotes.push('Se asumió característica 11 (AMBA)');
    }

    // Standard Argentine mobile has 10 national digits (area + subscriber)
    if (national.length === 10 && (national[0] === '1' || national[0] === '2' || national[0] === '3')) {
      var normalized = '549' + national;
      var modified = rawDigits !== normalized;
      if (modified && auditNotes.length === 0) {
        if (!hadCountryPrefix) {
          auditNotes.push('Se incorporó prefijo móvil internacional 549');
        } else if (!hadMobile9AfterCountry) {
          auditNotes.push('Se intercaló dígito móvil 9 tras código 54');
        } else {
          auditNotes.push('Se reestructuró al estándar internacional 549');
        }
      }
      return {
        valid: true,
        normalized: normalized,
        modified: modified,
        modificationSummary: auditNotes.join(' · '),
        note: notes.join(' · ')
      };
    }

    return {
      valid: false,
      normalized: '',
      modified: false,
      modificationSummary: '',
      reason: 'Formato no reconocido (' + rawDigits.length + ' dígitos)'
    };
  }

  function normalizeArgentinaPhone(rawValue) {
    var raw = rawValue === null || rawValue === undefined ? '' : String(rawValue).trim();
    if (!raw) {
      return { valid: false, normalized: '', raw: '', modified: false, modificationSummary: '', reason: 'Sin teléfono' };
    }

    // If cell contains multiple numbers separated by /, ;, , or newline, pick first valid
    var parts = raw.split(/[\/;,\r\n]+/).map(function (p) {
      return p.trim();
    }).filter(Boolean);

    if (parts.length > 1) {
      for (var i = 0; i < parts.length; i++) {
        var attempt = normalizeSingleCandidate(parts[i]);
        if (attempt.valid) {
          var multiSummary = attempt.modificationSummary
            ? ('Múltiples números (se tomó el primero válido) · ' + attempt.modificationSummary)
            : 'Múltiples números en celda: se tomó el primero válido';
          return {
            valid: true,
            normalized: attempt.normalized,
            raw: raw,
            modified: true,
            modificationSummary: multiSummary,
            note: attempt.note || 'Se tomó el primer número válido'
          };
        }
      }
    }

    var single = normalizeSingleCandidate(raw);
    return {
      valid: single.valid,
      normalized: single.normalized,
      raw: raw,
      modified: Boolean(single.modified),
      modificationSummary: single.modificationSummary || '',
      note: single.note || '',
      reason: single.reason || ''
    };
  }

  function formatDisplayPhone(normalized) {
    if (!normalized || normalized.length !== 13 || normalized.indexOf('549') !== 0) {
      return normalized || '';
    }
    var nat = normalized.slice(3);
    if (nat.indexOf('11') === 0) {
      return '+54 9 11 ' + nat.slice(2, 6) + '-' + nat.slice(6);
    }
    if (THREE_DIGIT_AREA_CODES.has(nat.slice(0, 3))) {
      return '+54 9 ' + nat.slice(0, 3) + ' ' + nat.slice(3, 6) + '-' + nat.slice(6);
    }
    return '+54 9 ' + nat.slice(0, 4) + ' ' + nat.slice(4, 6) + '-' + nat.slice(6);
  }

  global.AsistodoPhone = {
    normalizeArgentinaPhone: normalizeArgentinaPhone,
    formatDisplayPhone: formatDisplayPhone
  };
})(typeof window !== 'undefined' ? window : globalThis);
