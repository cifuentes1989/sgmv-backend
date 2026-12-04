const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const adminController = require('../controllers/adminController');

// Verificación de seguridad:
if (!adminController) {
    console.error("❌ ERROR: adminController no se importó correctamente.");
}

// Candado extra: verifica que solo el rol 'Admin' pueda gestionar usuarios
const soloAdmin = (req, res, next) => {
    const usuario = req.user || req.usuario;
    if (!usuario || usuario.rol !== 'Admin') {
        return res.status(403).json({ msg: 'Acceso denegado: Se requieren permisos de Administrador.' });
    }
    next();
};

// Candado para rutas compartidas entre Admin y Archivo
const adminOArchivo = (req, res, next) => {
    const usuario = req.user || req.usuario;
    if (!usuario || !['Admin', 'Archivo'].includes(usuario.rol)) {
        return res.status(403).json({ msg: 'Acceso denegado.' });
    }
    next();
};

// Rutas base: /api/admin/...
router.post('/usuarios', authMiddleware, soloAdmin, adminController.crearUsuario);
router.get('/usuarios', authMiddleware, soloAdmin, adminController.obtenerUsuarios);
router.put('/usuarios/:id/estado', authMiddleware, soloAdmin, adminController.cambiarEstadoUsuario);
router.put('/usuarios/:id/password', authMiddleware, soloAdmin, adminController.cambiarPasswordUsuario);
router.put('/usuarios/:id/rol-sede', authMiddleware, soloAdmin, adminController.actualizarRolSedeUsuario);

router.get('/informes/datos', authMiddleware, soloAdmin, adminController.obtenerDatosInforme);
router.get('/solicitudes/todas', authMiddleware, adminOArchivo, adminController.obtenerTodasSolicitudes);

// Ruta de mantenimiento para verificar restricción de roles en BD (protegida)
router.get('/desbloquear', authMiddleware, soloAdmin, adminController.abrirCandadoDB);

module.exports = router;