# Database maintenance

## Tournament catalog (2026-12-24)

The catalog uses three tables. `tournaments` holds 63 editions, including ordered
division titles, rating dates, levels and optional division overrides.
`tournament_awards` and `tournament_rating_links` reference the edition ID.
The export merges those rows with reviewed TXT-only participants from
`data-source/event-decisions.json`, deduplicating by edition and player ID. See the
[editor and export guide](../docs/event-data.md). All three tables use RLS.
Browser roles can select the original five tournament columns. Administrative
notes, raw TXT labels and the new relations are restricted to maintenance.
The app still serves a static snapshot and requires no database password at build time.

The one-time bootstrap uses `python_files/event_store.py init --file <txt>`
with the original reconciliation archive and a matching database. Its default
operation backs up and previews. Only `--apply` takes the locks, executes
`migrations/20261222094355_tournament_catalog.sql`,
`migrations/20261222095337_support_top7_awards.sql`,
`migrations/20261222102249_simplify_tournament_catalog.sql` and the parameterized
`seed-tournaments.sql` in one transaction, and verifies the counts and grants.
It refuses a populated catalog. Do not run the DDL alone or repeat it on the
live project. The repository uses SQL transactions with local receipts rather
than the hosted CLI migration history. Keep database backups and receipts in
the ignored asset directory. This migration was tested in PGlite and verified
by a fresh live query and export.

On the live project, the first transaction imported 299 existing awards.
A separate reviewed transaction applied the top-seven constraint change and
`record-top7.sql` for three players in the 2023 winter competition. Its input
was one verified identity and title per player. It also appended those titles
to the legacy player profiles. Repeating the same data step changed zero rows.
The subsequent simplification migrated the populated catalog in a single
transaction. It checked the original table fingerprints, all groups and dates,
302 awards, 753 links including exchanges, and 741 participant entries before
commit. The retired lookup tables and view exist only in migration history.
The current seed and reviewed top-seven helper target the three-table schema.
The trigger function runs with caller privileges and checks membership on
both parent edits and child writes. For ongoing edits, use the table editor
or preview the importer with `--with-events` before applying and exporting.

For the Supabase shared pooler, an optional `SUPABASE_READ_POOLER_PORT=6543`
in the ignored local .env selects transaction mode for export and TXT previews.
It retains the host and TLS settings. Bootstrap and writes use the original URI.

## Observed state (2026-12-02)

The live PostgreSQL catalog and Data API were verified. The database contains
325 players, 85 teams, 289 player/team relationships, and 756 historical points.
Both migrations below were applied together in one transaction on 2026-12-02,
after a consistent backup. Full row-content hashes before and after were equal.

RLS is enabled on all four tables. Their existing public SELECT-only policies
were preserved. The anon and authenticated roles can SELECT, but cannot INSERT,
UPDATE, DELETE, TRUNCATE, REFERENCES, or TRIGGER these tables. SQL role probes
confirmed reads and rejected writes; service_role retains maintenance access.
The catalog was checked again after commit, and the browser's public key still
reads all four tables through the Data API.

OpenAPI describes these public tables used by this application:

| Table | Columns read or maintained here |
| --- | --- |
| players | id (bigint PK), created_at, name, nick_name, region, avatar_url, bio, current_elo, max_elo, last_active_date, achievements (jsonb), activity, grade, rank_change |
| teams | id (bigint PK), name |
| player_teams | id (bigint PK), player_id (FK players.id), team_id (FK teams.id) |
| elo_history | id (bigint PK), created_at, player_id (FK players.id), match_id (FK matches.id), old_elo, new_elo, change_val, date, source |

At that time the project also exposed tournaments, raw_matches, matches, and player_mappings.
The two December 2 migrations left them unchanged. The SQL catalog captured after
these migrations is in [schema-observed.json](schema-observed.json): it records
columns, defaults, constraints, indexes, policies, and grants for the four tables.
This is an observation at that time, not a complete database restore script.

Local execution evidence is ignored by Git under python_files/asset/:

- db_migration_20261202T075444020Z_before.json — consistent four-table backup.
- db_migration_20261202T075444020Z_catalog_before.json and catalog_after.json
  (with the same timestamp prefix) — catalog snapshots.
- db_migration_20261202T075444020Z_receipt.json — migration checksums, unchanged
  data hashes, role probes, and successful post-commit verification.

## Read-only verification

Install maintenance dependencies with pip install -r python_files/requirements.txt.
The ignored root .env holds SUPABASE_URL and SUPABASE_KEY. For catalog access,
add SUPABASE_DB_URL from the Supabase project's **Connect** PostgreSQL URI,
including its database password. A publishable key or secret API key cannot
substitute for this URI. Never put a database password in a VITE_ variable.

This checkout uses the project's session pooler because the direct endpoint is
not reachable from this network. The local URI enables sslmode=verify-full and
sets sslrootcert to the absolute path of supabase/certs/prod-ca-2021.crt. TLS
certificate and hostname verification succeeded. See [certificate details](certs/README.md).

Run from the repository root:

~~~sh
python python_files/audit_database.py --report python_files/asset/database_audit.json
~~~

This reports duplicate record IDs and, when SQL access exists, saves the actual
columns, constraints, indexes, RLS flags, policies, and grants using audit.sql.
The SQL connection is explicitly read-only. Without SUPABASE_DB_URL, the report
marks the catalog as unverified instead of inferring permissions from API reads.

Expected access for this read-only website: the public browser role may SELECT
the four presentation tables; it should not INSERT, UPDATE, or DELETE them.
Confirm both grants and RLS policies before further permission changes. The
maintenance key is server-side only. The applied migration keeps the verified
existing policies.

## Additive constraint migration

After reviewing the catalog and duplicate report, take a fresh backup of the
affected tables and run migrations/202612020001_incremental_constraints.sql
through the SQL editor or a database administrator connection:

~~~sh
psql "$SUPABASE_DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/migrations/202612020001_incremental_constraints.sql
~~~

The migration runs in one transaction. It briefly locks the affected tables for
writes, checks for duplicates, then reuses the existing player/team unique
constraint and adds unique indexes for trimmed team names and imported daily
history (source='import' AND match_id IS NULL). It adds leaderboard/history query
indexes too. If duplicates or lock
timeouts occur, the transaction fails without deleting or merging data.

It leaves existing RLS policies and grants unchanged. Run audit.sql again after
application to verify the indexes and access settings. The same-name player
problem cannot be solved by making names unique; player identity still requires
explicit mapping when ambiguous.

## Public read access migration

migrations/202612020002_public_read_access.sql enables RLS and removes excessive
write/DDL grants from anon and authenticated on these four tables. It preserves
the existing public SELECT policies and service_role grants. Verify the SELECT
policies against the target database before applying it elsewhere; it does not
create replacement policies.

~~~sh
psql "$SUPABASE_DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/migrations/202612020002_public_read_access.sql
~~~

The live application of both migrations used one outer transaction with table
locks, an in-transaction backup, and role/data checks before committing. The
individual commands above each use their migration's own transaction.

## Atomic imports and concurrency

The importer and rank backfill share a local process lock on macOS/Linux.
The database indexes additionally protect against duplicate inserts from other
machines after the migration is applied. They do not make the entire Python
import atomic. Keep one writer and resume partial imports using a fresh preview.

A future cross-table transaction would require a dedicated, restricted RPC or a
direct database import transaction, with identity mapping and row-version checks.
That should be designed against the verified catalog; a generic dynamic-SQL RPC
has not been exposed as a shortcut.

## Verification

npm test exercises the actual migrations in an embedded PostgreSQL engine:
repeat application, duplicate rejection, rollback on existing duplicates, and
preservation of match-linked history. It also executes the catalog audit query
and checks public reads, rejected public writes, and service_role maintenance
writes. These fixture tests are separate from the live verification recorded above.
