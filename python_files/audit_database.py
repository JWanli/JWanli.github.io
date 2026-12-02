"""Read database records and, when configured, PostgreSQL catalogs. Never writes remotely."""
import argparse
import json
import os
from collections import defaultdict
from pathlib import Path

from migrate_old_data import SCRIPT_DIR, get_supabase, read_snapshot, write_json


def summarize(snapshot):
    checks = {
        "players": lambda row: (row.get("name"), row.get("nick_name") or "", row.get("region") or ""),
        "teams": lambda row: row["name"].strip(),
        "player_teams": lambda row: (row["player_id"], row["team_id"]),
        "elo_history": lambda row: (row["player_id"], row["date"]),
    }
    duplicates = {}
    for table, identity in checks.items():
        grouped = defaultdict(list)
        for row in snapshot[table]:
            if table == "elo_history" and (row.get("source") != "import" or row.get("match_id") is not None):
                continue
            grouped[identity(row)].append(row["id"])
        duplicates[table] = [ids for ids in grouped.values() if len(ids) > 1]
    return {"counts": {table: len(rows) for table, rows in snapshot.items()}, "duplicate_ids": duplicates}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshot", help="Offline record audit against a JSON backup")
    parser.add_argument("--report", required=True, help="Local output report path")
    args = parser.parse_args(argv)
    if args.snapshot:
        snapshot = json.loads(Path(args.snapshot).read_text(encoding="utf-8"))
        catalog = {"status": "offline; SQL catalog not queried"}
    else:
        snapshot = read_snapshot(get_supabase())
        database_url = os.environ.get("SUPABASE_DB_URL")
        catalog = {"status": "SUPABASE_DB_URL missing; RLS, grants and SQL indexes not verified"}
        if database_url:
            import psycopg
            query = (SCRIPT_DIR.parent / "supabase" / "audit.sql").read_text()
            with psycopg.connect(database_url, connect_timeout=10,
                                 options="-c default_transaction_read_only=on -c statement_timeout=30000") as conn:
                with conn.cursor() as cur:
                    cur.execute(query)
                    catalog = {"status": "verified", "details": cur.fetchone()[0]}
    report = {**summarize(snapshot), "catalog": catalog}
    write_json(args.report, report)
    print(json.dumps({**report, "catalog": {"status": catalog["status"]}}, ensure_ascii=False, indent=2))
    print("Local report: " + args.report)


if __name__ == "__main__":
    main()
