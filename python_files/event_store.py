"""Maintain tournament data in Supabase. No browser keys, no player writes."""
import argparse
from collections import defaultdict
from contextlib import contextmanager
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import tempfile
from threading import Timer
import time

from migrate_old_data import HONORS, SCRIPT_DIR, local_import_lock, load_elo_txt, normalize_player, identity
from reconcile_events import add_reviewed_participants, reconcile

ROOT = SCRIPT_DIR.parent
ASSETS = SCRIPT_DIR / 'asset'
PUBLIC = ROOT / 'public/data/events.json'
DECISIONS = ROOT / 'data-source/event-decisions.json'
MIGRATION = ROOT / 'supabase/migrations/20261222094355_tournament_catalog.sql'
PLACEMENTS = ROOT / 'supabase/migrations/20261222095337_support_top7_awards.sql'
COMPACT = ROOT / 'supabase/migrations/20261222102249_simplify_tournament_catalog.sql'
SEED = ROOT / 'supabase/seed-tournaments.sql'
ORIGINAL = ('players', 'teams', 'player_teams', 'elo_history', 'matches', 'raw_matches', 'player_mappings')
KINDS = list(HONORS.values())
LEVELS = [
    dict(id='a', label='A级', order=1, tone='amber'),
    dict(id='b', label='B级', order=2, tone='blue'),
    dict(id='c', label='C级', order=3, tone='teal'),
]
PARTICIPANTS = """
    SELECT m.tournament_id, p.id AS player_id, p.name AS player_name, p.region,
           array_agg(DISTINCT m.method ORDER BY m.method) AS evidence
    FROM (
        SELECT l.tournament_id, h.player_id, l.method
        FROM public.tournament_rating_links l JOIN public.elo_history h ON h.id=l.history_id
        WHERE l.tournament_id IS NOT NULL
        UNION ALL
        SELECT tournament_id, player_id, 'award' FROM public.tournament_awards
    ) m JOIN public.players p ON p.id=m.player_id
    GROUP BY m.tournament_id, p.id
"""


def connect(*, snapshot=False):
    import psycopg
    from dotenv import dotenv_values
    from psycopg.conninfo import conninfo_to_dict
    from psycopg.rows import dict_row
    config = dotenv_values(ROOT / '.env')
    url = os.getenv('SUPABASE_DB_URL') or config.get('SUPABASE_DB_URL')
    if not url:
        raise ValueError('缺少 SUPABASE_DB_URL')
    options = {}
    port = os.getenv('SUPABASE_READ_POOLER_PORT') or config.get('SUPABASE_READ_POOLER_PORT')
    if snapshot and port:
        if port not in ('5432', '6543') or not conninfo_to_dict(url).get('host', '').endswith('.pooler.supabase.com'):
            raise ValueError('SUPABASE_READ_POOLER_PORT 仅支持 Supabase 共享连接池的 5432 或 6543')
        options['port'] = port
    return psycopg.connect(url, connect_timeout=12, row_factory=dict_row, prepare_threshold=None,
                           application_name='dq_event_store', keepalives_idle=15,
                           keepalives_interval=5, keepalives_count=3, **options)


def read_only(db):
    db.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY')


@contextmanager
def read_snapshot(timeout=25):
    # A local TCP proxy can keep acknowledging a dead upstream. Bound only
    # read-only snapshots; disconnecting a writer during COMMIT is unsafe.
    with connect(snapshot=True) as db, socket.socket(fileno=os.dup(db.fileno())) as sock:
        def disconnect():
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
        timer = Timer(timeout, disconnect)
        timer.start()
        try:
            read_only(db)
            yield db
        finally:
            timer.cancel()


@contextmanager
def snapshot_reader(small_batches, *, check_access=False):
    """Retry large reads on short connections sharing one PostgreSQL snapshot."""
    from psycopg import sql
    with read_snapshot(150 if small_batches else 25) as db:
        if check_access:
            verify_access(db)
        if small_batches:
            token = db.execute('SELECT pg_export_snapshot() AS token').fetchone()['token']
            use_snapshot = sql.SQL('SET TRANSACTION SNAPSHOT {}').format(sql.Literal(token))

        def rows(query, size=None):
            if not small_batches or size is None:
                return db.execute(query).fetchall()
            # Every paged SELECT must have a unique, deterministic ORDER BY.
            result = []
            while True:
                with read_snapshot(15) as reader:
                    reader.execute(use_snapshot)
                    page = reader.execute(query + ' LIMIT %s OFFSET %s', (size, len(result))).fetchall()
                result.extend(page)
                if len(page) < size:
                    return result
        yield rows


def backup_rows(db, query, size=24):
    # Paginate the full pre-migration backup on a session connection.
    with db.cursor(name='dq_catalog_rows') as cur:
        cur.execute(query)
        while True:
            rows = cur.fetchmany(size)
            yield from rows
            if len(rows) < size:
                return


def save_private(name, data):
    ASSETS.mkdir(exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    path = ASSETS / f'{name}_{stamp}.json'
    with path.open('x', encoding='utf8') as f:
        if hasattr(os, 'fchmod'):
            os.fchmod(f.fileno(), 0o600)
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.flush()
        os.fsync(f.fileno())
    return path


def fingerprints(db):
    # All table names are fixed here, never supplied by the user.
    exprs = [f"(SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) ORDER BY id)::text, '[]'),'UTF8')),'hex') FROM public.{t} r) AS {t}"
             for t in ORIGINAL]
    return db.execute('SELECT ' + ','.join(exprs)).fetchone()


def jsonb_order(value):
    # PostgreSQL jsonb serializes object keys by byte length and then bytes.
    if isinstance(value, dict):
        return {k: jsonb_order(value[k]) for k in sorted(value, key=lambda k: (len(k.encode()), k))}
    if isinstance(value, list):
        return [jsonb_order(item) for item in value]
    return value


def backup(db, previous=None):
    hashes = fingerprints(db)
    if db.execute('SELECT EXISTS(SELECT FROM public.tournaments) AS used').fetchone()['used']:
        raise ValueError('已有赛事，停止初始化。维护现有记录请使用 export。')
    if previous:
        path = Path(previous)
        snapshot = json.loads(path.read_text(encoding='utf8'))
        for table in ORIGINAL:
            raw = json.dumps(jsonb_order(snapshot[table]), ensure_ascii=False).encode()
            if hashlib.sha256(raw).hexdigest() != hashes[table] or snapshot['tournaments']:
                raise ValueError(f'备份与当前数据库不一致 {table}')
        print('已逐表校验备份', path, flush=True)
        return snapshot, hashes, path
    snapshot = {}
    for table in (*ORIGINAL, 'tournaments'):
        snapshot[table] = [r['item'] for r in backup_rows(db,
            f'SELECT to_jsonb(t) AS item FROM public.{table} t ORDER BY id')]
    if snapshot['tournaments']:
        raise ValueError('已有赛事，停止初始化。维护现有记录请使用 export。')
    path = save_private('tournaments_before', snapshot)
    print('已备份', path, flush=True)
    return snapshot, hashes, path


def validate(catalog):
    # Use the same rules as the website, before replacing any published file.
    subprocess.run(['node', '--input-type=module', '-e', """
        import { readFileSync } from 'node:fs'
        import { validateEventCatalog } from './src/data/events.js'
        validateEventCatalog(JSON.parse(readFileSync(0, 'utf8')))
    """], cwd=ROOT, input=json.dumps(catalog, ensure_ascii=False), text=True, check=True)


def seed_payload(catalog, decisions):
    if catalog.get('levels') or any(e.get('levelId') or e.get('divisionLevels') for e in catalog['events']):
        raise ValueError('此初始化仅支持首次迁移的未分级目录')
    by_id = {e['id']: e for e in decisions['events']}
    events = []
    for e in catalog['events']:
        row = {k: e[k] for k in ('id', 'legacyIds', 'title', 'series', 'date', 'endDate', 'ratingDates',
                                'awardTitles', 'sources', 'awards')}
        original = by_id[e['id']]
        events.append(dict(row, labels=original['labels'], note=original.get('note')))
    return {'events': events, 'links': catalog['ratingLinks'] +
            [dict(row, method='exchange') for row in catalog['exchangeRatings']]}


def counts(catalog):
    events = catalog['events']
    return dict(events=len(events), divisions=sum(len(e['awardTitles']) for e in events),
                dates=sum(len(e['ratingDates']) for e in events), awards=sum(len(e['awards']) for e in events),
                links=len(catalog['ratingLinks']), exchanges=len(catalog['exchangeRatings']))


def initialize(args):
    from psycopg.types.json import Jsonb
    with connect() as db:
        read_only(db)
        snapshot, hashes, path = backup(db, args.backup)
    decisions = json.loads(DECISIONS.read_text(encoding='utf8'))
    catalog, report = reconcile(load_elo_txt(args.file), snapshot, decisions)
    validate(catalog)
    published = json.loads(PUBLIC.read_text(encoding='utf8'))
    published.pop('awardSource', None)
    if catalog != published:
        raise ValueError('TXT、线上记录与待迁移发布文件不一致，停止初始化')
    payload = seed_payload(catalog, decisions)
    print('首次迁移预览', counts(catalog), report['summary'], flush=True)
    if not args.apply:
        return
    with connect() as db:
        db.execute("SET LOCAL lock_timeout = '4s'; SET LOCAL statement_timeout = '20s'; "
                   "SET LOCAL idle_in_transaction_session_timeout = '30s'")
        # Upload the seed before taking locks. It is private to this transaction.
        db.execute('CREATE TEMP TABLE dq_seed(doc jsonb NOT NULL) ON COMMIT DROP')
        db.execute('INSERT INTO pg_temp.dq_seed VALUES (%s)', (Jsonb(payload),))
        db.execute('LOCK TABLE public.tournaments IN ACCESS EXCLUSIVE MODE')
        db.execute('LOCK TABLE public.players, public.elo_history IN SHARE MODE')
        if db.execute('SELECT EXISTS(SELECT FROM public.tournaments) AS used').fetchone()['used'] or fingerprints(db) != hashes:
            raise ValueError('备份后数据变化，停止迁移')
        db.execute(MIGRATION.read_text(encoding='utf8'))
        db.execute(PLACEMENTS.read_text(encoding='utf8'))
        db.execute(COMPACT.read_text(encoding='utf8'))
        actual = db.execute(SEED.read_text(encoding='utf8').replace('$1::jsonb','(SELECT doc FROM pg_temp.dq_seed)')).fetchone()
        if actual != counts(catalog):
            raise ValueError(f'行数不符，回滚迁移 {actual}')
        checked = db.execute(f"""
            SELECT count(*) AS participants, count(DISTINCT player_id) AS players,
                   (SELECT count(DISTINCT history_id) FROM public.tournament_rating_links
                     WHERE tournament_id IS NOT NULL) AS points
            FROM ({PARTICIPANTS}) AS roster
        """).fetchone()
        # Label-only participants come from the review file, not the two SQL relations.
        stored = [p for e in catalog['events'] for p in e['participants'] if p['evidence'] != ['updateLabel']]
        if checked != dict(participants=len(stored), players=len({p['playerId'] for p in stored}),
                           points=report['summary']['linkedHistoryPoints']) or fingerprints(db) != hashes:
            raise ValueError('原表内容或衍生记录不符，回滚迁移')
        verify_access(db)
    receipt = save_private('tournaments_receipt', dict(backup=path.name, original=hashes, rows=actual,
                            checked=checked, checksums={p.name: hashlib.sha256(p.read_bytes()).hexdigest()
                                                       for p in (MIGRATION, PLACEMENTS, COMPACT, SEED)}))
    print('迁移已提交', receipt, flush=True)


def verify_access(db):
    bad = db.execute("""
        SELECT c.relname, r.role_name FROM pg_class c CROSS JOIN (VALUES ('anon'),('authenticated')) r(role_name)
        WHERE c.relnamespace='public'::regnamespace
          AND c.relname IN ('tournaments','tournament_awards','tournament_rating_links')
          AND ((c.relkind='r' AND NOT c.relrowsecurity) OR
               has_table_privilege(r.role_name,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR
               has_table_privilege(r.role_name,c.oid,'SELECT') OR
               has_any_column_privilege(r.role_name,c.oid,'INSERT,UPDATE,REFERENCES') OR
               EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
                       AND (c.relname<>'tournaments' OR a.attname NOT IN ('id','name','date','weight','series_name'))
                       AND has_column_privilege(r.role_name,c.oid,a.attnum,'SELECT')))
    """).fetchall()
    if bad:
        raise ValueError(f'赛事表权限异常 {bad}')


def public_source(source):
    if not isinstance(source, dict):
        raise ValueError('赛事依据必须填写 label，可选填 url')
    return {k: source[k] for k in ('label', 'url') if k in source}


def export_catalog(rows):
    used_levels = set()
    events = {}
    for row in rows("""SELECT id, event_key, legacy_ids, name, series_name, date, end_date, sources,
                              level_id, award_titles, rating_dates, division_levels
                       FROM public.tournaments ORDER BY id""", 26):
        if not row['date']:
            raise ValueError(f"请补充赛事 {row['id']} 的日期")
        used_levels.add(row['level_id'])
        used_levels.update(row['division_levels'].values())
        events[row['id']] = {
            'id': row['event_key'], 'legacyIds': row['legacy_ids'], 'title': row['name'],
            'series': row['series_name'] or row['name'], 'date': row['date'].isoformat(),
            'endDate': row['end_date'].isoformat() if row['end_date'] else None,
            'ratingDates': sorted(day.isoformat() for day in row['rating_dates']),
            'dateBasis': 'record', 'awardTitles': row['award_titles'],
            'sources': [public_source(source) for source in row['sources']],
            'playerCount': 0, 'levelId': row['level_id'], 'divisionLevels': row['division_levels'],
            'participants': [], 'awards': []}
    if not events:
        raise ValueError('数据库没有赛事，拒绝覆盖现有目录')
    levels = [level for level in LEVELS if level['id'] in used_levels]
    for row in rows("""
        SELECT a.tournament_id, a.player_id, p.name, a.kind, a.division_title AS title
        FROM public.tournament_awards a JOIN public.players p ON p.id=a.player_id
        ORDER BY a.division_title, a.player_id, a.kind
    """, 120):
        events[row['tournament_id']]['awards'].append(dict(playerId=row['player_id'], name=row['name'],
                                                          kind=row['kind'], title=row['title']))
    for event in events.values():
        event['awards'].sort(key=lambda a: (event['awardTitles'].index(a['title']), KINDS.index(a['kind']), a['playerId']))
    links, exchanges, rated = [], [], defaultdict(set)
    for row in rows("""
        SELECT l.tournament_id, h.player_id, l.history_id, l.rating_date, l.method, l.source
        FROM public.tournament_rating_links l JOIN public.elo_history h ON h.id=l.history_id
        ORDER BY h.player_id, l.history_id, l.tournament_id
    """, 105):
        item = dict(playerId=row['player_id'], date=row['rating_date'].isoformat(), historyId=row['history_id'])
        tid = row['tournament_id']
        if tid is None:
            exchanges.append(dict(item, source=public_source(row['source'])))
        else:
            rated[tid].add(row['player_id'])
            links.append(dict(eventId=events[tid]['id'], playerId=row['player_id'], historyId=row['history_id'],
                              date=item['date'], method=row['method'], source=public_source(row['source'])))
    for row in rows(PARTICIPANTS + ' ORDER BY player_id,tournament_id', 190):
        tid = row['tournament_id']
        events[tid]['participants'].append(dict(playerId=row['player_id'], name=row['player_name'],
            region=row['region'] or '', status='recorded', evidence=sorted(row['evidence'])))
    for tid, event in events.items():
        event['playerCount'] = len(rated[tid])
    decisions = json.loads(DECISIONS.read_text(encoding='utf8'))
    if any(e.get('updateLabelPlayerIds') for e in decisions['events']):
        people = rows('SELECT id,name,region FROM public.players ORDER BY id', 190)
        add_reviewed_participants(events.values(), {p['id']: p for p in people}, decisions)
    catalog = dict(version=1, awardSource='tournaments', levels=levels, events=list(events.values()),
                   ratingLinks=links, exchangeRatings=exchanges)
    validate(catalog)
    return catalog


def export(args):
    with snapshot_reader(args.small_batches, check_access=True) as rows:
        catalog = export_catalog(rows)
    print('数据库目录', counts(catalog), flush=True)
    if args.check:
        if json.loads(PUBLIC.read_text(encoding='utf8')) != catalog:
            raise ValueError('数据库与发布快照不同，请核对后导出')
        print('数据库与发布快照逐项一致')
        return
    with tempfile.NamedTemporaryFile('w', dir=PUBLIC.parent, encoding='utf8', delete=False) as f:
        json.dump(catalog, f, ensure_ascii=False, indent=2)
        f.write('\n')
    os.chmod(f.name, 0o644)
    os.replace(f.name, PUBLIC)
    print('已更新本地发布快照', PUBLIC)


def preview_txt(raw, people, known_awards, labels, titles, days, *, rosters=None):
    """Report incoming differences only. A name or date alone cannot authorize a write."""
    players = defaultdict(list)
    for person in people:
        players[identity(person)].append(person['id'])
    unknown_titles, label_dates, new_days = set(), defaultdict(set), defaultdict(int)
    new_awards, identities, unsupported, missing_labels = [], [], [], []
    for i, row in enumerate(raw['Rank'], 1):
        entry = normalize_player(row, i)
        key = identity(entry['payload'])
        ids = players.get(key, [])
        if len(ids) != 1:
            identities.append(dict(row=i, name=key[0], candidateIds=ids))
        elif rosters is not None:
            label = (row.get('更新时间') or '').strip()
            if label in rosters and ids[0] not in rosters[label]:
                missing_labels.append(dict(row=i, playerId=ids[0], name=key[0], label=label))
        for day in entry['history']:
            if day not in days:
                new_days[day] += 1
        for field in ('更新时间', '峰值时间'):
            label = (row.get(field) or '').strip()
            # The old TXT includes a 2024 date written with 月 in place of 年.
            if not label or label in labels or re.fullmatch(r'\d{4}[年月]\d{1,2}月\d{1,2}日', label):
                continue
            candidates = ([max(entry['history'])] if field == '更新时间' and entry['history'] else
                          [d for d, score in entry['history'].items() if score == entry['payload'].get('max_elo')])
            label_dates[label].update(candidates)
        for field, value in row.items():
            if field.endswith('强') and field not in HONORS and str(value or '').strip():
                unsupported.append(dict(row=i, name=key[0], field=field, value=value))
        for kind, values in entry['honors'].items():
            for title in values:
                if title not in titles:
                    unknown_titles.add(title)
                if len(ids) == 1 and (ids[0], kind, title) not in known_awards:
                    new_awards.append(dict(playerId=ids[0], name=key[0], kind=kind, title=title))
    return dict(unmatchedIdentities=identities, unknownTitles=sorted(unknown_titles),
                labelDateCandidates={k: sorted(v) for k, v in label_dates.items()},
                unseenHistoryDates=dict(sorted(new_days.items())), incomingAwardDifferences=new_awards,
                unsupportedPlacements=unsupported, unlistedUpdateLabels=missing_labels)


def preview(args):
    raw = load_elo_txt(args.file)
    with snapshot_reader(args.small_batches) as rows:
        people = rows('SELECT id,name,nick_name,region FROM public.players ORDER BY id', 190)
        known = {(r['player_id'], r['kind'], r['division_title']) for r in rows(
                 'SELECT player_id,kind,division_title FROM public.tournament_awards ORDER BY player_id,kind,division_title', 140)}
        tournaments = rows('SELECT id,event_key,txt_labels FROM public.tournaments ORDER BY id', 100)
        members = defaultdict(set)
        for r in rows(PARTICIPANTS + ' ORDER BY player_id,tournament_id', 190):
            members[r['tournament_id']].add(r['player_id'])
        titles = {r['title'] for r in rows('SELECT unnest(award_titles) AS title FROM public.tournaments')}
        days = {r['date'].isoformat() for r in rows('SELECT DISTINCT date FROM public.elo_history')}
    reviewed = {e['id']: e.get('updateLabelPlayerIds', [])
                for e in json.loads(DECISIONS.read_text(encoding='utf8'))['events']}
    rosters = {}
    for event in tournaments:
        roster = members[event['id']]
        roster.update(reviewed.get(event['event_key'], []))
        for label in event['txt_labels']:
            if label in rosters:
                raise ValueError(f'重复赛事标签，请按届次区分：{label}')
            rosters[label] = roster
    result = preview_txt(raw, people, known, set(rosters), titles, days, rosters=rosters)
    path = save_private('tournament_txt_preview', result)
    print('仅预览，未写入数据库', {k: len(v) for k, v in result.items()})
    print('详情', path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(required=True)
    init = sub.add_parser('init', help='仅首次迁移。默认只读核对，已有赛事时拒绝执行')
    init.add_argument('--file', required=True)
    init.add_argument('--backup', help='复用按 ID 排序的完整备份。内容必须逐表与线上 SHA-256 相符')
    init.add_argument('--apply', action='store_true')
    init.set_defaults(run=initialize)
    output = sub.add_parser('export', help='从数据库生成网站快照')
    output.add_argument('--check', action='store_true', help='只检查与当前快照是否一致')
    output.set_defaults(run=export)
    review = sub.add_parser('preview-txt', help='只读核对新 TXT 中的赛事、日期、身份和荣誉差异')
    review.add_argument('--file', required=True)
    review.set_defaults(run=preview)
    for command in (output, review):
        command.add_argument('--small-batches', action='store_true', help='网络不稳定时用多个短连接读取同一快照')
    with local_import_lock():
        args = parser.parse_args()
        if args.run == initialize:
            # A lost commit acknowledgement must never cause a blind write retry.
            return initialize(args)
        from psycopg import OperationalError
        for attempt in range(3):
            try:
                return args.run(args)
            except OperationalError:
                if attempt == 2:
                    raise
                args.small_batches = True
                print('只读连接中断，将分批读取新的完整数据库快照。', flush=True)
                time.sleep(2 ** attempt)


if __name__ == '__main__':
    main()
