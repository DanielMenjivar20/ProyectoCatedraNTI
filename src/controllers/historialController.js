const { poolPromise, sql } = require('../config/db');

function normalizarRol(rolRaw) {
  const r = String(rolRaw || 'Administrador').trim().toLowerCase();
  if (r.includes('responsable')) return 'Responsable de proceso';
  if (r.includes('auditor')) return 'Auditor Interno';
  return 'Administrador';
}

function obtenerMenuHistorial(rol) {
  if (rol === 'Responsable de proceso') {
    return [
      { texto: 'Principal', href: '/responsable/dashboard', clave: 'dashboard' },
      { texto: 'Procesos SGC', href: '/procesos', clave: 'procesos' },
      { texto: 'Documentos', href: '/documentos', clave: 'documentos' },
      { texto: 'Historial', href: '/historial', clave: 'historial' }
    ];
  }

  if (rol === 'Auditor Interno') {
    return [
      { texto: 'Principal', href: '/auditor/dashboard', clave: 'dashboard' },
      { texto: 'Documentos', href: '/documentos', clave: 'documentos' },
      { texto: 'Historial', href: '/historial', clave: 'historial' }
    ];
  }

  return [
    { texto: 'Principal', href: '/admin/dashboard', clave: 'dashboard' },
    { texto: 'Usuarios y Roles', href: '/admin/usuarios', clave: 'usuarios' },
    { texto: 'Documentos', href: '/admin/documentos', clave: 'documentos' },
    { texto: 'Historial', href: '/historial', clave: 'historial' }
  ];
}

async function detectarEsquemaHistorial(pool) {
  const tablaResult = await pool.request().query(`
    SELECT TOP 1 TABLE_NAME
    FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_TYPE = 'BASE TABLE'
      AND (
        LOWER(TABLE_NAME) LIKE '%historial%'
        OR LOWER(TABLE_NAME) LIKE '%version%'
        OR LOWER(TABLE_NAME) = 'documentos'
      )
    ORDER BY CASE
      WHEN LOWER(TABLE_NAME) LIKE '%historial%' THEN 1
      WHEN LOWER(TABLE_NAME) LIKE '%version%' THEN 2
      ELSE 3
    END
  `);

  const nombreTabla = tablaResult.recordset[0]?.TABLE_NAME || 'HistorialDocumentos';

  const colsResult = await pool
    .request()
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
    colId: buscar(['IdHistorial', 'id_historial', 'IdVersion', 'IdDocumento', 'Id']),
    colCodigo: buscar(['Codigo', 'codigo', 'CodDocumento', 'CodigoDocumento']),
    colTitulo: buscar(['Titulo', 'titulo', 'TituloDocumento', 'Titulo de documento', 'Nombre']),
    colProceso: buscar(['Proceso', 'proceso', 'Area', 'NombreProceso']),
    colVersion: buscar(['Version', 'version', 'NumVersion']),
    colEstado: buscar(['Estado', 'estado', 'EstadoDocumento']),
    colFecha: buscar(['Fecha', 'fecha', 'FechaCambio', 'FechaActualizacion', 'FechaCreacion']),
    colResponsable: buscar(['Responsable', 'responsable', 'UsuarioResponsable', 'Autor', 'Usuario']),
    colDescripcion: buscar([
      'DescripcionCambio',
      'Descripcion_Cambio',
      'Descripcion del cambio',
      'Descripcion',
      'Observaciones',
      'Comentario'
    ])
  };
}

function formatearFecha(valor) {
  if (!valor) return '—';
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return String(valor);
  const dia = String(fecha.getDate()).padStart(2, '0');
  const mes = String(fecha.getMonth() + 1).padStart(2, '0');
  const anio = fecha.getFullYear();
  return `${dia}/${mes}/${anio}`;
}

async function obtenerRegistrosHistorial(pool, esquema) {
  const result = await pool.request().query(`SELECT * FROM [${esquema.tabla}]`);

  return result.recordset.map((r, idx) => {
    const getVal = (col, fallbackList = []) => {
      if (col && r[col] !== undefined) return r[col];
      for (const k of fallbackList) {
        if (r[k] !== undefined) return r[k];
      }
      return '';
    };

    let versionRaw = String(getVal(esquema.colVersion, ['Version', 'version']) || 'v1.0').trim();
    if (versionRaw && !versionRaw.toLowerCase().startsWith('v')) {
      versionRaw = `v${versionRaw}`;
    }

    return {
      id: getVal(esquema.colId, ['IdHistorial', 'id_historial', 'IdDocumento', 'Id']) || idx + 1,
      codigo: String(getVal(esquema.colCodigo, ['Codigo', 'codigo']) || `DOC-${idx + 1}`).trim(),
      titulo: String(
        getVal(esquema.colTitulo, ['Titulo', 'titulo', 'TituloDocumento', 'Nombre']) || 'Documento SGC'
      ).trim(),
      proceso: String(getVal(esquema.colProceso, ['Proceso', 'proceso']) || 'General').trim(),
      version: versionRaw,
      estado: String(getVal(esquema.colEstado, ['Estado', 'estado']) || 'Aprobado').trim(),
      fecha: formatearFecha(getVal(esquema.colFecha, ['Fecha', 'fecha', 'FechaCambio'])),
      responsable: String(
        getVal(esquema.colResponsable, ['Responsable', 'responsable', 'Usuario']) || 'sistema'
      ).trim(),
      descripcionCambio: String(
        getVal(esquema.colDescripcion, [
          'DescripcionCambio',
          'Descripcion_Cambio',
          'Descripcion',
          'Observaciones'
        ]) || 'Registro de versión en SGC'
      ).trim()
    };
  });
}

async function renderHistorial(req, res, errorMsg = null) {
  const usuarioSesion = req.session?.usuario || { nombre: 'Administrador', rol: 'Administrador' };
  const rol = normalizarRol(usuarioSesion.rol);
  const menuItems = obtenerMenuHistorial(rol);

  let registros = [];
  try {
    const pool = await poolPromise;
    const esquema = await detectarEsquemaHistorial(pool);
    registros = await obtenerRegistrosHistorial(pool, esquema);
  } catch (error) {
    console.error('Error al cargar historial de documentos:', error);
    errorMsg = errorMsg || `No se pudo cargar el historial desde SQL Server: ${error.message}`;
  }

  const estadosFiltro = [...new Set(registros.map((item) => item.estado).filter(Boolean))].sort();
  const procesosFiltro = [...new Set(registros.map((item) => item.proceso).filter(Boolean))].sort();

  return res.render('historial', {
    tituloPagina: 'Historial de versiones de documentos',
    seccionActiva: 'historial',
    usuario: { ...usuarioSesion, rol },
    usuarioActual: { ...usuarioSesion, rol },
    rolActual: rol,
    menuItems,
    registros,
    estadosFiltro,
    procesosFiltro,
    error: typeof errorMsg === 'string' ? errorMsg : null
  });
}

async function getHistorial(req, res) {
  return renderHistorial(req, res, null);
}

async function postCorregirHistorial(req, res) {
  const idItem = Number(req.params.id);
  const descripcion = (req.body.descripcionCambio || '').trim();
  const nuevoEstado = (req.body.estado || 'En revisión').trim();

  if (!idItem) {
    return renderHistorial(req, res, 'ID de historial no válido.');
  }

  try {
    const pool = await poolPromise;
    const esquema = await detectarEsquemaHistorial(pool);
    if (!esquema.colId) {
      throw new Error('No se encontró la columna ID en la tabla de historial.');
    }

    const sets = [];
    const request = pool.request();
    request.input('IdVal', sql.Int, idItem);

    if (esquema.colEstado && nuevoEstado) {
      sets.push(`[${esquema.colEstado}] = @EstadoVal`);
      request.input('EstadoVal', sql.NVarChar, nuevoEstado);
    }
    if (esquema.colDescripcion && descripcion) {
      sets.push(`[${esquema.colDescripcion}] = @DescVal`);
      request.input('DescVal', sql.NVarChar, descripcion);
    }

    if (sets.length > 0) {
      await request.query(`
        UPDATE [${esquema.tabla}]
        SET ${sets.join(', ')}
        WHERE [${esquema.colId}] = @IdVal
      `);
    }

    return res.redirect('/historial');
  } catch (error) {
    console.error('Error al actualizar corrección en historial:', error);
    return renderHistorial(req, res, `No se pudo guardar la corrección: ${error.message}`);
  }
}

module.exports = {
  getHistorial,
  postCorregirHistorial
};