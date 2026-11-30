const express = require('express');
const router = express.Router();
const {
  getDocumentosAprobados,
  verDocumentoAprobado,
} = require('../controllers/lectorController');
const {
  requireAuthenticatedUser,
  requireReaderRole,
} = require('../middlewares/authMiddleware');

// Vista principal del Usuario Lector: solo documentos aprobados
router.get(
  '/lector/documentos',
  requireAuthenticatedUser,
  requireReaderRole,
  getDocumentosAprobados
);

// Vista de detalle de solo lectura para un documento aprobado
router.get(
  '/lector/documentos/:id',
  requireAuthenticatedUser,
  requireReaderRole,
  verDocumentoAprobado
);

module.exports = router;