import mysql from 'mysql2/promise';

let pool;

export function getPool() {
  if (!process.env.DB_HOST || !process.env.DB_USER) {
    throw new Error('DB_HOST and DB_USER must be configured in backend/.env.');
  }

  if (!pool) {
    pool = mysql.createPool({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_NAME || 'airin_db_v21',
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
    });
  }

  return pool;
}
