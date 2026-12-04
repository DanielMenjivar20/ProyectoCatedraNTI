const bcrypt = require('bcryptjs');
const { sql, poolPromise } = require('../config/db');

function obtenerRutaInicioPorRol(rol) {
  const rolNormalizado = (rol || '').trim().toLowerCase();
  if (rolNormalizado === 'administrador') {
    return '/admin/dashboard';
  }
  if (rolNormalizado === 'usuario lector' || rolNormalizado === 'lector') {
    return '/lector/documentos';
  }
  if (rolNormalizado === 'auditor interno' || rolNormalizado === 'auditor') {
    return '/auditor/documentos';
  }
   if (rolNormalizado.includes('responsable')) {
    return '/responsable/dashboard';
  }
  return '/login';
}

// Mostrar vista de Login
exports.renderLogin = (req, res) => {
  if (req.session.usuario) {
    return res.redirect(obtenerRutaInicioPorRol(req.session.usuario.rol));
  }
  res.render('login', { error: null, mensaje: req.query.mensaje || null });
};

// Procesar inicio de sesión (acepta UsuarioLogin o Correo, ej. administrador@gmail.com)
exports.login = async (req, res) => {
  const { usuario, password } = req.body;

  if (!usuario || !password) {
    return res.render('login', {
      error: 'Ingresá tu usuario o correo y tu contraseña.',
      mensaje: null,
    });
  }

  try {
    const pool = await poolPromise;
    const result = await pool
      .request()
      .input('identificador', sql.NVarChar(120), usuario.trim())
      .query(`
        SELECT u.IdUsuario, u.NombreCompleto, u.UsuarioLogin, u.Correo, u.PasswordHash, u.Activo, r.NombreRol
        FROM Usuarios u
        INNER JOIN Roles r ON u.IdRol = r.IdRol
        WHERE u.UsuarioLogin = @identificador OR u.Correo = @identificador
      `);

    const user = result.recordset[0];

    if (!user || !user.Activo) {
      console.warn('Login rechazado: usuario no encontrado o inactivo para:', usuario.trim());
      return res.render('login', {
        error: 'Usuario o contraseña incorrectos.',
        mensaje: null,
      });
    }

    const passwordValida = await bcrypt.compare(password, user.PasswordHash);
    if (!passwordValida) {
      console.warn('Login rechazado: bcrypt.compare devolvió false para:', user.Correo);
      return res.render('login', {
        error: 'Usuario o contraseña incorrectos.',
        mensaje: null,
      });
    }

    req.session.usuario = {
      id: user.IdUsuario,
      nombre: user.NombreCompleto,
      login: user.UsuarioLogin,
      correo: user.Correo,
      rol: user.NombreRol,
    };

    return res.redirect(obtenerRutaInicioPorRol(user.NombreRol));
  } catch (err) {
    console.error('Error en login:', err);
    return res.render('login', {
      error: 'Ocurrió un error al iniciar sesión.',
      mensaje: null,
    });
  }
};

// Mostrar vista de Registro de Usuario Lector
exports.renderRegistro = (req, res) => {
  if (req.session.usuario) {
    return res.redirect(obtenerRutaInicioPorRol(req.session.usuario.rol));
  }
  res.render('registro', { error: null });
};

// Procesar registro público (siempre asigna rol 'Usuario Lector')
exports.registrarLector = async (req, res) => {
  const { nombreCompleto, usuario, correo, password } = req.body;

  if (!nombreCompleto || !usuario || !correo || !password) {
    return res.render('registro', { error: 'Todos los campos son obligatorios.' });
  }

  try {
    const pool = await poolPromise;

    const existe = await pool
      .request()
      .input('usuario', sql.NVarChar(60), usuario.trim())
      .input('correo', sql.NVarChar(120), correo.trim())
      .query(`
        SELECT IdUsuario FROM Usuarios
        WHERE UsuarioLogin = @usuario OR Correo = @correo
      `);

    if (existe.recordset.length > 0) {
      return res.render('registro', {
        error: 'El usuario o correo electrónico ya está registrado.',
      });
    }

    const hash = await bcrypt.hash(password, 10);

    await pool
      .request()
      .input('nombreCompleto', sql.NVarChar(120), nombreCompleto.trim())
      .input('usuario', sql.NVarChar(60), usuario.trim())
      .input('correo', sql.NVarChar(120), correo.trim())
      .input('passwordHash', sql.NVarChar(255), hash)
      .query(`
        INSERT INTO Usuarios (NombreCompleto, UsuarioLogin, Correo, PasswordHash, IdRol, Activo)
        VALUES (
          @nombreCompleto,
          @usuario,
          @correo,
          @passwordHash,
          (SELECT IdRol FROM Roles WHERE NombreRol = 'Usuario Lector'),
          1
        )
      `);

    return res.redirect('/login?mensaje=Cuenta+de+lector+creada+correctamente.+Inicia+sesión.');
  } catch (err) {
    console.error('Error al registrar usuario lector:', err);
    return res.render('registro', {
      error: 'Error al registrar la cuenta. Intentá de nuevo.',
    });
  }
};

// Cerrar sesión (RF1)
exports.logout = (req, res) => {
  req.session.destroy(() => {
    res.redirect('/login');
  });
};