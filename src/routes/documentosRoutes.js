const express = require('express');
const router = express.Router();
const {
  getCatalogoDocumentos,
  postCambiarEstadoDocumento
} = require('../controllers/documentosController');
const {
  requireAuthenticatedUser,
  requireAdministratorRole
} = require('../middlewares/authMiddleware');

router.get(
  '/admin/documentos',
  requireAuthenticatedUser,
  requireAdministratorRole,
  getCatalogoDocumentos
);

router.post(
  '/admin/documentos/:id/estado',
  requireAuthenticatedUser,
  requireAdministratorRole,
  postCambiarEstadoDocumento
);

module.exports = router;