import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { migrate, openHafizeDb } from './hafize-db.ts';

const version = (db: DatabaseSync) => Number((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
const tables = (db: DatabaseSync) => (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((row) => row.name);
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe('SQLite migrations: a failed step never leaves a half-applied schema or loses data', () => {
  it('migrates a new database to the latest version and reopening it changes nothing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hz-db-')); dirs.push(dir);
    const path = join(dir, 'hafize.db');
    const first = openHafizeDb(path);
    const latest = version(first);
    const schema = tables(first);
    expect(latest).toBeGreaterThan(0);
    expect(schema.length).toBeGreaterThan(5);
    first.close();
    const again = openHafizeDb(path);
    expect(version(again)).toBe(latest);
    expect(tables(again)).toEqual(schema);
    again.close();
  });

  it('rolls back the failing step whole, keeps earlier steps and existing rows, and finishes once fixed', () => {
    const db = new DatabaseSync(':memory:');
    const good = ['CREATE TABLE notes (id TEXT PRIMARY KEY, body TEXT NOT NULL);'];
    expect(migrate(db, good)).toBe(1);
    db.prepare('INSERT INTO notes (id, body) VALUES (?, ?)').run('n1', 'Eskişehir notu');

    // Step 2 creates a table and then fails on its second statement.
    const broken = [...good, 'CREATE TABLE tags (id TEXT PRIMARY KEY); ALTER TABLE notes ADD COLUMN body TEXT;', 'CREATE TABLE later (id TEXT);'];
    expect(() => migrate(db, broken)).toThrow(/duplicate column/i);
    expect(version(db)).toBe(1);
    expect(tables(db)).toEqual(['notes']);
    expect(db.prepare('SELECT body FROM notes WHERE id = ?').get('n1')).toEqual({ body: 'Eskişehir notu' });
    expect(db.isTransaction).toBe(false);

    const fixed = [...good, 'CREATE TABLE tags (id TEXT PRIMARY KEY); ALTER TABLE notes ADD COLUMN tag TEXT;', 'CREATE TABLE later (id TEXT);'];
    expect(migrate(db, fixed)).toBe(3);
    expect(version(db)).toBe(3);
    expect(tables(db)).toEqual(['later', 'notes', 'tags']);
    expect(db.prepare('SELECT body, tag FROM notes WHERE id = ?').get('n1')).toEqual({ body: 'Eskişehir notu', tag: null });
  });

  it('keeps data on disk when a later migration fails and the server opens the file again', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hz-db-')); dirs.push(dir);
    const path = join(dir, 'hafize.db');
    const db = new DatabaseSync(path);
    migrate(db, ['CREATE TABLE notes (id TEXT PRIMARY KEY, body TEXT NOT NULL);']);
    db.prepare('INSERT INTO notes (id, body) VALUES (?, ?)').run('n1', 'kalıcı');
    expect(() => migrate(db, ['CREATE TABLE notes (id TEXT PRIMARY KEY, body TEXT NOT NULL);', 'INSERT INTO notes (id, body) VALUES (\'n2\', NULL);'])).toThrow(/NOT NULL/i);
    db.close();
    const reopened = new DatabaseSync(path);
    expect(version(reopened)).toBe(1);
    expect(reopened.prepare('SELECT id, body FROM notes').all()).toEqual([{ id: 'n1', body: 'kalıcı' }]);
    reopened.close();
  });

  it('does not touch a database written by a newer release (rollback deploy)', () => {
    const db = new DatabaseSync(':memory:');
    migrate(db, ['CREATE TABLE notes (id TEXT);', 'CREATE TABLE newer (id TEXT);']);
    expect(migrate(db, ['CREATE TABLE notes (id TEXT);'])).toBe(1);
    expect(version(db)).toBe(2);
    expect(tables(db)).toEqual(['newer', 'notes']);
  });
});
