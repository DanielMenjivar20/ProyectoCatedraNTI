const { sql, poolPromise } = require('../config/db');

async function getDocumentosAprobados(req, res) {
  const usuarioSesion = req.session.usuario;
  const buscar = (req.query.buscar || '').trim();
  const tipoFiltro = (req.query.tipo || '').trim();
  const procesoFiltro = (req.query.proceso || '').trim();

  let documentos = [];
  let tiposDisponibles = [];
  let procesosDisponibles = [];

  try {
    const pool = await poolPromise;

    // 1. Obtener tipos y procesos únicos de documentos aprobados
    try {
      const catalogosResult = await pool.request().query(`
        SELECT DISTINCT Tipo, Proceso
        FROM Documentos
        WHERE LOWER(LTRIM(RTRIM(Estado))) = 'aprobado'
      `);

      const tiposSet = new Set();
      const procesosSet = new Set();

      for (const row of catalogosResult.recordset) {
        if (row.Tipo) tiposSet.add(row.Tipo.trim());
        if (row.Proceso) procesosSet.add(row.Proceso.trim());
      }

      tiposDisponibles = Array.from(tiposSet).sort();
      procesosDisponibles = Array.from(procesosSet).sort();
    } catch (errCatalogos) {
      tiposDisponibles = [];
      procesosDisponibles = [];
    }

    // 2. Consultar documentos aprobados aplicando filtros si existen
    try {
      const request = pool.request();
      let query = `
        SELECT
          IdDocumento,
          Codigo,
          Titulo,
          Tipo,
          Proceso,
          Version,
          Estado
        FROM Documentos
        WHERE LOWER(LTRIM(RTRIM(Estado))) = 'aprobado'
      `;

      if (buscar) {
        request.input('buscar', sql.NVarChar(150), `%${buscar}%`);
        query += ` AND (
          Codigo LIKE @buscar
          OR Titulo LIKE @buscar
          OR Version LIKE @buscar
        )`;
      }

      if (tipoFiltro) {
        request.input('tipo', sql.NVarChar(80), tipoFiltro);
        query += ` AND Tipo = @tipo`;
      }

      if (procesoFiltro) {
        request.input('proceso', sql.NVarChar(100), procesoFiltro);
        query += ` AND Proceso = @proceso`;
      }

      query += ` ORDER BY Codigo ASC, Version DESC`;

      const result = await request.query(query);
      documentos = result.recordset;
    } catch (errDocs) {
      documentos = [];
    }
  } catch (errPool) {
    console.error('Error al cargar documentos aprobados para lector:', errPool);
  }

  return res.render('lector/documentos-aprobados', {
    tituloPagina: 'Documentos aprobados - SGC',
    usuario: usuarioSesion,
    documentos,
    tiposDisponibles,
    procesosDisponibles,
    filtros: {
      buscar,
      tipo: tipoFiltro,
      proceso: procesoFiltro,
    },
  });
}

async function verDocumentoAprobado(req, res) {
  const usuarioSesion = req.session.usuario;
  const idDocumento = Number.parseInt(req.params.id, 10);

  if (!Number.isInteger(idDocumento) || idDocumento <= 0) {
    return res.redirect('/lector/documentos');
  }

  try {
    const pool = await poolPromise;
    const result = await pool
      .request()
      .input('idDocumento', sql.Int, idDocumento)
      .query(`
        SELECT TOP 1 *
        FROM Documentos
        WHERE IdDocumento = @idDocumento
          AND LOWER(LTRIM(RTRIM(Estado))) = 'aprobado'
      `);

    const documento = result.recordset[0];

    if (!documento) {
      return res.redirect('/lector/documentos');
    }

    return res.render('lector/detalle-documento', {
      tituloPagina: `${documento.Codigo} - ${documento.Titulo} | SGC`,
      usuario: usuarioSesion,
      documento,
    });
  } catch (err) {
    console.error('Error al consultar documento aprobado:', err);
    return res.redirect('/lector/documentos');
  }
}

module.exports = {
  getDocumentosAprobados,
  verDocumentoAprobado,
};