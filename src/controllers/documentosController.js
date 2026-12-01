const { poolPromise, sql } = require('../config/db');

async function detectarEsquemaDocumentos(pool) {
  const tablaResult = await pool.request().query(`
    SELECT TOP 1 TABLE_NAME
    FROM INFORMATION_SCHEMA.TABLES
    WHERE TABLE_TYPE = 'BASE TABLE'
      AND LOWER(TABLE_NAME) IN ('documentos', 'documento', 'catalogo_documentos')
  `);

  const nombreTabla = tablaResult.recordset[0]?.TABLE_NAME || 'Documentos';

  const colsResult = await pool.request()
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
    colId: buscar(['IdDocumento', 'id_documento', 'DocumentoId', 'Id']),
    colCodigo: buscar(['Codigo', 'codigo', 'CodDocumento', 'Clave']),
    colTitulo: buscar(['Titulo', 'titulo', 'Nombre', 'nombre', 'NombreDocumento']),
    colTipo: buscar(['Tipo', 'tipo', 'TipoDocumento', 'Categoria']),
    colProceso: buscar(['Proceso', 'proceso', 'Area', 'NombreProceso']),
    colVersion: buscar(['Version', 'version', 'NumVersion', 'VersionActual']),
    colEstado: buscar(['Estado', 'estado', 'EstadoDocumento']),
    colObservaciones: buscar(['Observaciones', 'observaciones', 'Descripcion', 'Contenido'])
  };
}

async function obtenerDocumentos(pool, esquema) {
  const result = await pool.request().query(`SELECT * FROM [${esquema.tabla}]`);

  return result.recordset.map((d, idx) => {
    const getVal = (col, fallbackList = []) => {
      if (col && d[col] !== undefined) return d[col];
      for (const k of fallbackList) {
        if (d[k] !== undefined) return d[k];
      }
      return '';
    };

    const codigo = String(getVal(esquema.colCodigo, ['Codigo', 'codigo']) || `DOC-${idx + 1}`).trim();
    const titulo = String(getVal(esquema.colTitulo, ['Titulo', 'titulo', 'Nombre', 'nombre']) || 'Sin título').trim();
    const tipo = String(getVal(esquema.colTipo, ['Tipo', 'tipo']) || 'General').trim();
    const proceso = String(getVal(esquema.colProceso, ['Proceso', 'proceso']) || 'General').trim();

    let versionRaw = String(getVal(esquema.colVersion, ['Version', 'version']) || 'v1.0').trim();
    if (versionRaw && !versionRaw.toLowerCase().startsWith('v')) {
      versionRaw = `v${versionRaw}`;
    }

    const estadoRaw = String(getVal(esquema.colEstado, ['Estado', 'estado']) || 'En revisión').trim();
    const observaciones = String(
      getVal(esquema.colObservaciones, ['Observaciones', 'observaciones', 'Descripcion']) || ''
    ).trim();

    return {
      id: getVal(esquema.colId, ['IdDocumento', 'id_documento', 'Id']) || idx + 1,
      codigo,
      titulo,
      tipo,
      proceso,
      version: versionRaw,
      estado: estadoRaw,
      observaciones
    };
  });
}

async function renderCatalogoAdmin(req, res, errorMsg = null) {
  const usuarioSesion = req.session?.usuario || { nombre: 'Administrador', rol: 'Administrador' };
  let documentos = [];

  try {
    const pool = await poolPromise;
    const esquema = await detectarEsquemaDocumentos(pool);
    documentos = await obtenerDocumentos(pool, esquema);
  } catch (error) {
    console.error('Error al cargar catálogo de documentos:', error);
    errorMsg = errorMsg || `No se pudieron cargar los documentos desde SQL Server: ${error.message}`;
  }

  const tiposUnicos = [...new Set(documentos.map((d) => d.tipo).filter(Boolean))].sort();
  const estadosUnicos = [...new Set(documentos.map((d) => d.estado).filter(Boolean))].sort();
  const procesosUnicos = [...new Set(documentos.map((d) => d.proceso).filter(Boolean))].sort();

  return res.render('admin/documentos', {
    tituloPagina: 'Catálogo de documento SGC',
    seccionActiva: 'documentos',
    usuario: usuarioSesion,
    usuarioActual: usuarioSesion,
    documentos,
    tiposFiltro: tiposUnicos,
    estadosFiltro: estadosUnicos,
    procesosFiltro: procesosUnicos,
    error: typeof errorMsg === 'string' ? errorMsg : null
  });
}

async function getCatalogoDocumentos(req, res) {
  return renderCatalogoAdmin(req, res, null);
}

async function postCambiarEstadoDocumento(req, res) {
  const idDoc = Number(req.params.id);
  const nuevoEstado = (req.body.estado || '').trim();
  const observaciones = (req.body.observaciones || '').trim();

  if (!idDoc || !nuevoEstado) {
    return renderCatalogoAdmin(req, res, 'Datos incompletos para actualizar el documento.');
  }

  try {
    const pool = await poolPromise;
    const esquema = await detectarEsquemaDocumentos(pool);

    if (!esquema.colId || !esquema.colEstado) {
      throw new Error('La tabla de documentos no tiene columnas de ID o Estado reconocibles.');
    }

    const request = pool.request();
    const sets = [`[${esquema.colEstado}] = @EstadoVal`];
    request.input('EstadoVal', sql.NVarChar, nuevoEstado);
    request.input('IdDocVal', sql.Int, idDoc);

    if (esquema.colObservaciones && observaciones) {
      sets.push(`[${esquema.colObservaciones}] = @ObsVal`);
      request.input('ObsVal', sql.NVarChar, observaciones);
    }

    await request.query(`
      UPDATE [${esquema.tabla}]
      SET ${sets.join(', ')}
      WHERE [${esquema.colId}] = @IdDocVal
    `);

    return res.redirect('/admin/documentos');
  } catch (error) {
    console.error('Error al actualizar estado de documento:', error);
    return renderCatalogoAdmin(req, res, `No se pudo actualizar el documento: ${error.message}`);
  }
}

module.exports = {
  getCatalogoDocumentos,
  postCambiarEstadoDocumento
};