import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { runner } from 'node-pg-migrate';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll } from 'vitest';

export function checkoutTestDatabase(...services: Array<'order' | 'user' | 'payment'>) {
  const dbName = 'checkout_test_' + randomUUID().replaceAll('-', '');
  let admin: Client;
  let db: DataSource;
  let created = false;

  beforeAll(async () => {
    const connectionString = process.env.CHECKOUT_TEST_DATABASE_URL;
    if (!connectionString) throw new Error('Set CHECKOUT_TEST_DATABASE_URL to run the isolated PostgreSQL suite');
    const url = new URL(connectionString);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.search) {
      throw new Error('Use a local PostgreSQL test instance without URL overrides');
    }
    admin = new Client({ connectionString });
    await admin.connect();
    await admin.query('CREATE DATABASE ' + dbName);
    created = true;
    url.pathname = '/' + dbName;
    db = await new DataSource({ type: 'postgres', url: url.href, synchronize: false }).initialize();
    await db.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp" SCHEMA pg_catalog');
    for (const service of services) {
      const schema = 'schema_' + service;
      await db.query('CREATE SCHEMA ' + schema);
      await runner({
        databaseUrl: url.href, dir: 'migrations/' + service + '-service', migrationsTable: 'pgmigrations',
        schema, migrationsSchema: schema, direction: 'up',
      });
    }
  }, 30000);

  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
    try {
      if (created) await admin.query('DROP DATABASE ' + dbName);
    } finally {
      await admin?.end();
    }
  }, 15000);

  return () => db;
}
