-- Read-only catalog audit. Run using a database owner/administrator connection.
WITH target_tables AS (
  SELECT c.oid, n.nspname AS schema, c.relname AS name,
         c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname IN ('players', 'teams', 'player_teams', 'elo_history')
    AND c.relkind = 'r'
)
SELECT jsonb_build_object(
  'tables', (SELECT jsonb_agg(to_jsonb(t) - 'oid') FROM target_tables t),
  'columns', (
    SELECT jsonb_agg(jsonb_build_object(
      'table', table_name, 'name', column_name, 'type', data_type,
      'nullable', is_nullable, 'default', column_default, 'identity', is_identity))
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name IN (SELECT name FROM target_tables)
  ),
  'constraints', (
    SELECT jsonb_agg(jsonb_build_object(
      'table', t.name, 'name', c.conname, 'definition', pg_get_constraintdef(c.oid)))
    FROM pg_constraint c JOIN target_tables t ON c.conrelid = t.oid
  ),
  'indexes', (
    SELECT jsonb_agg(to_jsonb(i)) FROM pg_indexes i
    WHERE schemaname = 'public' AND tablename IN (SELECT name FROM target_tables)
  ),
  'policies', (
    SELECT jsonb_agg(to_jsonb(p)) FROM pg_policies p
    WHERE schemaname = 'public' AND tablename IN (SELECT name FROM target_tables)
  ),
  'grants', (
    SELECT jsonb_agg(jsonb_build_object(
      'table', table_name, 'role', grantee, 'privilege', privilege_type))
    FROM information_schema.table_privileges
    WHERE table_schema = 'public' AND table_name IN (SELECT name FROM target_tables)
  ),
  'effective_access', (
    SELECT jsonb_agg(jsonb_build_object(
      'table', t.name, 'role', r.rolname,
      'select', has_table_privilege(r.oid, t.oid, 'SELECT'),
      'insert', has_table_privilege(r.oid, t.oid, 'INSERT'),
      'update', has_table_privilege(r.oid, t.oid, 'UPDATE'),
      'delete', has_table_privilege(r.oid, t.oid, 'DELETE')))
    FROM target_tables t CROSS JOIN pg_roles r
    WHERE r.rolname IN ('anon', 'authenticated', 'service_role')
  )
);
