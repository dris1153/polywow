import { describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { migrate, openDatabase } from './database';

const version = (db: DatabaseSync) => (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;

describe('migrations', () => {
  it('creates schema and is idempotent', () => {
    const db = openDatabase(':memory:');
    const before = version(db);
    expect(before).toBeGreaterThan(0);
    migrate(db);
    expect(version(db)).toBe(before);
    db.prepare("INSERT INTO engine_state (env, key, value) VALUES ('demo', 'k', 'v')").run();
    expect(() => db.prepare("INSERT INTO engine_state (env, key, value) VALUES ('paper', 'k', 'v')").run()).toThrow();
  });

  it('rolls back a failing migration and keeps the previous version', () => {
    const db = new DatabaseSync(':memory:');
    migrate(db, ['CREATE TABLE a (id INTEGER)']);
    expect(() => migrate(db, ['CREATE TABLE a (id INTEGER)', 'CREATE TABLE b (id INTEGER); BAD SQL'])).toThrow();
    expect(version(db)).toBe(1);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'b'").get()).toBeUndefined();
  });

  it('refuses to run against a schema newer than the app', () => {
    const db = new DatabaseSync(':memory:');
    migrate(db, ['CREATE TABLE a (id INTEGER)', 'CREATE TABLE b (id INTEGER)']);
    expect(() => migrate(db, ['CREATE TABLE a (id INTEGER)'])).toThrow(/newer/);
  });
});
