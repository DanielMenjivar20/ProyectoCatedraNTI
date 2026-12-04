const express = require('express');
const router = express.Router();
const {
  getCatalogoDocumentos,
  postCambiarEstadoDocumento,
  // [ACTUALIZADO - ADMIN] Se importan los controladores del detalle que ya existían pero no tenían ruta
  getDetalleDocumentoAdmin,
  getArchivoDocumentoAdmin,
  postResolverRevisionDocumento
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

// Detalle del documento (botones [Ver] y [Revisar] del catálogo y [Ver] del historial)
router.get(
  '/admin/documentos/:id',
  requireAuthenticatedUser,
  requireAdministratorRole,
  getDetalleDocumentoAdmin
);

// Archivo del documento: vista previa (PDF en el iframe) o descarga (?descargar=1)
router.get(
  '/admin/documentos/:id/archivo',
  requireAuthenticatedUser,
  requireAdministratorRole,
  getArchivoDocumentoAdmin
);

// Acciones de aprobación: Aprobar / No aprobar (formulario del detalle)
router.post(
  '/admin/documentos/:id/revision',
  requireAuthenticatedUser,
  requireAdministratorRole,
  postResolverRevisionDocumento
);

module.exports = router;