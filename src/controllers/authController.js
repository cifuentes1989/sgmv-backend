const pool = require('../config/db');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

exports.login = async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ msg: 'Por favor ingrese correo y contraseña' });
  }

  try {
    const emailLimpio = email.trim().toLowerCase();
    const result = await pool.query(
      'SELECT * FROM usuarios WHERE LOWER(TRIM(email)) = $1',
      [emailLimpio]
    );
    
    if (result.rows.length === 0) {
      return res.status(400).json({ msg: 'Credenciales inválidas (Usuario no existe)' });
    }

    const user = result.rows[0];

    // CANDADO DE SEGURIDAD: Bloquea ingreso si el usuario fue desactivado
    if (user.activo === false) {
      return res.status(403).json({ msg: '🚫 Tu cuenta se encuentra inactiva. Comunícate con Administración.' });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(400).json({ msg: 'Credenciales inválidas (Contraseña incorrecta)' });
    }

    const userPayload = {
      id: user.id,
      nombre_completo: user.nombre_completo,
      nombre: user.nombre_completo,
      email: user.email,
      rol: user.rol,
      sede_id: user.sede_id
    };

    jwt.sign(
      { user: userPayload },
      process.env.JWT_SECRET || 'secreto',
      { expiresIn: '8h' },
      (err, token) => {
        if (err) throw err;
        res.json({ token, user: userPayload });
      }
    );

  } catch (err) {
    console.error('Error en login:', err.message);
    res.status(500).json({ msg: 'Error en el servidor' });
  }
};

exports.obtenerUsuario = async (req, res) => {
  try {
    if (!req.user) return res.status(401).json({ msg: 'No autorizado' });

    const result = await pool.query(
      'SELECT id, nombre_completo, email, rol, sede_id, COALESCE(activo, true) as activo FROM usuarios WHERE id = $1',
      [req.user.id]
    );

    if (result.rows.length === 0 || result.rows[0].activo === false) {
      return res.status(401).json({ msg: 'Usuario inactivo o no autorizado' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('Error obteniendo usuario:', err.message);
    res.status(500).json({ msg: 'Error en el servidor' });
  }
};