function requireAuthenticatedUser(req, res, next) {
  if (!req.session || !req.session.usuario) {
    return res.redirect('/login');
  }
  return next();
}

function requireAdministratorRole(req, res, next) {
  if (!req.session || !req.session.usuario) {
    return res.redirect('/login');
  }

  const rolActual = (req.session.usuario.rol || '').trim().toLowerCase();
  if (rolActual === 'administrador') {
    return next();
  }

  if (rolActual === 'usuario lector' || rolActual === 'lector') {
    return res.redirect('/lector/documentos');
  }

  return res.redirect('/login');
}

function requireReaderRole(req, res, next) {
  if (!req.session || !req.session.usuario) {
    return res.redirect('/login');
  }

  const rolActual = (req.session.usuario.rol || '').trim().toLowerCase();
  if (rolActual === 'usuario lector' || rolActual === 'lector') {
    return next();
  }

  if (rolActual === 'administrador') {
    return res.redirect('/admin/dashboard');
  }

  return res.redirect('/login');
}

module.exports = {
  requireAuthenticatedUser,
  requireAdministratorRole,
  requireReaderRole
};