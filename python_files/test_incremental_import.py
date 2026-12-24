"""Offline behavior tests. No credentials or Supabase package required."""

import copy
import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import migrate_old_data as importer


def empty_snapshot():
    return {table: [] for table in importer.TABLES}


def source(**changes):
    row = {"姓名": "选手甲", "昵称": "甲", "地区": "杭州", "elo分": "500",
           "Elo峰值": "500", "活跃度": "70%", "挂件": "1", "升降": "↑",
           "团体": "团体甲", "历史数据": "9000,480;8990,500", "冠军": "赛事甲"}
    row.update(changes)
    return {"Rank": [row]}


class FakeClient:
    """Simulates persisted writes, lost acknowledgments, and API row caps."""

    def __init__(self, snapshot=None, fail_after_insert=None, server_cap=None):
        self.snapshot = copy.deepcopy(snapshot if snapshot is not None else empty_snapshot())
        self.fail_after_insert = fail_after_insert
        self.server_cap = server_cap
        self.inserts = 0
        self.writes = 0

    def table(self, name):
        return FakeQuery(self, name)


class FakeQuery:
    def __init__(self, client, table):
        self.client, self.name = client, table
        self.operation, self.values = None, None
        self.filters, self.bounds = {}, None

    def select(self, columns):
        self.operation = "select"
        return self

    def order(self, column):
        self.sort = column
        return self

    def range(self, start, end):
        self.bounds = start, end
        return self

    def insert(self, values):
        self.operation, self.values = "insert", copy.deepcopy(values)
        return self

    def update(self, values):
        self.operation, self.values = "update", copy.deepcopy(values)
        return self

    def eq(self, key, value):
        self.filters[key] = value
        return self

    def execute(self):
        records = self.client.snapshot[self.name]
        if self.operation == "insert":
            row = {"id": max((r["id"] for r in records), default=0) + 1, **self.values}
            records.append(row)
            self.client.inserts += 1
            self.client.writes += 1
            if self.client.inserts == self.client.fail_after_insert:
                raise TimeoutError("Committed, but acknowledgment lost")
            return SimpleNamespace(data=[copy.deepcopy(row)])
        matched = [r for r in records if all(r.get(k) == v for k, v in self.filters.items())]
        if self.operation == "update":
            for row in matched:
                row.update(self.values)
            self.client.writes += 1
        else:
            matched.sort(key=lambda r: r[self.sort])
            start, end = self.bounds
            cap = self.client.server_cap or (end - start + 1)
            matched = matched[start:min(end + 1, start + cap)]
        return SimpleNamespace(data=copy.deepcopy(matched))


class TournamentImportTests(unittest.TestCase):
    def setUp(self):
        self.day = importer.convert_days_to_date(8990)
        self.snapshot = dict(empty_snapshot(), tournaments=[
            {"id": 81, "award_titles": ["赛事甲", "赛事甲·碳枪"], "rating_dates": [self.day], "txt_labels": ["甲赛"]}
        ], tournament_awards=[], tournament_rating_links=[])

    def test_new_ids_are_resolved_and_repeating_the_import_writes_nothing(self):
        client = FakeClient(self.snapshot)
        raw = source(七强="赛事甲·碳枪", 更新时间="甲赛")
        plan = importer.build_plan(raw, client.snapshot, with_events=True)
        self.assertEqual(plan["summary"]["tournament_awards.insert"], 2)
        self.assertEqual(plan["summary"]["tournament_rating_links.insert"], 1)
        importer.apply_plan(client, plan)
        self.assertEqual(client.snapshot["tournament_rating_links"][0]["method"], "label")
        self.assertEqual(client.snapshot["tournament_rating_links"][0]["history_id"], 2)
        self.assertEqual(client.snapshot["tournament_awards"][1]["player_id"], 1)
        self.assertEqual(client.snapshot["tournament_awards"][1]["tournament_id"], 81)
        self.assertEqual(client.snapshot["tournament_awards"][1]["kind"], "top7")
        again = importer.build_plan(raw, client.snapshot, with_events=True)
        self.assertFalse(again["operations"] or again["conflicts"])

    def test_unscored_award_and_exchange_remain_independent(self):
        client = FakeClient(self.snapshot)
        raw = source(历史数据="9000,480")
        importer.apply_plan(client, importer.build_plan(raw, client.snapshot, with_events=True))
        self.assertEqual(len(client.snapshot["tournament_awards"]), 1)
        self.assertFalse(client.snapshot["tournament_rating_links"])
        client.snapshot["tournaments"][0]["rating_dates"] = [importer.convert_days_to_date(9000)]
        client.snapshot["tournament_rating_links"].append({"history_id": 1, "method": "exchange", "tournament_id": None})
        self.assertFalse(importer.build_plan(raw, client.snapshot, with_events=True)["operations"])

    def test_same_day_requires_evidence_and_unknown_divisions_or_conflicts_block_writes(self):
        self.snapshot["tournaments"].append({"id": 82, "award_titles": ["赛事乙"],
                                             "rating_dates": [self.day], "txt_labels": ["乙赛"]})
        for raw in [source(冠军=""), source(冠军="未登记"), source(七强="赛事甲"), source(十六强="赛事甲")]:
            plan = importer.build_plan(raw, self.snapshot, with_events=True)
            self.assertTrue(plan["conflicts"])
            with self.assertRaises(ValueError):
                importer.apply_plan(FakeClient(self.snapshot), plan)
        client = FakeClient(self.snapshot)
        importer.apply_plan(client, importer.build_plan(source(), client.snapshot, with_events=True))
        links = client.snapshot["tournament_rating_links"]
        self.assertEqual([(l["tournament_id"], l["method"]) for l in links], [(81, "award")])
        conflict = importer.build_plan(source(冠军="", 亚军="赛事甲"), client.snapshot, with_events=True)
        self.assertTrue(conflict["conflicts"])

    def test_retry_completes_only_the_missing_same_day_event(self):
        self.snapshot["tournaments"].append({"id": 82, "award_titles": ["赛事乙"],
                                             "rating_dates": [self.day], "txt_labels": ["乙赛"]})
        client = FakeClient(self.snapshot)
        raw = source(更新时间="乙赛")
        plan = importer.build_plan(raw, client.snapshot, with_events=True)
        self.assertEqual(plan["summary"]["tournament_rating_links.insert"], 2)
        client.fail_after_insert = len(plan["operations"]) - 1
        with self.assertRaises(TimeoutError):
            importer.apply_plan(client, plan)
        resumed = importer.build_plan(raw, client.snapshot, with_events=True)
        self.assertEqual(len(resumed["operations"]), 1)
        self.assertEqual(resumed["operations"][0]["values"]["tournament_id"], 82)
        importer.apply_plan(client, resumed)
        self.assertFalse(importer.build_plan(raw, client.snapshot, with_events=True)["operations"])

    def test_after_lost_acknowledgment_only_missing_event_records_are_added(self):
        client = FakeClient(self.snapshot)
        raw = source()
        importer.apply_plan(client, importer.build_plan(raw, client.snapshot))
        client.fail_after_insert = client.inserts + 1
        with self.assertRaises(TimeoutError):
            importer.apply_plan(client, importer.build_plan(raw, client.snapshot, with_events=True))
        resumed = importer.build_plan(raw, client.snapshot, with_events=True)
        self.assertEqual([op["table"] for op in resumed["operations"]], ["tournament_rating_links"])
        importer.apply_plan(client, resumed)
        self.assertEqual(len(client.snapshot["tournament_awards"]), 1)
        self.assertEqual(len(client.snapshot["tournament_rating_links"]), 1)


class IncrementalTests(unittest.TestCase):
    def test_rank_only_updates_only_rank_change(self):
        client = self.imported()
        data = source(elo分="999", 活跃度="1%", 升降="↓")
        plan = importer.build_plan(data, client.snapshot, rank_only=True)
        self.assertEqual(plan["conflicts"], [])
        self.assertEqual(len(plan["operations"]), 1)
        self.assertEqual(plan["operations"][0]["values"], {"rank_change": "↓"})
        importer.apply_plan(client, plan)
        self.assertEqual(client.snapshot["players"][0]["current_elo"], 500)
        self.assertEqual(importer.build_plan(data, client.snapshot, rank_only=True)["operations"], [])

    def test_rank_only_never_bulk_updates_same_name(self):
        client = self.imported()
        plan = importer.build_plan(source(昵称="不同昵称"), client.snapshot, rank_only=True)
        self.assertTrue(plan["conflicts"])
        before = client.writes
        with self.assertRaises(ValueError):
            importer.apply_plan(client, plan)
        self.assertEqual(before, client.writes)

    def test_rank_only_cannot_create_player_or_clear_missing_field(self):
        self.assertTrue(importer.build_plan(source(), empty_snapshot(), rank_only=True)["conflicts"])
        data = source()
        del data["Rank"][0]["升降"]
        with self.assertRaises(ValueError):
            importer.build_plan(data, empty_snapshot(), rank_only=True)

    def test_second_local_writer_cannot_enter(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(importer, "SCRIPT_DIR", Path(tmp)):
            with importer.local_import_lock():
                with self.assertRaises(RuntimeError):
                    with importer.local_import_lock():
                        self.fail("Second writer acquired lock")

    def imported(self, data=None):
        client = FakeClient()
        importer.apply_plan(client, importer.build_plan(data or source(), client.snapshot))
        return client

    def test_repeating_file_has_zero_writes(self):
        client = self.imported()
        plan = importer.build_plan(source(), client.snapshot)
        self.assertEqual(plan["conflicts"], [])
        self.assertEqual(plan["operations"], [])

    def test_score_activity_changes_keep_player_id(self):
        client = self.imported()
        pid = client.snapshot["players"][0]["id"]
        data = source(elo分="560", 活跃度="85%", 历史数据="9000,480;8990,500;8980,560")
        plan = importer.build_plan(data, client.snapshot)
        self.assertEqual(plan["summary"]["players.insert"], 0)
        self.assertEqual(plan["summary"]["elo_history.insert"], 1)
        importer.apply_plan(client, plan)
        self.assertEqual(len(client.snapshot["players"]), 1)
        self.assertEqual(client.snapshot["players"][0]["id"], pid)
        self.assertEqual(client.snapshot["players"][0]["current_elo"], 560)
        self.assertEqual(importer.build_plan(data, client.snapshot)["operations"], [])

    def test_manual_details_teams_and_honors_survive(self):
        client = self.imported()
        player = client.snapshot["players"][0]
        player.update(bio="人工简介", avatar_url="avatar", max_elo=700)
        player["achievements"]["custom"] = ["人工荣誉"]
        data = source(团体="团体乙、团体乙", 冠军="赛事乙")
        importer.apply_plan(client, importer.build_plan(data, client.snapshot))
        self.assertEqual(player["bio"], "人工简介")
        self.assertEqual(player["avatar_url"], "avatar")
        self.assertEqual(player["max_elo"], 700)
        self.assertEqual(player["achievements"]["champion"], ["赛事甲", "赛事乙"])
        self.assertEqual(player["achievements"]["custom"], ["人工荣誉"])
        self.assertEqual(len(client.snapshot["player_teams"]), 2)

    def test_missing_source_players_are_not_deleted(self):
        data = source()
        data["Rank"].append(source(姓名="选手乙", 昵称="乙")["Rank"][0])
        client = self.imported(data)
        importer.apply_plan(client, importer.build_plan(source(), client.snapshot))
        self.assertEqual(len(client.snapshot["players"]), 2)

    def test_history_correction_updates_existing_id(self):
        client = self.imported()
        previous = client.snapshot["elo_history"][0]
        old_id = previous["id"]
        data = source(历史数据="9000,485;8990,500")
        plan = importer.build_plan(data, client.snapshot)
        self.assertEqual(plan["summary"]["elo_history.update"], 1)
        self.assertEqual(plan["summary"]["elo_history.insert"], 0)
        importer.apply_plan(client, plan)
        self.assertEqual(previous["id"], old_id)
        self.assertEqual(previous["new_elo"], 485)
        self.assertEqual(importer.build_plan(data, client.snapshot)["operations"], [])

    def test_match_history_is_not_overwritten(self):
        client = self.imported()
        row = copy.deepcopy(client.snapshot["elo_history"][0])
        row.update(id=100, source="match", match_id=7, new_elo=470)
        client.snapshot["elo_history"].append(row)
        importer.apply_plan(client, importer.build_plan(source(历史数据="9000,485;8990,500"), client.snapshot))
        self.assertEqual(row["new_elo"], 470)

    def test_name_collision_requires_mapping(self):
        client = self.imported()
        data = source(昵称="另一位", 地区="上海")
        plan = importer.build_plan(data, client.snapshot)
        self.assertEqual(len(plan["conflicts"]), 1)
        before = client.writes
        with self.assertRaises(ValueError):
            importer.apply_plan(client, plan)
        self.assertEqual(client.writes, before)

    def test_changed_identity_can_map_to_existing_id(self):
        client = self.imported()
        data = source(昵称="新昵称", 地区="上海")
        mapping = {("选手甲", "新昵称", "上海"): 1}
        plan = importer.build_plan(data, client.snapshot, mapping)
        self.assertEqual(plan["conflicts"], [])
        importer.apply_plan(client, plan)
        self.assertEqual(len(client.snapshot["players"]), 1)
        self.assertEqual(client.snapshot["players"][0]["region"], "上海")
        self.assertEqual(importer.build_plan(data, client.snapshot, mapping)["operations"], [])

    def test_explicit_new_same_name_is_repeatable(self):
        client = self.imported()
        data = source(昵称="另一位", 地区="上海")
        mapping = {("选手甲", "另一位", "上海"): None}
        importer.apply_plan(client, importer.build_plan(data, client.snapshot, mapping))
        self.assertEqual(len(client.snapshot["players"]), 2)
        self.assertEqual(importer.build_plan(data, client.snapshot, mapping)["operations"], [])

    def test_same_name_distinct_existing_identities_match_separately(self):
        data = source()
        data["Rank"].append(source(昵称="乙", 地区="上海")["Rank"][0])
        client = self.imported(data)
        self.assertEqual(len(client.snapshot["players"]), 2)
        self.assertEqual(importer.build_plan(data, client.snapshot)["operations"], [])

    def test_two_inputs_cannot_map_to_one_player(self):
        client = self.imported()
        data = source()
        data["Rank"].append(source(姓名="另一个姓名", 昵称="新昵称")["Rank"][0])
        mapping = {("另一个姓名", "新昵称", "杭州"): 1}
        plan = importer.build_plan(data, client.snapshot, mapping)
        self.assertTrue(plan["conflicts"])

    def test_top_seven_is_a_distinct_award(self):
        plan = importer.build_plan(source(七强="赛事乙"), empty_snapshot())
        honors = plan["operations"][0]["values"]["achievements"]
        self.assertEqual(honors["top7"], ["赛事乙"])

    def test_duplicate_database_identity_blocks(self):
        client = self.imported()
        duplicate = {**client.snapshot["players"][0], "id": 2}
        client.snapshot["players"].append(duplicate)
        self.assertTrue(importer.build_plan(source(), client.snapshot)["conflicts"])

    def test_duplicate_history_is_not_silently_deleted(self):
        client = self.imported()
        client.snapshot["elo_history"].append({**client.snapshot["elo_history"][0], "id": 100})
        self.assertTrue(importer.build_plan(source(), client.snapshot)["conflicts"])
        self.assertEqual(len(client.snapshot["elo_history"]), 3)

    def test_duplicate_team_blocks_every_write(self):
        client = self.imported()
        client.snapshot["teams"].append({"id": 2, "name": "团体甲"})
        plan = importer.build_plan(source(elo分="501"), client.snapshot)
        before = client.writes
        with self.assertRaises(ValueError):
            importer.apply_plan(client, plan)
        self.assertEqual(client.writes, before)

    def test_stale_or_missing_history_blocks_state_rollback(self):
        client = self.imported()
        for history in ("9000,480", ""):
            with self.subTest(history=history):
                self.assertTrue(importer.build_plan(source(历史数据=history), client.snapshot)["conflicts"])

    def test_invalid_row_prevents_partial_plan(self):
        data = source()
        data["Rank"].append(source(姓名="乙", elo分="invalid")["Rank"][0])
        with self.assertRaises(ValueError):
            importer.build_plan(data, empty_snapshot())

    def test_duplicate_source_identity_rejected(self):
        data = source()
        data["Rank"].append(copy.deepcopy(data["Rank"][0]))
        with self.assertRaises(ValueError):
            importer.build_plan(data, empty_snapshot())

    def test_same_day_conflicting_points_rejected(self):
        with self.assertRaises(ValueError):
            importer.build_plan(source(历史数据="9000,480;9000,500"), empty_snapshot())

    def test_same_point_repeated_in_source_is_collapsed(self):
        plan = importer.build_plan(source(历史数据="9000,480;9000,480"), empty_snapshot())
        self.assertEqual(plan["summary"]["elo_history.insert"], 1)

    def test_commit_then_timeout_can_resume_without_duplicates(self):
        data = source()
        count = sum(op["action"] == "insert" for op in importer.build_plan(data, empty_snapshot())["operations"])
        for fail_at in range(1, count + 1):
            with self.subTest(fail_at=fail_at):
                client = FakeClient(fail_after_insert=fail_at)
                with self.assertRaises(TimeoutError):
                    importer.apply_plan(client, importer.build_plan(data, client.snapshot))
                self.assertEqual(client.inserts, fail_at)  # No blind retry.
                client.fail_after_insert = None
                plan = importer.build_plan(data, client.snapshot)
                self.assertEqual(plan["conflicts"], [])
                importer.apply_plan(client, plan)
                self.assertEqual(len(client.snapshot["players"]), 1)
                self.assertEqual(len(client.snapshot["teams"]), 1)
                self.assertEqual(len(client.snapshot["player_teams"]), 1)
                self.assertEqual(len(client.snapshot["elo_history"]), 2)
                self.assertEqual(importer.build_plan(data, client.snapshot)["operations"], [])

    def test_snapshot_pagination_handles_server_cap(self):
        client = self.imported()
        client.server_cap = 1
        self.assertEqual(importer.read_snapshot(client, page_size=500), client.snapshot)

    def test_parser_preserves_apostrophes_urls_and_unicode(self):
        text = r"""{"value": 'O\'Brien "name" https://example.com', "unicode": '\u4e2d'} // comment"""
        self.assertEqual(json.loads(importer.convert_js_to_json(text)),
                         {"value": "O'Brien \"name\" https://example.com", "unicode": "中"})

    def test_numeric_zero_grade_is_preserved(self):
        plan = importer.build_plan(source(挂件=0), empty_snapshot())
        self.assertEqual(plan["operations"][0]["values"]["grade"], 0)

    def test_cli_default_only_previews(self):
        client = FakeClient()
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "elo.txt"
            path.write_text(json.dumps(source()), encoding="utf-8")
            with patch.object(importer, "get_supabase", return_value=client), redirect_stdout(io.StringIO()):
                self.assertEqual(importer.migrate(["--file", str(path)]), 0)
        self.assertEqual(client.writes, 0)

    def test_apply_backs_up_before_write(self):
        client = FakeClient()
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            path = root / "elo.txt"
            path.write_text(json.dumps(source()), encoding="utf-8")
            original_apply = importer.apply_plan

            def check_backup(active_client, plan):
                backups = list((root / "asset").glob("db_backup_*.json"))
                self.assertEqual(len(backups), 1)
                self.assertEqual(json.loads(backups[0].read_text()), empty_snapshot())
                original_apply(active_client, plan)

            with patch.object(importer, "get_supabase", return_value=client), \
                 patch.object(importer, "SCRIPT_DIR", root), \
                 patch.object(importer, "apply_plan", side_effect=check_backup), \
                 redirect_stdout(io.StringIO()):
                self.assertEqual(importer.migrate(["--file", str(path), "--apply"]), 0)
        self.assertGreater(client.writes, 0)

    def test_backup_failure_prevents_writes(self):
        client = FakeClient()
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "elo.txt"
            path.write_text(json.dumps(source()), encoding="utf-8")
            with patch.object(importer, "get_supabase", return_value=client), \
                 patch.object(importer, "SCRIPT_DIR", Path(tmp)), \
                 patch.object(importer, "write_json", side_effect=OSError("Disk full")), \
                 redirect_stdout(io.StringIO()):
                with self.assertRaises(OSError):
                    importer.migrate(["--file", str(path), "--apply"])
        self.assertEqual(client.writes, 0)


if __name__ == "__main__":
    unittest.main()
