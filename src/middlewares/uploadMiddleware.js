const fs = require('fs');
const path = require('path');
const multer = require('multer');

// Los archivos se guardan en uploads/documentos (la carpeta se crea sola) y en la base solo queda el nombre.
const CARPETA_ARCHIVOS = path.join(__dirname, '..', '..', 'uploads', 'documentos');
fs.mkdirSync(CARPETA_ARCHIVOS, { recursive: true });

const EXTENSIONES_PERMITIDAS = ['.pdf', '.docx'];
const TAMANO_MAXIMO_EN_BYTES = 10 * 1024 * 1024;

const almacenamientoEnDisco = multer.diskStorage({
  destination: (req, archivo, devolverResultado) => devolverResultado(null, CARPETA_ARCHIVOS),
  filename: (req, archivo, devolverResultado) => {
    const extension = path.extname(archivo.originalname).toLowerCase();
    devolverResultado(null, `${Date.now()}-${Math.round(Math.random() * 1e6)}${extension}`);
  },
});

const subirUnArchivo = multer({
  storage: almacenamientoEnDisco,
  limits: { fileSize: TAMANO_MAXIMO_EN_BYTES },
  fileFilter: (req, archivo, devolverResultado) => {
    const extension = path.extname(archivo.originalname).toLowerCase();
    if (EXTENSIONES_PERMITIDAS.includes(extension)) return devolverResultado(null, true);
    return devolverResultado(new Error('Solo se permiten archivos PDF o DOCX.'));
  },
}).single('archivo');

// El archivo es opcional: si no se envía, req.file queda indefinido.
function recibirArchivoDeDocumento(req, res, next) {
  subirUnArchivo(req, res, (error) => {
    if (!error) return next();
    const texto = error.code === 'LIMIT_FILE_SIZE' ? 'El archivo supera el límite de 10 MB.' : error.message;
    return res.redirect(`/responsable/documentos?error=${encodeURIComponent(texto)}`);
  });
}

function eliminarArchivoDelDisco(nombreArchivo) {
  if (!nombreArchivo) return;
  fs.unlink(path.join(CARPETA_ARCHIVOS, path.basename(nombreArchivo)), () => {});
}

module.exports = { recibirArchivoDeDocumento, eliminarArchivoDelDisco, CARPETA_ARCHIVOS };
