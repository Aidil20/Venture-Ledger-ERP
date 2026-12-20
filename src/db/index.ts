import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const host = process.env['SQL_HOST'] ?? '';
    const isUnixSocket = host.startsWith('/');
    const portEnv = process.env['SQL_PORT'];
    const sslMode = process.env['SQL_SSL'];
    const useSsl =
      !isUnixSocket &&
      host.length > 0 &&
      host !== 'localhost' &&
      host !== '127.0.0.1' &&
      sslMode !== 'false';

    global._postgresPool = new Pool({
      host: host || undefined,
      port: !isUnixSocket && portEnv ? Number(portEnv) : undefined,
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      ssl: useSsl || sslMode === 'true' ? { rejectUnauthorized: true } : false,
      max: process.env['VERCEL'] ? 3 : 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
