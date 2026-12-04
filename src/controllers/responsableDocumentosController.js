const path = require('path');
const { sql, poolPromise } = require('../config/db');
const { registrarCambioDeEstado, ejecutarEnTransaccion } = require('../services/historialEstadosService');
const { eliminarArchivoDelDisco, CARPETA_ARCHIVOS } = require('../middlewares/uploadMiddleware');
const {
  formatearFecha,
  obtenerEtiquetaEstado,
  obtenerClaseEstado,
  obtenerNumeroVersionConPrefijo,
  describirAccionDeHistorial,
} = require('../utils/formatoDocumentos');
const {
  APLICAR_ULTIMO_EVENTO,
  APLICAR_DESCRIPCION,
  EXPRESION_RECHAZADO,
} = require('../services/consultasDocumentosService');
const { convertirDocxAHtml } = require('./documentosController');
const { renderizarVistaResponsable, redirigirConMensaje, redirigirConError } = require('../utils/responsableVistas');

const RUTA_DOCUMENTOS = '/responsable/documentos';
const TIPOS_DE_DOCUMENTO = ['Manual', 'Procedimiento', 'Instructivo', 'Registro'];
const ESTADOS_PARA_FILTRO = ['Borrador', 'En revisión', 'Aprobado', 'Obsoleto', 'Rechazado'];

// Documentos de los procesos que tiene a cargo el responsable (RF3).
const CONSULTA_DOCUMENTOS_DEL_RESPONSABLE = `
  SELECT
    d.IdDocumento,
    d.CodigoDocumento AS Codigo,
    d.Titulo,
    d.TipoDocumento AS Tipo,
    d.PalabrasClave,
    d.RutaArchivo,
    d.VersionActual AS Version,
    d.Estado,
    d.FechaActualizacion,
    p.IdProceso,
    p.NombreProceso AS Proceso,
    CASE WHEN ${EXPRESION_RECHAZADO} THEN 1 ELSE 0 END AS Rechazado,
    CASE WHEN ${EXPRESION_RECHAZADO} THEN ultimo.Observacion ELSE NULL END AS ObservacionesRechazo,
    descripcion.Observacion AS Descripcion
  FROM Documentos d
  INNER JOIN Procesos p ON p.IdProceso = d.IdProceso
  ${APLICAR_ULTIMO_EVENTO}
  ${APLICAR_DESCRIPCION}
  WHERE p.IdResponsable = @idResponsable`;

function prepararDocumentoParaVista(fila) {
  const estaRechazado = Boolean(fila.Rechazado);
  const estadoTexto = obtenerEtiquetaEstado(fila.Estado, estaRechazado);
  return {
    ...fila,
    estaRechazado,
    estadoTexto,
    claseEstado: obtenerClaseEstado(estadoTexto),
    versionTexto: obtenerNumeroVersionConPrefijo(fila.Version),
    fechaTexto: formatearFecha(fila.FechaActualizacion),
    esBorrador: fila.Estado === 'Borrador',
    esAprobado: fila.Estado === 'Aprobado',
    esPrimeraVersion: String(fila.Version).trim() === '1.0',
  };
}

async function buscarDocumentoDelResponsable(pool, idDocumento, idResponsable) {
  const resultado = await pool
    .request()
    .input('idResponsable', sql.Int, idResponsable)
    .input('idDocumento', sql.Int, idDocumento)
    .query(`SELECT * FROM (${CONSULTA_DOCUMENTOS_DEL_RESPONSABLE}) AS MisDocumentos WHERE IdDocumento = @idDocumento`);
  return resultado.recordset[0] ? prepararDocumentoParaVista(resultado.recordset[0]) : null;
}

async function listarProcesosDelResponsable(pool, idResponsable) {
  const resultado = await pool
    .request()
    .input('idResponsable', sql.Int, idResponsable)
    .query('SELECT IdProceso, NombreProceso FROM Procesos WHERE IdResponsable = @idResponsable AND Activo = 1 ORDER BY NombreProceso');
  return resultado.recordset;
}

function leerDatosDelFormulario(cuerpo = {}) {
  return {
    codigo: String(cuerpo.codigo || '').trim().toUpperCase(),
    titulo: String(cuerpo.titulo || '').trim(),
    tipo: String(cuerpo.tipo || '').trim(),
    idProceso: Number.parseInt(cuerpo.idProceso, 10),
    palabrasClave: String(cuerpo.palabrasClave || '').trim().slice(0, 250),
    descripcion: String(cuerpo.descripcion || '').trim(),
    enviarARevision: cuerpo.accion === 'revision',
  };
}

function rechazarSolicitud(res, archivoSubido, mensajeDeError) {
  if (archivoSubido) eliminarArchivoDelDisco(archivoSubido.filename);
  return redirigirConError(res, RUTA_DOCUMENTOS, mensajeDeError);
}

// RF5 y RF7: catálogo con búsqueda por título, código, versión o palabra clave, y filtros.
async function getDocumentosResponsable(req, res) {
  const idResponsable = req.session.usuario.id;
  const buscar = (req.query.buscar || '').trim();
  const tipoFiltro = (req.query.tipo || '').trim();
  const estadoFiltro = (req.query.estado || '').trim();
  const procesoFiltro = Number.parseInt(req.query.proceso, 10) || 0;

  let documentos = [];
  let procesosDelResponsable = [];
  let errorCarga = null;

  try {
    const pool = await poolPromise;
    procesosDelResponsable = await listarProcesosDelResponsable(pool, idResponsable);

    const request = pool.request().input('idResponsable', sql.Int, idResponsable);
    let consulta = `SELECT * FROM (${CONSULTA_DOCUMENTOS_DEL_RESPONSABLE}) AS MisDocumentos WHERE 1 = 1`;

    if (buscar) {
      request.input('buscar', sql.NVarChar(150), `%${buscar}%`);
      consulta += ' AND (Codigo LIKE @buscar OR Titulo LIKE @buscar OR Version LIKE @buscar OR PalabrasClave LIKE @buscar)';
    }
    if (TIPOS_DE_DOCUMENTO.includes(tipoFiltro)) {
      request.input('tipo', sql.NVarChar(30), tipoFiltro);
      consulta += ' AND Tipo = @tipo';
    }
    if (estadoFiltro === 'Rechazado') {
      consulta += ' AND Rechazado = 1';
    } else if (estadoFiltro === 'Borrador') {
      consulta += " AND Estado = 'Borrador' AND Rechazado = 0";
    } else if (ESTADOS_PARA_FILTRO.includes(estadoFiltro)) {
      request.input('estado', sql.NVarChar(25), estadoFiltro === 'En revisión' ? 'En Revision' : estadoFiltro);
      consulta += ' AND Estado = @estado';
    }
    if (procesoFiltro) {
      request.input('idProceso', sql.Int, procesoFiltro);
      consulta += ' AND IdProceso = @idProceso';
    }

    const resultado = await request.query(`${consulta} ORDER BY Codigo`);
    documentos = resultado.recordset.map(prepararDocumentoParaVista);
  } catch (error) {
    console.error('Error al cargar los documentos del responsable:', error);
    errorCarga = 'No se pudieron cargar los documentos desde SQL Server.';
  }

  return renderizarVistaResponsable(req, res, 'responsable/documentos', {
    tituloPagina: 'Catálogo de documentos SGC',
    seccionActiva: 'documentos',
    documentos,
    procesosDelResponsable,
    tiposDisponibles: TIPOS_DE_DOCUMENTO,
    estadosDisponibles: ESTADOS_PARA_FILTRO,
    filtros: { buscar, tipo: tipoFiltro, estado: estadoFiltro, proceso: procesoFiltro },
    error: errorCarga || req.query.error || null,
  });
}

async function getDetalleDocumento(req, res) {
  const idDocumento = Number.parseInt(req.params.id, 10);
  try {
    const pool = await poolPromise;
    const documento = await buscarDocumentoDelResponsable(pool, idDocumento, req.session.usuario.id);
    if (!documento) return redirigirConError(res, RUTA_DOCUMENTOS, 'El documento no existe o no pertenece a tus procesos.');

    // RF10: versiones anteriores y cambios de estado
    const versiones = (
      await pool.request().input('idDocumento', sql.Int, idDocumento).query(`
        SELECT v.NumeroVersion, v.EstadoVersion, v.DescripcionCambio, v.FechaCambio, u.UsuarioLogin
        FROM VersionesDocumento v INNER JOIN Usuarios u ON u.IdUsuario = v.IdAutor
        WHERE v.IdDocumento = @idDocumento ORDER BY v.FechaCambio DESC`)
    ).recordset.map((version) => ({
      versionTexto: obtenerNumeroVersionConPrefijo(version.NumeroVersion),
      estadoTexto: obtenerEtiquetaEstado(version.EstadoVersion),
      claseEstado: obtenerClaseEstado(obtenerEtiquetaEstado(version.EstadoVersion)),
      descripcion: version.DescripcionCambio,
      autor: version.UsuarioLogin,
      fechaTexto: formatearFecha(version.FechaCambio),
    }));

    const eventos = (
      await pool.request().input('idDocumento', sql.Int, idDocumento).query(`
        SELECT h.EstadoAnterior, h.EstadoNuevo, h.Observacion, h.FechaEvento, u.UsuarioLogin
        FROM HistorialEstados h INNER JOIN Usuarios u ON u.IdUsuario = h.IdUsuario
        WHERE h.IdDocumento = @idDocumento ORDER BY h.FechaEvento DESC, h.IdHistorial DESC`)
    ).recordset.map((evento) => ({
      accion: describirAccionDeHistorial(evento.EstadoAnterior, evento.EstadoNuevo),
      observacion: evento.Observacion || '—',
      usuario: evento.UsuarioLogin,
      fechaTexto: formatearFecha(evento.FechaEvento),
    }));

    // Vista previa de Word: se convierte el DOCX a HTML (el PDF se sigue mostrando directo).
    const esDocx = Boolean(documento.RutaArchivo) && documento.RutaArchivo.toLowerCase().endsWith('.docx');
    const docxHtml = esDocx ? await convertirDocxAHtml(path.join(CARPETA_ARCHIVOS, path.basename(documento.RutaArchivo))) : null;

    return renderizarVistaResponsable(req, res, 'responsable/detalle-documento', {
      tituloPagina: `${documento.Codigo} - ${documento.Titulo} | SGC`,
      seccionActiva: 'documentos',
      documento,
      versiones,
      eventos,
      tieneVistaPrevia: Boolean(documento.RutaArchivo) && documento.RutaArchivo.toLowerCase().endsWith('.pdf'),
      docxHtml,
    });
  } catch (error) {
    console.error('Error al consultar el detalle del documento:', error);
    return redirigirConError(res, RUTA_DOCUMENTOS, 'No se pudo cargar el documento.');
  }
}

async function getArchivoDocumento(req, res) {
  const idDocumento = Number.parseInt(req.params.id, 10);
  try {
    const pool = await poolPromise;
    const documento = await buscarDocumentoDelResponsable(pool, idDocumento, req.session.usuario.id);
    if (!documento || !documento.RutaArchivo) return redirigirConError(res, RUTA_DOCUMENTOS, 'El archivo no está disponible.');

    const rutaDelArchivo = path.join(CARPETA_ARCHIVOS, path.basename(documento.RutaArchivo));
    const manejarErrorDeArchivo = (error) => {
      if (error && !res.headersSent) redirigirConError(res, RUTA_DOCUMENTOS, 'El archivo no se encuentra en el servidor.');
    };
    if (req.query.descargar === '1') {
      const extension = path.extname(documento.RutaArchivo);
      return res.download(rutaDelArchivo, `${documento.Codigo}_${documento.versionTexto}${extension}`, manejarErrorDeArchivo);
    }
    return res.sendFile(rutaDelArchivo, manejarErrorDeArchivo);
  } catch (error) {
    console.error('Error al servir el archivo del documento:', error);
    return redirigirConError(res, RUTA_DOCUMENTOS, 'No se pudo abrir el archivo.');
  }
}

// RF4: crear documentos con código, título, versión (1.0) y estado.
async function postCrearDocumento(req, res) {
  const archivo = req.file;
  const datos = leerDatosDelFormulario(req.body);
  const idResponsable = req.session.usuario.id;

  const mensajeDeError = !/^[A-Z]{3}-[A-Z]{2,4}-\d{3}$/.test(datos.codigo)
    ? 'El código debe tener el formato TIPO-PROCESO-000, por ejemplo MAN-CAL-001.'
    : !datos.titulo
    ? 'Escribe el título del documento.'
    : !TIPOS_DE_DOCUMENTO.includes(datos.tipo)
    ? 'Selecciona el tipo de documento.'
    : !datos.idProceso
    ? 'Selecciona el proceso SGC asociado.'
    : !datos.descripcion
    ? 'Escribe la descripción del documento.'
    : datos.enviarARevision && !archivo
    ? 'Para enviar a revisión debes subir el archivo PDF o DOCX.'
    : null;
  if (mensajeDeError) return rechazarSolicitud(res, archivo, mensajeDeError);

  try {
    const pool = await poolPromise;
    const procesosPermitidos = await listarProcesosDelResponsable(pool, idResponsable);
    if (!procesosPermitidos.some((proceso) => proceso.IdProceso === datos.idProceso)) {
      return rechazarSolicitud(res, archivo, 'Solo puedes crear documentos en los procesos que tienes a cargo.');
    }

    const existente = await pool
      .request()
      .input('codigo', sql.NVarChar(30), datos.codigo)
      .query('SELECT IdDocumento FROM Documentos WHERE CodigoDocumento = @codigo');
    if (existente.recordset.length > 0) {
      return rechazarSolicitud(res, archivo, 'Ya existe un documento con ese código. Para modificarlo usa "Nueva versión".');
    }

    const estadoInicial = datos.enviarARevision ? 'En Revision' : 'Borrador';
    await ejecutarEnTransaccion(pool, async (transaccion) => {
      const insercion = await new sql.Request(transaccion)
        .input('codigo', sql.NVarChar(30), datos.codigo)
        .input('titulo', sql.NVarChar(180), datos.titulo)
        .input('tipo', sql.NVarChar(30), datos.tipo)
        .input('idProceso', sql.Int, datos.idProceso)
        .input('estado', sql.NVarChar(25), estadoInicial)
        .input('palabrasClave', sql.NVarChar(250), datos.palabrasClave || null)
        .input('rutaArchivo', sql.NVarChar(300), archivo ? archivo.filename : null)
        .input('idCreador', sql.Int, idResponsable)
        .query(`
          INSERT INTO Documentos (CodigoDocumento, Titulo, TipoDocumento, IdProceso, VersionActual, Estado, PalabrasClave, RutaArchivo, IdCreador)
          OUTPUT INSERTED.IdDocumento
          VALUES (@codigo, @titulo, @tipo, @idProceso, '1.0', @estado, @palabrasClave, @rutaArchivo, @idCreador)
        `);
      await registrarCambioDeEstado(transaccion, {
        idDocumento: insercion.recordset[0].IdDocumento,
        estadoAnterior: null,
        estadoNuevo: estadoInicial,
        observacion: datos.descripcion,
        idUsuario: idResponsable,
      });
    });
    return redirigirConMensaje(res, RUTA_DOCUMENTOS, datos.enviarARevision ? 'Documento enviado a revisión.' : 'Documento guardado como borrador.');
  } catch (error) {
    console.error('Error al crear documento:', error);
    return rechazarSolicitud(res, archivo, 'No se pudo guardar el documento.');
  }
}

// RF4: editar documentos (solo mientras están en borrador).
async function postEditarDocumento(req, res) {
  const archivo = req.file;
  const idDocumento = Number.parseInt(req.params.id, 10);
  const datos = leerDatosDelFormulario(req.body);
  const idResponsable = req.session.usuario.id;

  try {
    const pool = await poolPromise;
    const documento = await buscarDocumentoDelResponsable(pool, idDocumento, idResponsable);
    if (!documento) return rechazarSolicitud(res, archivo, 'No tienes permiso para editar este documento.');
    if (!documento.esBorrador) return rechazarSolicitud(res, archivo, 'Solo se pueden editar documentos en borrador.');

    // En versiones posteriores a la 1.0 solo cambian el archivo, las palabras clave y la descripción.
    const titulo = documento.esPrimeraVersion ? datos.titulo : documento.Titulo;
    const tipo = documento.esPrimeraVersion ? datos.tipo : documento.Tipo;
    const idProceso = documento.esPrimeraVersion ? datos.idProceso : documento.IdProceso;

    const mensajeDeError = !titulo
      ? 'Escribe el título del documento.'
      : !TIPOS_DE_DOCUMENTO.includes(tipo)
      ? 'Selecciona el tipo de documento.'
      : !datos.descripcion
      ? 'Escribe la descripción.'
      : datos.enviarARevision && !archivo && !documento.RutaArchivo
      ? 'Para enviar a revisión debes subir el archivo PDF o DOCX.'
      : null;
    if (mensajeDeError) return rechazarSolicitud(res, archivo, mensajeDeError);

    const procesosPermitidos = await listarProcesosDelResponsable(pool, idResponsable);
    if (!procesosPermitidos.some((proceso) => proceso.IdProceso === idProceso)) {
      return rechazarSolicitud(res, archivo, 'Solo puedes usar procesos que tienes a cargo.');
    }

    const estadoNuevo = datos.enviarARevision ? 'En Revision' : 'Borrador';
    await ejecutarEnTransaccion(pool, async (transaccion) => {
      await new sql.Request(transaccion)
        .input('idDocumento', sql.Int, idDocumento)
        .input('titulo', sql.NVarChar(180), titulo)
        .input('tipo', sql.NVarChar(30), tipo)
        .input('idProceso', sql.Int, idProceso)
        .input('palabrasClave', sql.NVarChar(250), datos.palabrasClave || null)
        .input('rutaArchivo', sql.NVarChar(300), archivo ? archivo.filename : null)
        .input('estado', sql.NVarChar(25), estadoNuevo)
        .query(`
          UPDATE Documentos
          SET Titulo = @titulo, TipoDocumento = @tipo, IdProceso = @idProceso, PalabrasClave = COALESCE(@palabrasClave, PalabrasClave),
              RutaArchivo = COALESCE(@rutaArchivo, RutaArchivo), Estado = @estado, FechaActualizacion = SYSDATETIME()
          WHERE IdDocumento = @idDocumento
        `);
      await registrarCambioDeEstado(transaccion, {
        idDocumento,
        estadoAnterior: 'Borrador',
        estadoNuevo,
        observacion: datos.descripcion,
        idUsuario: idResponsable,
      });
    });
    if (archivo) eliminarArchivoDelDisco(documento.RutaArchivo);
    return redirigirConMensaje(res, RUTA_DOCUMENTOS, datos.enviarARevision ? 'Documento enviado a revisión.' : 'Borrador actualizado.');
  } catch (error) {
    console.error('Error al editar documento:', error);
    return rechazarSolicitud(res, archivo, 'No se pudo actualizar el documento.');
  }
}

async function postEnviarARevision(req, res) {
  const idDocumento = Number.parseInt(req.params.id, 10);
  const idResponsable = req.session.usuario.id;
  try {
    const pool = await poolPromise;
    const documento = await buscarDocumentoDelResponsable(pool, idDocumento, idResponsable);
    if (!documento || !documento.esBorrador) return redirigirConError(res, RUTA_DOCUMENTOS, 'Solo puedes enviar a revisión tus documentos en borrador.');
    if (!documento.RutaArchivo) return redirigirConError(res, RUTA_DOCUMENTOS, 'Edita el borrador y sube el archivo antes de enviarlo a revisión.');

    await ejecutarEnTransaccion(pool, async (transaccion) => {
      await new sql.Request(transaccion)
        .input('idDocumento', sql.Int, idDocumento)
        .query("UPDATE Documentos SET Estado = 'En Revision', FechaActualizacion = SYSDATETIME() WHERE IdDocumento = @idDocumento");
      await registrarCambioDeEstado(transaccion, {
        idDocumento,
        estadoAnterior: 'Borrador',
        estadoNuevo: 'En Revision',
        observacion: documento.Descripcion || 'Enviado a revisión',
        idUsuario: idResponsable,
      });
    });
    return redirigirConMensaje(res, RUTA_DOCUMENTOS, 'Documento enviado a revisión.');
  } catch (error) {
    console.error('Error al enviar documento a revisión:', error);
    return redirigirConError(res, RUTA_DOCUMENTOS, 'No se pudo enviar el documento a revisión.');
  }
}

// RF4: eliminar documentos (solo borradores que nunca tuvieron una versión aprobada).
async function postEliminarDocumento(req, res) {
  const idDocumento = Number.parseInt(req.params.id, 10);
  try {
    const pool = await poolPromise;
    const documento = await buscarDocumentoDelResponsable(pool, idDocumento, req.session.usuario.id);
    if (!documento || !documento.esBorrador) return redirigirConError(res, RUTA_DOCUMENTOS, 'Solo puedes eliminar tus documentos en borrador.');

    const versionesAnteriores = await pool
      .request()
      .input('idDocumento', sql.Int, idDocumento)
      .query('SELECT COUNT(*) AS Total FROM VersionesDocumento WHERE IdDocumento = @idDocumento');
    if (versionesAnteriores.recordset[0].Total > 0) {
      return redirigirConError(res, RUTA_DOCUMENTOS, 'No se puede eliminar: el documento tiene versiones aprobadas anteriores que deben conservarse.');
    }

    await ejecutarEnTransaccion(pool, async (transaccion) => {
      await new sql.Request(transaccion).input('idDocumento', sql.Int, idDocumento).query('DELETE FROM HistorialEstados WHERE IdDocumento = @idDocumento');
      await new sql.Request(transaccion).input('idDocumento', sql.Int, idDocumento).query('DELETE FROM Documentos WHERE IdDocumento = @idDocumento');
    });
    eliminarArchivoDelDisco(documento.RutaArchivo);
    return redirigirConMensaje(res, RUTA_DOCUMENTOS, 'Borrador eliminado.');
  } catch (error) {
    console.error('Error al eliminar documento:', error);
    return redirigirConError(res, RUTA_DOCUMENTOS, 'No se pudo eliminar el documento.');
  }
}

// RF9: modificar un documento aprobado crea una nueva versión (la anterior queda guardada en VersionesDocumento).
async function postCrearNuevaVersion(req, res) {
  const archivo = req.file;
  const idDocumento = Number.parseInt(req.params.id, 10);
  const datos = leerDatosDelFormulario(req.body);
  const idResponsable = req.session.usuario.id;

  try {
    const pool = await poolPromise;
    const documento = await buscarDocumentoDelResponsable(pool, idDocumento, idResponsable);
    if (!documento || !documento.esAprobado) return rechazarSolicitud(res, archivo, 'Solo se puede crear una nueva versión de un documento aprobado de tus procesos.');
    if (!datos.descripcion) return rechazarSolicitud(res, archivo, 'Escribe la descripción del cambio.');
    if (datos.enviarARevision && !archivo) return rechazarSolicitud(res, archivo, 'Para enviar a revisión debes subir el archivo PDF o DOCX.');

    const numeroNuevaVersion = `${Number.parseInt(documento.Version, 10) + 1}.0`;
    const estadoNuevo = datos.enviarARevision ? 'En Revision' : 'Borrador';

    await ejecutarEnTransaccion(pool, async (transaccion) => {
      await new sql.Request(transaccion)
        .input('idDocumento', sql.Int, idDocumento)
        .input('versionVigente', sql.NVarChar(20), documento.Version)
        .input('descripcionVigente', sql.NVarChar(500), (documento.Descripcion || 'Versión aprobada').slice(0, 500))
        .query(`
          IF NOT EXISTS (SELECT 1 FROM VersionesDocumento WHERE IdDocumento = @idDocumento AND NumeroVersion = @versionVigente)
            INSERT INTO VersionesDocumento (IdDocumento, NumeroVersion, EstadoVersion, DescripcionCambio, RutaArchivo, IdAutor, FechaCambio)
            SELECT d.IdDocumento, d.VersionActual, 'Aprobado', @descripcionVigente, d.RutaArchivo, d.IdCreador,
                   COALESCE(d.FechaAprobacion, d.FechaActualizacion)
            FROM Documentos d WHERE d.IdDocumento = @idDocumento
        `);
      await new sql.Request(transaccion)
        .input('idDocumento', sql.Int, idDocumento)
        .input('numeroVersion', sql.NVarChar(20), numeroNuevaVersion)
        .input('estado', sql.NVarChar(25), estadoNuevo)
        .input('palabrasClave', sql.NVarChar(250), datos.palabrasClave || documento.PalabrasClave || null)
        .input('rutaArchivo', sql.NVarChar(300), archivo ? archivo.filename : null)
        .query(`
          UPDATE Documentos
          SET VersionActual = @numeroVersion, Estado = @estado, PalabrasClave = @palabrasClave, RutaArchivo = @rutaArchivo,
              IdAprobador = NULL, FechaAprobacion = NULL, FechaActualizacion = SYSDATETIME()
          WHERE IdDocumento = @idDocumento
        `);
      await registrarCambioDeEstado(transaccion, {
        idDocumento,
        estadoAnterior: 'Aprobado',
        estadoNuevo,
        observacion: datos.descripcion,
        idUsuario: idResponsable,
      });
    });
    return redirigirConMensaje(res, RUTA_DOCUMENTOS, `Versión ${numeroNuevaVersion} creada. La versión anterior quedó guardada en el historial.`);
  } catch (error) {
    console.error('Error al crear nueva versión:', error);
    return rechazarSolicitud(res, archivo, 'No se pudo crear la nueva versión.');
  }
}

module.exports = {
  getDocumentosResponsable,
  getDetalleDocumento,
  getArchivoDocumento,
  postCrearDocumento,
  postEditarDocumento,
  postEnviarARevision,
  postEliminarDocumento,
  postCrearNuevaVersion,
};
