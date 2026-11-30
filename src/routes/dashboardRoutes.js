const express = require('express');
const router = express.Router();
const { getAdministradorDashboard } = require('../controllers/dashboardController');
const {
  requireAuthenticatedUser,
  requireAdministratorRole
} = require('../middlewares/authMiddleware');

router.get(
  '/admin/dashboard',
  requireAuthenticatedUser,
  requireAdministratorRole,
  getAdministradorDashboard
);

module.exports = router;