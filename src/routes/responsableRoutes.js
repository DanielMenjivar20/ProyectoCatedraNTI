const express = require('express');
const router = express.Router();
const { getDashboardResponsable, getHistorialResponsable } = require('../controllers/responsableController');
const {
  getProcesosResponsable,
  postCrearProceso,
  postEditarProceso,
  postEliminarProceso,
} = require('../controllers/responsableProcesosController');
const {
  getDocumentosResponsable,
  getDetalleDocumento,
  getArchivoDocumento,
  postCrearDocumento,
  postEditarDocumento,
  postEnviarARevision,
  postEliminarDocumento,
  postCrearNuevaVersion,
} = require('../controllers/responsableDocumentosController');
const { requireAuthenticatedUser, requireResponsableRole } = require('../middlewares/authMiddleware');
const { recibirArchivoDeDocumento } = require('../middlewares/uploadMiddleware');

const soloResponsable = [requireAuthenticatedUser, requireResponsableRole];

// Panel principal e historial
router.get('/responsable/dashboard', ...soloResponsable, getDashboardResponsable);
router.get('/responsable/historial', ...soloResponsable, getHistorialResponsable);

// Procesos del SGC
router.get('/responsable/procesos', ...soloResponsable, getProcesosResponsable);
router.post('/responsable/procesos', ...soloResponsable, postCrearProceso);
router.post('/responsable/procesos/:id/editar', ...soloResponsable, postEditarProceso);
router.post('/responsable/procesos/:id/eliminar', ...soloResponsable, postEliminarProceso);

// Documentos
router.get('/responsable/documentos', ...soloResponsable, getDocumentosResponsable);
router.post('/responsable/documentos', ...soloResponsable, recibirArchivoDeDocumento, postCrearDocumento);
router.get('/responsable/documentos/:id', ...soloResponsable, getDetalleDocumento);
router.get('/responsable/documentos/:id/archivo', ...soloResponsable, getArchivoDocumento);
router.post('/responsable/documentos/:id/editar', ...soloResponsable, recibirArchivoDeDocumento, postEditarDocumento);
router.post('/responsable/documentos/:id/nueva-version', ...soloResponsable, recibirArchivoDeDocumento, postCrearNuevaVersion);
router.post('/responsable/documentos/:id/enviar-revision', ...soloResponsable, postEnviarARevision);
router.post('/responsable/documentos/:id/eliminar', ...soloResponsable, postEliminarDocumento);

module.exports = router;
