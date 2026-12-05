const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const { poolPromise, sql } = require('../config/db');
const { registrarCambioDeEstado, ejecutarEnTransaccion } = require('../services/historialEstadosService');
const { CARPETA_ARCHIVOS } = require('../middlewares/uploadMiddleware');
const { APLICAR_DESCRIPCION } = require('../services/consultasDocumentosService');
const {
  formatearFecha,
  obtenerEtiquetaEstado,
  obtenerClaseEstado,
  obtenerNumeroVersionConPrefijo,
} = require('../utils/formatoDocumentos');

async function detectarEsquemaDocumentos(pool) {
  const tablaResult = await pool.request().query(`
    SELECT TOP 1 TABLE_NAME
    FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_TYPE = 'BASE TABLE'
      AND LOWER(TABLE_NAME) IN ('documentos', 'documento', 'catalogo_documentos')
  `);

  const nombreTabla = tablaResult.recordset[0]?.TABLE_NAME || 'Documentos';

  const colsResult = await pool.request()
    .input('Tabla', sql.NVarChar, nombreTabla)
    .query(`
      SELECT COLUMN_NAME
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_NAME = @Tabla
    `);

  const columnas = colsResult.recordset.map((c) => c.COLUMN_NAME);
  const buscar = (candidatos) =>
    candidatos.find((cand) =>
      columnas.some((col) => col.toLowerCase() === cand.toLowerCase())
    );

  return {
    tabla: nombreTabla,
    colId: buscar(['IdDocumento', 'id_documento', 'DocumentoId', 'Id']),
    colCodigo: buscar(['Codigo', 'codigo', 'CodDocumento', 'Clave']),
    colTitulo: buscar(['Titulo', 'titulo', 'Nombre', 'nombre', 'NombreDocumento']),
    colTipo: buscar(['Tipo', 'tipo', 'TipoDocumento', 'Categoria']),
    colProceso: buscar(['Proceso', 'proceso', 'Area', 'NombreProceso']),
    colVersion: buscar(['Version', 'version', 'NumVersion', 'VersionActual']),
    colEstado: buscar(['Estado', 'estado', 'EstadoDocumento']),
    colObservaciones: buscar(['Observaciones', 'observaciones', 'Descripcion', 'Contenido'])
  };
}

// [ACTUALIZADO - ADMIN] El catálogo ahora se lee con un JOIN real (Documentos + Procesos).
// Antes se hacía SELECT * y se "adivinaba" el nombre de las columnas: no encontraba CodigoDocumento
// (mostraba DOC-1, DOC-2...) ni el nombre del proceso (mostraba "General"). Ahora muestra lo que pide el mockup.
async function obtenerDocumentos(pool) {
  const result = await pool.request().query(`
    SELECT d.IdDocumento, d.CodigoDocumento, d.Titulo, d.TipoDocumento, d.VersionActual, d.Estado,
           p.NombreProceso
    FROM Documentos d
    INNER JOIN Procesos p ON p.IdProceso = d.IdProceso
    ORDER BY d.CodigoDocumento ASC
  `);

  return result.recordset.map((d) => ({
    id: d.IdDocumento,
    codigo: String(d.CodigoDocumento || '').trim(),
    titulo: String(d.Titulo || 'Sin título').trim(),
    tipo: String(d.TipoDocumento || 'General').trim(),
    proceso: String(d.NombreProceso || 'General').trim(),
    version: obtenerNumeroVersionConPrefijo(d.VersionActual),
    estado: obtenerEtiquetaEstado(d.Estado),
    observaciones: ''
  }));
}

async function renderCatalogoAdmin(req, res, errorMsg = null) {
  const usuarioSesion = req.session?.usuario || { nombre: 'Administrador', rol: 'Administrador' };
  let documentos = [];

  try {
    const pool = await poolPromise;
    documentos = await obtenerDocumentos(pool);
  } catch (error) {
    console.error('Error al cargar catálogo de documentos:', error);
    errorMsg = errorMsg || `No se pudieron cargar los documentos desde SQL Server: ${error.message}`;
  }

  const tiposUnicos = [...new Set(documentos.map((d) => d.tipo).filter(Boolean))].sort();
  const estadosUnicos = [...new Set(documentos.map((d) => d.estado).filter(Boolean))].sort();
  const procesosUnicos = [...new Set(documentos.map((d) => d.proceso).filter(Boolean))].sort();

  // Filtros del formulario (botón Filtrar): búsqueda por código, título o proceso, tipo, estado y proceso.
  const filtros = {
    buscar: String(req.query?.buscar || '').trim(),
    tipo: String(req.query?.tipo || '').trim(),
    estado: String(req.query?.estado || '').trim(),
    proceso: String(req.query?.proceso || '').trim()
  };
  const textoBuscado = filtros.buscar.toLowerCase();
  documentos = documentos.filter((d) =>
    (!textoBuscado || `${d.codigo} ${d.titulo} ${d.proceso}`.toLowerCase().includes(textoBuscado)) &&
    (!filtros.tipo || d.tipo === filtros.tipo) &&
    (!filtros.estado || d.estado === filtros.estado) &&
    (!filtros.proceso || d.proceso === filtros.proceso)
  );

  return res.render('admin/documentos', {
    tituloPagina: 'Catálogo de documento SGC',
    seccionActiva: 'documentos',
    usuario: usuarioSesion,
    usuarioActual: usuarioSesion,
    documentos,
    filtros,
    tiposFiltro: tiposUnicos,
    estadosFiltro: estadosUnicos,
    procesosFiltro: procesosUnicos,
    error: typeof errorMsg === 'string' ? errorMsg : null
  });
}

async function getCatalogoDocumentos(req, res) {
  return renderCatalogoAdmin(req, res, null);
}

// [ACTUALIZADO - ADMIN] Botón [Obsoletar] del catálogo: solo permite pasar un documento Aprobado a Obsoleto,
// usa la tabla real Documentos, y deja constancia en HistorialEstados (antes no quedaba registro).
async function postCambiarEstadoDocumento(req, res) {
  const idDoc = Number.parseInt(req.params.id, 10);
  const nuevoEstado = (req.body.estado || '').trim();
  const observaciones = (req.body.observaciones || '').trim();

  if (!idDoc || nuevoEstado !== 'Obsoleto') {
    return renderCatalogoAdmin(req, res, 'Datos incompletos para actualizar el documento.');
  }

  try {
    const pool = await poolPromise;
    const resultado = await ejecutarEnTransaccion(pool, async (transaccion) => {
      const actual = await new sql.Request(transaccion)
        .input('idDocumento', sql.Int, idDoc)
        .query('SELECT Estado FROM Documentos WITH (UPDLOCK, ROWLOCK) WHERE IdDocumento = @idDocumento');
      if (!actual.recordset[0]) return 'no-existe';
      if (actual.recordset[0].Estado !== 'Aprobado') return 'no-aprobado';

      await new sql.Request(transaccion)
        .input('idDocumento', sql.Int, idDoc)
        .query("UPDATE Documentos SET Estado = 'Obsoleto', FechaActualizacion = SYSDATETIME() WHERE IdDocumento = @idDocumento");
      await registrarCambioDeEstado(transaccion, {
        idDocumento: idDoc,
        estadoAnterior: 'Aprobado',
        estadoNuevo: 'Obsoleto',
        observacion: observaciones || null,
        idUsuario: req.session.usuario.id,
      });
      return 'ok';
    });

    if (resultado === 'no-existe') return renderCatalogoAdmin(req, res, 'El documento solicitado no existe.');
    if (resultado === 'no-aprobado') return renderCatalogoAdmin(req, res, 'Solo se pueden marcar como obsoletos los documentos aprobados.');
    return res.redirect('/admin/documentos');
  } catch (error) {
    console.error('Error al actualizar estado de documento:', error);
    return renderCatalogoAdmin(req, res, `No se pudo actualizar el documento: ${error.message}`);
  }
}

// ---- Detalle del documento (Ver / Revisar) del administrador ----

// ---- Vista previa de DOCX sin librerías externas (solo módulos nativos de Node) ----

// Un .docx es un ZIP: se leen las entradas con el directorio central y se descomprimen con zlib.
function leerEntradasZip(buffer) {
  let finDirectorio = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { finDirectorio = i; break; }
  }
  if (finDirectorio < 0) throw new Error('El archivo no es un DOCX válido.');
  const totalEntradas = buffer.readUInt16LE(finDirectorio + 10);
  let posicion = buffer.readUInt32LE(finDirectorio + 16);
  const entradas = {};
  for (let n = 0; n < totalEntradas; n++) {
    if (buffer.readUInt32LE(posicion) !== 0x02014b50) break;
    const largoNombre = buffer.readUInt16LE(posicion + 28);
    const largoExtra = buffer.readUInt16LE(posicion + 30);
    const largoComentario = buffer.readUInt16LE(posicion + 32);
    entradas[buffer.toString('utf8', posicion + 46, posicion + 46 + largoNombre)] = {
      metodo: buffer.readUInt16LE(posicion + 10),
      tamanoComprimido: buffer.readUInt32LE(posicion + 20),
      desplazamiento: buffer.readUInt32LE(posicion + 42),
    };
    posicion += 46 + largoNombre + largoExtra + largoComentario;
  }
  return entradas;
}

function extraerEntradaZip(buffer, entrada) {
  if (!entrada) return null;
  const inicio = entrada.desplazamiento + 30
    + buffer.readUInt16LE(entrada.desplazamiento + 26)
    + buffer.readUInt16LE(entrada.desplazamiento + 28);
  const datos = buffer.subarray(inicio, inicio + entrada.tamanoComprimido);
  return entrada.metodo === 0 ? datos : zlib.inflateRawSync(datos);
}

function decodificarEntidadesXml(texto) {
  return texto
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, '&');
}

function escaparHtml(texto) {
  return String(texto).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Parser XML mínimo: devuelve un árbol { nombre, attrs, hijos } (los textos son { texto }).
function parsearXml(xml) {
  const limpio = xml.replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  const raiz = { nombre: '#raiz', attrs: {}, hijos: [] };
  const pila = [raiz];
  const patron = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*"[^"]*")*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = patron.exec(limpio)) !== null) {
    const actual = pila[pila.length - 1];
    if (m[5] !== undefined) {
      actual.hijos.push({ texto: decodificarEntidadesXml(m[5]) });
    } else if (m[1]) {
      if (pila.length > 1) pila.pop();
    } else {
      const attrs = {};
      m[3].replace(/([\w:.-]+)\s*=\s*"([^"]*)"/g, (_, k, v) => { attrs[k] = decodificarEntidadesXml(v); return ''; });
      const nodo = { nombre: m[2], attrs, hijos: [] };
      actual.hijos.push(nodo);
      if (!m[4]) pila.push(nodo);
    }
  }
  return raiz;
}

const hijo = (nodo, nombre) => (nodo ? nodo.hijos.find((h) => h.nombre === nombre) : undefined);
const hijosDe = (nodo, nombre) => (nodo ? nodo.hijos.filter((h) => h.nombre === nombre) : []);
const valorDe = (nodo, nombre) => { const h = hijo(nodo, nombre); return h ? h.attrs['w:val'] : undefined; };
const activo = (nodo, nombre) => { const h = hijo(nodo, nombre); return Boolean(h) && !['0', 'false', 'off', 'none'].includes(h.attrs['w:val']); };
const buscarDescendiente = (nodo, nombre) => {
  for (const h of nodo.hijos || []) {
    if (h.nombre === nombre) return h;
    const dentro = h.nombre ? buscarDescendiente(h, nombre) : null;
    if (dentro) return dentro;
  }
  return null;
};
const textoPlano = (nodo) => (nodo.hijos || []).map((h) => (h.texto !== undefined ? h.texto : textoPlano(h))).join('');

function convertirDocxAHtmlSinLibrerias(buffer) {
  const entradas = leerEntradasZip(buffer);
  const leerXml = (ruta) => { const d = extraerEntradaZip(buffer, entradas[ruta]); return d ? parsearXml(d.toString('utf8')) : null; };

  const documento = leerXml('word/document.xml');
  const cuerpo = documento && buscarDescendiente(documento, 'w:body');
  if (!cuerpo) throw new Error('El DOCX no tiene contenido legible.');

  // Estilos: id -> nombre interno (heading 1, title...). Sirve aunque Word esté en español.
  const nombresDeEstilo = {};
  const listaDeEstilo = {};
  const estilos = leerXml('word/styles.xml');
  if (estilos) {
    for (const e of buscarDescendiente(estilos, 'w:styles').hijos.filter((h) => h.nombre === 'w:style')) {
      nombresDeEstilo[e.attrs['w:styleId']] = String(valorDe(e, 'w:name') || '').toLowerCase();
      const listaEnEstilo = hijo(hijo(e, 'w:pPr'), 'w:numPr');
      if (listaEnEstilo) listaDeEstilo[e.attrs['w:styleId']] = listaEnEstilo;
    }
  }

  // Listas: numId -> formato de cada nivel (bullet / decimal / ...).
  const formatosDeLista = {};
  const numeracion = leerXml('word/numbering.xml');
  if (numeracion) {
    const raizNum = buscarDescendiente(numeracion, 'w:numbering');
    const abstractos = {};
    for (const a of hijosDe(raizNum, 'w:abstractNum')) {
      abstractos[a.attrs['w:abstractNumId']] = {};
      for (const nivel of hijosDe(a, 'w:lvl')) abstractos[a.attrs['w:abstractNumId']][nivel.attrs['w:ilvl']] = valorDe(nivel, 'w:numFmt');
    }
    for (const n of hijosDe(raizNum, 'w:num')) formatosDeLista[n.attrs['w:numId']] = abstractos[valorDe(n, 'w:abstractNumId')] || {};
  }
  const contadores = {};

  // Imágenes incrustadas: id de relación -> data URI.
  const imagenes = {};
  const relaciones = leerXml('word/_rels/document.xml.rels');
  if (relaciones) {
    for (const r of buscarDescendiente(relaciones, 'Relationships').hijos.filter((h) => h.nombre === 'Relationship')) {
      if (!/\/image$/.test(r.attrs.Type || '')) continue;
      const ruta = `word/${String(r.attrs.Target).replace(/^\/?(word\/)?/, '')}`;
      const datos = extraerEntradaZip(buffer, entradas[ruta]);
      const extension = ruta.split('.').pop().toLowerCase();
      const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', bmp: 'image/bmp' }[extension];
      if (datos && mime) imagenes[r.attrs.Id] = `data:${mime};base64,${datos.toString('base64')}`;
    }
  }

  function convertirRun(run) {
    const formato = hijo(run, 'w:rPr');
    let html = '';
    for (const parte of run.hijos) {
      if (parte.nombre === 'w:t') html += escaparHtml(textoPlano(parte));
      else if (parte.nombre === 'w:tab') html += '&emsp;';
      else if (parte.nombre === 'w:br') html += parte.attrs['w:type'] === 'page' ? '<hr>' : '<br>';
      else if (parte.nombre === 'w:drawing' || parte.nombre === 'w:pict') {
        const imagen = buscarDescendiente(parte, 'a:blip');
        const origen = imagen && imagenes[imagen.attrs['r:embed']];
        if (origen) {
          const medida = buscarDescendiente(parte, 'wp:extent');
          const ancho = medida ? Math.round(Number(medida.attrs.cx) / 9525) : 0;
          html += `<img src="${origen}" alt=""${ancho ? ` style="width:${ancho}px"` : ''}>`;
        }
      }
    }
    if (!html) return '';
    if (formato) {
      if (activo(formato, 'w:b')) html = `<strong>${html}</strong>`;
      if (activo(formato, 'w:i')) html = `<em>${html}</em>`;
      if (valorDe(formato, 'w:u') && valorDe(formato, 'w:u') !== 'none') html = `<u>${html}</u>`;
      if (activo(formato, 'w:strike')) html = `<s>${html}</s>`;
      const alineacionVertical = valorDe(formato, 'w:vertAlign');
      if (alineacionVertical === 'superscript') html = `<sup>${html}</sup>`;
      if (alineacionVertical === 'subscript') html = `<sub>${html}</sub>`;
      const color = valorDe(formato, 'w:color');
      if (color && /^[0-9a-f]{6}$/i.test(color) && color.toLowerCase() !== '000000') html = `<span style="color:#${color}">${html}</span>`;
    }
    return html;
  }

  function convertirContenidoInline(nodo) {
    return nodo.hijos.map((h) => {
      if (h.nombre === 'w:r') return convertirRun(h);
      if (h.nombre === 'w:hyperlink' || h.nombre === 'w:smartTag' || h.nombre === 'w:sdt' || h.nombre === 'w:sdtContent') return convertirContenidoInline(h);
      return '';
    }).join('');
  }

  function convertirParrafo(parrafo) {
    const propiedades = hijo(parrafo, 'w:pPr');
    const contenido = convertirContenidoInline(parrafo);
    const nombreEstilo = nombresDeEstilo[valorDe(propiedades, 'w:pStyle')] || '';
    const alineacion = { center: 'center', right: 'right', both: 'justify' }[valorDe(propiedades, 'w:jc')];
    const estiloAlineacion = alineacion ? ` style="text-align:${alineacion}"` : '';

    const numeracionDelParrafo = hijo(propiedades, 'w:numPr') || listaDeEstilo[valorDe(propiedades, 'w:pStyle')];
    if (numeracionDelParrafo && valorDe(numeracionDelParrafo, 'w:numId') !== '0') {
      const idLista = valorDe(numeracionDelParrafo, 'w:numId');
      const nivel = valorDe(numeracionDelParrafo, 'w:ilvl') || '0';
      const formato = (formatosDeLista[idLista] || {})[nivel];
      const claveContador = `${idLista}:${nivel}`;
      contadores[claveContador] = (contadores[claveContador] || 0) + 1;
      for (const clave of Object.keys(contadores)) {
        if (clave.startsWith(`${idLista}:`) && Number(clave.split(':')[1]) > Number(nivel)) contadores[clave] = 0;
      }
      const marca = !formato || formato === 'bullet' ? '•' : `${contadores[claveContador]}.`;
      return `<p class="lista" style="margin-left:${24 + Number(nivel) * 24}px;text-indent:-18px"><span class="marca">${marca}</span> ${contenido}</p>`;
    }

    const encabezado = nombreEstilo.match(/^heading (\d)/);
    if (encabezado) return `<h${Math.min(6, Number(encabezado[1]))}${estiloAlineacion}>${contenido}</h${Math.min(6, Number(encabezado[1]))}>`;
    if (nombreEstilo === 'title') return `<h1${estiloAlineacion}>${contenido}</h1>`;
    if (!contenido.replace(/<br>/g, '').trim()) return '<p>&nbsp;</p>';
    return `<p${estiloAlineacion}>${contenido}</p>`;
  }

  function convertirTabla(tabla) {
    const filas = hijosDe(tabla, 'w:tr').map((fila) => {
      const celdas = hijosDe(fila, 'w:tc').map((celda) => {
        const propiedades = hijo(celda, 'w:tcPr');
        const union = propiedades && hijo(propiedades, 'w:gridSpan');
        const colspan = union ? ` colspan="${union.attrs['w:val']}"` : '';
        return `<td${colspan}>${convertirBloques(celda)}</td>`;
      });
      return `<tr>${celdas.join('')}</tr>`;
    });
    return `<table>${filas.join('')}</table>`;
  }

  function convertirBloques(contenedor) {
    return contenedor.hijos.map((bloque) => {
      if (bloque.nombre === 'w:p') return convertirParrafo(bloque);
      if (bloque.nombre === 'w:tbl') return convertirTabla(bloque);
      if (bloque.nombre === 'w:sdt') return convertirBloques(hijo(bloque, 'w:sdtContent') || { hijos: [] });
      return '';
    }).join('\n');
  }

  return convertirBloques(cuerpo);
}

// Convierte un DOCX a HTML para mostrarlo como vista previa (dentro de un iframe aislado).
async function convertirDocxAHtml(rutaDelArchivo) {
  try {
    if (!fs.existsSync(rutaDelArchivo)) return null;
    const cuerpo = convertirDocxAHtmlSinLibrerias(fs.readFileSync(rutaDelArchivo));
    return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><style>
      body { font-family: Calibri, Arial, sans-serif; color: #111; line-height: 1.55; padding: 28px 40px; margin: 0; }
      p { margin: 0 0 10px; } table { border-collapse: collapse; margin: 8px 0; } td, th { border: 1px solid #999; padding: 4px 8px; vertical-align: top; }
      td p { margin: 0 0 4px; } img { max-width: 100%; height: auto; } h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin: 14px 0 8px; }
      .marca { display: inline-block; min-width: 18px; }
    </style></head><body>${cuerpo || '<p>(El documento está vacío)</p>'}</body></html>`;
  } catch (error) {
    console.error('No se pudo convertir el DOCX para la vista previa:', error.message);
    return null;
  }
}

// Busca un documento. Si se indica "version" y no es la actual, devuelve esa versión guardada en VersionesDocumento.
async function buscarDocumentoParaAdmin(pool, idDocumento, version = null) {
  const resultado = await pool.request()
    .input('idDocumento', sql.Int, idDocumento)
    .query(`
      SELECT
        d.IdDocumento, d.CodigoDocumento AS Codigo, d.Titulo, d.TipoDocumento AS Tipo,
        d.VersionActual AS Version, d.Estado, d.RutaArchivo, d.FechaAprobacion,
        p.NombreProceso AS Proceso,
        u.NombreCompleto AS Autor,
        descripcion.Observacion AS Descripcion,
        envio.FechaEvento AS FechaEnvio
      FROM Documentos d
      INNER JOIN Procesos p ON p.IdProceso = d.IdProceso
      INNER JOIN Usuarios u ON u.IdUsuario = d.IdCreador
      ${APLICAR_DESCRIPCION}
      OUTER APPLY (
        SELECT TOP 1 h.FechaEvento
        FROM HistorialEstados h
        WHERE h.IdDocumento = d.IdDocumento AND h.EstadoNuevo = 'En Revision'
        ORDER BY h.FechaEvento DESC, h.IdHistorial DESC
      ) AS envio
      WHERE d.IdDocumento = @idDocumento
    `);
  let fila = resultado.recordset[0];
  if (!fila) return null;

  let esVersionAnterior = false;
  const versionPedida = String(version || '').trim();
  if (versionPedida && versionPedida !== String(fila.Version).trim()) {
    const guardada = await pool.request()
      .input('idDocumento', sql.Int, idDocumento)
      .input('numeroVersion', sql.NVarChar(20), versionPedida)
      .query(`
        SELECT v.NumeroVersion, v.EstadoVersion, v.DescripcionCambio, v.RutaArchivo, v.FechaCambio, u.NombreCompleto AS Autor
        FROM VersionesDocumento v
        INNER JOIN Usuarios u ON u.IdUsuario = v.IdAutor
        WHERE v.IdDocumento = @idDocumento AND v.NumeroVersion = @numeroVersion
      `);
    const v = guardada.recordset[0];
    if (v) {
      esVersionAnterior = true;
      fila = {
        ...fila,
        Version: v.NumeroVersion,
        Estado: v.EstadoVersion,
        RutaArchivo: v.RutaArchivo,
        Descripcion: v.DescripcionCambio,
        Autor: v.Autor,
        FechaAprobacion: v.FechaCambio,
        FechaEnvio: null,
      };
    }
  }

  const estadoTexto = obtenerEtiquetaEstado(fila.Estado);
  const extension = fila.RutaArchivo ? path.extname(fila.RutaArchivo).toLowerCase() : '';
  const versionTexto = obtenerNumeroVersionConPrefijo(fila.Version);
  return {
    ...fila,
    estadoTexto,
    claseEstado: obtenerClaseEstado(estadoTexto),
    versionTexto,
    versionConsulta: esVersionAnterior ? String(fila.Version).trim() : '',
    fechaEnvioTexto: formatearFecha(fila.FechaEnvio),
    fechaAprobacionTexto: formatearFecha(fila.FechaAprobacion),
    enRevision: !esVersionAnterior && fila.Estado === 'En Revision',
    tieneArchivo: Boolean(fila.RutaArchivo),
    tieneVistaPrevia: extension === '.pdf',
    esDocx: extension === '.docx',
    docxHtml: null,
    nombreArchivo: fila.RutaArchivo ? `${fila.Codigo}_${versionTexto.toUpperCase()}${extension}` : '',
  };
}

function resolverRetornoDetalle(req) {
  const desdeHistorial = String(req.query.desde || req.body?.desde || '') === 'historial';
  return desdeHistorial
    ? { volverA: '/admin/historial', seccionActiva: 'historial', desde: 'historial' }
    : { volverA: '/admin/documentos', seccionActiva: 'documentos', desde: '' };
}

async function renderDetalleDocumentoAdmin(req, res, idDocumento, mensajeError = null) {
  const usuarioSesion = req.session?.usuario || { nombre: 'Administrador', rol: 'Administrador' };
  try {
    const pool = await poolPromise;
    const documento = await buscarDocumentoParaAdmin(pool, idDocumento, req.query.version);
    if (!documento) return renderCatalogoAdmin(req, res, 'El documento solicitado no existe.');
    if (documento.esDocx) {
      documento.docxHtml = await convertirDocxAHtml(path.join(CARPETA_ARCHIVOS, path.basename(documento.RutaArchivo)));
    }
    return res.render('admin/detalle-documento', {
      tituloPagina: `Detalle del documento ${documento.Codigo}`,
      usuarioActual: usuarioSesion,
      documento,
      error: mensajeError,
      ...resolverRetornoDetalle(req),
    });
  } catch (error) {
    console.error('Error al cargar el detalle del documento:', error);
    return renderCatalogoAdmin(req, res, `No se pudo cargar el documento: ${error.message}`);
  }
}

async function getDetalleDocumentoAdmin(req, res) {
  return renderDetalleDocumentoAdmin(req, res, Number.parseInt(req.params.id, 10), null);
}

// Vista previa (PDF) o descarga del archivo del documento.
async function getArchivoDocumentoAdmin(req, res) {
  const idDocumento = Number.parseInt(req.params.id, 10);
  try {
    const pool = await poolPromise;
    const documento = await buscarDocumentoParaAdmin(pool, idDocumento, req.query.version);
    if (!documento || !documento.tieneArchivo) return res.status(404).send('El archivo no está disponible.');

    const rutaDelArchivo = path.join(CARPETA_ARCHIVOS, path.basename(documento.RutaArchivo));
    const manejarError = (error) => {
      if (error && !res.headersSent) res.status(404).send('El archivo no se encuentra en el servidor.');
    };
    if (req.query.descargar === '1') return res.download(rutaDelArchivo, documento.nombreArchivo, manejarError);
    return res.sendFile(rutaDelArchivo, manejarError);
  } catch (error) {
    console.error('Error al servir el archivo del documento:', error);
    return res.status(500).send('No se pudo abrir el archivo.');
  }
}

// Aprobar o No aprobar un documento que está en revisión.
// Aprobado -> queda vigente (las versiones aprobadas anteriores pasan a Obsoleto).
// No aprobado -> vuelve a Borrador con las observaciones; el responsable lo ve como "Rechazado".
async function postResolverRevisionDocumento(req, res) {
  const idDocumento = Number.parseInt(req.params.id, 10);
  const accion = String(req.body.accion || '');
  const observaciones = String(req.body.observaciones || '').trim().slice(0, 400);
  const idAdministrador = req.session.usuario.id;

  if (!['aprobar', 'no-aprobar'].includes(accion)) {
    return renderDetalleDocumentoAdmin(req, res, idDocumento, 'Acción no válida.');
  }
  if (accion === 'no-aprobar' && !observaciones) {
    return renderDetalleDocumentoAdmin(req, res, idDocumento, 'Escribe las observaciones para explicar por qué no se aprueba el documento.');
  }

  try {
    const pool = await poolPromise;
    const resultado = await ejecutarEnTransaccion(pool, async (transaccion) => {
      const actual = await new sql.Request(transaccion)
        .input('idDocumento', sql.Int, idDocumento)
        .query('SELECT Estado FROM Documentos WITH (UPDLOCK, ROWLOCK) WHERE IdDocumento = @idDocumento');
      if (!actual.recordset[0]) return 'no-existe';
      if (actual.recordset[0].Estado !== 'En Revision') return 'no-esta-en-revision';

      const estadoNuevo = accion === 'aprobar' ? 'Aprobado' : 'Borrador';
      const peticion = new sql.Request(transaccion)
        .input('idDocumento', sql.Int, idDocumento)
        .input('estadoNuevo', sql.NVarChar(25), estadoNuevo)
        .input('idAdministrador', sql.Int, idAdministrador);

      if (accion === 'aprobar') {
        await new sql.Request(transaccion)
          .input('idDocumento', sql.Int, idDocumento)
          .query("UPDATE VersionesDocumento SET EstadoVersion = 'Obsoleto' WHERE IdDocumento = @idDocumento AND EstadoVersion = 'Aprobado'");
        await peticion.query(`
          UPDATE Documentos
          SET Estado = @estadoNuevo, IdAprobador = @idAdministrador, FechaAprobacion = SYSDATETIME(), FechaActualizacion = SYSDATETIME()
          WHERE IdDocumento = @idDocumento`);
      } else {
        await peticion.query(`
          UPDATE Documentos
          SET Estado = @estadoNuevo, IdAprobador = NULL, FechaAprobacion = NULL, FechaActualizacion = SYSDATETIME()
          WHERE IdDocumento = @idDocumento`);
      }

      await registrarCambioDeEstado(transaccion, {
        idDocumento,
        estadoAnterior: 'En Revision',
        estadoNuevo,
        observacion: observaciones || null,
        idUsuario: idAdministrador,
      });
      return 'ok';
    });

    if (resultado === 'no-existe') return renderCatalogoAdmin(req, res, 'El documento solicitado no existe.');
    if (resultado === 'no-esta-en-revision') return renderDetalleDocumentoAdmin(req, res, idDocumento, 'Este documento ya no está en revisión.');
    return res.redirect('/admin/documentos');
  } catch (error) {
    console.error('Error al resolver la revisión del documento:', error);
    return renderDetalleDocumentoAdmin(req, res, idDocumento, 'No se pudo registrar la decisión. Intenta de nuevo.');
  }
}

module.exports = {
  convertirDocxAHtml,
  getCatalogoDocumentos,
  postCambiarEstadoDocumento,
  getDetalleDocumentoAdmin,
  getArchivoDocumentoAdmin,
  postResolverRevisionDocumento,
};
