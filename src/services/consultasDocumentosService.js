// Fragmentos SQL compartidos por las vistas del responsable de proceso.

// Último cambio de estado del documento (sirve para saber si fue devuelto por el administrador).
const APLICAR_ULTIMO_EVENTO = `
  OUTER APPLY (
    SELECT TOP 1 h.EstadoAnterior, h.EstadoNuevo, h.Observacion
    FROM HistorialEstados h
    WHERE h.IdDocumento = d.IdDocumento
    ORDER BY h.FechaEvento DESC, h.IdHistorial DESC
  ) AS ultimo`;

// Descripción vigente del documento: la última escrita al crearlo, editarlo o crear una nueva versión.
const APLICAR_DESCRIPCION = `
  OUTER APPLY (
    SELECT TOP 1 h2.Observacion
    FROM HistorialEstados h2
    WHERE h2.IdDocumento = d.IdDocumento
      AND h2.EstadoNuevo IN ('Borrador', 'En Revision')
      AND (h2.EstadoAnterior IS NULL OR h2.EstadoAnterior <> 'En Revision')
    ORDER BY h2.FechaEvento DESC, h2.IdHistorial DESC
  ) AS descripcion`;

// "Rechazado" = borrador cuyo último cambio de estado fue una devolución desde revisión.
const EXPRESION_RECHAZADO = `(d.Estado = 'Borrador' AND ultimo.EstadoAnterior = 'En Revision' AND ultimo.EstadoNuevo = 'Borrador')`;

module.exports = { APLICAR_ULTIMO_EVENTO, APLICAR_DESCRIPCION, EXPRESION_RECHAZADO };
