import 'dotenv/config';
import { getPool } from './src/config/database.js';

async function testConnection() {
  let pool;

  try {
    pool = getPool();

    const [rows] = await pool.query(
      'SELECT DATABASE() AS database_name, COUNT(*) AS total_supplier FROM water_suppliers'
    );

    console.log('Koneksi MySQL berhasil!');
    console.log(rows);
  } catch (error) {
    console.error('Koneksi MySQL gagal:', error.message);
  } finally {
    if (pool) await pool.end();
  }
}

testConnection();
