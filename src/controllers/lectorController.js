const { sql, poolPromise } = require('../config/db');

function mapearFilaLector(row, idx = 0) {
  const id = row.IdDocumento ?? row.id_documento ?? idx + 1;
  const codigo = String(row.CodigoDocumento ?? row.Codigo ?? `DOC-${idx + 1}`).trim();
  const titulo = String(row.Titulo ?? 'Sin título').trim();
  const tipo = String(row.TipoDocumento ?? row.Tipo ?? 'General').trim();

  const proceso =
    (row.NombreProceso && String(row.NombreProceso).trim()) ||
    (row.Proceso && String(row.Proceso).trim()) ||
    (row.IdProceso !== undefined && row.IdProceso !== null ? `Proceso #${row.IdProceso}` : 'General');  let versionRaw = String(row.VersionActual ?? row.Version ?? '1.0').trim(); if (versionRaw && !versionRaw.toLowerCase().startsWith('v')) { versionRaw = `v${versionRaw}`;
  }

  const estado = String(row.Estado ?? 'Aprobado').trim();
  const palabrasClave = String(row.PalabrasClave ?? '').trim();
  const rutaArchivo = String(row.RutaArchivo ?? '').trim();

  return {
    id,
    codigo,
    titulo,
    tipo,
    proceso,
    version: versionRaw,
    estado,
    palabrasClave,
    rutaArchivo,
    IdDocumento: id,
    Codigo: codigo,
    CodigoDocumento: codigo,
    Titulo: titulo,
    Tipo: tipo,
    TipoDocumento: tipo,
    Proceso: proceso,
    Version: versionRaw,
    VersionActual: versionRaw,
    Estado: estado,
    PalabrasClave: palabrasClave,
    RutaArchivo: rutaArchivo,
    FechaAprobacion: row.FechaAprobacion || null,
    FechaCreacion: row.FechaCreacion || null,
    FechaActualizacion: row.FechaActualizacion || null
  };
}

async function consultarAprobados(pool) {
  try {
    const resConJoin = await pool.request().query(`
      SELECT
        d.IdDocumento,
        d.CodigoDocumento,
        d.Titulo,
        d.TipoDocumento,
        d.IdProceso,
        p.NombreProceso,
        d.VersionActual,
        d.Estado,
        d.PalabrasClave,
        d.RutaArchivo,
        d.FechaAprobacion,
        d.FechaCreacion,
        d.FechaActualizacion
      FROM Documentos d WITH (NOLOCK)
      LEFT JOIN Procesos p WITH (NOLOCK) ON d.IdProceso = p.IdProceso
      WHERE LOWER(LTRIM(RTRIM(d.Estado))) = 'aprobado'
      ORDER BY d.CodigoDocumento ASC, d.VersionActual DESC
    `);

    return resConJoin.recordset.map((row, idx) => mapearFilaLector(row, idx));
  } catch (errJoin) {
    const resSimple = await pool.request().query(`
      SELECT
        IdDocumento,
        CodigoDocumento,
        Titulo,
        TipoDocumento,
        IdProceso,
        VersionActual,
        Estado,
        PalabrasClave,
        RutaArchivo,
        FechaAprobacion,
        FechaCreacion,
        FechaActualizacion
      FROM Documentos WITH (NOLOCK)
      WHERE LOWER(LTRIM(RTRIM(Estado))) = 'aprobado'
      ORDER BY CodigoDocumento ASC, VersionActual DESC
    `);

    return resSimple.recordset.map((row, idx) => mapearFilaLector(row, idx));
  }
}

async function getDocumentosAprobados(req, res) {
  const usuarioSesion = req.session?.usuario || { nombre: 'Lector', rol: 'Usuario Lector' };
  const buscar = (req.query.buscar || '').trim();
  const tipoFiltro = (req.query.tipo || '').trim();
  const procesoFiltro = (req.query.proceso || '').trim();

  let documentos = [];
  let tiposDisponibles = [];
  let procesosDisponibles = [];
  let errorMsg = null;

  try {
    const pool = await poolPromise;
    const aprobados = await consultarAprobados(pool);

    tiposDisponibles = [...new Set(aprobados.map((d) => d.tipo).filter(Boolean))].sort();
    procesosDisponibles = [...new Set(aprobados.map((d) => d.proceso).filter(Boolean))].sort();

    documentos = aprobados.filter((doc) => {
      const buscarLower = buscar.toLowerCase();
      const coincideBuscar =
        !buscar ||
        doc.codigo.toLowerCase().includes(buscarLower) ||
        doc.titulo.toLowerCase().includes(buscarLower) ||
        doc.version.toLowerCase().includes(buscarLower) ||
        doc.palabrasClave.toLowerCase().includes(buscarLower);

      const coincideTipo = !tipoFiltro || doc.tipo === tipoFiltro;
      const coincideProceso = !procesoFiltro || doc.proceso === procesoFiltro;

      return coincideBuscar && coincideTipo && coincideProceso;
    });
  } catch (err) {
    console.error('Error al cargar documentos aprobados para lector:', err);
    errorMsg = `No se pudieron cargar los documentos aprobados: ${err.message}`;
  }

  return res.render('lector/documentos-aprobados', {
    tituloPagina: 'Documentos aprobados - SGC',
    usuario: usuarioSesion,
    usuarioActual: usuarioSesion,
    documentos,
    tiposDisponibles,
    procesosDisponibles,
    filtros: {
      buscar,
      tipo: tipoFiltro,
      proceso: procesoFiltro,
    },
    error: errorMsg,
  });
}

async function verDocumentoAprobado(req, res) {
  const usuarioSesion = req.session?.usuario || { nombre: 'Lector', rol: 'Usuario Lector' };
  const idDocumento = Number.parseInt(req.params.id, 10);

  if (!Number.isInteger(idDocumento) || idDocumento <= 0) {
    return res.redirect('/lector/documentos');
  }

  try {
    const pool = await poolPromise;
    const aprobados = await consultarAprobados(pool);
    const documento = aprobados.find((d) => Number(d.id) === idDocumento);

    if (!documento) {
      return res.redirect('/lector/documentos');
    }

    return res.render('lector/detalle-documento', {
      tituloPagina: `${documento.codigo} -${documento.titulo} | SGC`,
      usuario: usuarioSesion,
      usuarioActual: usuarioSesion,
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