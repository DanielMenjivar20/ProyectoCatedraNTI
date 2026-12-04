const fs = require('fs');
const path = require('path');
const { sql, poolPromise } = require('../config/db');
// [ACTUALIZADO - LECTOR] Nuevos imports para la vista previa y descarga del archivo
const { CARPETA_ARCHIVOS } = require('../middlewares/uploadMiddleware');
const { convertirDocxAHtml } = require('./documentosController');
const { APLICAR_DESCRIPCION } = require('../services/consultasDocumentosService');
const { formatearFecha, obtenerNumeroVersionConPrefijo } = require('../utils/formatoDocumentos');

function mapearFilaLector(row, idx = 0) {
  const id = row.IdDocumento ?? row.id_documento ?? idx + 1;
  const codigo = String(row.CodigoDocumento ?? row.Codigo ?? `DOC-${idx + 1}`).trim();
  const titulo = String(row.Titulo ?? 'Sin título').trim();
  const tipo = String(row.TipoDocumento ?? row.Tipo ?? 'General').trim();

  const proceso =
    (row.NombreProceso && String(row.NombreProceso).trim()) ||
    (row.Proceso && String(row.Proceso).trim()) ||
    (row.IdProceso !== undefined && row.IdProceso !== null ? `Proceso #${row.IdProceso}` : 'General');

  let versionRaw = String(row.VersionActual ?? row.Version ?? '1.0').trim();
  if (versionRaw && !versionRaw.toLowerCase().startsWith('v')) {
    versionRaw = `v${versionRaw}`;
  }

  const estado = String(row.Estado ?? 'Aprobado').trim();
  const palabrasClave = String(row.PalabrasClave ?? '').trim();
  const rutaArchivo = String(row.RutaArchivo ?? '').trim();

  return {
    id,
    codigo,
    titulo,
    tipo,
    proceso,
    version: versionRaw,
    estado,
    palabrasClave,
    rutaArchivo,
    IdDocumento: id,
    Codigo: codigo,
    CodigoDocumento: codigo,
    Titulo: titulo,
    Tipo: tipo,
    TipoDocumento: tipo,
    Proceso: proceso,
    Version: versionRaw,
    VersionActual: versionRaw,
    Estado: estado,
    PalabrasClave: palabrasClave,
    RutaArchivo: rutaArchivo,
    FechaAprobacion: row.FechaAprobacion || null,
    FechaCreacion: row.FechaCreacion || null,
    FechaActualizacion: row.FechaActualizacion || null,
    // [ACTUALIZADO - LECTOR] Datos que necesita la ficha del detalle (mockup: Responsable y Descripción)
    Responsable: String(row.Responsable ?? '').trim(),
    Descripcion: String(row.Descripcion ?? '').trim()
  };
}

// [ACTUALIZADO - LECTOR] Consulta única de "documentos vigentes".
// Antes solo se leía Documentos.Estado = 'Aprobado'. Pero cuando el responsable crea una nueva versión,
// el documento pasa a Borrador/En Revisión y la versión aprobada queda guardada en VersionesDocumento:
// esa versión sigue siendo la vigente hasta que se apruebe la nueva, así que también se incluye.
const CONSULTA_VIGENTES = `
  SELECT
    d.IdDocumento,
    d.CodigoDocumento,
    d.Titulo,
    d.TipoDocumento,
    d.IdProceso,
    p.NombreProceso,
    v.NumeroVersion AS VersionActual,
    N'Aprobado' AS Estado,
    d.PalabrasClave,
    v.RutaArchivo,
    v.FechaCambio AS FechaAprobacion,
    d.FechaCreacion,
    d.FechaActualizacion,
    u.UsuarioLogin AS Responsable,
    v.DescripcionCambio AS Descripcion
  FROM VersionesDocumento v
  INNER JOIN Documentos d ON d.IdDocumento = v.IdDocumento
  INNER JOIN Procesos p ON p.IdProceso = d.IdProceso
  INNER JOIN Usuarios u ON u.IdUsuario = v.IdAutor
  WHERE v.EstadoVersion = 'Aprobado'
    AND d.Estado <> 'Obsoleto'

  UNION ALL

  SELECT
    d.IdDocumento,
    d.CodigoDocumento,
    d.Titulo,
    d.TipoDocumento,
    d.IdProceso,
    p.NombreProceso,
    d.VersionActual,
    d.Estado,
    d.PalabrasClave,
    d.RutaArchivo,
    d.FechaAprobacion,
    d.FechaCreacion,
    d.FechaActualizacion,
    u.UsuarioLogin,
    descripcion.Observacion
  FROM Documentos d
  INNER JOIN Procesos p ON p.IdProceso = d.IdProceso
  INNER JOIN Usuarios u ON u.IdUsuario = d.IdCreador
  ${APLICAR_DESCRIPCION}
  WHERE d.Estado = 'Aprobado'
    AND NOT EXISTS (
      SELECT 1 FROM VersionesDocumento v2
      WHERE v2.IdDocumento = d.IdDocumento
        AND v2.NumeroVersion = d.VersionActual
        AND v2.EstadoVersion = 'Aprobado'
    )
`;

async function consultarAprobados(pool) {
  const resultado = await pool.request().query(`
    SELECT * FROM (${CONSULTA_VIGENTES}) AS Vigentes
    ORDER BY CodigoDocumento ASC, VersionActual DESC
  `);
  return resultado.recordset.map((row, idx) => mapearFilaLector(row, idx));
}

async function getDocumentosAprobados(req, res) {
  const usuarioSesion = req.session?.usuario || { nombre: 'Lector', rol: 'Usuario Lector' };
  const buscar = (req.query.buscar || '').trim();
  const tipoFiltro = (req.query.tipo || '').trim();
  const procesoFiltro = (req.query.proceso || '').trim();

  let documentos = [];
  let tiposDisponibles = [];
  let procesosDisponibles = [];
  let errorMsg = null;

  try {
    const pool = await poolPromise;
    const aprobados = await consultarAprobados(pool);

    tiposDisponibles = [...new Set(aprobados.map((d) => d.tipo).filter(Boolean))].sort();
    procesosDisponibles = [...new Set(aprobados.map((d) => d.proceso).filter(Boolean))].sort();

    documentos = aprobados.filter((doc) => {
      const buscarLower = buscar.toLowerCase();
      const coincideBuscar =
        !buscar ||
        doc.codigo.toLowerCase().includes(buscarLower) ||
        doc.titulo.toLowerCase().includes(buscarLower) ||
        doc.version.toLowerCase().includes(buscarLower) ||
        doc.palabrasClave.toLowerCase().includes(buscarLower);

      const coincideTipo = !tipoFiltro || doc.tipo === tipoFiltro;
      const coincideProceso = !procesoFiltro || doc.proceso === procesoFiltro;

      return coincideBuscar && coincideTipo && coincideProceso;
    });
  } catch (err) {
    console.error('Error al cargar documentos aprobados para lector:', err);
    errorMsg = `No se pudieron cargar los documentos aprobados: ${err.message}`;
  }

  return res.render('lector/documentos-aprobados', {
    tituloPagina: 'Documentos aprobados - SGC',
    usuario: usuarioSesion,
    usuarioActual: usuarioSesion,
    documentos,
    tiposDisponibles,
    procesosDisponibles,
    filtros: {
      buscar,
      tipo: tipoFiltro,
      proceso: procesoFiltro,
    },
    error: errorMsg,
  });
}

// [ACTUALIZADO - LECTOR] Detalle de solo lectura (mockup: insignias, ficha, visor y botones Descargar / Volver).
// Antes el controlador no enviaba versionTexto, Responsable, fechaAprobacionTexto, tieneVistaPrevia, etc.
// que la vista detalle-documento.ejs necesita: el render fallaba y el catch redirigía a la lista.
async function verDocumentoAprobado(req, res) {
  const usuarioSesion = req.session?.usuario || { nombre: 'Lector', rol: 'Usuario Lector' };
  const idDocumento = Number.parseInt(req.params.id, 10);

  if (!Number.isInteger(idDocumento) || idDocumento <= 0) {
    return res.redirect('/lector/documentos');
  }

  try {
    const pool = await poolPromise;
    const aprobados = await consultarAprobados(pool);
    const base = aprobados.find((d) => Number(d.id) === idDocumento);

    if (!base) {
      return res.redirect('/lector/documentos');
    }

    const extension = base.rutaArchivo ? path.extname(base.rutaArchivo).toLowerCase() : '';
    const versionTexto = obtenerNumeroVersionConPrefijo(base.Version);
    const esDocx = extension === '.docx';

    const documento = {
      ...base,
      versionTexto,
      fechaAprobacionTexto: formatearFecha(base.FechaAprobacion),
      tieneArchivo: Boolean(base.rutaArchivo),
      tieneVistaPrevia: extension === '.pdf',
      esDocx,
      docxHtml: esDocx
        ? await convertirDocxAHtml(path.join(CARPETA_ARCHIVOS, path.basename(base.rutaArchivo)))
        : null,
      nombreArchivo: base.rutaArchivo ? `${base.Codigo}_${versionTexto.toUpperCase()}${extension}` : '',
    };

    return res.render('lector/detalle-documento', {
      tituloPagina: `${documento.codigo} - ${documento.titulo} | SGC`,
      usuario: usuarioSesion,
      usuarioActual: usuarioSesion,
      documento,
    });
  } catch (err) {
    console.error('Error al consultar documento aprobado:', err);
    return res.redirect('/lector/documentos');
  }
}

// [ACTUALIZADO - LECTOR] Entrega el archivo: PDF en línea (vista previa) o descarga con ?descargar=1.
// Solo sirve archivos de documentos vigentes (aprobados), nunca borradores ni en revisión.
async function getArchivoDocumentoLector(req, res) {
  const idDocumento = Number.parseInt(req.params.id, 10);

  try {
    const pool = await poolPromise;
    const aprobados = await consultarAprobados(pool);
    const documento = aprobados.find((d) => Number(d.id) === idDocumento);

    if (!documento || !documento.rutaArchivo) {
      return res.status(404).send('El archivo no está disponible.');
    }

    const rutaDelArchivo = path.join(CARPETA_ARCHIVOS, path.basename(documento.rutaArchivo));
    const extension = path.extname(documento.rutaArchivo).toLowerCase();

    if (!fs.existsSync(rutaDelArchivo)) {
      return res.status(404).send('El archivo no se encuentra en el servidor (carpeta uploads/documentos).');
    }

    const manejarError = (error) => {
      if (error && !res.headersSent) res.status(500).send('No se pudo abrir el archivo.');
    };

    if (req.query.descargar === '1') {
      const nombreDescarga = `${documento.Codigo}_${obtenerNumeroVersionConPrefijo(documento.Version).toUpperCase()}${extension}`;
      return res.download(rutaDelArchivo, nombreDescarga, manejarError);
    }

    if (extension !== '.pdf') {
      return res.status(415).send('Solo se pueden previsualizar archivos PDF. Usa "Descargar".');
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline');
    return res.sendFile(rutaDelArchivo, manejarError);
  } catch (err) {
    console.error('Error al servir el archivo para el lector:', err);
    return res.status(500).send('No se pudo abrir el archivo.');
  }
}

module.exports = {
  getDocumentosAprobados,
  verDocumentoAprobado,
  getArchivoDocumentoAprobado: getArchivoDocumentoLector,
  getArchivoDocumentoLector,
};
