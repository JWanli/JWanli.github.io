"""Rank-only import with the same matching, preview, backup and lock as Elo import."""
import sys
from migrate_old_data import migrate


if __name__ == '__main__':
    try:
        sys.exit(migrate(rank_only=True))
    except Exception as exc:
        print(f'排名变化回填失败：{exc}', file=sys.stderr)
        sys.exit(1)
