const { poolPromise } = require('../config/db');

async function getAdministradorDashboard(req, res) {
  const usuarioSesion = req.session.usuario;

  // Valores en cero: si no hay datos, se muestra 0 y no datos inventados
  const resumenDashboard = {
    documentosAprobados: 0,
    pendientesAprobacion: 0,
    usuariosRegistrados: 0,
    documentosEnRevision: 0,
    documentosObsoletos: 0,
    porcentajeAprobados: 0,
    porcentajeRevision: 0,
    porcentajeObsoletos: 0,
    actividadReciente: []
  };

  try {
    const pool = await poolPromise;

    // Usuarios (solo activos)
    const totalUsuariosResult = await pool.request()
      .query('SELECT COUNT(*) AS TotalUsuarios FROM Usuarios WHERE Activo = 1');
    resumenDashboard.usuariosRegistrados =
      totalUsuariosResult.recordset[0]?.TotalUsuarios ?? 0;

    // Documentos por estado
    try {
      const estadosResult = await pool.request().query(`
        SELECT
          SUM(CASE WHEN LOWER(Estado) = 'aprobado' THEN 1 ELSE 0 END) AS Aprobados,
          SUM(CASE WHEN LOWER(Estado) IN ('en revision', 'en revisión', 'pendiente') THEN 1 ELSE 0 END) AS EnRevision,
          SUM(CASE WHEN LOWER(Estado) = 'obsoleto' THEN 1 ELSE 0 END) AS Obsoletos
        FROM Documentos
      `);

      const fila = estadosResult.recordset[0];
      const aprobados = Number(fila?.Aprobados ?? 0);
      const revision = Number(fila?.EnRevision ?? 0);
      const obsoletos = Number(fila?.Obsoletos ?? 0);
      const totalDocs = aprobados + revision + obsoletos;

      resumenDashboard.documentosAprobados = aprobados;
      resumenDashboard.pendientesAprobacion = revision;
      resumenDashboard.documentosEnRevision = revision;
      resumenDashboard.documentosObsoletos = obsoletos;

      if (totalDocs > 0) {
        resumenDashboard.porcentajeAprobados = Math.round((aprobados / totalDocs) * 100);
        resumenDashboard.porcentajeRevision = Math.round((revision / totalDocs) * 100);
        resumenDashboard.porcentajeObsoletos = Math.round((obsoletos / totalDocs) * 100);
      }
    } catch (errorDocumentos) {
      console.warn('Tabla Documentos no disponible aún:', errorDocumentos.message);
    }

    // Actividad reciente (ajusta nombres de tabla y columnas a los tuyos)
    try {
      const actividadResult = await pool.request().query(`
        SELECT TOP 5 UsuarioLogin, Accion, CodigoDocumento, Fecha
        FROM Historial
        ORDER BY Fecha DESC
      `);

      resumenDashboard.actividadReciente = actividadResult.recordset.map(a => ({
        usuario: a.UsuarioLogin,
        accion: a.Accion,
        documento: a.CodigoDocumento,
        fecha: new Date(a.Fecha).toLocaleDateString('es-SV')
      }));
    } catch (errorHistorial) {
      console.warn('Tabla Historial no disponible aún:', errorHistorial.message);
    }

    return res.render('admin/dashboard', {
      tituloPagina: 'Panel Principal del Administrador - SGC',
      seccionActiva: 'principal',
      usuario: usuarioSesion,
      dashboard: resumenDashboard
    });
  } catch (error) {
    console.error('Error al cargar el dashboard de administrador:', error);
    return res.render('admin/dashboard', {
      tituloPagina: 'Panel Principal del Administrador - SGC',
      seccionActiva: 'principal',
      usuario: usuarioSesion,
      dashboard: resumenDashboard
    });
  }
}

module.exports = {
  getAdministradorDashboard
};