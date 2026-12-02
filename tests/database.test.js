import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const migration = await readFile(new URL('../supabase/migrations/202612020001_incremental_constraints.sql', import.meta.url), 'utf8')
const audit = await readFile(new URL('../supabase/audit.sql', import.meta.url), 'utf8')
const readAccessMigration = await readFile(new URL('../supabase/migrations/202612020002_public_read_access.sql', import.meta.url), 'utf8')

async function database() {
  const db = new PGlite()
  await db.exec(
    'CREATE TABLE players(id bigint PRIMARY KEY, current_elo integer, activity integer);' +
    'CREATE TABLE teams(id bigint PRIMARY KEY, name text NOT NULL);' +
    'CREATE TABLE player_teams(id bigint PRIMARY KEY, player_id bigint REFERENCES players, team_id bigint REFERENCES teams);' +
    'CREATE TABLE elo_history(id bigint PRIMARY KEY, player_id bigint REFERENCES players, date date NOT NULL, source text, match_id bigint);' +
    "INSERT INTO players VALUES (1,500,80); INSERT INTO teams VALUES (1,'Team A');"
  )
  return db
}

test('migration preserves data and is repeatable; unique constraints protect imports only', async () => {
  const db = await database()
  try {
    await db.exec(migration)
    await db.exec(migration)
    await db.exec("INSERT INTO player_teams VALUES (1,1,1); INSERT INTO elo_history VALUES (1,1,'2026-01-01','import',null);")
    await assert.rejects(db.exec('INSERT INTO player_teams VALUES (2,1,1)'), /unique/)
    await assert.rejects(db.exec("INSERT INTO elo_history VALUES (2,1,'2026-01-01','import',null)"), /unique/)
    await assert.rejects(db.exec("INSERT INTO teams VALUES (2,' Team A ')"), /unique/)
    await db.exec("INSERT INTO elo_history VALUES (3,1,'2026-01-01','match',7), (4,1,'2026-01-01','match',8);")
    assert.equal((await db.query('SELECT * FROM elo_history')).rows.length, 3)
    await db.exec('CREATE ROLE anon; GRANT SELECT ON players TO PUBLIC')
    const result = (await db.query(audit)).rows[0].jsonb_build_object
    assert.equal(result.tables.length, 4)
    assert.equal(result.tables.every(t => t.rls_enabled === false), true) // Migration leaves existing RLS untouched.
    assert.ok(result.indexes.some(i => i.indexname === 'dq_history_import_daily_unique'))
    const anonymous = result.effective_access.find(row => row.table === 'players' && row.role === 'anon')
    assert.equal(anonymous.select, true) // Include inherited PUBLIC privileges.
    assert.equal(anonymous.insert, false)
  } finally { await db.close() }
})

test('existing duplicates abort the entire migration without deleting records', async () => {
  const db = await database()
  try {
    await db.exec('INSERT INTO player_teams VALUES (1,1,1),(2,1,1)')
    await assert.rejects(db.exec(migration), /Duplicate player\/team/)
    await db.exec('ROLLBACK')
    assert.equal((await db.query('SELECT * FROM player_teams')).rows.length, 2)
    assert.equal((await db.query("SELECT * FROM pg_indexes WHERE indexname LIKE 'dq_%'")).rows.length, 0)
  } finally { await db.close() }
})

test('public access migration preserves reads and maintenance writes, denies client writes', async () => {
  const db = await database()
  try {
    await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS')
    for (const table of ['players', 'teams', 'player_teams', 'elo_history']) {
      await db.exec('GRANT ALL ON ' + table + ' TO anon, authenticated, service_role')
      await db.exec('CREATE POLICY public_read ON ' + table + ' FOR SELECT TO PUBLIC USING (true)')
    }
    await db.exec(readAccessMigration)
    await db.exec(readAccessMigration)
    const catalog = (await db.query(audit)).rows[0].jsonb_build_object
    assert.equal(catalog.tables.every(t => t.rls_enabled), true)
    for (const access of catalog.effective_access) {
      assert.equal(access.select, true)
      for (const operation of ['insert', 'update', 'delete']) {
        assert.equal(access[operation], access.role === 'service_role')
      }
    }
    for (const role of ['anon', 'authenticated']) {
      await db.exec('SET ROLE ' + role)
      assert.equal((await db.query('SELECT * FROM players')).rows.length, 1)
      await assert.rejects(db.exec('UPDATE players SET current_elo=999 WHERE id=1'), /permission denied/)
      await assert.rejects(db.exec('TRUNCATE players CASCADE'), /permission denied/)
      await db.exec('RESET ROLE')
    }
    assert.equal((await db.query('SELECT current_elo FROM players WHERE id=1')).rows[0].current_elo, 500)
    await db.exec('SET ROLE service_role')
    await db.exec('UPDATE players SET current_elo=501 WHERE id=1')
    await db.exec('RESET ROLE')
    assert.equal((await db.query('SELECT current_elo FROM players WHERE id=1')).rows[0].current_elo, 501)
  } finally { await db.close() }
})
