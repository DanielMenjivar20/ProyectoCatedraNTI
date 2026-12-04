const { sql, poolPromise } = require('../config/db');
const {
  APLICAR_ULTIMO_EVENTO,
  APLICAR_DESCRIPCION,
  EXPRESION_RECHAZADO,
} = require('../services/consultasDocumentosService');
const {
  formatearFecha,
  obtenerEtiquetaEstado,
  obtenerClaseEstado,
  obtenerNumeroVersionConPrefijo,
  describirAccionDeHistorial,
} = require('../utils/formatoDocumentos');
const { renderizarVistaResponsable } = require('../utils/responsableVistas');

const ESTADOS_PARA_FILTRO = ['Borrador', 'En revisión', 'Aprobado', 'Obsoleto', 'Rechazado'];

function construirBarraDeEstado(etiqueta, cantidad, total, color) {
  return { etiqueta, cantidad, color, porcentaje: total ? ((cantidad / total) * 100).toFixed(1) : '0.0' };
}

// Panel principal: acciones rápidas, estado de "mis documentos" y actividad reciente.
async function getDashboardResponsable(req, res) {
  const idResponsable = req.session.usuario.id;
  let barras = [];
  let actividadReciente = [];
  let errorCarga = null;

  try {
    const pool = await poolPromise;

    const conteoResult = await pool
      .request()
      .input('idResponsable', sql.Int, idResponsable)
      .query(`
        SELECT d.Estado, COUNT(*) AS Total
        FROM Documentos d INNER JOIN Procesos p ON p.IdProceso = d.IdProceso
        WHERE p.IdResponsable = @idResponsable
        GROUP BY d.Estado
      `);
    const conteo = { Aprobado: 0, 'En Revision': 0, Obsoleto: 0, Borrador: 0 };
    conteoResult.recordset.forEach((fila) => { conteo[fila.Estado] = fila.Total; });
    const total = Object.values(conteo).reduce((suma, cantidad) => suma + cantidad, 0);

    barras = [
      construirBarraDeEstado('Aprobados', conteo.Aprobado, total, '#00c566'),
      construirBarraDeEstado('En revisión', conteo['En Revision'], total, '#ffd400'),
      construirBarraDeEstado('Obsoletos', conteo.Obsoleto, total, '#ff3030'),
      construirBarraDeEstado('Borradores', conteo.Borrador, total, '#6ec6ff'),
    ];

    const actividadResult = await pool
      .request()
      .input('idResponsable', sql.Int, idResponsable)
      .query(`
        SELECT TOP 5 d.CodigoDocumento AS Codigo, h.EstadoAnterior, h.EstadoNuevo, h.FechaEvento, h.Observacion
        FROM HistorialEstados h
        INNER JOIN Documentos d ON d.IdDocumento = h.IdDocumento
        INNER JOIN Procesos p ON p.IdProceso = d.IdProceso
        WHERE p.IdResponsable = @idResponsable
        ORDER BY h.FechaEvento DESC, h.IdHistorial DESC
      `);
    actividadReciente = actividadResult.recordset.map((fila) => ({
      documento: fila.Codigo,
      accion: describirAccionDeHistorial(fila.EstadoAnterior, fila.EstadoNuevo),
      fechaTexto: formatearFecha(fila.FechaEvento),
      observaciones: fila.Observacion || 'N/A',
    }));
  } catch (error) {
    console.error('Error al cargar el panel del responsable de proceso:', error);
    errorCarga = 'No se pudo cargar la información desde SQL Server.';
  }

  return renderizarVistaResponsable(req, res, 'responsable/dashboard', {
    tituloPagina: 'Panel Principal del Responsable de Proceso - SGC',
    seccionActiva: 'dashboard',
    barras,
    actividadReciente,
    error: errorCarga,
  });
}

// RF10: historial de versiones de los documentos de mis procesos.
async function getHistorialResponsable(req, res) {
  const idResponsable = req.session.usuario.id;
  const buscar = (req.query.buscar || '').trim();
  const estadoFiltro = (req.query.estado || '').trim();

  let versiones = [];
  let errorCarga = null;

  try {
    const pool = await poolPromise;
    const request = pool.request().input('idResponsable', sql.Int, idResponsable);

    let consulta = `
      SELECT * FROM (
        SELECT d.IdDocumento, d.CodigoDocumento AS Codigo, d.Titulo, d.PalabrasClave,
               v.NumeroVersion AS Version, v.EstadoVersion AS Estado, CAST(0 AS INT) AS Rechazado,
               v.FechaCambio AS Fecha, v.DescripcionCambio, CAST(0 AS INT) AS EsVersionActual
        FROM VersionesDocumento v
        INNER JOIN Documentos d ON d.IdDocumento = v.IdDocumento
        INNER JOIN Procesos p ON p.IdProceso = d.IdProceso
        WHERE p.IdResponsable = @idResponsable

        UNION ALL

        SELECT d.IdDocumento, d.CodigoDocumento, d.Titulo, d.PalabrasClave,
               d.VersionActual, d.Estado, CASE WHEN ${EXPRESION_RECHAZADO} THEN 1 ELSE 0 END,
               d.FechaActualizacion, COALESCE(descripcion.Observacion, N'Versión actual del documento'), 1
        FROM Documentos d
        INNER JOIN Procesos p ON p.IdProceso = d.IdProceso
        ${APLICAR_ULTIMO_EVENTO}
        ${APLICAR_DESCRIPCION}
        WHERE p.IdResponsable = @idResponsable
          AND NOT EXISTS (
            SELECT 1 FROM VersionesDocumento v2
            WHERE v2.IdDocumento = d.IdDocumento AND v2.NumeroVersion = d.VersionActual
          )
      ) AS HistorialVersiones
      WHERE 1 = 1`;

    if (buscar) {
      request.input('buscar', sql.NVarChar(150), `%${buscar}%`);
      consulta += ' AND (Codigo LIKE @buscar OR Titulo LIKE @buscar OR Version LIKE @buscar OR PalabrasClave LIKE @buscar OR DescripcionCambio LIKE @buscar)';
    }
    if (estadoFiltro === 'Rechazado') {
      consulta += ' AND Rechazado = 1';
    } else if (estadoFiltro === 'Borrador') {
      consulta += " AND Estado = 'Borrador' AND Rechazado = 0";
    } else if (ESTADOS_PARA_FILTRO.includes(estadoFiltro)) {
      request.input('estado', sql.NVarChar(25), estadoFiltro === 'En revisión' ? 'En Revision' : estadoFiltro);
      consulta += ' AND Estado = @estado';
    }

    const resultado = await request.query(`${consulta} ORDER BY Codigo ASC, Fecha DESC`);
    versiones = resultado.recordset.map((fila) => {
      const estaRechazado = Boolean(fila.Rechazado);
      const estadoTexto = obtenerEtiquetaEstado(fila.Estado, estaRechazado);
      return {
        ...fila,
        estaRechazado,
        estadoTexto,
        claseEstado: obtenerClaseEstado(estadoTexto),
        versionTexto: obtenerNumeroVersionConPrefijo(fila.Version),
        fechaTexto: formatearFecha(fila.Fecha),
        puedeCorregir: estaRechazado && Boolean(fila.EsVersionActual),
      };
    });
  } catch (error) {
    console.error('Error al cargar el historial del responsable:', error);
    errorCarga = 'No se pudo cargar el historial desde SQL Server.';
  }

  return renderizarVistaResponsable(req, res, 'responsable/historial', {
    tituloPagina: 'Historial de versiones de documentos',
    seccionActiva: 'historial',
    versiones,
    estadosDisponibles: ESTADOS_PARA_FILTRO,
    filtros: { buscar, estado: estadoFiltro },
    error: errorCarga,
  });
}

module.exports = { getDashboardResponsable, getHistorialResponsable };
