import pool from '../config/db.js';
import bcrypt from 'bcrypt';
import dotenv from 'dotenv';
dotenv.config();

async function createAdmin() {
  const email     = process.env.ADMIN_EMAIL;
  const password  = process.env.ADMIN_PASSWORD;
  const name      = process.env.ADMIN_NAME || 'NewsHub Admin';

  if (!email || !password) {
    console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD in .env');
    process.exit(1);
  }

  const hashedPassword = await bcrypt.hash(password, 12);
  const [firstName, ...rest] = name.split(' ');
  const lastName = rest.join(' ') || 'Admin';

  try {
    const existing = await pool.query(
      `SELECT id FROM users WHERE email = $1`, [email]
    );

    if (existing.rows.length > 0) {
      // Update existing user to admin
      await pool.query(
        `UPDATE users SET role='admin', password=$1 WHERE email=$2`,
        [hashedPassword, email]
      );
      console.log('✅ Existing user promoted to admin:', email);
    } else {
      // Create new admin
      await pool.query(
        `INSERT INTO users (first_name, last_name, email, password, role, email_verified)
         VALUES ($1, $2, $3, $4, 'admin', TRUE)`,
        [firstName, lastName, email, hashedPassword]
      );
      console.log('✅ Admin created:', email);
    }
  } catch (err) {
    console.error('❌ Error:', err.message);
  } finally {
    process.exit(0);
  }
}

createAdmin();