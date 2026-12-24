# 大枪等级分

[English](README.md)

这是一个面向传统大枪竞技的 Elo 等级分与排行榜网站。项目将记录的对抗或比赛结果转化为易于浏览的选手排名、竞技状态与等级分历史。

<!-- TODO: 在此补充线上站点地址。 -->
<!-- TODO: 在此补充一至两张项目截图或简短演示 GIF。 -->

## 项目亮点

- **等级分排行榜**：按 Elo 分数或活跃度排序，查看地区、等级与排名变化；进入页面时加载已发布数据，短时内存缓存减少重复访问的等待。
- **选手档案**：展示团体、荣誉、简介、最高分与 Elo 历史曲线。
- **等级分说明**：介绍 Elo 计算模型及排行榜标识的含义。
- **响应式界面**：适配桌面端与移动端，并支持浅色/深色主题切换。
- **GitHub Pages 部署**：使用 Hash 路由，无需服务器重写规则也可正常刷新页面。

## 技术栈

- Vue 3 与 Vite
- Vue Router（Hash History）
- Element Plus 与 `@vueuse/core`
- Supabase
- ECharts（通过 `vue-echarts` 集成）
- GitHub Actions 与 GitHub Pages

## 项目结构

```text
.
├── src/
│   ├── components/          # 共享图标与页面组件
│   ├── data/                # 前端数据访问逻辑，不存放数据文件
│   ├── style.css            # 全站颜色、字体与通用样式
│   ├── assets/              # 项目图片资源
│   ├── router/index.js      # 路由配置
│   ├── views/               # 首页、排行榜、信息页与选手详情页
│   ├── App.vue              # 公共布局、导航与主题切换
│   ├── main.js              # 应用入口
│   └── supabase.js          # Supabase 客户端配置
├── data-source/            # 赛事核对档案与已复核的参赛补录名单
├── public/data/            # 生成的网页赛事资料；禁止手工修改
├── docs/                   # 数据核对与维护说明
├── python_files/
│   ├── asset/               # 历史 Elo 原始数据
│   ├── migrate_old_data.py  # 历史数据导入工具
│   ├── backfill_rank_change.py
│   └── reset_import.py      # 会清空数据的重置工具
├── .github/workflows/
│   └── deploy.yml           # GitHub Pages 自动部署工作流
├── package.json
└── vite.config.js
```

## 本地开发

### 环境要求

- 使用 Node.js 22.12 或更高版本（部署工作流使用 Node.js 22）。
- 仅在运行数据维护脚本时，建议安装 Python 3.10 或更高版本。

### 安装与启动

```bash
npm install
npm run dev
```

### 构建与预览

```bash
npm run build
npm run preview
```

## Supabase 数据

网站通过 Supabase 读取选手、团体、选手与团体关系以及 Elo 历史数据。应用所需的数据表包括：

- `players`
- `teams`
- `player_teams`
- `elo_history`

### 安全说明

浏览器端只能使用 Supabase 的 publishable/anonymous key，并应配合正确的 Row Level Security（RLS）策略。不要将 `service_role` key 写入前端代码、README 或任何被提交的环境文件。

前端通过 Vite 环境变量配置客户端。本地开发可复制 `.env.example` 为 `.env.local` 并填入公开连接信息：

```bash
VITE_SUPABASE_URL=your-project-url
VITE_SUPABASE_ANON_KEY=your-publishable-key
```

仓库中的 `.env.production` 只保存公开客户端配置，使现有 Pages 构建继续可用。部署工作流支持用 GitHub Repository Variables `VITE_SUPABASE_URL` 和 `VITE_SUPABASE_ANON_KEY` 覆盖；保活工作流使用同一配置。构建会检查缺失配置及误填的服务端密钥，不会将 `SUPABASE_KEY` 注入前端。

实际表字段、只读核查、唯一约束迁移与权限核对流程见 [数据库维护说明](supabase/README.md)。2026-12-02 已在线上执行并验证约束与公众只读权限，所有原有记录保持不变。数据 API 的 Secret key 无法替代执行 SQL 所需的 `SUPABASE_DB_URL`。

### 网页读取与缓存

- 首页随入口脚本显示。进入排行榜时，浏览器使用 PostgREST 按当前排序向 Supabase 查询，每批 60 人，接近列表底部再读下一批。
- 打开选手页时，一次查询返回个人资料、团体、历史分数和历史总数。若数据库限制返回行数，仅补读剩余历史。排行榜和选手资料在内存中保存 60 秒，最多 40 项。刷新页面会清空缓存，失败或取消的查询不缓存。
- 赛事页和选手页共用同一份 [赛事快照](docs/event-data.md)。首次进入任一页面时，浏览器并行加载页面代码和赛事文件，切换页面时复用已验证的资料。仅修改 Supabase 中的赛事表不会自动更新网页，需要导出快照并发布。
- 曲线按个人历史绘制，利用赛事和交流记分的时间跨度计算横轴留白。即使赛事文件尚未加载或选手有更晚的分数，也会显示完整的个人历史。

## 历史数据维护

`python_files/migrate_old_data.py` 提供增量导入：保留选手 ID，只更新变化字段、补充缺失关系和历史记录。日常更新无需清空数据库。

安装 Python 依赖：

```bash
pip install -r python_files/requirements.txt
```

在仓库根目录或 `python_files/` 中创建不提交到 Git 的 `.env` 文件：

```bash
SUPABASE_URL=your-project-url
SUPABASE_KEY=your-server-side-key
```

在仓库根目录执行。默认只读取数据库并预览，不写入：

```bash
python python_files/migrate_old_data.py --file python_files/asset/elo_20260822.txt --report python_files/asset/import_preview.json
```

核对报告后，添加 `--apply` 执行：

```bash
python python_files/migrate_old_data.py --file python_files/asset/elo_20260822.txt --apply
```

执行时重新读取数据库、检查所有输入，再将涉及的四张表完整保存到 `python_files/asset/db_backup_*_before_incremental.json`，备份成功才开始写入。源文件、报告和备份目录已被 Git 忽略；本地备份仍需自行保管。

文件路径优先级：`--file` → `ELO_FILE` → `asset/elo.txt`。默认文件不存在时，仅在 `asset/` 下有唯一一个 `elo_*.txt` 时自动采用；多个文件时必须明确指定，不会猜测最新版本。

增量规则：

- **选手身份**：按去除首尾空格后的姓名、昵称、地区精确匹配，不用分数或活跃度识别人。无实名时沿用昵称作为姓名。同名、同昵称、重复身份等歧义会让整批导入停止写入，并在报告中列出候选 ID。
- **身份变更**：改名或地区变更可用 `--identity-map` 指定已有 ID。完全改名且没有任何相同姓名／昵称时无法自动识别，导入前必须主动提供映射，避免被当作新人。
- **历史记录**：当前文件按“每位选手每天一个等级分快照”解释。已有的 `source=import`、`match_id=null` 同日记录分数变化时原位更新，缺失日期才新增；不修改比赛关联记录。同日输入多个不同分数、数据库同日有多条导入记录时停止，不能把多场比赛数据直接当每日快照导入。
- **资料保留**：不覆盖简介、头像；荣誉和团体关系只补充、不移除；最高分不降低；文件中没有出现的选手和历史记录保留。删除错误荣誉、团体或下调历史最高分需要另行核对处理。
- **旧数据保护**：输入选手最新历史日期早于库内记录，或已有历史但输入缺少历史时停止，避免回退当前状态。这项检查不能辨别同日数据版本的新旧。
- **重复与恢复**：相同文件再次导入不产生写入。插入请求失败时立即停止，不盲目重试；部分写入可能已经成功，重新运行预览会按实际数据库状态计算剩余变更。

身份映射示例（JSON 数组，身份字段填写本次输入中的值；`player_id` 使用报告中的已有 ID）：

```json
[
  {"name": "示例选手", "nick_name": "新昵称", "region": "上海", "player_id": 123}
]
```

将文件保存到 `python_files/asset/identity_map.json`，在预览和执行命令中都加上 `--identity-map python_files/asset/identity_map.json`。若确认同名候选均不是此人，可用 `player_id: null` 允许新增；已有精确匹配时仍复用其 ID。

离线预览只需要 Python 标准库，不连接 Supabase，也不需要 `.env`：

```bash
python python_files/migrate_old_data.py --file python_files/asset/elo_20260822.txt --snapshot python_files/asset/db_backup_20260917_before_elo_20260822.json
python -m unittest discover -s python_files -p 'test_*.py' -v
```

`--snapshot` 不能与 `--apply` 同用。导入和回填共用 Windows/macOS/Linux 本地进程锁，避免同时执行。当前实现是顺序写入，不是跨表事务，也没有数据库级并发锁；跨机器仍只能有一个写入者。遇到冲突会在写入前停止，执行中的错误则需重新预览恢复。

`rank_change` 已包含在增量导入中。若只需回填排名变化，可运行 `python python_files/backfill_rank_change.py --file ...`：它复用相同的身份匹配、预览、备份和执行参数，只修改 `rank_change`，不创建选手，也不再按姓名批量兜底更新。`reset_import.py` 是独立的清空工具，不属于日常增量更新流程。

## 验证与持续集成

```bash
npm ci
npm test
npm run test:python
npx playwright install chromium
npm run test:e2e
```

单元测试覆盖请求竞态、失败重试、缓存过期、选手资料关联查询、完整历史分页和客户端配置；SQL 测试在嵌入式 PostgreSQL 中验证唯一约束、事务回滚和角色权限；浏览器测试构建生产版本并验证首页按需加载、主题切换、页脚链接、返回榜单缓存、排序、滚动加载、失败恢复、选手路由及手机曲线缩放。测试使用模拟接口，不修改线上数据。

Pull Request 自动运行 `.github/workflows/checks.yml`；推送 `main` 后，部署工作流先运行相同检查，全部通过再部署。Python 测试不依赖密钥或 Supabase 环境。

## 在 Supabase 维护赛事

在 [Table Editor](https://supabase.com/dashboard/project/hvsmloywzdlvegjfvyss/editor) 维护三张赛事表。`tournaments` 每届一行，包含组别、等级和记分日期。`tournament_awards` 保存获奖，`tournament_rating_links` 保存历史关联。导出时将获奖和记分关联与 `data-source/event-decisions.json` 中的补录名单合并。详见[维护步骤与 TXT 更新](docs/event-data.md)。

项目根目录的本地 `.env` 需配置 `SUPABASE_DB_URL`。激活装有维护依赖的 Python 环境后运行以下命令。

```bash
npm run preview:events -- --file python_files/asset/elo_20260822.txt
npm run data:events
npm run data:events -- --check
```

第一条只预览 TXT，第二条只更新本地网页快照，第三条只比对数据库和快照。上线仍需发布网页。

收到新 TXT 时先登记新增的赛事、组别和记分日。使用上文的 `migrate_old_data.py` 时加 `--with-events`，可以在同一份计划中预览选手、分数、获奖和赛事关联。核对后保留该参数并加 `--apply` 执行。请先处理报告中的身份或名次冲突。

## 部署

向 `main` 分支推送代码会触发 `.github/workflows/deploy.yml`。该工作流会使用 `npm ci` 安装依赖、构建 Vite 应用，并将 `dist/` 部署到 GitHub Pages。

项目使用 Hash 路由（`#/...`），因此可以兼容静态托管环境中的直接访问与刷新。

<!-- TODO: 如适用，请补充 GitHub Pages 设置及自定义域名配置。 -->

## TODO

P1 已实现并纳入 `main` 发布版本：已核对本地 TXT 的赛事标签与历史天数，将全部 69 个荣誉赛事／组别归并为 62 届，另补入香港邀请赛，共 63 届，821 条关联覆盖 820 个历史点。选手页仅在曲线悬停／点按显示赛事与获奖，赛事页使用纵向时间轴，支持系列和年份筛选。见 [逐场核对表](docs/event-date-audit.md) 和 [维护说明](docs/event-data.md)。独立的历史大事件／活动仍待后续整理，生产站点继续由 `main` 发布。

<!-- TODO: 补充维护者名称与联系方式。 -->
<!-- TODO: 补充贡献说明，或链接至 CONTRIBUTING.md。 -->
<!-- TODO: 选择并补充开源许可证。 -->

以下待办按优先级从高到低排列：

- [x] **P1 · 赛事与等级分曲线关联**：整理赛事、等级分日期与选手获奖记录的对应关系；悬停选手等级分曲线时，可查看对应赛事及获奖信息。
- [ ] **P2 · 历史大事件与活动时间轴**：按时间顺序展示大枪相关的历史大事件及活动。
- [ ] **P3 · 公众号文章与大枪地图**：支持在站内页面查看公众号文章，并提供“大枪地图”外链。
- [ ] **P4 · 英文页面**：增加网站英文版本。

### 已完成

- [x] 将 Python 导入脚本改为增量更新，支持预览、身份冲突检查、备份和重复执行。
