function formatearFecha(valorFecha) {
  if (!valorFecha) return '—';
  const fecha = new Date(valorFecha);
  if (Number.isNaN(fecha.getTime())) return String(valorFecha);
  // [ACTUALIZADO - FECHAS] SQL Server entrega DATETIME2 como UTC: se leen los campos UTC para que la fecha
  // mostrada sea la guardada (con getDate() en El Salvador se corría un día atrás).
  const dia = String(fecha.getUTCDate()).padStart(2, '0');
  const mes = String(fecha.getUTCMonth() + 1).padStart(2, '0');
  return `${dia}/${mes}/${fecha.getUTCFullYear()}`;
}

// "Rechazado" no existe en la base de datos: es un borrador devuelto por el administrador con observaciones.
function obtenerEtiquetaEstado(estado, estaRechazado = false) {
  if (estaRechazado) return 'Rechazado';
  return String(estado || '').trim() === 'En Revision' ? 'En revisión' : String(estado || '').trim();
}

function obtenerClaseEstado(etiquetaEstado) {
  const claves = {
    'Aprobado': 'badge-aprobado',
    'En revisión': 'badge-revision',
    'Obsoleto': 'badge-obsoleto',
    'Rechazado': 'badge-rechazado',
  };
  return claves[etiquetaEstado] || 'badge-borrador';
}

function obtenerNumeroVersionConPrefijo(numeroVersion) {
  const texto = String(numeroVersion || '').trim();
  return texto.toLowerCase().startsWith('v') ? texto : `v${texto}`;
}

function describirAccionDeHistorial(estadoAnterior, estadoNuevo) {
  if (estadoNuevo === 'En Revision') return 'Envió a revisión';
  if (estadoNuevo === 'Aprobado') return 'Aprobado';
  if (estadoNuevo === 'Obsoleto') return 'Marcado obsoleto';
  if (estadoNuevo === 'Borrador' && estadoAnterior === 'En Revision') return 'Devuelto';
  if (estadoNuevo === 'Borrador' && estadoAnterior === 'Aprobado') return 'Creó nueva versión';
  if (estadoNuevo === 'Borrador' && estadoAnterior === 'Borrador') return 'Editó borrador';
  return 'Creó borrador';
}

module.exports = {
  formatearFecha,
  obtenerEtiquetaEstado,
  obtenerClaseEstado,
  obtenerNumeroVersionConPrefijo,
  describirAccionDeHistorial,
};
