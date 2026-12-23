import copy
import unittest
from datetime import date

from migrate_old_data import ANCHOR_DATE
from reconcile_events import reconcile


def fixture():
    days = (ANCHOR_DATE - date(2025, 5, 2)).days
    raw = {'Rank': [{'姓名': '甲', '地区': '上海', '昵称': '', 'elo分': '500', 'Elo峰值': '500',
                     '历史数据': f'{days},500', '更新时间': '2025年·测试赛', '峰值时间': '', '冠军': '2025年·测试赛·木枪'},
                    {'姓名': '乙', '地区': '上海', '昵称': '', 'elo分': '400', 'Elo峰值': '400',
                     '历史数据': f'{days},400', '更新时间': '', '峰值时间': ''}]}
    snapshot = {'players': [{'id': 1, 'name': '甲', 'region': '上海', 'achievements': {'champion': ['2025年·测试赛·木枪']}}, {'id': 2, 'name': '乙', 'region': '上海'}],
                'elo_history': [{'id': 10, 'player_id': 1, 'date': '2025-05-02', 'new_elo': 500},
                                {'id': 11, 'player_id': 2, 'date': '2025-05-02', 'new_elo': 400}]}
    decisions = {'events': [{'id': 'cup', 'title': '2025年·测试赛', 'labels': ['2025年·测试赛'],
                             'awardTitles': ['2025年·测试赛·木枪'], 'ratingDates': ['2025-05-02']}]}
    return raw, snapshot, decisions


class EventReconciliationTests(unittest.TestCase):
    def test_reviewed_update_label_only_adds_participation(self):
        raw, snapshot, decisions = fixture()
        raw['Rank'][1].update(历史数据='', 更新时间='2025年·测试赛')
        snapshot['elo_history'].pop()
        before, report = reconcile(raw, snapshot, decisions)
        self.assertEqual(report['unlistedUpdateLabels'], [{'playerId': 2, 'eventId': 'cup'}])
        decisions['events'][0]['updateLabelPlayerIds'] = [2]
        catalog, report = reconcile(raw, snapshot, decisions)
        self.assertEqual(report['unlistedUpdateLabels'], [])
        self.assertEqual(before['ratingLinks'], catalog['ratingLinks'])
        self.assertEqual(catalog['events'][0]['participants'][1]['evidence'], ['updateLabel'])
        for invalid in ([2, 2], [999]):
            decisions['events'][0]['updateLabelPlayerIds'] = invalid
            with self.assertRaises(ValueError):
                reconcile(raw, snapshot, decisions)

    def test_unique_day_cohort_includes_non_winners(self):
        catalog, report = reconcile(*fixture())
        self.assertEqual([x['playerId'] for x in catalog['ratingLinks']], [1, 2])
        self.assertEqual(catalog['ratingLinks'][0]['method'], 'label')
        self.assertEqual(catalog['ratingLinks'][1]['method'], 'cohort')
        self.assertEqual(report['summary']['linkedHistoryPoints'], 2)
        self.assertEqual(catalog['events'][0]['participants'], [
            {'playerId': 1, 'name': '甲', 'region': '上海', 'status': 'recorded', 'evidence': ['award', 'label']},
            {'playerId': 2, 'name': '乙', 'region': '上海', 'status': 'recorded', 'evidence': ['cohort']}])
        self.assertEqual(report['summary']['recordedParticipants'], 2)

    def test_shared_date_does_not_assign_every_player_to_every_event(self):
        raw, snapshot, decisions = fixture()
        other = copy.deepcopy(decisions['events'][0])
        other.update(id='other', title='2025年·另一赛', labels=['2025年·另一赛'], awardTitles=['2025年·另一赛'])
        decisions['events'].append(other)
        catalog, report = reconcile(raw, snapshot, decisions)
        self.assertEqual([(x['playerId'], x['eventId']) for x in catalog['ratingLinks']], [(1, 'cup')])
        self.assertEqual(len(report['unmatchedHistory']), 1)
        self.assertEqual([p['playerId'] for p in catalog['events'][0]['participants']], [1])
        self.assertEqual(catalog['events'][1]['participants'], [])
        raw['Rank'][1]['更新时间'] = '2025年·另一赛'
        catalog, _ = reconcile(raw, snapshot, decisions)
        self.assertEqual([(x['playerId'], x['eventId']) for x in catalog['ratingLinks']], [(1, 'cup'), (2, 'other')])
        self.assertEqual([p['playerId'] for p in catalog['events'][1]['participants']], [2])

    def test_missing_day_keeps_award_without_inventing_history(self):
        raw, snapshot, decisions = fixture()
        decisions['events'][0]['ratingDates'] = ['2025-05-03']
        catalog, report = reconcile(raw, snapshot, decisions)
        self.assertEqual(catalog['ratingLinks'], [])
        self.assertEqual(len(report['missingAwardHistory']), 1)
        self.assertEqual(len(report['anomalies']), 1)
        self.assertEqual(catalog['events'][0]['awards'], [
            {'playerId': 1, 'name': '甲', 'kind': 'champion', 'title': '2025年·测试赛·木枪'}])
        self.assertEqual(catalog['events'][0]['participants'], [
            {'playerId': 1, 'name': '甲', 'region': '上海', 'status': 'recorded', 'evidence': ['award']}])

    def test_event_awards_include_manual_profile_honors_without_history_or_txt_rows(self):
        raw, snapshot, decisions = fixture()
        snapshot['players'].append({'id': 3, 'name': '丙', 'region': '上海',
                                    'achievements': {'champion': ['2025年·测试赛·木枪'], 'top8': ['2025年·测试赛·木枪']}})
        catalog, report = reconcile(raw, snapshot, decisions)
        self.assertEqual([(a['playerId'], a['kind']) for a in catalog['events'][0]['awards']],
                         [(1, 'champion'), (3, 'champion'), (3, 'top8')])
        self.assertEqual(report['summary']['awards'], 3)
        self.assertNotIn(3, [link['playerId'] for link in catalog['ratingLinks']])
        self.assertEqual(len([p for p in catalog['events'][0]['participants'] if p['playerId'] == 3]), 1)

    def test_changed_score_or_ambiguous_identity_stops_generation(self):
        raw, snapshot, decisions = fixture()
        snapshot['elo_history'][0]['new_elo'] = 501
        with self.assertRaisesRegex(ValueError, '历史不一致'):
            reconcile(raw, snapshot, decisions)
        raw, snapshot, decisions = fixture()
        snapshot['players'].append({'id': 3, 'name': '甲', 'region': '上海'})
        with self.assertRaisesRegex(ValueError, '身份不是唯一'):
            reconcile(raw, snapshot, decisions)

    def test_exchange_classification_requires_reviewed_existing_unlinked_points(self):
        raw, snapshot, decisions = fixture()
        decisions['exchangeRatings'] = [{'playerId': 1, 'historyId': 10, 'date': '2025-05-02',
                                         'source': {'label': '维护者确认'}}]
        with self.assertRaisesRegex(ValueError, '与赛事关联冲突'):
            reconcile(raw, snapshot, decisions)
        decisions['events'][0]['ratingDates'] = ['2025-05-03']
        catalog, report = reconcile(raw, snapshot, decisions)
        self.assertEqual(len(catalog['events']), 1)
        self.assertEqual(catalog['ratingLinks'], [])
        self.assertEqual(catalog['exchangeRatings'], decisions['exchangeRatings'])
        self.assertEqual(report['unmatchedHistory'], [{'playerId': 2, 'historyId': 11, 'date': '2025-05-02'}])
        self.assertEqual(len(report['missingAwardHistory']), 1)
        decisions['exchangeRatings'][0]['historyId'] = 999
        with self.assertRaisesRegex(ValueError, '不存在'):
            reconcile(raw, snapshot, decisions)

    def test_multiday_event_keeps_each_real_record_and_detects_stale_labels(self):
        raw, snapshot, decisions = fixture()
        days = (ANCHOR_DATE - date(2025, 5, 3)).days
        raw['Rank'][0]['历史数据'] += f';{days},510'
        snapshot['elo_history'].append({'id': 12, 'player_id': 1, 'date': '2025-05-03', 'new_elo': 510})
        decisions['events'][0]['ratingDates'].append('2025-05-03')
        catalog, report = reconcile(raw, snapshot, decisions)
        self.assertEqual(catalog['events'][0]['endDate'], '2025-05-03')
        self.assertEqual(len(catalog['ratingLinks']), 3)
        self.assertEqual(report['anomalies'], [])
        self.assertEqual(len(catalog['events'][0]['participants']), 2)

    def test_levels_round_trip_without_changing_scores_awards_or_participation(self):
        raw, snapshot, decisions = fixture()
        before, _ = reconcile(raw, snapshot, decisions)
        decisions['levels'] = [{'id': 'a', 'label': 'A级', 'order': 10, 'tone': 'blue'}]
        decisions['events'][0]['levelId'] = 'a'
        decisions['events'][0]['divisionLevels'] = {'2025年·测试赛·木枪': None}
        after, _ = reconcile(raw, snapshot, decisions)
        self.assertEqual(after['levels'], decisions['levels'])
        self.assertEqual(after['events'][0]['divisionLevels'], decisions['events'][0]['divisionLevels'])
        self.assertEqual(after['events'][0]['levelId'], 'a')
        for key in ['participants', 'awards', 'ratingDates']:
            self.assertEqual(before['events'][0][key], after['events'][0][key])
        self.assertEqual(before['ratingLinks'], after['ratingLinks'])


if __name__ == '__main__':
    unittest.main()
