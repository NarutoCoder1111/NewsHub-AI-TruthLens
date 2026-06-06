import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const { Pool } = pg;

const pool = new pg.Pool({
  user:     process.env.DB_USER     || 'postgres',
  host:     process.env.DB_HOST     || 'localhost',
  database: process.env.DB_NAME     || 'news',
  password: process.env.DB_PASSWORD || 'postgres@JBdb',
  port:     Number(process.env.DB_PORT) || 5432,
});

// Test connection
pool.connect()
  .then(c => { console.log('✅ PostgreSQL connected'); c.release(); })
  .catch(e => console.error('❌ PostgreSQL connection failed:', e.message));
  
export default pool;