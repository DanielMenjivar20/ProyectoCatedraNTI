const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');

router.get('/', (req, res) => res.redirect('/login'));
router.get('/login', authController.renderLogin);
router.post('/login', authController.login);

router.get('/registro', authController.renderRegistro);
router.post('/registro', authController.registrarLector);

router.get('/logout', authController.logout);

module.exports = router;