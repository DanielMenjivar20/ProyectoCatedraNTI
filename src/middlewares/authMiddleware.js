function esRolAuditor(rolNormalizado) {
  return rolNormalizado === 'auditor interno' || rolNormalizado === 'auditor';
}

function esRolResponsable(rolNormalizado) {
  return rolNormalizado.includes('responsable');
}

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

  if (esRolAuditor(rolActual)) {
    return res.redirect('/auditor/documentos');
  }

  if (esRolResponsable(rolActual)) {
    return res.redirect('/responsable/dashboard');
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

  if (esRolAuditor(rolActual)) {
    return res.redirect('/auditor/documentos');
  }

  if (esRolResponsable(rolActual)) {
    return res.redirect('/responsable/dashboard');
  }

  return res.redirect('/login');
}

function requireAuditorRole(req, res, next) {
  if (!req.session || !req.session.usuario) {
    return res.redirect('/login');
  }

  const rolActual = (req.session.usuario.rol || '').trim().toLowerCase();
  if (esRolAuditor(rolActual)) {
    return next();
  }

  if (rolActual === 'administrador') {
    return res.redirect('/admin/dashboard');
  }

  if (rolActual === 'usuario lector' || rolActual === 'lector') {
    return res.redirect('/lector/documentos');
  }

   if (esRolResponsable(rolActual)) {
    return res.redirect('/responsable/dashboard');
  }

  return res.redirect('/login');
}

function requireResponsableRole(req, res, next) {
  if (!req.session || !req.session.usuario) {
    return res.redirect('/login');
  }

  const rolActual = (req.session.usuario.rol || '').trim().toLowerCase();
  if (esRolResponsable(rolActual)) {
    return next();
  }

  if (rolActual === 'administrador') {
    return res.redirect('/admin/dashboard');
  }

  if (rolActual === 'usuario lector' || rolActual === 'lector') {
    return res.redirect('/lector/documentos');
  }

  if (esRolAuditor(rolActual)) {
    return res.redirect('/auditor/documentos');
  }

  return res.redirect('/login');
}

module.exports = {
  requireAuthenticatedUser,
  requireAdministratorRole,
  requireReaderRole,
  requireAuditorRole,
  requireResponsableRole,
};