const express = require('express');
const router = express.Router();
const {
  getGestionUsuarios,
  postCrearUsuario,
  postEditarUsuario,
  postEliminarUsuario
} = require('../controllers/usuariosController');
const {
  requireAuthenticatedUser,
  requireAdministratorRole
} = require('../middlewares/authMiddleware');

router.get(
  '/admin/usuarios',
  requireAuthenticatedUser,
  requireAdministratorRole,
  getGestionUsuarios
);

router.post(
  '/admin/usuarios',
  requireAuthenticatedUser,
  requireAdministratorRole,
  postCrearUsuario
);

router.post(
  '/admin/usuarios/:id/editar',
  requireAuthenticatedUser,
  requireAdministratorRole,
  postEditarUsuario
);

router.post(
  '/admin/usuarios/:id/eliminar',
  requireAuthenticatedUser,
  requireAdministratorRole,
  postEliminarUsuario
);

module.exports = router;