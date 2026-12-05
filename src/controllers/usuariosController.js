const { poolPromise, sql } = require('../config/db');
let bcrypt = null;
try {
  bcrypt = require('bcryptjs');
} catch (_) {
  try {
    bcrypt = require('bcrypt');
  } catch (__) {
    bcrypt = null;
  }
}

async function obtenerListaUsuarios(pool) {
  const usuariosResult = await pool.request().query('SELECT * FROM Usuarios');

  const mapaRoles = {};
  try {
    const rolesResult = await pool.request().query('SELECT * FROM Roles');
    for (const r of rolesResult.recordset) {
      const idRol = r.IdRol ?? r.id_rol ?? r.RolId ?? r.Id;
      const nombreRol = r.NombreRol ?? r.nombre_rol ?? r.Nombre ?? r.Rol ?? r.Descripcion;
      if (idRol !== undefined && nombreRol) {
        mapaRoles[String(idRol)] = String(nombreRol).trim();
      }
    }
  } catch (errRoles) {
    console.warn('Tabla Roles no encontrada o con otro nombre:', errRoles.message);
  }

  return usuariosResult.recordset.map((u, index) => {
    const idRolUsuario = u.IdRol ?? u.id_rol ?? u.RolId ?? u.rol_id;
    const rolTextoDirecto = u.Rol ?? u.rol ?? u.NombreRol ?? u.nombre_rol ?? u.TipoUsuario;

    let rolFinal = 'Usuario Lector';
    if (rolTextoDirecto) {
      rolFinal = String(rolTextoDirecto).trim();
    } else if (idRolUsuario !== undefined && mapaRoles[String(idRolUsuario)]) {
      rolFinal = mapaRoles[String(idRolUsuario)];
    } else if (idRolUsuario !== undefined) {
      const rolesPorId = {
        '1': 'Administrador',
        '2': 'Auditor Interno',
        '3': 'Responsable de Proceso',
        '4': 'Usuario Lector'
      };
      rolFinal = rolesPorId[String(idRolUsuario)] || 'Usuario Lector';
    }

    return {
      id: u.IdUsuario ?? u.id_usuario ?? u.Id ?? index + 1,
      nombreCompleto: u.NombreCompleto ?? u.nombre_completo ?? u.Nombre ?? '',
      usuario: u.Usuario ?? u.nombre_usuario ?? u.UsuarioLogin ?? '',
      correo: u.Correo ?? u.correo ?? u.Email ?? '',
      rol: rolFinal,
      activo: u.Activo !== undefined ? Boolean(u.Activo) : true
    };
  });
}

async function renderGestionUsuarios(req, res, errorMsg = null) {
  const usuarioSesion = req.session.usuario;
  let usuarios = [];

  try {
    const pool = await poolPromise;
    usuarios = await obtenerListaUsuarios(pool);
  } catch (error) {
    console.error('Error al cargar usuarios en gestión de usuarios y roles:', error);
  }

  // Filtro del formulario (botón Filtrar): nombre, usuario, correo o rol
  const filtros = { buscar: String(req.query?.buscar || '').trim() };
  const textoBuscado = filtros.buscar.toLowerCase();
  if (textoBuscado) {
    usuarios = usuarios.filter((u) =>
      `${u.nombreCompleto} ${u.usuario} ${u.correo} ${u.rol}`.toLowerCase().includes(textoBuscado)
    );
  }

  return res.render('admin/usuarios-roles', {
    tituloPagina: 'Gestión de Usuarios y Roles - SGC',
    seccionActiva: 'usuarios',
    usuario: usuarioSesion,
    usuarioActual: usuarioSesion,
    usuarios,
    filtros,
    error: typeof errorMsg === 'string' ? errorMsg : null
  });
}

async function getGestionUsuarios(req, res) {
  return renderGestionUsuarios(req, res, null);
}

async function detectarEsquemaUsuarios(pool) {
  const colsResult = await pool.request().query(`
    SELECT COLUMN_NAME
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_NAME = 'Usuarios'
  `);
  const columnasDisponibles = colsResult.recordset.map((c) => c.COLUMN_NAME);

  const buscarColumna = (candidatos) =>
    candidatos.find((cand) =>
      columnasDisponibles.some((col) => col.toLowerCase() === cand.toLowerCase())
    );

  return {
    colId: buscarColumna(['IdUsuario', 'id_usuario', 'Id', 'UsuarioId']),
    colNombre: buscarColumna(['NombreCompleto', 'nombre_completo', 'Nombre']),
    colUsuario: buscarColumna(['Usuario', 'nombre_usuario', 'UsuarioLogin']),
    colCorreo: buscarColumna(['Correo', 'correo', 'Email']),
    colPass: buscarColumna(['PasswordHash', 'ContrasenaHash', 'Contrasena', 'Password', 'Clave']),
    colActivo: buscarColumna(['Activo', 'activo', 'Estado']),
    colIdRol: buscarColumna(['IdRol', 'id_rol', 'RolId', 'rol_id']),
    colRolTexto: buscarColumna(['Rol', 'rol', 'NombreRol', 'nombre_rol', 'TipoUsuario'])
  };
}

async function resolverIdRol(pool, rolNombre) {
  try {
    const rolesResult = await pool.request().query('SELECT * FROM Roles');
    const rolMatch = rolesResult.recordset.find((r) => {
      const nombreR = String(
        r.NombreRol ?? r.nombre_rol ?? r.Nombre ?? r.Rol ?? ''
      )
        .trim()
        .toLowerCase();
      return nombreR === rolNombre.toLowerCase();
    });
    if (rolMatch) {
      return rolMatch.IdRol ?? rolMatch.id_rol ?? rolMatch.RolId ?? rolMatch.Id;
    }
  } catch (_) {}
  return null;
}

async function postCrearUsuario(req, res) {
  const nombreCompleto = (req.body.nombreCompleto || '').trim();
  const usuario = (req.body.usuario || '').trim();
  const correo = (req.body.correo || '').trim();
  const rol = (req.body.rol || 'Usuario Lector').trim();
  const password = req.body.password || '';

  if (!nombreCompleto || !usuario || !correo || !password) {
    return renderGestionUsuarios(req, res, 'Todos los campos son obligatorios.');
  }

  try {
    const pool = await poolPromise;
    const esquema = await detectarEsquemaUsuarios(pool);
    const idRol = esquema.colIdRol ? await resolverIdRol(pool, rol) : null;
    const passwordFinal = bcrypt ? await bcrypt.hash(password, 10) : password;

    const camposInsert = [];
    const valoresInsert = [];
    const request = pool.request();

    if (esquema.colNombre) {
      camposInsert.push(`[${esquema.colNombre}]`);
      valoresInsert.push('@NombreVal');
      request.input('NombreVal', sql.NVarChar, nombreCompleto);
    }
    if (esquema.colUsuario) {
      camposInsert.push(`[${esquema.colUsuario}]`);
      valoresInsert.push('@UsuarioVal');
      request.input('UsuarioVal', sql.NVarChar, usuario);
    }
    if (esquema.colCorreo) {
      camposInsert.push(`[${esquema.colCorreo}]`);
      valoresInsert.push('@CorreoVal');
      request.input('CorreoVal', sql.NVarChar, correo);
    }
    if (esquema.colPass) {
      camposInsert.push(`[${esquema.colPass}]`);
      valoresInsert.push('@PassVal');
      request.input('PassVal', sql.NVarChar, passwordFinal);
    }
    if (esquema.colIdRol && idRol !== null) {
      camposInsert.push(`[${esquema.colIdRol}]`);
      valoresInsert.push('@IdRolVal');
      request.input('IdRolVal', sql.Int, Number(idRol));
    } else if (esquema.colRolTexto) {
      camposInsert.push(`[${esquema.colRolTexto}]`);
      valoresInsert.push('@RolTextoVal');
      request.input('RolTextoVal', sql.NVarChar, rol);
    }
    if (esquema.colActivo) {
      camposInsert.push(`[${esquema.colActivo}]`);
      valoresInsert.push('@ActivoVal');
      request.input('ActivoVal', sql.Bit, 1);
    }

    if (camposInsert.length === 0) {
      throw new Error('No se encontraron columnas válidas en la tabla Usuarios.');
    }

    await request.query(`
      INSERT INTO Usuarios (${camposInsert.join(', ')})
      VALUES (${valoresInsert.join(', ')})
    `);

    return res.redirect('/admin/usuarios');
  } catch (error) {
    console.error('Error al crear usuario en SQL Server:', error);
    return renderGestionUsuarios(req, res, `No se pudo crear el usuario: ${error.message}`);
  }
}

async function postEditarUsuario(req, res) {
  const idUsuario = Number(req.params.id);
  const nombreCompleto = (req.body.nombreCompleto || '').trim();
  const usuario = (req.body.usuario || '').trim();
  const correo = (req.body.correo || '').trim();
  const rol = (req.body.rol || 'Usuario Lector').trim();
  const password = req.body.password || '';

  if (!idUsuario || !nombreCompleto || !usuario || !correo) {
    return renderGestionUsuarios(req, res, 'Nombre completo, usuario y correo son obligatorios.');
  }

  try {
    const pool = await poolPromise;
    const esquema = await detectarEsquemaUsuarios(pool);

    if (!esquema.colId) {
      throw new Error('No se encontró la columna de ID en la tabla Usuarios.');
    }

    const idRol = esquema.colIdRol ? await resolverIdRol(pool, rol) : null;
    const sets = [];
    const request = pool.request();

    if (esquema.colNombre) {
      sets.push(`[${esquema.colNombre}] = @NombreVal`);
      request.input('NombreVal', sql.NVarChar, nombreCompleto);
    }
    if (esquema.colUsuario) {
      sets.push(`[${esquema.colUsuario}] = @UsuarioVal`);
      request.input('UsuarioVal', sql.NVarChar, usuario);
    }
    if (esquema.colCorreo) {
      sets.push(`[${esquema.colCorreo}] = @CorreoVal`);
      request.input('CorreoVal', sql.NVarChar, correo);
    }
    if (esquema.colIdRol && idRol !== null) {
      sets.push(`[${esquema.colIdRol}] = @IdRolVal`);
      request.input('IdRolVal', sql.Int, Number(idRol));
    } else if (esquema.colRolTexto) {
      sets.push(`[${esquema.colRolTexto}] = @RolTextoVal`);
      request.input('RolTextoVal', sql.NVarChar, rol);
    }
    if (esquema.colActivo && req.body.activo !== undefined) {
      const activoBit = req.body.activo === '0' ? 0 : 1;
      sets.push(`[${esquema.colActivo}] = @ActivoVal`);
      request.input('ActivoVal', sql.Bit, activoBit);
    }
    if (esquema.colPass && password.trim().length > 0) {
      const passwordFinal = bcrypt ? await bcrypt.hash(password, 10) : password;
      sets.push(`[${esquema.colPass}] = @PassVal`);
      request.input('PassVal', sql.NVarChar, passwordFinal);
    }

    if (sets.length === 0) {
      throw new Error('No se encontraron columnas editables en la tabla Usuarios.');
    }

    request.input('IdUsuarioVal', sql.Int, idUsuario);

    await request.query(`
      UPDATE Usuarios
      SET ${sets.join(', ')}
      WHERE [${esquema.colId}] = @IdUsuarioVal
    `);

    return res.redirect('/admin/usuarios');
  } catch (error) {
    console.error('Error al editar usuario en SQL Server:', error);
    return renderGestionUsuarios(req, res, `No se pudo actualizar el usuario: ${error.message}`);
  }
}

async function postEliminarUsuario(req, res) {
  const idUsuario = Number(req.params.id);

  if (!idUsuario) {
    return renderGestionUsuarios(req, res, 'ID de usuario no válido.');
  }

  try {
    const pool = await poolPromise;
    const esquema = await detectarEsquemaUsuarios(pool);

    if (!esquema.colId) {
      throw new Error('No se encontró la columna de ID en la tabla Usuarios.');
    }

    const request = pool.request();
    request.input('IdUsuarioVal', sql.Int, idUsuario);

    if (esquema.colActivo) {
      await request.query(`
        UPDATE Usuarios
        SET [${esquema.colActivo}] = 0
        WHERE [${esquema.colId}] = @IdUsuarioVal
      `);
    } else {
      await request.query(`
        DELETE FROM Usuarios
        WHERE [${esquema.colId}] = @IdUsuarioVal
      `);
    }

    return res.redirect('/admin/usuarios');
  } catch (error) {
    console.error('Error al eliminar usuario en SQL Server:', error);
    return renderGestionUsuarios(req, res, `No se pudo eliminar el usuario: ${error.message}`);
  }
}

module.exports = {
  getGestionUsuarios,
  postCrearUsuario,
  postEditarUsuario,
  postEliminarUsuario
};