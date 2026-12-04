function renderizarVistaResponsable(req, res, vista, datos) {
  return res.render(vista, {
    usuario: req.session.usuario,
    mensaje: req.query.mensaje || null,
    error: req.query.error || null,
    ...datos,
  });
}

function redirigirConMensaje(res, ruta, mensaje) {
  return res.redirect(`${ruta}?mensaje=${encodeURIComponent(mensaje)}`);
}

function redirigirConError(res, ruta, error) {
  return res.redirect(`${ruta}?error=${encodeURIComponent(error)}`);
}

module.exports = { renderizarVistaResponsable, redirigirConMensaje, redirigirConError };
