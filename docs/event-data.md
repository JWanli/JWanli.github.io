# 赛事与等级分关联维护

修改继续在 `feat/event-rating-links` 分支进行，生产由 `main` 发布。当前包含曲线赛事悬停和赛事时间轴；独立于赛事的历史大事件／活动仍为后续事项。

## 已核对的数据

完整逐场记录见 [赛事日期核对表](event-date-audit.md)。本地 TXT 的历史天数按 `2050-01-01 − 天数` 还原；以更新时间、峰值时间中的赛事标签和获奖选手同批天数交叉核对。

- 61 个荣誉赛事／组别名称归并为 54 届赛事，另补入 TXT 明确记录的 2024 香港邀请赛，共 55 届。
- 55 届已有记录日期，725 条关联覆盖 724 个历史点。其余 32 个点缺少明确赛事名称，保持原数据。
- 43 项荣誉没有对应日的历史分数点，荣誉保留，不补造曲线点。
- 2024 南京国际大枪竞赛按维护者补充日期记为 2024-12-07，成绩仅部分收录。
- 2023-06-11 存在两个赛事标签，仅有相应标签或获奖依据的选手会建立关联，不对同日所有选手无差别挂两场赛事。
- 不写线上数据库，不重算等级分，Python 增量导入工具保持原逻辑。

## 系列、届次与组别

`series` 是跨年系列，例如“上海大枪交流会”。每年的春季、夏季、冬季或预选赛保留独立的赛事 ID 和日期；同一届的木枪、碳枪作为 `awardTitles` 中的组别保留，曲线悬停会显示“木枪 · 冠军”等具体荣誉。

时间轴默认由近到远、按年分组；可按系列、年份和名称筛选。系列标签可以打开该系列的历届记录。合并组别前的链接保存在 `legacyIds`，已有荣誉链接仍能打开相应赛事。

## 数据文件与复核

- `data/event-date-decisions.json`：逐届核对后的日期、系列、原始名称、别名和说明。日期不确定时保留空的 `ratingDates`，不以相近日期强行对应。
- `public/data/events.json`：供页面读取的派生资料，包含赛事和明确的选手／历史记录 ID 关联。
- `python_files/asset/event_reconciliation.json`：本地详细报告，包括标签候选、未关联历史、缺失日期的荣誉；不会提交到 Git。

重新生成资料：

```bash
python3 python_files/reconcile_events.py \
  --file python_files/asset/elo_20260822.txt \
  --snapshot python_files/asset/event_link_snapshot.json \
  --output public/data/events.json \
  --report python_files/asset/event_reconciliation.json
npm run check:events -- python_files/asset/event_link_snapshot.json
```

快照包含 `players` 和 `elo_history` 数组。生成前检查选手身份唯一、TXT 分数与快照历史一致；显式身份变更记录放在核对文件的 `identityOverrides` 中。日期批次只对核对文件指定的日期生效，不自动采纳候选。跨日赛事保留实际存在的多个日期，不生成新分数。

来源只记录客观资料与核对依据。赛事可以仅有本地资料，网上搜不到不影响收录。外部链接仅接受 HTTP(S)，悬停文字转义 HTML。

## 页面与验证

选手页仅在曲线悬停／手机点按时显示赛事、组别与获奖，不设置额外的“赛事与获奖”详情区或日期下拉框。赛事资料加载失败时，曲线仍可使用，并提供简短重试提示。

```bash
npm test
npm run test:python
npm run test:e2e
npm run build
```

浏览器测试使用独立的 `dist-e2e` 和 4174 端口，不覆盖 4173 端口上的实际数据预览。构建会检查资料结构、重复名称和关联日期；带快照的检查还核对全部荣誉覆盖及历史记录 ID。

推送开发分支只运行检查。部署任务要求 `refs/heads/main`，不同分支的部署并发组也隔离；未经合并不影响正式网站。
