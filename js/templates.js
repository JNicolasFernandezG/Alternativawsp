(function (global) {
  'use strict';

  var DEFAULT_VARIANTS = [
    'Hola {{nombre}} {{apellido}}, nos comunicamos de Asistodo para informarte que registrás un saldo pendiente. Podés regularizar tu situación escribiéndonos por WhatsApp al 1176560109.',
    'Buen día {{nombre}} {{apellido}}, te contactamos desde Asistodo porque figura una deuda pendiente en tu cuenta. Para regularizarla, envianos un mensaje de WhatsApp al 1176560109.',
    'Estimado/a {{nombre}} {{apellido}}, desde Asistodo te recordamos que contás con un saldo pendiente de pago. Comunicate por WhatsApp al 1176560109 para coordinar la regularización.',
    'Hola {{nombre}} {{apellido}}, te escribimos del área de cobranzas de Asistodo. En nuestros registros figura una deuda pendiente; para regularizarla podés contactarte al WhatsApp 1176560109.',
    '{{nombre}} {{apellido}}, te informamos desde Asistodo que actualmente registrás un pago pendiente. Para resolverlo, por favor escribinos por WhatsApp al 1176560109.',
    'Hola {{nombre}} {{apellido}}, somos de Asistodo. Queremos avisarte que tenés un saldo pendiente en tu cuenta y que podés regularizarlo enviando un WhatsApp al 1176560109.',
    'Estimado/a {{nombre}} {{apellido}}, registramos una deuda pendiente con Asistodo. Para ver opciones de regularización, te pedimos que nos escribas por WhatsApp al 1176560109.',
    'Hola {{nombre}} {{apellido}}, te recordamos desde Asistodo que figura un importe pendiente en tu cuenta. Podés regularizar tu situación comunicándote al 1176560109 por WhatsApp.',
    'Buen día {{nombre}} {{apellido}}, nos ponemos en contacto desde Asistodo por un saldo pendiente registrado a tu nombre. Escribinos por WhatsApp al 1176560109 para regularizarlo.',
    'Hola {{nombre}} {{apellido}}, desde Asistodo te avisamos que tu cuenta presenta deuda pendiente. Para regularizarla, enviá un mensaje de WhatsApp al 1176560109.',
    'Hola {{nombre}} {{apellido}}, te saludamos desde Asistodo. Detectamos un saldo impago en tu cuenta; podés consultar alternativas de regularización por WhatsApp al 1176560109.',
    'Estimado/a {{nombre}} {{apellido}}, nos comunicamos del sector administrativo de Asistodo debido a un pago pendiente. Para regularizarlo, escribinos al WhatsApp 1176560109.',
    'Buen día {{nombre}} {{apellido}}, en Asistodo figura un saldo pendiente asociado a tu cuenta. Por favor comunicate por WhatsApp al 1176560109 para regularizar tu situación.',
    'Hola {{nombre}} {{apellido}}, te enviamos este recordatorio desde Asistodo por una deuda pendiente. Podés resolverla escribiendo un WhatsApp al 1176560109.',
    '{{nombre}} {{apellido}}, desde Asistodo queremos informarte que tenés cuotas o saldos pendientes. Comunicate por WhatsApp al 1176560109 para recibir asesoramiento y regularizar.',
    'Hola {{nombre}} {{apellido}}, te contactamos de Asistodo para notificarte sobre un importe vencido en tu cuenta. Escribinos al WhatsApp 1176560109 para ponerte al día.',
    'Estimado/a {{nombre}} {{apellido}}, te escribimos de Asistodo ya que figura un saldo pendiente en nuestros registros. Podés regularizarlo enviando un mensaje de WhatsApp al 1176560109.',
    'Buen día {{nombre}} {{apellido}}, somos del equipo de gestión de cuentas de Asistodo. Registrás una deuda pendiente y podés coordinar su regularización por WhatsApp al 1176560109.',
    'Hola {{nombre}} {{apellido}}, te avisamos desde Asistodo que observamos un saldo pendiente a tu nombre. Para regularizar tu cuenta, envianos un WhatsApp al 1176560109.',
    '{{nombre}} {{apellido}}, te contactamos por parte de Asistodo porque tu cuenta presenta un importe impago. Te pedimos comunicarte al WhatsApp 1176560109 para regularizarlo.',
    'Hola {{nombre}} {{apellido}}, desde el área de administración de Asistodo te recordamos que hay una deuda pendiente en tu cuenta. Escribinos por WhatsApp al 1176560109 para ver cómo regularizar.',
    'Estimado/a {{nombre}} {{apellido}}, te informamos que en Asistodo figura un saldo pendiente de regularización. Podés contactarte vía WhatsApp al 1176560109 para resolverlo.',
    'Buen día {{nombre}} {{apellido}}, nos comunicamos de Asistodo para recordarte que contás con un importe pendiente. Regularizá tu situación enviando un WhatsApp al 1176560109.',
    'Hola {{nombre}} {{apellido}}, te escribimos desde Asistodo para ponerte al tanto de un saldo pendiente en tu cuenta. Podés escribirnos al WhatsApp 1176560109 para coordinar el pago.',
    '{{nombre}} {{apellido}}, en nuestros registros de Asistodo figura una deuda pendiente. Para recibir los datos de pago y regularizar, envianos un WhatsApp al 1176560109.',
    'Hola {{nombre}} {{apellido}}, te saludamos de Asistodo. Tu cuenta registra un pago pendiente; te invitamos a regularizarlo comunicándote por WhatsApp al 1176560109.',
    'Estimado/a {{nombre}} {{apellido}}, le informamos desde Asistodo que registra un saldo pendiente. Para regularizar su situación, por favor envíe un mensaje de WhatsApp al 1176560109.',
    'Buen día {{nombre}} {{apellido}}, te escribimos de Asistodo por un saldo pendiente en tu estado de cuenta. Comunicate al WhatsApp 1176560109 y te ayudamos a regularizarlo.',
    'Hola {{nombre}} {{apellido}}, desde Asistodo te notificamos que tenés un pago pendiente registrado. Podés regularizar tu deuda escribiéndonos por WhatsApp al 1176560109.',
    '{{nombre}} {{apellido}}, nos comunicamos desde Asistodo para recordarte un saldo impago en tu cuenta. Por favor enviá un WhatsApp al 1176560109 para regularizarlo.',
    'Le solicitamos {{nombre}} {{apellido}} se contacte con Asistodo al 1176560109.',
    'Hola {{nombre}} {{apellido}}, le solicitamos por favor comunicarse con Asistodo por teléfono o WhatsApp al 1176560109.',
    'Estimado/a {{nombre}} {{apellido}}, desde Asistodo le pedimos que se ponga en contacto al 1176560109.',
    'Buen día {{nombre}} {{apellido}}, necesitamos que se comunique con el equipo de Asistodo al 1176560109.',
    '{{nombre}} {{apellido}}, le solicitamos a la brevedad contactarse con Asistodo vía WhatsApp o teléfono al 1176560109.',
    'Hola {{nombre}} {{apellido}}, desde Asistodo requerimos que se comunique con nosotros al 1176560109.',
    'Sr./Sra. {{nombre}} {{apellido}}, le solicitamos comunicarse con Asistodo enviando un WhatsApp o llamando al 1176560109.',
    'Estimado/a {{nombre}} {{apellido}}, por favor contáctese con Asistodo al 1176560109 para revisar su cuenta.',
    'Hola {{nombre}} {{apellido}}, le pedimos que se comunique con Asistodo al 1176560109 por una gestión pendiente en su cuenta.',
    'Buen día {{nombre}} {{apellido}}, le solicitamos ponerse en contacto con Asistodo por WhatsApp o teléfono al 1176560109.',
    'Sr./Sra. {{nombre}} {{apellido}}, no se quede sin acceder a sus servicios contratados en Asistodo. Comuníquese por tel. o WhatsApp al 1176560109.',
    'Hola {{nombre}} {{apellido}}, para no perder el acceso a sus servicios contratados con Asistodo, comuníquese por teléfono o WhatsApp al 1176560109.',
    'Estimado/a {{nombre}} {{apellido}}, evite inconvenientes con sus servicios contratados de Asistodo comunicándose por tel. o WhatsApp al 1176560109.',
    'Buen día {{nombre}} {{apellido}}, mantenga activos sus servicios contratados con Asistodo. Escríbanos por WhatsApp o llame al 1176560109.',
    '{{nombre}} {{apellido}}, no se quede sin sus servicios contratados de Asistodo. Por favor comuníquese por teléfono o WhatsApp al 1176560109.',
    'Hola {{nombre}} {{apellido}}, le recordamos desde Asistodo que para continuar accediendo a sus servicios contratados debe comunicarse al 1176560109 (tel. o WhatsApp).',
    'Sr./Sra. {{nombre}} {{apellido}}, asegure la continuidad de sus servicios contratados con Asistodo comunicándose por WhatsApp o teléfono al 1176560109.',
    'Estimado/a {{nombre}} {{apellido}}, desde Asistodo le avisamos para que no se quede sin sus servicios contratados. Comuníquese por tel. o WhatsApp al 1176560109.',
    'Buen día {{nombre}} {{apellido}}, para seguir disfrutando de sus servicios contratados en Asistodo sin interrupciones, contáctese por teléfono o WhatsApp al 1176560109.',
    'Hola {{nombre}} {{apellido}}, no pierda acceso a sus servicios contratados de Asistodo; comuníquese con nosotros por tel. o WhatsApp al 1176560109.'
  ];

  function parseVariants(rawText) {
    if (!rawText || typeof rawText !== 'string') return [];
    return rawText
      .split(/\r?\n\s*---\s*\r?\n/)
      .map(function (item) {
        return item.trim();
      })
      .filter(Boolean);
  }

  function serializeVariants(list) {
    return (list || []).join('\n---\n');
  }

  function stripDocumentoPlaceholder(text) {
    return String(text || '')
      .replace(/\s*\(\s*Doc\.?\s*\{\{\s*documento\s*\}\}\s*\)/gi, '')
      .replace(/\{\{\s*documento\s*\}\}/gi, '')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\s+([,;:.!?])/g, '$1')
      .trim();
  }

  function renderMessage(template, contact) {
    var nombre = (contact && contact.nombre ? String(contact.nombre) : '').trim();
    var apellido = (contact && contact.apellido ? String(contact.apellido) : '').trim();

    var text = stripDocumentoPlaceholder(template)
      .replace(/\{\{\s*nombre\s*\}\}/gi, nombre)
      .replace(/\{\{\s*apellido\s*\}\}/gi, apellido);

    // Clean leftover whitespace or punctuation if nombre or apellido was empty
    text = text
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\s+([,;:.!?])/g, '$1')
      .replace(/^[,;:\s]+/, '')
      .trim();

    return text;
  }

  function pickRandomIndex(total, avoidIndex) {
    if (total <= 0) return -1;
    if (total === 1) return 0;
    var index;
    var guard = 0;
    do {
      index = Math.floor(Math.random() * total);
      guard += 1;
    } while (index === avoidIndex && guard < 10);
    if (index === avoidIndex) {
      index = (avoidIndex + 1) % total;
    }
    return index;
  }

  function buildWaMeUrl(normalizedPhone, message) {
    if (!normalizedPhone) return '';
    return 'https://wa.me/' + encodeURIComponent(normalizedPhone) + '?text=' + encodeURIComponent(message || '');
  }

  function buildWhatsAppUrl(normalizedPhone, message, mode) {
    if (!normalizedPhone) return '';
    var phone = encodeURIComponent(normalizedPhone);
    var text = encodeURIComponent(message || '');
    if (mode === 'desktop') {
      return 'whatsapp://send?phone=' + phone + '&text=' + text;
    }
    if (mode === 'web') {
      return 'https://web.whatsapp.com/send?phone=' + phone + '&text=' + text;
    }
    return 'https://wa.me/' + phone + '?text=' + text;
  }

  global.AsistodoTemplates = {
    DEFAULT_VARIANTS: DEFAULT_VARIANTS,
    parseVariants: parseVariants,
    serializeVariants: serializeVariants,
    stripDocumentoPlaceholder: stripDocumentoPlaceholder,
    renderMessage: renderMessage,
    pickRandomIndex: pickRandomIndex,
    buildWaMeUrl: buildWaMeUrl,
    buildWhatsAppUrl: buildWhatsAppUrl
  };
})(typeof window !== 'undefined' ? window : globalThis);
