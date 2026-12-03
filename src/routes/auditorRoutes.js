const express = require('express');
const router = express.Router();
const {
  getDocumentosHistorialAuditor,
  verVersionAuditor,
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

module.exports = router;
