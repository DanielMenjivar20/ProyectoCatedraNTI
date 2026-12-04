const fs = require('fs');
const path = require('path');
const { sql, poolPromise } = require('../config/db');
const { CARPETA_ARCHIVOS } = require('../middlewares/uploadMiddleware');
const { convertirDocxAHtml } = require('./documentosController');

// El auditor solo consulta versiones que ya salieron de borrador (RF3).
const ESTADOS_AUDITABLES = ['Aprobado', 'En Revision', 'Obsoleto'];

// Une las versiones guardadas en VersionesDocumento con la versión actual de cada documento
// que todavía no tiene fila en esa tabla (por ejemplo, la que está en revisión).
const CONSULTA_VERSIONES_AUDITABLES = `
  SELECT
    d.IdDocumento,
    d.CodigoDocumento AS Codigo,
    d.Titulo,
    d.TipoDocumento AS Tipo,
    d.PalabrasClave,
    p.IdProceso,
    p.NombreProceso AS Proceso,
    v.NumeroVersion AS Version,
    v.EstadoVersion AS Estado,
    v.FechaCambio AS Fecha,
    u.UsuarioLogin AS Responsable,
    v.DescripcionCambio,
    v.RutaArchivo
  FROM VersionesDocumento v
  INNER JOIN Documentos d ON d.IdDocumento = v.IdDocumento
  INNER JOIN Procesos p ON p.IdProceso = d.IdProceso
  INNER JOIN Usuarios u ON u.IdUsuario = v.IdAutor

  UNION ALL

  SELECT
    d.IdDocumento,
    d.CodigoDocumento,
    d.Titulo,
    d.TipoDocumento,
    d.PalabrasClave,
    p.IdProceso,
    p.NombreProceso,
    d.VersionActual,
    d.Estado,
    COALESCE(d.FechaAprobacion, d.FechaActualizacion),
    u.UsuarioLogin,
    N'Versión actual del documento',
    d.RutaArchivo
  FROM Documentos d
  INNER JOIN Procesos p ON p.IdProceso = d.IdProceso
  INNER JOIN Usuarios u ON u.IdUsuario = d.IdCreador
  WHERE d.Estado <> 'Borrador'
    AND NOT EXISTS (
      SELECT 1 FROM VersionesDocumento v2
      WHERE v2.IdDocumento = d.IdDocumento AND v2.NumeroVersion = d.VersionActual
    )
`;

function formatearFecha(valorFecha) {
  if (!valorFecha) return '—';
  const fecha = new Date(valorFecha);
  if (Number.isNaN(fecha.getTime())) return String(valorFecha);
  const dia = String(fecha.getDate()).padStart(2, '0');
  const mes = String(fecha.getMonth() + 1).padStart(2, '0');
  return `${dia}/${mes}/${fecha.getFullYear()}`;
}

function obtenerEtiquetaEstado(estado) {
  return String(estado || '').trim() === 'En Revision' ? 'En revisión' : String(estado || '').trim();
}

function obtenerClaseEstado(estado) {
  const estadoNormalizado = String(estado || '').trim().toLowerCase();
  if (estadoNormalizado === 'aprobado') return 'badge-aprobado';
  if (estadoNormalizado === 'en revision') return 'badge-revision';
  if (estadoNormalizado === 'obsoleto') return 'badge-obsoleto';
  return 'badge-borrador';
}

function prepararVersionParaVista(version) {
  const numeroVersion = String(version.Version || '').trim();
  return {
    ...version,
    versionTexto: numeroVersion.toLowerCase().startsWith('v') ? numeroVersion : `v${numeroVersion}`,
    estadoTexto: obtenerEtiquetaEstado(version.Estado),
    claseEstado: obtenerClaseEstado(version.Estado),
    fechaTexto: formatearFecha(version.Fecha),
    tieneArchivo: Boolean(version.RutaArchivo),
    tieneVistaPrevia: Boolean(version.RutaArchivo) && String(version.RutaArchivo).toLowerCase().endsWith('.pdf'),
  };
}

// Vista principal del Auditor Interno: documentos e historial de versiones (solo lectura)
async function getDocumentosHistorialAuditor(req, res) {
  const usuarioSesion = req.session.usuario;
  const buscar = (req.query.buscar || '').trim();
  const estadoFiltro = (req.query.estado || '').trim();
  const procesoFiltro = Number.parseInt(req.query.proceso, 10) || 0;

  let versiones = [];
  let procesosDisponibles = [];
  let mensajeError = null;

  try {
    const pool = await poolPromise;

    const procesosResult = await pool
      .request()
      .query('SELECT IdProceso, NombreProceso FROM Procesos WHERE Activo = 1 ORDER BY NombreProceso');
    procesosDisponibles = procesosResult.recordset;

    const request = pool.request();
    let consulta = `SELECT * FROM (${CONSULTA_VERSIONES_AUDITABLES}) AS VersionesAuditables WHERE 1 = 1`;

    // RF7: búsqueda por código, título, versión o palabra clave
    if (buscar) {
      request.input('buscar', sql.NVarChar(150), `%${buscar}%`);
      consulta += ` AND (
        Codigo LIKE @buscar
        OR Titulo LIKE @buscar
        OR Version LIKE @buscar
        OR PalabrasClave LIKE @buscar
        OR DescripcionCambio LIKE @buscar
      )`;
    }

    if (ESTADOS_AUDITABLES.includes(estadoFiltro)) {
      request.input('estado', sql.NVarChar(25), estadoFiltro);
      consulta += ' AND Estado = @estado';
    }

    if (procesoFiltro) {
      request.input('idProceso', sql.Int, procesoFiltro);
      consulta += ' AND IdProceso = @idProceso';
    }

    consulta += ' ORDER BY Codigo ASC, Fecha DESC';

    const result = await request.query(consulta);
    versiones = result.recordset.map(prepararVersionParaVista);
  } catch (error) {
    console.error('Error al cargar documentos e historial del auditor:', error);
    mensajeError = 'No se pudo cargar la información desde SQL Server.';
  }

  return res.render('auditor/documentos-historial', {
    tituloPagina: 'Documentos e historial - SGC',
    usuario: usuarioSesion,
    versiones,
    estadosDisponibles: ESTADOS_AUDITABLES.map((estado) => ({
      valor: estado,
      texto: obtenerEtiquetaEstado(estado),
    })),
    procesosDisponibles,
    filtros: { buscar, estado: estadoFiltro, proceso: procesoFiltro },
    mensajeError,
  });
}

// Detalle de una versión en modo lectura, con todas sus versiones y cambios de estado
async function verVersionAuditor(req, res) {
  const usuarioSesion = req.session.usuario;
  const idDocumento = Number.parseInt(req.params.id, 10);
  const numeroVersionSolicitada = (req.query.version || '').trim();

  if (!Number.isInteger(idDocumento) || idDocumento <= 0) {
    return res.redirect('/auditor/documentos');
  }

  try {
    const pool = await poolPromise;

    const versionesResult = await pool
      .request()
      .input('idDocumento', sql.Int, idDocumento)
      .query(`
        SELECT * FROM (${CONSULTA_VERSIONES_AUDITABLES}) AS VersionesAuditables
        WHERE IdDocumento = @idDocumento
        ORDER BY Fecha DESC
      `);
    const versionesDelDocumento = versionesResult.recordset.map(prepararVersionParaVista);

    if (versionesDelDocumento.length === 0) {
      return res.redirect('/auditor/documentos');
    }

    const versionSeleccionada =
      versionesDelDocumento.find((version) => String(version.Version).trim() === numeroVersionSolicitada) ||
      versionesDelDocumento[0];

    const cambiosEstadoResult = await pool
      .request()
      .input('idDocumento', sql.Int, idDocumento)
      .query(`
        SELECT h.EstadoAnterior, h.EstadoNuevo, h.Observacion, h.FechaEvento, u.UsuarioLogin
        FROM HistorialEstados h
        INNER JOIN Usuarios u ON u.IdUsuario = h.IdUsuario
        WHERE h.IdDocumento = @idDocumento
        ORDER BY h.FechaEvento DESC
      `);

    const cambiosDeEstado = cambiosEstadoResult.recordset.map((cambio) => ({
      estadoAnterior: cambio.EstadoAnterior ? obtenerEtiquetaEstado(cambio.EstadoAnterior) : '—',
      estadoNuevo: obtenerEtiquetaEstado(cambio.EstadoNuevo),
      observacion: cambio.Observacion || '—',
      usuario: cambio.UsuarioLogin,
      fechaTexto: formatearFecha(cambio.FechaEvento),
    }));

    // Vista previa de Word: se convierte el DOCX a HTML (el PDF se sigue mostrando directo).
    const esDocx = Boolean(versionSeleccionada.RutaArchivo) && String(versionSeleccionada.RutaArchivo).toLowerCase().endsWith('.docx');
    const docxHtml = esDocx
      ? await convertirDocxAHtml(path.join(CARPETA_ARCHIVOS, path.basename(versionSeleccionada.RutaArchivo)))
      : null;

    return res.render('auditor/detalle-version', {
      tituloPagina: `${versionSeleccionada.Codigo} - ${versionSeleccionada.Titulo} | SGC`,
      usuario: usuarioSesion,
      version: versionSeleccionada,
      docxHtml,
      versionesDelDocumento,
      cambiosDeEstado,
    });
  } catch (error) {
    console.error('Error al consultar el detalle de la versión para el auditor:', error);
    return res.redirect('/auditor/documentos');
  }
}

// Entrega el archivo de una versión: PDF en línea (vista previa) o descarga si se pide con ?descargar=1
async function getArchivoVersionAuditor(req, res) {
  const idDocumento = Number.parseInt(req.params.id, 10);
  const numeroVersionSolicitada = (req.query.version || '').trim();
  const rutaDeRegreso = Number.isInteger(idDocumento) ? `/auditor/documentos/${idDocumento}` : '/auditor/documentos';

  try {
    const pool = await poolPromise;
    const result = await pool
      .request()
      .input('idDocumento', sql.Int, idDocumento)
      .query(`
        SELECT * FROM (${CONSULTA_VERSIONES_AUDITABLES}) AS VersionesAuditables
        WHERE IdDocumento = @idDocumento
        ORDER BY Fecha DESC
      `);
    const version =
      result.recordset.find((item) => String(item.Version).trim() === numeroVersionSolicitada) || result.recordset[0];

    if (!version || !version.RutaArchivo) return res.status(404).send('Esta versión no tiene un archivo cargado.');

    const rutaDelArchivo = path.join(CARPETA_ARCHIVOS, path.basename(version.RutaArchivo));
    const extension = path.extname(version.RutaArchivo).toLowerCase();

    // Si el archivo no existe en el disco se responde 404 (no se redirige, para no cargar la página dentro del iframe).
    if (!fs.existsSync(rutaDelArchivo)) {
      return res.status(404).send('El archivo no se encuentra en el servidor (carpeta uploads/documentos).');
    }

    const manejarErrorDeArchivo = (error) => {
      if (error && !res.headersSent) res.status(500).send('No se pudo abrir el archivo.');
    };

    if (req.query.descargar === '1') {
      const nombreDescarga = `${version.Codigo}_v${String(version.Version).trim()}${extension}`;
      return res.download(rutaDelArchivo, nombreDescarga, manejarErrorDeArchivo);
    }

    // Vista previa: PDF en línea dentro del iframe.
    if (extension !== '.pdf') {
      return res.status(415).send('Solo se pueden previsualizar archivos PDF. Usa "Descargar archivo".');
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline');
    return res.sendFile(rutaDelArchivo, manejarErrorDeArchivo);
  } catch (error) {
    console.error('Error al servir el archivo para el auditor:', error);
    return res.redirect(rutaDeRegreso);
  }
}

module.exports = {
  getDocumentosHistorialAuditor,
  verVersionAuditor,
  getArchivoVersionAuditor,
};