const express = require('express');
const router = express.Router();
const {
  getHistorial,
  postCorregirHistorial
} = require('../controllers/historialController');
const { requireAuthenticatedUser } = require('../middlewares/authMiddleware');

router.get('/historial', requireAuthenticatedUser, getHistorial);
router.get('/admin/historial', requireAuthenticatedUser, getHistorial);
router.post('/historial/:id/corregir', requireAuthenticatedUser, postCorregirHistorial);

module.exports = router;