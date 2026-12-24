import json
import unittest
from contextlib import nullcontext
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch
from event_store import export, export_catalog, preview_txt, public_source
from migrate_old_data import ANCHOR_DATE


class EventPreviewTests(unittest.TestCase):
    def test_export_keeps_reviewed_entrants_and_prefers_new_score_evidence(self):
        day = date(2026, 11, 28)
        event = dict(id=1, event_key='cup', name='听雪赛', series_name='上海大枪交流会',
                     legacy_ids=[], date=day, end_date=None, rating_dates=[day], level_id=None,
                     division_levels={}, award_titles=['听雪赛'], sources=[{'label': '核对记录'}])
        link = dict(tournament_id=1, player_id=2, history_id=22, rating_date=day,
                    method='label', source={'label': '更新时间'})
        people = [dict(id=1, name='甲', region=None), dict(id=2, name='乙', region='上海')]
        member = dict(tournament_id=1, player_id=2, player_name='乙', region='上海', evidence=['label'])
        pages = iter([[event], [], [link], [member], people])
        decisions = {'events': [{'id': 'cup', 'updateLabelPlayerIds': [2, 1]}]}
        with patch('event_store.DECISIONS') as source:
            source.read_text.return_value = json.dumps(decisions)
            catalog = export_catalog(lambda query, size: next(pages))
        cup = catalog['events'][0]
        self.assertEqual(cup['updateLabelPlayerIds'], [1])
        self.assertEqual(cup['playerCount'], 1)
        self.assertEqual([(p['playerId'], p['evidence']) for p in cup['participants']],
                         [(1, ['updateLabel']), (2, ['label'])])
        self.assertEqual([r['playerId'] for r in catalog['ratingLinks']], [2])

    def test_preview_flags_only_unlisted_update_labels(self):
        raw = {'Rank': [{'姓名': '甲', '更新时间': '冬赛', 'elo分': 300},
                        {'姓名': '乙', '更新时间': '冬赛', 'elo分': 400},
                        {'姓名': '丙', '峰值时间': '冬赛', 'elo分': 500}]}
        people = [dict(id=i, name=name) for i, name in enumerate('甲乙丙', 1)]
        result = preview_txt(raw, people, set(), {'冬赛'}, set(), set(), rosters={'冬赛': {1}})
        self.assertEqual(result['unlistedUpdateLabels'], [dict(row=2, playerId=2, name='乙', label='冬赛')])

    def test_interrupted_read_preserves_the_last_export(self):
        with TemporaryDirectory() as directory:
            target = Path(directory) / 'events.json'
            target.write_text('last complete catalog')
            def read(query, size=None):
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
