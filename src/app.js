const express = require('express');
const path = require('path');
const session = require('express-session');
require('dotenv').config();

require('./config/db');
const authRoutes = require('./routes/authRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const lectorRoutes = require('./routes/lectorRoutes');
const usuariosRoutes = require('./routes/usuariosRoutes');
const documentosRoutes = require('./routes/documentosRoutes');
const historialRoutes = require('./routes/historialRoutes');
const auditorRoutes = require('./routes/auditorRoutes');
const responsableRoutes = require('./routes/responsableRoutes');

const app = express();

// Motor de plantillas EJS
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Middlewares
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// Sesiones (debe ir antes de las rutas que usan req.session)
app.use(
  session({
    secret: process.env.SESSION_SECRET || 'sgc_nti104_secreto',
    resave: false,
    saveUninitialized: false,
  })
);

// Rutas del sistema
app.use('/', authRoutes);
app.use('/', dashboardRoutes);
app.use('/', lectorRoutes);
app.use('/', usuariosRoutes);
app.use('/', documentosRoutes);
app.use('/', historialRoutes);
app.use('/', auditorRoutes);
app.use('/', responsableRoutes);

// Ruta temporal de dashboard para comprobar sesión
app.get('/dashboard', (req, res) => {
  if (!req.session.usuario) return res.redirect('/login');
  res.send(
    `Bienvenido ${req.session.usuario.nombre} (${req.session.usuario.rol}) — <a href="/logout">Cerrar sesión</a>`
  );
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Servidor corriendo en http://localhost:${PORT}`);
});
