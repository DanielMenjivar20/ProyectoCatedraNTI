const express = require('express');
const router = express.Router();
const {
  getDocumentosHistorialAuditor,
  verVersionAuditor, getArchivoVersionAuditor,
} = require('../controllers/auditorController');
const {
  requireAuthenticatedUser,
  requireAuditorRole,
} = require('../middlewares/authMiddleware');

// Vista principal del Auditor Interno: documentos e historial (solo lectura)
router.get(
  '/auditor/documentos',
  requireAuthenticatedUser,
  requireAuditorRole,
  getDocumentosHistorialAuditor
);

// Detalle de una versión de un documento (solo lectura)
router.get(
  '/auditor/documentos/:id',
  requireAuthenticatedUser,
  requireAuditorRole,
  verVersionAuditor
);

// Archivo de una versión (vista previa del PDF o descarga)
router.get(
  '/auditor/documentos/:id/archivo',
  requireAuthenticatedUser,
  requireAuditorRole,
  getArchivoVersionAuditor
);

module.exports = router;
