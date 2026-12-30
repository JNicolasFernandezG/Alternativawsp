(function (global) {
  'use strict';

  var DEFAULT_VARIANTS = [
    // --- Aviso de deuda / saldo pendiente (1 a 30 - originales) ---
    'Hola {{nombre}} {{apellido}}, nos comunicamos de Asistodo para informarte que registrás un saldo pendiente. Podés regularizar tu situación escribiéndonos por WhatsApp al 1176560109. Si no querés recibir más mensajes, respondé NO.',
    'Buen día {{nombre}} {{apellido}}, te contactamos desde Asistodo porque figura una deuda pendiente en tu cuenta. Para regularizarla, envianos un mensaje de WhatsApp al 1176560109. En caso de no querer recibir más mensajes, respondé NO.',
    'Estimado/a {{nombre}} {{apellido}}, desde Asistodo te recordamos que contás con un saldo pendiente de pago. Comunicate por WhatsApp al 1176560109 para coordinar la regularización. Si preferís no recibir más avisos, respondé con la palabra NO.',
    'Hola {{nombre}} {{apellido}}, te escribimos del área de cobranzas de Asistodo. En nuestros registros figura una deuda pendiente; para regularizarla podés contactarte al WhatsApp 1176560109. Si no deseás recibir más mensajes nuestros, respondé NO.',
    '{{nombre}} {{apellido}}, te informamos desde Asistodo que actualmente registrás un pago pendiente. Para resolverlo, por favor escribinos por WhatsApp al 1176560109. Para dejar de recibir estos mensajes, simplemente respondé NO.',
    'Hola {{nombre}} {{apellido}}, somos de Asistodo. Queremos avisarte que tenés un saldo pendiente en tu cuenta y que podés regularizarlo enviando un WhatsApp al 1176560109. Si no querés recibir más mensajes, respondé NO.',
    'Estimado/a {{nombre}} {{apellido}}, registramos una deuda pendiente con Asistodo. Para ver opciones de regularización, te pedimos que nos escribas por WhatsApp al 1176560109. En caso de no querer recibir más mensajes, respondé NO.',
    'Hola {{nombre}} {{apellido}}, te recordamos desde Asistodo que figura un importe pendiente en tu cuenta. Podés regularizar tu situación comunicándote al 1176560109 por WhatsApp. Si preferís no recibir más avisos, respondé con la palabra NO.',
    'Buen día {{nombre}} {{apellido}}, nos ponemos en contacto desde Asistodo por un saldo pendiente registrado a tu nombre. Escribinos por WhatsApp al 1176560109 para regularizarlo. Si no deseás recibir más mensajes nuestros, respondé NO.',
    'Hola {{nombre}} {{apellido}}, desde Asistodo te avisamos que tu cuenta presenta deuda pendiente. Para regularizarla, enviá un mensaje de WhatsApp al 1176560109. Para dejar de recibir estos mensajes, simplemente respondé NO.',
    'Hola {{nombre}} {{apellido}}, te saludamos desde Asistodo. Detectamos un saldo impago en tu cuenta; podés consultar alternativas de regularización por WhatsApp al 1176560109. Si no querés recibir más mensajes, respondé NO.',
    'Estimado/a {{nombre}} {{apellido}}, nos comunicamos del sector administrativo de Asistodo debido a un pago pendiente. Para regularizarlo, escribinos al WhatsApp 1176560109. En caso de no querer recibir más mensajes, respondé NO.',
    'Buen día {{nombre}} {{apellido}}, en Asistodo figura un saldo pendiente asociado a tu cuenta. Por favor comunicate por WhatsApp al 1176560109 para regularizar tu situación. Si preferís no recibir más avisos, respondé con la palabra NO.',
    'Hola {{nombre}} {{apellido}}, te enviamos este recordatorio desde Asistodo por una deuda pendiente. Podés resolverla escribiendo un WhatsApp al 1176560109. Si no deseás recibir más mensajes nuestros, respondé NO.',
    '{{nombre}} {{apellido}}, desde Asistodo queremos informarte que tenés cuotas o saldos pendientes. Comunicate por WhatsApp al 1176560109 para recibir asesoramiento y regularizar. Para dejar de recibir estos mensajes, simplemente respondé NO.',
    'Hola {{nombre}} {{apellido}}, te contactamos de Asistodo para notificarte sobre un importe vencido en tu cuenta. Escribinos al WhatsApp 1176560109 para ponerte al día. Si no querés recibir más mensajes, respondé NO.',
    'Estimado/a {{nombre}} {{apellido}}, te escribimos de Asistodo ya que figura un saldo pendiente en nuestros registros. Podés regularizarlo enviando un mensaje de WhatsApp al 1176560109. En caso de no querer recibir más mensajes, respondé NO.',
    'Buen día {{nombre}} {{apellido}}, somos del equipo de gestión de cuentas de Asistodo. Registrás una deuda pendiente y podés coordinar su regularización por WhatsApp al 1176560109. Si preferís no recibir más avisos, respondé con la palabra NO.',
    'Hola {{nombre}} {{apellido}}, te avisamos desde Asistodo que observamos un saldo pendiente a tu nombre. Para regularizar tu cuenta, envianos un WhatsApp al 1176560109. Si no deseás recibir más mensajes nuestros, respondé NO.',
    '{{nombre}} {{apellido}}, te contactamos por parte de Asistodo porque tu cuenta presenta un importe impago. Te pedimos comunicarte al WhatsApp 1176560109 para regularizarlo. Para dejar de recibir estos mensajes, simplemente respondé NO.',
    'Hola {{nombre}} {{apellido}}, desde el área de administración de Asistodo te recordamos que hay una deuda pendiente en tu cuenta. Escribinos por WhatsApp al 1176560109 para ver cómo regularizar. Si no querés recibir más mensajes, respondé NO.',
    'Estimado/a {{nombre}} {{apellido}}, te informamos que en Asistodo figura un saldo pendiente de regularización. Podés contactarte vía WhatsApp al 1176560109 para resolverlo. En caso de no querer recibir más mensajes, respondé NO.',
    'Buen día {{nombre}} {{apellido}}, nos comunicamos de Asistodo para recordarte que contás con un importe pendiente. Regularizá tu situación enviando un WhatsApp al 1176560109. Si preferís no recibir más avisos, respondé con la palabra NO.',
    'Hola {{nombre}} {{apellido}}, te escribimos desde Asistodo para ponerte al tanto de un saldo pendiente en tu cuenta. Podés escribirnos al WhatsApp 1176560109 para coordinar el pago. Si no deseás recibir más mensajes nuestros, respondé NO.',
    '{{nombre}} {{apellido}}, en nuestros registros de Asistodo figura una deuda pendiente. Para recibir los datos de pago y regularizar, envianos un WhatsApp al 1176560109. Para dejar de recibir estos mensajes, simplemente respondé NO.',
    'Hola {{nombre}} {{apellido}}, te saludamos de Asistodo. Tu cuenta registra un pago pendiente; te invitamos a regularizarlo comunicándote por WhatsApp al 1176560109. Si no querés recibir más mensajes, respondé NO.',
    'Estimado/a {{nombre}} {{apellido}}, le informamos desde Asistodo que registra un saldo pendiente. Para regularizar su situación, por favor envíe un mensaje de WhatsApp al 1176560109. Si no desea recibir más mensajes, responda NO.',
    'Buen día {{nombre}} {{apellido}}, te escribimos de Asistodo por un saldo pendiente en tu estado de cuenta. Comunicate al WhatsApp 1176560109 y te ayudamos a regularizarlo. En caso de no querer recibir más mensajes, respondé NO.',
    'Hola {{nombre}} {{apellido}}, desde Asistodo te notificamos que tenés un pago pendiente registrado. Podés regularizar tu deuda escribiéndonos por WhatsApp al 1176560109. Si preferís no recibir más avisos, respondé con la palabra NO.',
    '{{nombre}} {{apellido}}, nos comunicamos desde Asistodo para recordarte un saldo impago en tu cuenta. Por favor enviá un WhatsApp al 1176560109 para regularizarlo. Para dejar de recibir estos mensajes, simplemente respondé NO.',

    // --- Solicitud de contacto (31 a 40 - originales) ---
    'Le solicitamos {{nombre}} {{apellido}} se contacte con Asistodo al 1176560109. Si no desea recibir más mensajes, responda NO.',
    'Hola {{nombre}} {{apellido}}, le solicitamos por favor comunicarse con Asistodo por teléfono o WhatsApp al 1176560109. En caso de no querer recibir más mensajes, responda NO.',
    'Estimado/a {{nombre}} {{apellido}}, desde Asistodo le pedimos que se ponga en contacto al 1176560109. Si prefiere no recibir más avisos, responda con la palabra NO.',
    'Buen día {{nombre}} {{apellido}}, necesitamos que se comunique con el equipo de Asistodo al 1176560109. Si no desea recibir más mensajes nuestros, responda NO.',
    '{{nombre}} {{apellido}}, le solicitamos a la brevedad contactarse con Asistodo vía WhatsApp o teléfono al 1176560109. Para dejar de recibir estos mensajes, simplemente responda NO.',
    'Hola {{nombre}} {{apellido}}, desde Asistodo requerimos que se comunique con nosotros al 1176560109. Si no desea recibir más mensajes, responda NO.',
    'Sr./Sra. {{nombre}} {{apellido}}, le solicitamos comunicarse con Asistodo enviando un WhatsApp o llamando al 1176560109. En caso de no querer recibir más mensajes, responda NO.',
    'Estimado/a {{nombre}} {{apellido}}, por favor contáctese con Asistodo al 1176560109 para revisar su cuenta. Si prefiere no recibir más avisos, responda con la palabra NO.',
    'Hola {{nombre}} {{apellido}}, le pedimos que se comunique con Asistodo al 1176560109 por una gestión pendiente en su cuenta. Si no desea recibir más mensajes nuestros, responda NO.',
    'Buen día {{nombre}} {{apellido}}, le solicitamos ponerse en contacto con Asistodo por WhatsApp o teléfono al 1176560109. Para dejar de recibir estos mensajes, simplemente responda NO.',

    // --- Continuidad de servicios contratados (41 a 50 - originales) ---
    'Sr./Sra. {{nombre}} {{apellido}}, no se quede sin acceder a sus servicios contratados en Asistodo. Comuníquese por tel. o WhatsApp al 1176560109. Si no desea recibir más mensajes, responda NO.',
    'Hola {{nombre}} {{apellido}}, para no perder el acceso a sus servicios contratados con Asistodo, comuníquese por teléfono o WhatsApp al 1176560109. En caso de no querer recibir más mensajes, responda NO.',
    'Estimado/a {{nombre}} {{apellido}}, evite inconvenientes con sus servicios contratados de Asistodo comunicándose por tel. o WhatsApp al 1176560109. Si prefiere no recibir más avisos, responda con la palabra NO.',
    'Buen día {{nombre}} {{apellido}}, mantenga activos sus servicios contratados con Asistodo. Escríbanos por WhatsApp o llame al 1176560109. Si no desea recibir más mensajes nuestros, responda NO.',
    '{{nombre}} {{apellido}}, no se quede sin sus servicios contratados de Asistodo. Por favor comuníquese por teléfono o WhatsApp al 1176560109. Para dejar de recibir estos mensajes, simplemente responda NO.',
    'Hola {{nombre}} {{apellido}}, le recordamos desde Asistodo que para continuar accediendo a sus servicios contratados debe comunicarse al 1176560109 (tel. o WhatsApp). Si no desea recibir más mensajes, responda NO.',
    'Sr./Sra. {{nombre}} {{apellido}}, asegure la continuidad de sus servicios contratados con Asistodo comunicándose por WhatsApp o teléfono al 1176560109. En caso de no querer recibir más mensajes, responda NO.',
    'Estimado/a {{nombre}} {{apellido}}, desde Asistodo le avisamos para que no se quede sin sus servicios contratados. Comuníquese por tel. o WhatsApp al 1176560109. Si prefiere no recibir más avisos, responda con la palabra NO.',
    'Buen día {{nombre}} {{apellido}}, para seguir disfrutando de sus servicios contratados en Asistodo sin interrupciones, contáctese por teléfono o WhatsApp al 1176560109. Si no desea recibir más mensajes nuestros, responda NO.',
    'Hola {{nombre}} {{apellido}}, no pierda acceso a sus servicios contratados de Asistodo; comuníquese con nosotros por tel. o WhatsApp al 1176560109. Para dejar de recibir estos mensajes, simplemente responda NO.',

    // --- Aviso de deuda / saldo pendiente (51 a 80 - nuevas) ---
    'Hola {{nombre}} {{apellido}}, nos comunicamos desde el equipo de atención de Asistodo porque vemos un saldo pendiente en tu cuenta. Escribinos por WhatsApp al 1176560109 para ponerte al día. Si no querés recibir más mensajes, respondé NO.',
    'Buen día {{nombre}} {{apellido}}, queríamos avisarte desde Asistodo que tenés un pago pendiente por regularizar. Podés enviarnos un WhatsApp al 1176560109 cuando te quede cómodo. En caso de no querer recibir más mensajes, respondé NO.',
    'Estimado/a {{nombre}} {{apellido}}, verificamos que su cuenta en Asistodo mantiene un saldo pendiente. Para coordinar el pago, comuníquese por WhatsApp al 1176560109. Si no desea recibir más mensajes, responda NO.',
    'Hola {{nombre}} {{apellido}}, te recordamos desde Asistodo que registrás un importe pendiente de cancelación. Escribinos al WhatsApp 1176560109 y te pasamos las opciones disponibles. Si preferís no recibir más avisos, respondé con la palabra NO.',
    '{{nombre}} {{apellido}}, desde el departamento de cuentas de Asistodo te informamos sobre un saldo pendiente a tu nombre. Podés regularizarlo enviando un WhatsApp al 1176560109. Si no deseás recibir más mensajes nuestros, respondé NO.',
    'Hola {{nombre}} {{apellido}}, te contactamos desde Asistodo para ayudarte a regularizar una deuda pendiente en tu cuenta. Mandanos un mensaje de WhatsApp al 1176560109. Para dejar de recibir estos mensajes, simplemente respondé NO.',
    'Buen día {{nombre}} {{apellido}}, en los registros de Asistodo todavía figura un saldo sin abonar. Para resolverlo fácilmente, escribinos por WhatsApp al 1176560109. Si no querés recibir más mensajes, respondé NO.',
    'Estimado/a {{nombre}} {{apellido}}, le recordamos desde Asistodo que existe un importe vencido en su cuenta. Por favor contáctese vía WhatsApp al 1176560109 para regularizarlo. En caso de no querer recibir más mensajes, responda NO.',
    'Hola {{nombre}} {{apellido}}, somos del sector de cobranzas de Asistodo. Te avisamos que tenés un saldo pendiente y podés acordar su pago escribiendo al WhatsApp 1176560109. En caso de no querer recibir más mensajes, respondé NO.',
    '{{nombre}} {{apellido}}, te enviamos este aviso de Asistodo porque tu cuenta presenta un saldo pendiente de pago. Comunicate por WhatsApp al 1176560109 para más información. Si preferís no recibir más avisos, respondé con la palabra NO.',
    'Hola {{nombre}} {{apellido}}, notamos que tenés una cuota o importe pendiente con Asistodo. Escribinos al WhatsApp 1176560109 para conocer los medios de pago habilitados. Si no deseás recibir más mensajes nuestros, respondé NO.',
    'Buen día {{nombre}} {{apellido}}, desde Asistodo te invitamos a regularizar el saldo pendiente que figura en tu cuenta. Podés escribirnos directo por WhatsApp al 1176560109. Para dejar de recibir estos mensajes, simplemente respondé NO.',
    'Estimado/a {{nombre}} {{apellido}}, nos comunicamos de Asistodo por un pago pendiente registrado en su perfil. Para regularizar su estado, envíe un WhatsApp al 1176560109. Si prefiere no recibir más avisos, responda con la palabra NO.',
    'Hola {{nombre}} {{apellido}}, te escribimos de Asistodo para informarte que aún se encuentra pendiente un saldo en tu cuenta. Consultanos por WhatsApp al 1176560109 para resolverlo. Si no querés recibir más mensajes, respondé NO.',
    '{{nombre}} {{apellido}}, le avisamos desde Asistodo que figura un saldo impago en su cuenta. Puede ponerse al día comunicándose por WhatsApp al 1176560109. Si no desea recibir más mensajes nuestros, responda NO.',
    'Hola {{nombre}} {{apellido}}, te saludamos del área administrativa de Asistodo. Vemos un pago pendiente en tu cuenta; escribinos por WhatsApp al 1176560109 para coordinar. En caso de no querer recibir más mensajes, respondé NO.',
    'Buen día {{nombre}} {{apellido}}, te recordamos que en Asistodo contás con un saldo pendiente de regularización. Escribinos al WhatsApp 1176560109 y lo resolvemos juntos. Si preferís no recibir más avisos, respondé con la palabra NO.',
    'Estimado/a {{nombre}} {{apellido}}, desde Asistodo le informamos que su cuenta presenta un saldo por regularizar. Para recibir los datos de pago, escriba por WhatsApp al 1176560109. Para dejar de recibir estos mensajes, simplemente responda NO.',
    'Hola {{nombre}} {{apellido}}, queríamos ponerte al tanto desde Asistodo de un importe pendiente en tu cuenta. Podés regularizar tu situación mandando un WhatsApp al 1176560109. Si no deseás recibir más mensajes nuestros, respondé NO.',
    '{{nombre}} {{apellido}}, te contactamos de Asistodo por un saldo pendiente asociado a tu titularidad. Escribinos por WhatsApp al 1176560109 para revisar las alternativas de pago. Para dejar de recibir estos mensajes, simplemente respondé NO.',
    'Hola {{nombre}} {{apellido}}, desde Asistodo te acercamos este recordatorio por un pago pendiente en tu cuenta. Para ponerte al día, enviá un WhatsApp al 1176560109. Si no querés recibir más mensajes, respondé NO.',
    'Buen día {{nombre}} {{apellido}}, somos del equipo administrativo de Asistodo. Figura una deuda pendiente en tu cuenta; comunicate por WhatsApp al 1176560109 para regularizarla. En caso de no querer recibir más mensajes, respondé NO.',
    'Estimado/a {{nombre}} {{apellido}}, le comunicamos desde Asistodo que registra un importe pendiente de pago. Por favor escriba al WhatsApp 1176560109 para coordinar la cancelación. Si no desea recibir más mensajes, responda NO.',
    'Hola {{nombre}} {{apellido}}, en Asistodo observamos que tenés un saldo pendiente por abonar. Si necesitás los datos de pago, escribinos por WhatsApp al 1176560109. Si preferís no recibir más avisos, respondé con la palabra NO.',
    '{{nombre}} {{apellido}}, desde Asistodo te recordamos que hay un importe impago en tu cuenta. Podés escribirnos por WhatsApp al 1176560109 para regularizarlo hoy mismo. Si no deseás recibir más mensajes nuestros, respondé NO.',
    'Hola {{nombre}} {{apellido}}, te contactamos del equipo de gestión de Asistodo debido a un saldo pendiente. Envianos un mensaje al WhatsApp 1176560109 para asesorarte. Para dejar de recibir estos mensajes, simplemente respondé NO.',
    'Buen día {{nombre}} {{apellido}}, en nuestra base de Asistodo figura un pago pendiente en tu cuenta. Para regularizarlo sin demoras, escribinos por WhatsApp al 1176560109. Si no querés recibir más mensajes, respondé NO.',
    'Estimado/a {{nombre}} {{apellido}}, te escribimos desde Asistodo para recordarte un saldo vencido a tu nombre. Podés regularizar tu cuenta escribiendo por WhatsApp al 1176560109. En caso de no querer recibir más mensajes, respondé NO.',
    'Hola {{nombre}} {{apellido}}, te avisamos desde Asistodo que tu cuenta registra un importe pendiente. Comunicate con nosotros por WhatsApp al 1176560109 para ver cómo ponerte al día. Si preferís no recibir más avisos, respondé con la palabra NO.',
    '{{nombre}} {{apellido}}, somos de Asistodo y nos comunicamos por una deuda pendiente en tu estado de cuenta. Escribinos al WhatsApp 1176560109 para recibir asistencia y regularizar. Si no deseás recibir más mensajes nuestros, respondé NO.',

    // --- Solicitud de contacto (81 a 90 - nuevas) ---
    'Hola {{nombre}} {{apellido}}, desde Asistodo necesitamos conversar con usted por una gestión de su cuenta. Comuníquese por WhatsApp o teléfono al 1176560109. Si no desea recibir más mensajes, responda NO.',
    'Buen día {{nombre}} {{apellido}}, le pedimos desde Asistodo que nos envíe un WhatsApp o nos llame al 1176560109 cuando disponga de un momento. En caso de no querer recibir más mensajes, responda NO.',
    'Estimado/a {{nombre}} {{apellido}}, el equipo de atención de Asistodo solicita que se comunique al 1176560109 por teléfono o WhatsApp. Si prefiere no recibir más avisos, responda con la palabra NO.',
    'Sr./Sra. {{nombre}} {{apellido}}, por favor comuníquese a la brevedad con Asistodo al 1176560109 (WhatsApp o llamada). Si no desea recibir más mensajes nuestros, responda NO.',
    '{{nombre}} {{apellido}}, desde Asistodo le solicitamos ponerse en contacto al 1176560109 para brindarle información importante sobre su cuenta. Para dejar de recibir estos mensajes, simplemente responda NO.',
    'Hola {{nombre}} {{apellido}}, necesitamos confirmar unos datos de su cuenta en Asistodo. Por favor escríbanos por WhatsApp o llame al 1176560109. Si no desea recibir más mensajes, responda NO.',
    'Buen día {{nombre}} {{apellido}}, le dejamos este mensaje desde Asistodo para que se contacte con nosotros al 1176560109 por WhatsApp o teléfono. En caso de no querer recibir más mensajes, responda NO.',
    'Estimado/a {{nombre}} {{apellido}}, tenemos un aviso pendiente en Asistodo para usted. Le pedimos comunicarse al 1176560109. Si prefiere no recibir más avisos, responda con la palabra NO.',
    'Sr./Sra. {{nombre}} {{apellido}}, desde el área de gestión de Asistodo le pedimos comunicarse por teléfono o WhatsApp al 1176560109. Si no desea recibir más mensajes nuestros, responda NO.',
    'Hola {{nombre}} {{apellido}}, por favor contáctese con el equipo de Asistodo al 1176560109 vía WhatsApp o teléfono para regularizar una gestión. Para dejar de recibir estos mensajes, simplemente responda NO.',

    // --- Continuidad de servicios contratados (91 a 100 - nuevas) ---
    'Hola {{nombre}} {{apellido}}, queremos que siga contando con sus servicios contratados en Asistodo sin cortes. Comuníquese por tel. o WhatsApp al 1176560109. Si no desea recibir más mensajes, responda NO.',
    'Buen día {{nombre}} {{apellido}}, para evitar la suspensión de sus servicios contratados con Asistodo, por favor comuníquese al 1176560109 (tel. o WhatsApp). En caso de no querer recibir más mensajes, responda NO.',
    'Estimado/a {{nombre}} {{apellido}}, conserve activos sus servicios contratados de Asistodo escribiéndonos por WhatsApp o llamando al 1176560109. Si prefiere no recibir más avisos, responda con la palabra NO.',
    'Sr./Sra. {{nombre}} {{apellido}}, le recordamos desde Asistodo que puede mantener vigentes sus servicios contratados comunicándose al 1176560109 por tel. o WhatsApp. Si no desea recibir más mensajes nuestros, responda NO.',
    '{{nombre}} {{apellido}}, evite interrupciones en sus servicios contratados con Asistodo. Comuníquese por teléfono o WhatsApp al 1176560109. Para dejar de recibir estos mensajes, simplemente responda NO.',
    'Hola {{nombre}} {{apellido}}, desde Asistodo le sugerimos comunicarse al 1176560109 por WhatsApp o teléfono para garantizar la continuidad de sus servicios contratados. Si no desea recibir más mensajes, responda NO.',
    'Buen día {{nombre}} {{apellido}}, no pierda los beneficios de sus servicios contratados en Asistodo. Contáctese por tel. o WhatsApp al 1176560109. En caso de no querer recibir más mensajes, responda NO.',
    'Estimado/a {{nombre}} {{apellido}}, para continuar utilizando sus servicios contratados de Asistodo con normalidad, comuníquese por WhatsApp o teléfono al 1176560109. Si prefiere no recibir más avisos, responda con la palabra NO.',
    'Sr./Sra. {{nombre}} {{apellido}}, cuide la continuidad de sus servicios contratados en Asistodo; por favor comuníquese al 1176560109 por tel. o WhatsApp. Si no desea recibir más mensajes nuestros, responda NO.',
    'Hola {{nombre}} {{apellido}}, asegure el acceso permanente a sus servicios contratados con Asistodo comunicándose por teléfono o WhatsApp al 1176560109. Para dejar de recibir estos mensajes, simplemente responda NO.'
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

  function normalizeNameOrder(order) {
    return order === 'apellido_nombre' ? 'apellido_nombre' : 'nombre_apellido';
  }

  function renderMessage(template, contact, nameOrder) {
    var nombre = (contact && contact.nombre ? String(contact.nombre) : '').trim();
    var apellido = (contact && contact.apellido ? String(contact.apellido) : '').trim();
    var order = normalizeNameOrder(nameOrder);

    var text = stripDocumentoPlaceholder(template);
    if (order === 'apellido_nombre') {
      text = text.replace(/\{\{\s*nombre\s*\}\}([ \t]+)\{\{\s*apellido\s*\}\}/gi, '{{apellido}}$1{{nombre}}');
    } else {
      text = text.replace(/\{\{\s*apellido\s*\}\}([ \t]+)\{\{\s*nombre\s*\}\}/gi, '{{nombre}}$1{{apellido}}');
    }

    text = text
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
    normalizeNameOrder: normalizeNameOrder,
    renderMessage: renderMessage,
    pickRandomIndex: pickRandomIndex,
    buildWaMeUrl: buildWaMeUrl,
    buildWhatsAppUrl: buildWhatsAppUrl
  };
})(typeof window !== 'undefined' ? window : globalThis);
