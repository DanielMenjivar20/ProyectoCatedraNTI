const { sql } = require('../config/db');

// Registra un cambio de estado en la tabla HistorialEstados.
// "conexionOTransaccion" puede ser el pool o una transacción de mssql.
// El flujo de aprobación del administrador puede reutilizar esta función.
async function registrarCambioDeEstado(
  conexionOTransaccion,
  { idDocumento, estadoAnterior, estadoNuevo, observacion, idUsuario }
) {
  await new sql.Request(conexionOTransaccion)
    .input('idDocumento', sql.Int, idDocumento)
    .input('estadoAnterior', sql.NVarChar(25), estadoAnterior || null)
    .input('estadoNuevo', sql.NVarChar(25), estadoNuevo)
    .input('observacion', sql.NVarChar(400), observacion ? String(observacion).slice(0, 400) : null)
    .input('idUsuario', sql.Int, idUsuario)
    .query(`
      INSERT INTO HistorialEstados (IdDocumento, EstadoAnterior, EstadoNuevo, Observacion, IdUsuario)
      VALUES (@idDocumento, @estadoAnterior, @estadoNuevo, @observacion, @idUsuario)
    `);
}

async function ejecutarEnTransaccion(pool, operaciones) {
  const transaccion = new sql.Transaction(pool);
  await transaccion.begin();
  try {
    const resultado = await operaciones(transaccion);
    await transaccion.commit();
    return resultado;
  } catch (error) {
    await transaccion.rollback();
    throw error;
  }
}

module.exports = { registrarCambioDeEstado, ejecutarEnTransaccion };
