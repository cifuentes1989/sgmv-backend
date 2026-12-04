const pool = require('../config/db');
const bcrypt = require('bcryptjs');

// Auto-migración segura: garantiza que exista la columna 'activo' en usuarios sin intervención manual
const asegurarColumnaActivo = async () => {
  try {
    await pool.query(`ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS activo BOOLEAN DEFAULT true;`);
    await pool.query(`UPDATE usuarios SET activo = true WHERE activo IS NULL;`);
  } catch (err) {
    console.error("Aviso verificando columna activo:", err.message);
  }
};
asegurarColumnaActivo();

// --- 1. GESTIÓN DE USUARIOS ---

exports.crearUsuario = async (req, res) => {
  const { nombre_completo, email, password, rol, sede_id } = req.body;
  
  try {
    const salt = await bcrypt.genSalt(10);
    const passwordEncriptada = await bcrypt.hash(password, salt);
    const sedeLimpia = sede_id && String(sede_id).trim() !== '' ? Number(sede_id) : null;

    const newUser = await pool.query(
      `INSERT INTO usuarios (nombre_completo, email, password_hash, rol, sede_id, activo) 
       VALUES ($1, $2, $3, $4, $5, true) 
       RETURNING id, nombre_completo, email, rol, sede_id, activo`,
      [nombre_completo, email.trim().toLowerCase(), passwordEncriptada, rol, sedeLimpia]
    );
    
    res.json(newUser.rows[0]);
  } catch (err) { 
    console.error("❌ Error al crear usuario:", err.message); 
    res.status(500).json({ msg: 'Error al crear el usuario (verifique si el correo ya existe).', error: err.message }); 
  }
};

exports.obtenerUsuarios = async (req, res) => {
  try {
    const users = await pool.query(`
      SELECT u.id, u.nombre_completo, u.email, u.rol, u.sede_id, COALESCE(u.activo, true) as activo, s.nombre as nombre_sede 
      FROM usuarios u 
      LEFT JOIN sedes s ON u.sede_id = s.id 
      ORDER BY u.activo DESC, u.nombre_completo ASC
    `);
    res.json(users.rows);
  } catch (err) { 
    console.error(err); 
    res.status(500).json({ error: 'Error al obtener usuarios' }); 
  }
};

// NUEVO: Activar o Desactivar acceso de un usuario sin borrar su historial
exports.cambiarEstadoUsuario = async (req, res) => {
  const { id } = req.params;
  const { activo } = req.body;
  const adminActual = req.user || req.usuario || {};

  if (String(adminActual.id) === String(id) && activo === false) {
    return res.status(400).json({ msg: 'Por seguridad, no puedes desactivar tu propia cuenta de Administrador.' });
  }

  try {
    const result = await pool.query(
      `UPDATE usuarios SET activo = $1 WHERE id = $2 RETURNING id, nombre_completo, activo`,
      [Boolean(activo), id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ msg: 'Usuario no encontrado.' });
    }

    res.json({ msg: 'Estado actualizado correctamente', usuario: result.rows[0] });
  } catch (err) {
    console.error("Error cambiando estado de usuario:", err.message);
    res.status(500).json({ msg: 'Error al actualizar el estado del usuario.' });
  }
};

// NUEVO: Restablecer contraseña de cualquier usuario desde Administración
exports.cambiarPasswordUsuario = async (req, res) => {
  const { id } = req.params;
  const { nuevaPassword } = req.body;

  if (!nuevaPassword || nuevaPassword.trim().length < 5) {
    return res.status(400).json({ msg: 'La nueva contraseña debe tener al menos 5 caracteres.' });
  }

  try {
    const salt = await bcrypt.genSalt(10);
    const passwordEncriptada = await bcrypt.hash(nuevaPassword.trim(), salt);

    const result = await pool.query(
      `UPDATE usuarios SET password_hash = $1 WHERE id = $2 RETURNING id, nombre_completo`,
      [passwordEncriptada, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ msg: 'Usuario no encontrado.' });
    }

    res.json({ msg: `Contraseña actualizada con éxito para ${result.rows[0].nombre_completo}.` });
  } catch (err) {
    console.error("Error cambiando contraseña:", err.message);
    res.status(500).json({ msg: 'Error al restablecer la contraseña.' });
  }
};

// NUEVO: Cambiar rol o sede de un usuario existente
exports.actualizarRolSedeUsuario = async (req, res) => {
  const { id } = req.params;
  const { rol, sede_id } = req.body;
  const sedeLimpia = sede_id && String(sede_id).trim() !== '' ? Number(sede_id) : null;

  try {
    const result = await pool.query(
      `UPDATE usuarios SET rol = $1, sede_id = $2 WHERE id = $3 RETURNING id, nombre_completo, rol, sede_id`,
      [rol, sedeLimpia, id]
    );
    res.json({ msg: 'Usuario actualizado', usuario: result.rows[0] });
  } catch (err) {
    console.error("Error actualizando usuario:", err.message);
    res.status(500).json({ msg: 'Error al actualizar rol o sede.' });
  }
};

// --- 2. INFORMES Y ESTADÍSTICAS ---

exports.obtenerDatosInforme = async (req, res) => {
  const { fecha_inicio, fecha_fin, sede_id } = req.query;

  try {
    let condiciones = [];
    let params = [];

    if (fecha_inicio) {
      params.push(fecha_inicio);
      condiciones.push(`s.fecha_creacion >= $${params.length}::date`);
    }
    if (fecha_fin) {
      params.push(fecha_fin);
      condiciones.push(`s.fecha_creacion < ($${params.length}::date + INTERVAL '1 day')`);
    }
    if (sede_id && sede_id !== 'todas') {
      params.push(Number(sede_id));
      condiciones.push(`COALESCE(s.sede_id, v.sede_id) = $${params.length}`);
    }

    const whereClause = condiciones.length > 0 ? `WHERE ${condiciones.join(' AND ')}` : '';

    const porEstado = await pool.query(
      `SELECT s.estado, COUNT(*) as cantidad 
       FROM solicitudes s
       LEFT JOIN vehiculos v ON s.id_vehiculo = v.id
       ${whereClause}
       GROUP BY s.estado`,
      params
    );

    const porVehiculo = await pool.query(
      `SELECT v.placa, COUNT(*) as cantidad 
       FROM solicitudes s 
       JOIN vehiculos v ON s.id_vehiculo = v.id 
       ${whereClause}
       GROUP BY v.placa
       ORDER BY cantidad DESC`,
      params
    );
      
    res.json({
      porEstado: porEstado.rows,
      porVehiculo: porVehiculo.rows
    });
  } catch (err) { 
    console.error(err); 
    res.status(500).json({ error: 'Error generando informes' }); 
  }
};

// --- 3. HISTORIAL GLOBAL Y BANDEJA MULTI-SEDE DE ARCHIVO ---

exports.obtenerTodasSolicitudes = async (req, res) => {
  const usuarioAutenticado = req.user || req.usuario || {};
  let sedeEfectiva = req.query.sede_id;

  if (usuarioAutenticado.rol === 'Archivo' && usuarioAutenticado.sede_id) {
    sedeEfectiva = String(usuarioAutenticado.sede_id);
  }
  
  let query = `
    SELECT 
        s.*, 
        COALESCE(s.sede_id, v.sede_id) as sede_id,
        v.nombre as nombre_vehiculo, 
        v.placa as placa_vehiculo, 
        v.fuera_de_servicio,
        se.nombre as nombre_sede,
        u_cond.nombre_completo as nombre_conductor,
        u_tall.nombre_completo as nombre_tecnico,
        u_coor.nombre_completo as nombre_coordinador
    FROM solicitudes s
    LEFT JOIN vehiculos v ON s.id_vehiculo = v.id
    LEFT JOIN sedes se ON COALESCE(s.sede_id, v.sede_id) = se.id
    LEFT JOIN usuarios u_cond ON s.id_conductor_solicitante = u_cond.id
    LEFT JOIN usuarios u_tall ON s.id_tecnico_taller = u_tall.id
    LEFT JOIN usuarios u_coor ON s.id_coordinador_aprueba = u_coor.id
  `;
  
  let params = [];
  
  if (sedeEfectiva && sedeEfectiva !== 'todas' && sedeEfectiva !== 'null' && sedeEfectiva !== 'undefined') {
    query += ' WHERE COALESCE(s.sede_id, v.sede_id) = $1';
    params.push(Number(sedeEfectiva));
  }
  
  query += ' ORDER BY s.id DESC';

  try {
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) { 
    console.error("❌ Error en obtenerTodasSolicitudes:", err); 
    res.status(500).json({ error: 'Error al obtener historial de solicitudes' }); 
  }
};

exports.abrirCandadoDB = async (req, res) => {
  try {
    await pool.query(`
      ALTER TABLE usuarios DROP CONSTRAINT IF EXISTS usuarios_rol_check;
      ALTER TABLE usuarios ADD CONSTRAINT usuarios_rol_check CHECK (rol IN ('Admin', 'Coordinacion', 'Taller', 'Conductor', 'Archivo'));
    `);
    res.send("<h1 style='color:green; text-align:center; margin-top:50px;'>✅ ÉXITO TOTAL: La base de datos ya acepta el rol Archivo.</h1>");
  } catch (err) {
    res.send("<h1 style='color:red; text-align:center; margin-top:50px;'>❌ Error en la base de datos: " + err.message + "</h1>");
  }
};