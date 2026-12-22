import unittest
from contextlib import nullcontext
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch
from event_store import export, preview_txt, public_source
from migrate_old_data import ANCHOR_DATE


class EventPreviewTests(unittest.TestCase):
    def test_interrupted_read_preserves_the_last_export(self):
        with TemporaryDirectory() as directory:
            target = Path(directory) / 'events.json'
            target.write_text('last complete catalog')
            def read(query, size=None):
                if 'tournament_levels' in query:
                    return []
                raise ConnectionError('disconnected')
            with patch('event_store.PUBLIC', target), patch('event_store.snapshot_reader', return_value=nullcontext(read)):
                with self.assertRaises(ConnectionError):
                    export(SimpleNamespace(small_batches=True, check=False))
            self.assertEqual(target.read_text(), 'last complete catalog')
            self.assertEqual(list(target.parent.iterdir()), [target])

    def test_source_exports_only_public_fields(self):
        src = {'label': '成绩单', 'url': 'https://example.org/results', 'note': '草稿'}
        self.assertEqual(public_source(src), {'label': '成绩单', 'url': 'https://example.org/results'})

    def test_seventh_places_are_detected_without_a_rating_point(self):
        row = {'姓名': '甲', 'elo分': 500, '七强': '冬赛'}
        people = [{'id': 5, 'name': '甲'}]
        result = preview_txt({'Rank': [row]}, people, set(), set(), {'冬赛'}, set())
        self.assertEqual(result['incomingAwardDifferences'][0]['kind'], 'top7')
        result = preview_txt({'Rank': [row]}, people, {(5, 'top7', '冬赛')}, set(), {'冬赛'}, set())
        self.assertFalse(result['incomingAwardDifferences'])

    def test_partial_input_does_not_infer_an_identity_or_hide_unknown_placements(self):
        day = (ANCHOR_DATE - date(2026, 12, 5)).days
        raw = {'Rank': [
            {'姓名': '甲', '地区': '上海', 'elo分': 500, '冠军': '已收录', '八强': '新赛',
             '更新时间': '新赛', '历史数据': f'{day},500', '十六强': '新赛'},
            {'姓名': '乙', '地区': '杭州', 'elo分': 600, '季军': '已收录', '历史数据': f'{day},600'}
        ]}
        people = [{'name': '甲', 'region': '上海', 'id': 303}, {'name': '乙', 'region': '其他', 'id': 304}]
        result = preview_txt(raw, people, {(303, 'champion', '已收录')}, set(), {'已收录'}, set())
        self.assertEqual(result['unmatchedIdentities'], [{'row': 2, 'name': '乙', 'candidateIds': []}])
        self.assertEqual(result['unknownTitles'], ['新赛'])
        self.assertEqual(result['labelDateCandidates'], {'新赛': ['2026-12-05']})
        self.assertEqual(result['unseenHistoryDates'], {'2026-12-05': 2})
        self.assertEqual(result['incomingAwardDifferences'],
                         [{'playerId': 303, 'name': '甲', 'kind': 'top8', 'title': '新赛'}])
        self.assertEqual(result['unsupportedPlacements'][0]['field'], '十六强')
