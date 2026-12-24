# Da Qiang Elo Rating

[简体中文](README.zh-CN.md)

An Elo-based rating and leaderboard website for traditional spear (大枪) competition. It turns recorded match results into an accessible view of player rankings, competitive form, and rating history.

<!-- TODO: Add the public site URL here. -->
<!-- TODO: Add one or two screenshots or a short demo GIF here. -->

## Highlights

- **Rating leaderboard** — sort by Elo or activity and view region, grade, and rank movement. Published data loads on page entry, with a brief in-memory cache for repeat visits.
- **Player profiles** — view team information, achievements, biography, peak rating, and Elo history charts.
- **Rating guide** — explains the Elo calculation model and the meaning of leaderboard indicators.
- **Responsive interface** — works across desktop and mobile layouts, with a light/dark theme toggle.
- **GitHub Pages deployment** — uses hash-based routing so page refreshes work without server-side rewrites.

## Technology

- Vue 3 and Vite
- Vue Router with hash history
- Element Plus and `@vueuse/core`
- Supabase
- ECharts through `vue-echarts`
- GitHub Actions and GitHub Pages

## Project layout

```text
.
├── src/
│   ├── components/          # Shared icons and UI components
│   ├── data/                # Data access code, not data files
│   ├── style.css            # Shared theme, typography and UI styles
│   ├── assets/              # Project images
│   ├── router/index.js      # Application routes
│   ├── views/               # Home, leaderboard, information, and profile views
│   ├── App.vue              # Shared layout, navigation, and theme switch
│   ├── main.js              # Application entry point
│   └── supabase.js          # Supabase client configuration
├── data-source/            # Event review archive and verified roster additions
├── public/data/            # Generated event catalog; do not edit manually
├── docs/                   # Data audits and maintenance guides
├── python_files/
│   ├── asset/               # Historical Elo source data
│   ├── migrate_old_data.py  # Historical data import utility
│   ├── backfill_rank_change.py
│   └── reset_import.py      # Destructive database reset utility
├── .github/workflows/
│   └── deploy.yml           # GitHub Pages workflow
├── package.json
└── vite.config.js
```

## Local development

### Requirements

- Node.js 22.12 or later (deployment uses Node.js 22).
- Python 3.10 or later is recommended only when running the data-maintenance scripts.

### Install and run

```bash
npm install
npm run dev
```

### Build and preview

```bash
npm run build
npm run preview
```

## Supabase data

The web client reads player, team, player-team relationship, and Elo-history data from Supabase. The application expects tables equivalent to:

- `players`
- `teams`
- `player_teams`
- `elo_history`

### Security note

Browser code may use only a Supabase publishable/anonymous key protected by appropriate Row Level Security policies. Never expose a `service_role` key in frontend code, documentation, or a committed environment file.

The client uses Vite environment variables. For local development, copy `.env.example` to `.env.local` and fill in public connection settings:

```bash
VITE_SUPABASE_URL=your-project-url
VITE_SUPABASE_ANON_KEY=your-publishable-key
```

The tracked `.env.production` contains only public browser settings, preserving the existing Pages deployment. Repository Variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` can override them in the deployment workflow; the heartbeat shares the same configuration. Builds reject missing configuration and server-side keys. `SUPABASE_KEY` is never injected into the browser.

See [database maintenance](supabase/README.md) for observed table fields, read-only audits, additive constraints, and permission verification. The constraints and public read permissions were applied and verified on 2026-12-02 with all existing records preserved. A secret Data API key cannot substitute for the `SUPABASE_DB_URL` needed for SQL access.

### Browser reads and caching

The home page ships with the entry module. The native leaderboard reads 60 players
at a time in the selected order. A profile uses one PostgREST query for the player,
teams, ordered scores and history count. It fetches additional history pages only
when the server caps the embedded rows. Successful ranking pages and profiles share
a 60-second in-memory cache with up to 40 entries. Reloading clears it.

The timeline and player profiles share the [published event catalog](docs/event-data.md).
The first visit starts the versioned JSON request alongside the page code. Edits to
event tables become visible after a fresh export and deployment. Event and exchange
dates supply chart padding. Each player's full score history remains visible even
when the catalog is unavailable or their latest score falls outside its range.

The profile loads the chart independently from player data, so a slow chart
download does not block details or honors. Hovering or focusing an internal link
for 120 ms prefetches its route code (and the chart for profile links), without
querying player records. Touch hover, Save-Data and 2G connections skip prefetching.
The header uses a 120-pixel WebP generated from the original logo (40 CSS pixels
at up to 3× density). To regenerate it with `cwebp`:

```bash
cwebp -quiet -q 82 -resize 120 0 src/assets/logo.jpg -o src/assets/logo-small.webp
```

The four fixed formulas remain editable as TeX in `src/views/Info.vue`.
`scripts/prerender-math.mjs` converts them to self-contained SVG during Vite
build/dev transforms, using MathJax 3 to preserve the existing notation. MathJax
is a build-only dependency: readers download no formula engine or external
fonts. Invalid formulas fail the build rather than appearing as raw TeX.

## Historical data maintenance

`python_files/migrate_old_data.py` imports incremental changes while retaining player IDs. Routine updates do not require resetting the database.

Install the Python dependencies:

```bash
pip install -r python_files/requirements.txt
```

Create an untracked `.env` file in the repository root or `python_files/` directory:

```bash
SUPABASE_URL=your-project-url
SUPABASE_KEY=your-server-side-key
```

Run from the repository root. By default, this only reads the database and previews changes:

```bash
python python_files/migrate_old_data.py --file python_files/asset/elo_20260822.txt --report python_files/asset/import_preview.json
```

After reviewing the report, add `--apply`:

```bash
python python_files/migrate_old_data.py --file python_files/asset/elo_20260822.txt --apply
```

Each apply reads fresh database state and validates the entire input before writing. It saves all four affected tables to `python_files/asset/db_backup_*_before_incremental.json` first; a failed backup prevents writes. Files under `asset/` are ignored by Git. Keep local backups separately as needed.

File selection: `--file`, then `ELO_FILE`, then `asset/elo.txt`. If the default is missing, a single `asset/elo_*.txt` is accepted. Multiple candidates require an explicit path.

Import rules:

- **Identity:** match trimmed name, nickname, and region, never Elo or activity. A nickname supplies the name when no real name is present. Ambiguous identities stop the batch before writes and report candidate IDs.
- **Renames:** use `--identity-map` to retain the existing ID when identity fields change. A completely changed name with no shared name/nickname cannot be detected automatically and must be mapped before import.
- **History:** the input represents one daily rating snapshot per player. Update an existing same-date row only when `source=import` and `match_id=null`; insert missing dates. Match-linked history is untouched. Conflicting same-day input scores or multiple existing imported points on a relevant date block the batch. Raw per-match results are not daily snapshots.
- **Preservation:** keep biographies and avatars, merge honors and team memberships, never lower peak Elo, and retain players/history absent from the input. Removing incorrect honors or memberships, or lowering an incorrect peak, requires separate review.
- **Stale input:** block players whose latest input history is older than database history, or whose history is missing while the database has it. This cannot distinguish revisions from the same day.
- **Retries:** identical input produces no further writes. A failed insert stops immediately because the server may have committed before the response was lost. Rerun preview against fresh database state to resume.

An identity map is a JSON array using incoming identity fields and an existing ID from the report:

```json
[
  {"name": "Example Player", "nick_name": "New Nickname", "region": "Shanghai", "player_id": 123}
]
```

Save it to `python_files/asset/identity_map.json` and add `--identity-map python_files/asset/identity_map.json` to preview and apply. Use `player_id: null` only after confirming that same-name candidates are different people; an exact existing match is still reused.

Offline preview and tests need only the Python standard library, no credentials or Supabase connection:

```bash
python python_files/migrate_old_data.py --file python_files/asset/elo_20260822.txt --snapshot python_files/asset/db_backup_20260917_before_elo_20260822.json
python -m unittest discover -s python_files -p 'test_*.py' -v
```

`--snapshot` cannot be combined with `--apply`. Import and rank backfill share a local process lock on Windows/macOS/Linux. Writes remain sequential, not a cross-table transaction, with no database-level concurrency lock. Keep one writer across machines. Preflight conflicts prevent all writes; errors during application require a fresh preview to recover.

Incremental import already updates `rank_change`. To update only that field, run `python python_files/backfill_rank_change.py --file ...`. It shares identity matching, preview, backups, and CLI options, never creates players, and no longer falls back to bulk name matching. `reset_import.py` is a separate destructive utility outside routine updates.

## Validation and CI

```bash
npm ci
npm test
npm run test:python
npx playwright install chromium
npm run test:e2e
```

Unit tests cover request races, retries, cache expiry, embedded profile queries, complete history pagination, and public configuration. SQL tests use embedded PostgreSQL to verify constraints, rollback, and role permissions. Browser tests build production assets and check lightweight homepage loading, theme controls, footer links, cached navigation, sorting, scrolling, failures, profile routes, and mobile chart zoom with mocked endpoints. Tests never mutate the live database.

Pull requests run `.github/workflows/checks.yml`. The `main` deployment runs those checks before building and publishing Pages. Python tests require no credentials or Supabase environment.

## Tournament maintenance

In Supabase, edit editions, divisions, grades and rating dates in `tournaments`.
The two related tables are `tournament_awards` and `tournament_rating_links`.
The static export combines awards and rating links with reviewed roster additions in `data-source/event-decisions.json`.
With the Python maintenance environment active and `SUPABASE_DB_URL` in the
ignored root `.env`, run `npm run preview:events -- --file <path>` for a
read-only TXT comparison. Register new editions first. Pass `--with-events`
to `migrate_old_data.py` to include missing awards and associations in the
incremental plan. Review it before adding `--apply`. Run `npm run data:events` to export, then
`npm run data:events -- --check` to check the snapshot against the database.
Review and publish the export via the normal Git workflow. See the
[maintenance guide](docs/event-data.md) for the distinction from rating imports.

## Deployment

Pushing to the `main` branch triggers `.github/workflows/deploy.yml`. The workflow installs dependencies with `npm ci`, builds the Vite app, and deploys `dist/` to GitHub Pages.

The router uses hash history (`#/...`), which keeps direct navigation and refreshes compatible with static hosting.

<!-- TODO: Add the repository's GitHub Pages settings and custom-domain instructions, if applicable. -->

## TODO

P1 is implemented and included in the `main` release. Local TXT event labels and day offsets now map all 69 award labels into 62 editions, plus the documented Hong Kong invitational: 63 editions and 821 associations covering 820 historical points. Profiles show events and division awards in chart tooltips only. The compact competition timeline supports series and year filters, award tabs, and paginated partial participant lists (842 entries across 332 players, including participation established by a unique reviewed competition date). Configurable edition and division levels are ready for future grading rules; no actual levels are assigned yet. See the [date audit](docs/event-date-audit.md) and [maintenance guide](docs/event-data.md) (Chinese). Historical milestones beyond competitions remain future work; production still deploys from `main`.

<!-- TODO: Add the maintainer name and contact channel. -->
<!-- TODO: Add contribution guidelines or link to CONTRIBUTING.md. -->
<!-- TODO: Choose and add a license. -->

Planned work, ordered from highest to lowest priority:

- [x] **P1 · Link competitions to rating history**: Organize the relationships between competitions, rating dates, and player awards; show the corresponding competition and awards when hovering over a player's rating curve.
- [ ] **P2 · Historical milestones and activity timeline**: Present major events and activities in the Da Qiang community in chronological order.
- [ ] **P3 · WeChat articles and Da Qiang Map**: Let visitors read WeChat Official Account articles within the website, and provide an external link to the Da Qiang Map.
- [ ] **P4 · English pages**: Add an English version of the website.

### Completed

- [x] Incremental import with previews, identity conflict checks, backups, and repeatable execution.
