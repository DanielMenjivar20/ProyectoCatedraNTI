const { sql, poolPromise } = require('../config/db');
const { renderizarVistaResponsable, redirigirConMensaje, redirigirConError } = require('../utils/responsableVistas');

const RUTA_PROCESOS = '/responsable/procesos';
const ERROR_SQL_DUPLICADO = [2601, 2627];

function leerDatosDelFormulario(cuerpo = {}) {
  return {
    codigoProceso: String(cuerpo.codigoProceso || '').trim().toUpperCase(),
    nombreProceso: String(cuerpo.nombreProceso || '').trim(),
    area: String(cuerpo.area || '').trim(),
    idResponsable: Number.parseInt(cuerpo.idResponsable, 10),
  };
}

async function validarDatosDelProceso(pool, datos) {
  if (!/^PRC-[A-Z]{2,4}$/.test(datos.codigoProceso)) return 'El código debe tener el formato PRC-XXX, por ejemplo PRC-CAL.';
  if (!datos.nombreProceso) return 'Escribe el nombre del proceso.';
  if (!datos.area) return 'Escribe el área del proceso.';

  const responsable = await pool
    .request()
    .input('idResponsable', sql.Int, datos.idResponsable || 0)
    .query(`
      SELECT u.IdUsuario FROM Usuarios u
      INNER JOIN Roles r ON r.IdRol = u.IdRol
      WHERE u.IdUsuario = @idResponsable AND u.Activo = 1 AND r.NombreRol = 'Responsable de Proceso'
    `);
  if (responsable.recordset.length === 0) return 'Selecciona un responsable de proceso válido.';
  return null;
}

// RF6: registrar los procesos del SGC
async function getProcesosResponsable(req, res) {
  const idUsuario = req.session.usuario.id;
  const buscar = (req.query.buscar || '').trim();
  const area = (req.query.area || '').trim();

  let procesos = [];
  let areasDisponibles = [];
  let responsablesDisponibles = [];
  let errorCarga = null;

  try {
    const pool = await poolPromise;
    const request = pool.request();
    let consulta = `
      SELECT p.IdProceso, p.CodigoProceso, p.NombreProceso, p.Area, p.IdResponsable, u.NombreCompleto AS Responsable
      FROM Procesos p
      LEFT JOIN Usuarios u ON u.IdUsuario = p.IdResponsable
      WHERE p.Activo = 1`;

    if (buscar) {
      request.input('buscar', sql.NVarChar(120), `%${buscar}%`);
      consulta += ' AND (p.CodigoProceso LIKE @buscar OR p.NombreProceso LIKE @buscar)';
    }
    if (area) {
      request.input('area', sql.NVarChar(100), area);
      consulta += ' AND p.Area = @area';
    }
    procesos = (await request.query(`${consulta} ORDER BY p.CodigoProceso`)).recordset;

    areasDisponibles = (await pool.request().query('SELECT DISTINCT Area FROM Procesos WHERE Activo = 1 ORDER BY Area'))
      .recordset.map((fila) => fila.Area);

    responsablesDisponibles = (
      await pool.request().query(`
        SELECT u.IdUsuario, u.NombreCompleto FROM Usuarios u
        INNER JOIN Roles r ON r.IdRol = u.IdRol
        WHERE u.Activo = 1 AND r.NombreRol = 'Responsable de Proceso' ORDER BY u.NombreCompleto`)
    ).recordset;
  } catch (error) {
    console.error('Error al cargar procesos del SGC:', error);
    errorCarga = 'No se pudieron cargar los procesos desde SQL Server.';
  }

  return renderizarVistaResponsable(req, res, 'responsable/procesos', {
    tituloPagina: 'Gestión de procesos del SGC',
    seccionActiva: 'procesos',
    procesos,
    areasDisponibles,
    responsablesDisponibles,
    idUsuarioActual: idUsuario,
    filtros: { buscar, area },
    error: errorCarga || req.query.error || null,
  });
}

async function postCrearProceso(req, res) {
  const datos = leerDatosDelFormulario(req.body);
  try {
    const pool = await poolPromise;
    const mensajeDeError = await validarDatosDelProceso(pool, datos);
    if (mensajeDeError) return redirigirConError(res, RUTA_PROCESOS, mensajeDeError);

    await pool
      .request()
      .input('codigoProceso', sql.NVarChar(20), datos.codigoProceso)
      .input('nombreProceso', sql.NVarChar(120), datos.nombreProceso)
      .input('area', sql.NVarChar(100), datos.area)
      .input('idResponsable', sql.Int, datos.idResponsable)
      .query(`
        INSERT INTO Procesos (CodigoProceso, NombreProceso, Area, IdResponsable)
        VALUES (@codigoProceso, @nombreProceso, @area, @idResponsable)
      `);
    return redirigirConMensaje(res, RUTA_PROCESOS, 'Proceso creado correctamente.');
  } catch (error) {
    if (ERROR_SQL_DUPLICADO.includes(error.number)) return redirigirConError(res, RUTA_PROCESOS, 'Ya existe un proceso con ese código.');
    console.error('Error al crear proceso:', error);
    return redirigirConError(res, RUTA_PROCESOS, 'No se pudo crear el proceso.');
  }
}

async function postEditarProceso(req, res) {
  const idProceso = Number.parseInt(req.params.id, 10);
  const datos = leerDatosDelFormulario(req.body);
  try {
    const pool = await poolPromise;
    const mensajeDeError = await validarDatosDelProceso(pool, datos);
    if (mensajeDeError) return redirigirConError(res, RUTA_PROCESOS, mensajeDeError);

    const resultado = await pool
      .request()
      .input('idProceso', sql.Int, idProceso)
      .input('idUsuario', sql.Int, req.session.usuario.id)
      .input('codigoProceso', sql.NVarChar(20), datos.codigoProceso)
      .input('nombreProceso', sql.NVarChar(120), datos.nombreProceso)
      .input('area', sql.NVarChar(100), datos.area)
      .input('idResponsable', sql.Int, datos.idResponsable)
      .query(`
        UPDATE Procesos
        SET CodigoProceso = @codigoProceso, NombreProceso = @nombreProceso, Area = @area, IdResponsable = @idResponsable
        WHERE IdProceso = @idProceso AND IdResponsable = @idUsuario
      `);
    if (resultado.rowsAffected[0] === 0) return redirigirConError(res, RUTA_PROCESOS, 'Solo puedes editar los procesos que tienes a cargo.');
    return redirigirConMensaje(res, RUTA_PROCESOS, 'Proceso actualizado correctamente.');
  } catch (error) {
    if (ERROR_SQL_DUPLICADO.includes(error.number)) return redirigirConError(res, RUTA_PROCESOS, 'Ya existe un proceso con ese código.');
    console.error('Error al editar proceso:', error);
    return redirigirConError(res, RUTA_PROCESOS, 'No se pudo actualizar el proceso.');
  }
}

async function postEliminarProceso(req, res) {
  const idProceso = Number.parseInt(req.params.id, 10);
  try {
    const pool = await poolPromise;
    const documentos = await pool
      .request()
      .input('idProceso', sql.Int, idProceso)
      .query('SELECT COUNT(*) AS Total FROM Documentos WHERE IdProceso = @idProceso');
    if (documentos.recordset[0].Total > 0) {
      return redirigirConError(res, RUTA_PROCESOS, 'No se puede eliminar: el proceso tiene documentos asociados.');
    }

    const resultado = await pool
      .request()
      .input('idProceso', sql.Int, idProceso)
      .input('idUsuario', sql.Int, req.session.usuario.id)
      .query('DELETE FROM Procesos WHERE IdProceso = @idProceso AND IdResponsable = @idUsuario');
    if (resultado.rowsAffected[0] === 0) return redirigirConError(res, RUTA_PROCESOS, 'Solo puedes eliminar los procesos que tienes a cargo.');
    return redirigirConMensaje(res, RUTA_PROCESOS, 'Proceso eliminado.');
  } catch (error) {
    console.error('Error al eliminar proceso:', error);
    return redirigirConError(res, RUTA_PROCESOS, 'No se pudo eliminar el proceso.');
  }
}

module.exports = { getProcesosResponsable, postCrearProceso, postEditarProceso, postEliminarProceso };
