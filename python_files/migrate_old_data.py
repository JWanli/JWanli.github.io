"""Incrementally import daily Elo snapshots. Preview by default; never clear tables."""

import argparse
import json
import os
import re
import sys
import time
from collections import defaultdict
from contextlib import contextmanager, nullcontext
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
DEFAULT_ELO_FILE = SCRIPT_DIR / "asset" / "elo.txt"
ANCHOR_DATE = date(2050, 1, 1)
TABLES = ("players", "teams", "player_teams", "elo_history")
EVENT_TABLES = ("tournaments", "tournament_awards", "tournament_rating_links")
HONORS = {"冠军": "champion", "亚军": "runner_up", "季军": "third_place",
          "四强": "top4", "六强": "top6", "七强": "top7", "八强": "top8"}


def get_supabase():
    # Offline preview and unit tests need only the Python standard library.
    from dotenv import load_dotenv
    from supabase import create_client

    load_dotenv(SCRIPT_DIR / ".env")
    load_dotenv(SCRIPT_DIR.parent / ".env")
    url, key = os.environ.get("SUPABASE_URL"), os.environ.get("SUPABASE_KEY")
    if not url or not key:
        raise ValueError("请在 .env 中设置 SUPABASE_URL 和 SUPABASE_KEY")
    return create_client(url, key)


def retry_on_failure(func, max_retries=3, delay=2):
    """Only for reads and idempotent updates, never blind insert retries."""
    for attempt in range(max_retries):
        try:
            return func()
        except Exception:
            if attempt == max_retries - 1:
                raise
            time.sleep(delay)
            delay *= 2


def clean(value):
    return "" if value is None else str(value).strip()


def identity(record):
    return (clean(record.get("name")), clean(record.get("nick_name")),
            clean(record.get("region")))


def normalize_rank_change(value):
    value = clean(value)
    return value if value in ("↑", "↓", "+") else None


def convert_days_to_date(days_remaining):
    return (ANCHOR_DATE - timedelta(days=int(days_remaining))).isoformat()


def resolve_elo_file(filepath=None):
    explicit = filepath or os.environ.get("ELO_FILE")
    if explicit:
        path = Path(explicit).expanduser()
    elif DEFAULT_ELO_FILE.is_file():
        path = DEFAULT_ELO_FILE
    else:
        candidates = sorted((SCRIPT_DIR / "asset").glob("elo_*.txt"))
        if len(candidates) != 1:
            raise ValueError("请用 --file 或 ELO_FILE 指定数据文件；未找到唯一的 elo_*.txt")
        path = candidates[0]
    if not path.is_file():
        raise ValueError(f"数据文件不存在：{path}")
    return path


def convert_js_to_json(text):
    """Convert quoted JS strings; preserve escaped apostrophes and URLs."""
    result, i = [], 0
    while i < len(text):
        if text.startswith("//", i):
            end = text.find("\n", i)
            i = len(text) if end < 0 else end
        elif text[i] in ("'", '"'):
            quote, chars = text[i], []
            i += 1
            while i < len(text) and text[i] != quote:
                if text[i] == "\\" and i + 1 < len(text):
                    escaped = text[i + 1]
                    if escaped == "'":
                        chars.append("'")
                    else:
                        length = 6 if escaped == "u" else 2
                        chars.append(json.loads('"' + text[i:i + length] + '"'))
                        i += length - 2
                    i += 2
                else:
                    chars.append(text[i])
                    i += 1
            if i == len(text):
                raise ValueError("数据文件包含未闭合的字符串")
            result.append(json.dumps("".join(chars), ensure_ascii=False))
            i += 1
        else:
            result.append(text[i])
            i += 1
    return "".join(result)


def load_elo_txt(filepath=None):
    text = resolve_elo_file(filepath).read_text(encoding="utf-8-sig").strip()
    text = re.sub(r"^const\s+eloData\s*=\s*", "", text).rstrip().removesuffix(";")
    data = json.loads(convert_js_to_json(text))
    if not isinstance(data, dict) or not isinstance(data.get("Rank"), list) or not data["Rank"]:
        raise ValueError("数据必须包含非空 Rank 数组")
    return data


def normalize_player(item, row_number):
    name, nick = clean(item.get("姓名")), clean(item.get("昵称"))
    if not name and not nick:
        raise ValueError(f"第 {row_number} 行缺少姓名和昵称")
    payload = {"name": name or nick, "nick_name": nick or None,
               "region": clean(item.get("地区")) or None}
    for source, field, default in [("elo分", "current_elo", 0), ("Elo峰值", "max_elo", 0),
                                   ("挂件", "grade", -1), ("活跃度", "activity", 0)]:
        if source not in item and field == "current_elo":
            raise ValueError(f"第 {row_number} 行缺少 elo分")
        if source in item:
            raw = clean(item[source]).removesuffix("%")
            payload[field] = int(raw) if raw else default
    if "activity" in payload and not 0 <= payload["activity"] <= 100:
        raise ValueError(f"第 {row_number} 行活跃度必须在 0–100 之间")
    if "升降" in item:
        payload["rank_change"] = normalize_rank_change(item["升降"])
    honors = {field: list(dict.fromkeys(clean(x) for x in clean(item[source]).splitlines() if clean(x)))
              for source, field in HONORS.items() if source in item and (field != "top7" or clean(item[source]))}
    history = {}
    for point in clean(item.get("历史数据")).split(";"):
        if not point.strip():
            continue
        try:
            days, score = point.split(",")
            when, score = convert_days_to_date(days), int(score)
        except (ValueError, OverflowError) as exc:
            raise ValueError(f"第 {row_number} 行历史数据格式错误：{point!r}") from exc
        if when in history and history[when] != score:
            raise ValueError(f"第 {row_number} 行在 {when} 有多个不同分数，无法确定每日快照")
        history[when] = score
    teams = list(dict.fromkeys(clean(x) for x in re.split(r"[、,;，]", clean(item.get("团体")))
                               if clean(x) and clean(x) != "-"))
    return {"row": row_number, "payload": payload, "honors": honors,
            "history": history, "teams": teams}


def load_identity_map(path):
    if not path:
        return {}
    entries = json.loads(Path(path).read_text(encoding="utf-8"))
    if not isinstance(entries, list):
        raise ValueError("身份映射必须是 JSON 数组")
    result = {}
    for entry in entries:
        if not isinstance(entry, dict) or not clean(entry.get("name")) or "player_id" not in entry:
            raise ValueError("每条身份映射必须包含 name 和 player_id")
        key = identity(entry)
        if key in result:
            raise ValueError(f"身份映射重复：{key}")
        result[key] = entry["player_id"]
    return result


def validate_snapshot(snapshot):
    for table in TABLES:
        if not isinstance(snapshot.get(table), list):
            raise ValueError(f"快照缺少表 {table}")
        ids = [row["id"] for row in snapshot[table]]
        if len(ids) != len(set(ids)):
            raise ValueError(f"快照中 {table} 有重复 ID")


def plan_tournaments(snapshot, entries, add, conflicts):
    """Only append to editions already reviewed in the table editor."""
    by_title, by_date = {}, defaultdict(list)
    awards, linked = defaultdict(set), defaultdict(set)
    for event in snapshot["tournaments"]:
        for title in event["award_titles"]:
            if title in by_title:
                raise ValueError(f"同一组别对应多场赛事，请核对：{title}")
            by_title[title] = event["id"]
        for day in event["rating_dates"]:
            by_date[day].append(event)
    for a in snapshot["tournament_awards"]:
        awards[(a["player_id"], a["division_title"])].add(a["kind"])
    # An exchange excludes every tournament. A competition only covers its own
    # pair, so an interrupted import can still finish a second same-day event.
    for link in snapshot["tournament_rating_links"]:
        linked[link["history_id"]].add(link["tournament_id"])
    for raw, row, player_id, history_ids in entries:
        pid = None if isinstance(player_id, dict) else player_id
        def block(reason):
            conflicts.append({"row": row["row"], "name": row["payload"]["name"], "reason": reason})

        for field, value in raw.items():
            if field.endswith("强") and field not in HONORS and clean(value):
                block(f"未支持的名次：{field}")
        entered = set()
        for kind, titles in row["honors"].items():
            for title in titles:
                if title not in by_title:
                    block(f"请先在 tournaments 中登记赛事和组别：{title}")
                    continue
                previous = awards.get((pid, title), set())
                if title in entered or (previous and kind not in previous):
                    block(f"同一组别的名次冲突，保留原记录：{title}")
                    continue
                entered.add(title)
                if not previous:
                    add("tournament_awards", "insert", {"tournament_id": by_title[title],
                        "division_title": title, "player_id": player_id, "kind": kind})

        peak_days = [day for day, score in row["history"].items() if score == row["payload"].get("max_elo")]
        latest = max(history_ids, default=None)
        for day, history_id in history_ids.items():
            existing = set() if isinstance(history_id, dict) else linked[history_id]
            events = by_date.get(day, [])
            if not events or None in existing:
                continue
            labels = set()
            if day == latest:
                labels.add(clean(raw.get("更新时间")))
            if peak_days == [day]:
                labels.add(clean(raw.get("峰值时间")))
            matches = []
            for event in events:
                if event["id"] in existing:
                    continue
                if labels.intersection(event["txt_labels"]):
                    method = "label"
                elif any(t in entered or (pid, t) in awards for t in event["award_titles"]):
                    method = "award"
                elif len(events) == 1:
                    method = "cohort"
                else:
                    continue
                matches.append((event["id"], method))
            if not matches and not existing:
                block(f"{day} 同日多赛，缺少明确标签或获奖依据")
            for tournament_id, method in matches:
                add("tournament_rating_links", "insert", {"tournament_id": tournament_id,
                    "history_id": history_id, "rating_date": day, "method": method,
                    "source": {"label": "TXT 赛事标签" if method == "label" else
                               "同日获奖记录" if method == "award" else "TXT 同日记分批次"}})


def build_plan(data, snapshot, identity_map=None, rank_only=False, with_events=False):
    """Pure preflight: validate every row and identity before any write."""
    validate_snapshot(snapshot)
    if with_events and (rank_only or any(not isinstance(snapshot.get(t), list) for t in EVENT_TABLES)):
        raise ValueError("赛事增量导入需要包含三张赛事表的快照，不能用于排名回填")
    event_entries = []
    overrides = identity_map or {}
    source = [normalize_player(item, i + 1) for i, item in enumerate(data["Rank"])]
    if rank_only and any("升降" not in item for item in data["Rank"]):
        raise ValueError("排名变化回填要求每条输入都有升降字段")
    source_keys = [identity(row["payload"]) for row in source]
    if len(source_keys) != len(set(source_keys)):
        raise ValueError("输入文件有重复的姓名＋昵称＋地区，请先核对选手身份")
    if set(overrides) - set(source_keys):
        raise ValueError("身份映射中有不属于本次输入的选手，请核对映射文件")

    players = {row["id"]: row for row in snapshot["players"]}
    exact, by_name, by_nick = defaultdict(list), defaultdict(list), defaultdict(list)
    for player in players.values():
        exact[identity(player)].append(player["id"])
        by_name[clean(player["name"])].append(player["id"])
        if clean(player.get("nick_name")):
            by_nick[clean(player["nick_name"])].append(player["id"])
    teams = defaultdict(list)
    for team in snapshot["teams"]:
        teams[clean(team["name"])].append(team["id"])
    histories = defaultdict(list)
    for history in snapshot["elo_history"]:
        histories[history["player_id"]].append(history)
    links = {(row["player_id"], row["team_id"]) for row in snapshot["player_teams"]}
    operations, conflicts, claimed, unchanged = [], [], set(), 0

    def add(table, action, values, record_id=None, ref=None):
        operations.append({"table": table, "action": action, "values": values,
                           "id": record_id, "ref": ref})

    for row in source:
        payload = row["payload"].copy()
        key = identity(payload)
        candidates = exact[key]
        pid = None
        problem = None
        if key in overrides and overrides[key] is not None:
            pid = overrides[key]
            if pid not in players:
                problem = "映射的 player_id 不存在"
        elif len(candidates) == 1:
            pid = candidates[0]
        elif len(candidates) > 1:
            problem = "数据库有多个完全相同的身份，请指定 player_id"
        else:
            # Also catch a nickname becoming a real name, or the reverse.
            candidates = sorted(set(by_name[key[0]] + by_nick[key[0]] +
                                    (by_nick[key[1]] + by_name[key[1]] if key[1] else [])))
            if candidates and key not in overrides:
                problem = "存在同名或同昵称选手，请映射 player_id；确认是新人可填 null"
        if problem is None and pid is not None and pid in claimed:
            problem = "本次输入的多个选手映射到同一个 player_id"
        if problem:
            conflicts.append({"row": row["row"], "identity": key,
                              "candidate_ids": candidates, "reason": problem})
            continue
        if pid is not None:
            claimed.add(pid)
        existing = players.get(pid, {})
        if rank_only:
            if not existing:
                conflicts.append({"row": row["row"], "identity": key, "candidate_ids": [],
                                  "reason": "排名变化回填不能创建选手，请先完成增量导入"})
            elif existing.get("rank_change") != payload["rank_change"]:
                add("players", "update", {"rank_change": payload["rank_change"]}, pid)
            else:
                unchanged += 1
            continue
        existing_history = histories.get(pid, [])
        last_date = max([clean(existing.get("last_active_date"))] +
                        [clean(h["date"]) for h in existing_history])
        incoming_date = max(row["history"], default="")
        if existing and last_date and (not incoming_date or incoming_date < last_date):
            conflicts.append({"row": row["row"], "identity": key, "candidate_ids": [pid],
                              "reason": "输入历史早于数据库（或缺少历史），拒绝回退当前状态"})
            continue

        imported = defaultdict(list)
        for h in existing_history:
            if h.get("source") == "import" and h.get("match_id") is None:
                imported[h["date"]].append(h)
        if any(len(imported[when]) > 1 for when in row["history"]):
            conflicts.append({"row": row["row"], "identity": key, "candidate_ids": [pid],
                              "reason": "数据库同一日期存在多条导入历史，需先核对，未自动删除"})
            continue

        # Preserve manual profile fields; merge honors and memberships.
        honors = dict(existing.get("achievements") or {})
        for field, values in row["honors"].items():
            if not values and field not in honors:
                continue
            honors[field] = list(dict.fromkeys((honors.get(field) or []) + values))
        if honors and row["honors"]:
            payload["achievements"] = honors
        payload["max_elo"] = max([existing.get("max_elo") or 0, payload.get("max_elo", 0),
                                  payload["current_elo"]] + list(row["history"].values()))
        if incoming_date or last_date:
            payload["last_active_date"] = max(incoming_date, last_date)
        player_ref = f"player:{row['row']}"
        player_id = pid if pid is not None else {"$ref": player_ref}
        if existing:
            changed = {k: v for k, v in payload.items() if existing.get(k) != v}
            if changed:
                add("players", "update", changed, pid)
            else:
                unchanged += 1
        else:
            add("players", "insert", payload, ref=player_ref)

        for name in row["teams"]:
            if len(teams[name]) > 1:
                conflicts.append({"row": row["row"], "identity": key,
                                  "reason": f"数据库存在同名团体：{name}"})
                continue
            if not teams[name]:
                team_ref = f"team:{len(teams)}"
                team_id = {"$ref": team_ref}
                teams[name].append(team_id)
                add("teams", "insert", {"name": name}, ref=team_ref)
            team_id = teams[name][0]
            if isinstance(player_id, dict) or isinstance(team_id, dict) or (pid, team_id) not in links:
                add("player_teams", "insert", {"player_id": player_id, "team_id": team_id})

        history_ids = {}
        for when, score in sorted(row["history"].items()):
            if imported[when]:
                previous = imported[when][0]
                history_ids[when] = previous["id"]
                if previous["new_elo"] != score:
                    add("elo_history", "update", {"new_elo": score}, previous["id"])
            else:
                history_ref = f"history:{row['row']}:{when}" if with_events else None
                add("elo_history", "insert", {"player_id": player_id, "date": when,
                                              "new_elo": score, "source": "import", "match_id": None}, ref=history_ref)
                history_ids[when] = {"$ref": history_ref}
        if with_events:
            event_entries.append((data["Rank"][row["row"] - 1], row, player_id, history_ids))

    if with_events:
        plan_tournaments(snapshot, event_entries, add, conflicts)

    summary = {f"{table}.{action}": sum(op["table"] == table and op["action"] == action
                                        for op in operations)
               for table in TABLES for action in ("insert", "update")}
    summary.update(source_players=len(source), unchanged_players=unchanged, conflicts=len(conflicts))
    if with_events:
        for table in ("tournament_awards", "tournament_rating_links"):
            summary[f"{table}.insert"] = sum(op["table"] == table for op in operations)
    return {"summary": summary, "conflicts": conflicts, "operations": operations}


def read_snapshot(client, page_size=500, with_events=False):
    snapshot = {}
    for table in TABLES + (EVENT_TABLES if with_events else ()):
        rows, offset = [], 0
        def fetch_page():
            query = client.table(table).select("*")
            if table == "tournament_awards":
                query = query.order("division_title").order("player_id").order("kind")
            else:
                query = query.order("id")
            return query.range(offset, offset + page_size - 1).execute()

        while True:
            page = retry_on_failure(fetch_page).data
            if not isinstance(page, list):
                raise ValueError(f"无法读取 {table}")
            if not page:
                break
            rows.extend(page)
            # The server may cap below the requested page size.
            offset += len(page)
        snapshot[table] = rows
    validate_snapshot(snapshot)
    return snapshot


def apply_plan(client, plan):
    if plan["conflicts"]:
        raise ValueError("存在待确认项，未执行任何写入")
    refs = {}
    for op in plan["operations"]:
        values = {k: refs[v["$ref"]] if isinstance(v, dict) and "$ref" in v else v
                  for k, v in op["values"].items()}
        if op["action"] == "insert":
            # An insert timeout may happen AFTER commit. Stop; a fresh preview
            # will find committed records. Never blindly repeat an insert.
            response = client.table(op["table"]).insert(values).execute()
        else:
            response = retry_on_failure(lambda: client.table(op["table"]).update(values)
                                        .eq("id", op["id"]).execute())
        if not isinstance(response.data, list) or len(response.data) != 1:
            raise RuntimeError(f"{op['table']} {op['action']} 未返回唯一记录；请重新预览以核实状态")
        if op["ref"]:
            refs[op["ref"]] = response.data[0]["id"]


def write_json(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


@contextmanager
def local_import_lock():
    """Serialize local writers, including rank backfill, before taking a snapshot."""
    folder = SCRIPT_DIR / "asset"
    folder.mkdir(parents=True, exist_ok=True)
    with (folder / ".import.lock").open("a") as lock:
        if os.name == "nt":
            import msvcrt
            lock.seek(0)
            try:
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            except PermissionError as exc:
                raise RuntimeError("本地已有导入任务正在执行，请等待完成后重新预览") from exc
            try:
                yield
            finally:
                lock.seek(0)
                msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)
            return
        import fcntl
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as exc:
            raise RuntimeError("本地已有导入任务正在执行，请等待完成后重新预览") from exc
        try:
            yield
        finally:
            fcntl.flock(lock, fcntl.LOCK_UN)


def migrate(argv=None, rank_only=False):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--file", help="源 elo.txt 文件（也可设置 ELO_FILE）")
    parser.add_argument("--snapshot", help="本地数据库备份 JSON，用于离线预览")
    parser.add_argument("--identity-map", help="明确指定选手身份的 JSON 数组")
    parser.add_argument("--report", help="保存详细变更和冲突 JSON")
    parser.add_argument("--apply", action="store_true", help="保存备份后写入数据库；默认只预览")
    if not rank_only:
        parser.add_argument("--with-events", action="store_true", help="同时补录已登记赛事的获奖与历史关联")
    args = parser.parse_args(argv)
    if args.snapshot and args.apply:
        parser.error("--snapshot 只能预览；正式执行必须重新读取数据库")
    with local_import_lock() if args.apply else nullcontext():
        return run_import(args, rank_only)


def run_import(args, rank_only=False):
    client = None if args.snapshot else get_supabase()
    source_path = resolve_elo_file(args.file)
    data = load_elo_txt(source_path)
    with_events = getattr(args, "with_events", False)
    snapshot = (json.loads(Path(args.snapshot).read_text(encoding="utf-8"))
                if args.snapshot else read_snapshot(client, with_events=with_events))
    plan = build_plan(data, snapshot, load_identity_map(args.identity_map),
                      rank_only=rank_only, with_events=with_events)
    print(f"数据文件：{source_path}")
    print(json.dumps(plan["summary"], ensure_ascii=False, indent=2))
    if args.report:
        write_json(args.report, plan)
        print(f"详细报告：{args.report}")
    if plan["conflicts"]:
        print(json.dumps(plan["conflicts"], ensure_ascii=False, indent=2))
        print("存在待确认项，未执行任何写入。")
        return 2
    if not args.apply:
        print("预览完成，未写入数据库。添加 --apply 才会执行。")
        return 0
    if not plan["operations"]:
        print("数据已一致，无需更新。")
        return 0
    backup_dir = SCRIPT_DIR / "asset"
    backup_dir.mkdir(parents=True, exist_ok=True)
    backup = backup_dir / f"db_backup_{datetime.now(timezone.utc):%Y%m%dT%H%M%S%fZ}_before_incremental.json"
    write_json(backup, snapshot)
    print(f"写入前备份：{backup}")
    try:
        apply_plan(client, plan)
    except Exception:
        print("导入中断，部分操作可能已完成。不要清空数据或重放旧计划；重新运行预览后继续。", file=sys.stderr)
        raise
    print("增量更新完成。")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(migrate())
    except Exception as exc:
        print(f"导入失败：{exc}", file=sys.stderr)
        sys.exit(1)
