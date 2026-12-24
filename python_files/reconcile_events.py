"""Reconcile local TXT day cohorts with reviewed event dates; never write a database."""
import argparse
import hashlib
import json
from collections import defaultdict
from pathlib import Path

from migrate_old_data import ANCHOR_DATE, HONORS, identity, load_elo_txt, normalize_player


def add_reviewed_participants(events, players_by_id, decisions):
    """Retain reviewed TXT-only entrants until a score or award covers them."""
    by_id = {event['id']: event for event in events}
    seen = set()
    for decision in decisions['events']:
        reviewed = decision.get('updateLabelPlayerIds', [])
        if not reviewed:
            continue
        key = decision['id']
        if key not in by_id or key in seen:
            raise ValueError(f'更新时间补录的赛事重复或不存在：{key}')
        seen.add(key)
        if (not isinstance(reviewed, list)
                or any(type(pid) is not int or pid not in players_by_id for pid in reviewed)
                or len(set(reviewed)) != len(reviewed)):
            raise ValueError(f'更新时间补录的选手重复或不存在：{key}')
        event = by_id[key]
        roster = event['participants']
        extra = sorted(set(reviewed) - {p['playerId'] for p in roster})
        if extra:
            event['updateLabelPlayerIds'] = extra
            for pid in extra:
                person = players_by_id[pid]
                roster.append(dict(playerId=pid, name=person['name'], region=person.get('region') or '',
                                   status='recorded', evidence=['updateLabel']))
            roster.sort(key=lambda person: person['playerId'])


def reconcile(raw, snapshot, decisions):
    people = [normalize_player(row, i + 1) for i, row in enumerate(raw['Rank'])]
    identities, histories = defaultdict(list), defaultdict(list)
    for row in snapshot['players']:
        identities[identity(row)].append(row)
    for row in snapshot['elo_history']:
        histories[(row['player_id'], row['date'])].append(row)
    by_label, by_date, by_award = {}, defaultdict(list), {}
    for event in decisions['events']:
        for label in event['labels']:
            if label in by_label:
                raise ValueError(f'重复赛事标签：{label}')
            by_label[label] = event
        for title in event['awardTitles']:
            if title in by_award:
                raise ValueError(f'重复荣誉名称：{title}')
            by_award[title] = event
        for date in event['ratingDates']:
            by_date[date].append(event)

    explicit = set()
    evidence, anomalies, matched_people = defaultdict(list), [], []
    overrides = {identity(row): row['playerId'] for row in decisions.get('identityOverrides', [])}
    for i, (row, person) in enumerate(zip(raw['Rank'], people)):
        matches = identities[identity(person['payload'])]
        if identity(person['payload']) in overrides:
            matches = [p for p in snapshot['players'] if p['id'] == overrides[identity(person['payload'])]]
        if len(matches) != 1:
            raise ValueError(f'选手身份不是唯一对应：第 {i + 1} 行')
        matched_people.append(matches[0])
        for field in ('更新时间', '峰值时间'):
            label = row.get(field, '').strip()
            event = by_label.get(label)
            if not event or not person['history']:
                continue
            dates = ([max(person['history'])] if field == '更新时间' else
                     [d for d, score in person['history'].items() if score == int(row.get('Elo峰值') or 0)])
            for date in dates:
                item = {'playerId': matches[0]['id'], 'name': person['payload']['name'],
                        'field': field, 'label': label, 'date': date}
                if date in event['ratingDates']:
                    explicit.add((i, event['id'], date))
                    evidence[event['id']].append(item)
                else:
                    anomalies.append(item)

    reviewed_exchanges = decisions.get('exchangeRatings', [])
    exchange_by_key = {(row['playerId'], row['historyId'], row['date']): row for row in reviewed_exchanges}
    if len(exchange_by_key) != len(reviewed_exchanges):
        raise ValueError('交流记分记录重复')
    links, exchanges, missing_awards, unmatched_points = [], [], [], []
    for i, person in enumerate(people):
        pid = matched_people[i]['id']
        titles = {title for values in person['honors'].values() for title in values}
        unknown = titles - by_award.keys()
        if unknown:
            raise ValueError(f'尚未整理的荣誉赛事：{sorted(unknown)}')
        for date, score in person['history'].items():
            rows = histories[(pid, date)]
            if len(rows) != 1 or rows[0]['new_elo'] != score:
                raise ValueError(f'TXT 与快照历史不一致：选手 {pid} / {date}')
            assigned = []
            for event in by_date[date]:
                has_label = (i, event['id'], date) in explicit
                has_award = bool(titles.intersection(event['awardTitles']))
                # One day can contain different events: only a named record or
                # an award identifies membership when the cohort is ambiguous.
                if len(by_date[date]) > 1 and not (has_label or has_award):
                    continue
                method = 'label' if has_label else 'award' if len(by_date[date]) > 1 else 'cohort'
                source = {'label': {'label': 'TXT 赛事标签与历史天数对应', 'award': 'TXT 同日记录与该赛事荣誉对应', 'cohort': 'TXT 同一天数的赛事批次对应'}[method]}
                links.append({'eventId': event['id'], 'playerId': pid, 'historyId': rows[0]['id'],
                              'date': date, 'method': method, 'source': source})
                assigned.append(event['id'])
            exchange = exchange_by_key.get((pid, rows[0]['id'], date))
            if exchange:
                if assigned:
                    raise ValueError(f'交流记分与赛事关联冲突：选手 {pid} / {date}')
                exchanges.append(exchange)
            elif not assigned:
                unmatched_points.append({'playerId': pid, 'date': date, 'historyId': rows[0]['id']})
        for title in sorted(titles):
            event = by_award[title]
            if not any(d in person['history'] for d in event['ratingDates']):
                missing_awards.append({'playerId': pid, 'name': person['payload']['name'], 'title': title})

    if len(exchanges) != len(reviewed_exchanges):
        raise ValueError('已确认的交流记分在 TXT 或快照中不存在')
    # Honor lists are independent of rating history. Use the public profile
    # snapshot so manually maintained honors are included as well as TXT data.
    awards_by_event = defaultdict(list)
    award_order = {kind: i for i, kind in enumerate(HONORS.values())}
    for player in snapshot['players']:
        for kind, titles in (player.get('achievements') or {}).items():
            if kind not in award_order:
                raise ValueError(f'未知荣誉类型：{kind}')
            for title in dict.fromkeys(titles):
                if title not in by_award:
                    raise ValueError(f'尚未整理的荣誉赛事：{title}')
                event = by_award[title]
                awards_by_event[event['id']].append({'playerId': player['id'], 'name': player['name'],
                                                    'kind': kind, 'title': title})
    events = []
    players_by_id = {player['id']: player for player in snapshot['players']}
    for event in decisions['events']:
        dates = sorted(event['ratingDates'])
        members = {row['playerId'] for row in links if row['eventId'] == event['id']}
        participant_evidence = defaultdict(set)
        for link in links:
            if link['eventId'] == event['id']:
                participant_evidence[link['playerId']].add(link['method'])
        for award in awards_by_event[event['id']]:
            participant_evidence[award['playerId']].add('award')
        participants = [{'playerId': pid, 'name': players_by_id[pid]['name'],
                         'region': players_by_id[pid].get('region') or '',
                         'status': 'recorded',
                         'evidence': sorted(evidence)} for pid, evidence in sorted(participant_evidence.items())]
        sources = [{'label': '本地 TXT：赛事标签、历史天数及获奖记录交叉核对'}]
        if event.get('externalSource'):
            sources.append(event['externalSource'])
        if event.get('maintainerSource'):
            sources.append(event['maintainerSource'])
        events.append({
            'id': event['id'], 'legacyIds': event.get('legacyIds', []), 'title': event['title'],
            'series': event.get('series', event['title'][6:]),
            'date': dates[0] if dates else event['title'][:4],
            'endDate': dates[-1] if len(dates) > 1 else None,
            'ratingDates': dates, 'dateBasis': 'record' if dates else 'pending',
            'awardTitles': event['awardTitles'], 'sources': sources, 'playerCount': len(members),
            'levelId': event.get('levelId'), 'divisionLevels': event.get('divisionLevels', {}),
            'participants': participants,
            'awards': sorted(awards_by_event[event['id']],
                             key=lambda a: (event['awardTitles'].index(a['title']), award_order[a['kind']], a['playerId'])),
        })
    add_reviewed_participants(events, players_by_id, decisions)
    roster = {e['id']: {p['playerId'] for p in e['participants']} for e in events}
    missing_labels = []
    for row, player in zip(raw['Rank'], matched_people):
        event = by_label.get(row.get('更新时间', '').strip())
        if event and player['id'] not in roster[event['id']]:
            missing_labels.append({'playerId': player['id'], 'eventId': event['id']})
    report = {'unlistedUpdateLabels': missing_labels, 'events': [{**event, 'evidence': evidence[event['id']],
                          'linkCount': sum(row['eventId'] == event['id'] for row in links)} for event in decisions['events']],
              'anomalies': anomalies, 'missingAwardHistory': missing_awards, 'unmatchedHistory': unmatched_points,
              'exchangeHistory': exchanges,
              'summary': {'unlistedUpdateLabels': len(missing_labels), 'events': len(events), 'datedEvents': sum(bool(e['ratingDates']) for e in events),
                          'ratingLinks': len(links), 'linkedHistoryPoints': len({r['historyId'] for r in links}),
                          'historyPoints': sum(len(p['history']) for p in people),
                          'awards': sum(len(e['awards']) for e in events),
                          'participants': sum(len(e['participants']) for e in events),
                          'recordedParticipants': sum(p['status'] == 'recorded' for e in events for p in e['participants']),
                          'exchangeHistoryPoints': len(exchanges), 'unmatchedHistoryPoints': len(unmatched_points),
                          'missingAwardHistory': len(missing_awards), 'anomalies': len(anomalies)}}
    return {'version': 1, 'levels': decisions.get('levels', []), 'events': events,
            'ratingLinks': links, 'exchangeRatings': exchanges}, report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--file', required=True)
    parser.add_argument('--snapshot', required=True)
    parser.add_argument('--decisions', default='data-source/event-decisions.json')
    parser.add_argument('--output', required=True)
    parser.add_argument('--report', required=True)
    args = parser.parse_args()
    raw = load_elo_txt(args.file)
    snapshot = json.loads(Path(args.snapshot).read_text())
    decisions = json.loads(Path(args.decisions).read_text())
    catalog, report = reconcile(raw, snapshot, decisions)
    report['sourceFile'] = Path(args.file).name
    report['sourceSha256'] = hashlib.sha256(Path(args.file).read_bytes()).hexdigest()
    report['anchorDate'] = ANCHOR_DATE.isoformat()
    for path, value in [(args.output, catalog), (args.report, report)]:
        Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(report['summary'], ensure_ascii=False))


if __name__ == '__main__':
    main()
