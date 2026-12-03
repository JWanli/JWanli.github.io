<template>
  <div class="page-container info-page">
    <div class="info-main">
      <div class="page-heading">
        <h1>数据与评级说明</h1>
        <p class="subtitle">大枪等级分系统说明</p>
      </div>

      <div class="cards-layout">
        <section id="rank-card" class="info-anchor">
          <el-card class="info-card" shadow="never">
            <template #header>
              <div class="card-header">
                <h3 class="section-label"><AppIcon name="ranking" />排名页</h3>
              </div>
            </template>
            <div class="card-body">
              <p class="text-body">数据随赛事资料收录和等级分导入而更新。进入页面时读取已发布数据；页面停留期间不会自动刷新。</p>
              <ul class="bullet-list">
                <li class="text-body"><strong>【地区】</strong>通常为城市，也可能为省、县，总之以选手自我认同的地区名称作显示。</li>
                <li class="text-body"><strong>【位序】</strong>对应当前排序后的列表位置。默认按分数从高到低排列，点击“分数”或“活跃”表头可切换升序、降序；取消排序后恢复分数降序。</li>
                <li class="text-body"><strong>【选手名】</strong>为选手实名+昵称（灰色），无实名选手直接显示昵称。</li>
                <li class="text-body"><strong>【Elo】</strong>Elo等级分为国际通用的竞技预测评分系统，大枪等级分采用的具体算法包含若干修正，详见后文“公式汇总”部分。</li>
                <li class="text-body"><strong>【活跃】</strong>刻画选手在长时段内参赛情况的数值，也可看作对Elo分的可靠性测量，详见后文“公式汇总”部分。</li>
                <li class="text-body">&nbsp;点击任意选手行，可进入选手详情页，查看所属团体、当前与历史最高等级分、历史曲线、赛事荣誉和简介。</li>
                <li class="text-body">&nbsp;选手名前方的 &nbsp; <span class="inline-change" aria-hidden="true"><span class="rank-change-up">↑</span> <span class="rank-change-down">↓</span> <span class="rank-change-new">+</span></span> 图标代表其位序在最新更新中发生了变动（上升、下降、新入榜），<span class="rank-change-up">↑</span> <span class="rank-change-down">↓</span> 仅在按分数降序排列时显示，新入榜标记在其他排序下也会显示。注意：被动改变位序（因他人位序变化）不会显示图标。</li>
                <li class="text-body">&nbsp;选手荣誉称号（显示在选手名称后方的彩色图标）含义取决于认证称号的组织团体，如：枪法武艺联盟（枪武联）的武艺共识评价（已录入），国际大枪机构（IDO）的枪士制度（待录入）。</li>
              </ul>
            </div>
          </el-card>
        </section>

        <section id="formula-card" class="info-anchor">
          <el-card class="info-card" shadow="never">
            <template #header>
              <div class="card-header">
                <h3 class="section-label"><AppIcon name="formula" />公式汇总</h3>
              </div>
            </template>
            <div class="card-body">
              <div class="rule-section">
                <h4 class="sub-title ">ELO 等级分</h4>
                <p class="text-body">Elo等级分是一种用于计算相对竞技水平的评分系统，广泛应用于棋类、电子竞技、体育比赛等场景。</p>
                <p class="text-body">其核心思想是：赛前根据双方分差计算预期胜率；根据结果与胜率差值调整分数；好于预期则加分，反之减分；差距越大，分数改变量越大。</p>
                <p class="text-body">选手A的预期胜率公式：</p>
                <div class="math-formula" v-pre>
                  \[ E_A = \frac{1}{1 + 10^{(R_B - R_A) / 400}} \]
                </div>
                <p class="text-body">选手A的等级分更新公式：</p>
                <div class="math-formula" v-pre>
                  \[ R_A' = R_A + K \times (S_A - E_A) \]
                </div>
                <p class="text-body text-note">K的取值：通常为32，在大枪等级分的计算中我们根据比赛中每局的回合数（或折算回合数）来确定K值。</p>
                <p class="text-body">以下为已使用的不同比赛类型：</p>
                <ul class="event-list text-body">
                  <li>1回合：K=8</li>
                  <li>3回合：K=16</li>
                  <li>2本制：K=20</li>
                  <li>5回合：K=24</li>
                  <li>7回合：K=32</li>
                  <li>满5回合：K=32</li>
                  <li>最小回合数≥4：K=32</li>
                </ul>
                <p class="text-body">当一场比赛包含多局时（如：三局两胜制），每局比赛独立计算分数。</p>
                <p class="text-body">注：两位选手间的一次比赛为“场”，由休息时间分割的比赛流程为“局”，每一次计分结算为“回合”。即：场＞局＞回合。</p>
                <p class="text-body">S的取值：通常采用 胜1 负0 平0.5 计分，在大枪等级分的计算中使用了略特殊的方式。</p>

                <div class="spacer" aria-hidden="true"></div>
                <h4 class="sub-title">大枪等级分专属机制</h4>
                <p class="text-body">比赛结果S根据比分与赛制进行计算：</p>
                <p class="text-body">记比赛结果（单局）分数为P。</p>
                <p class="text-body">固定回合数赛制：无论提前结束或加赛回合，记实际比赛回合数为C，存在得分的回合数为G。</p>
                <p class="text-body">选手A的比赛结果公式：</p>
                <div class="math-formula" v-pre>
                  \[ S_A = \frac{P_A}{P_A + P_B} \times \frac{G}{C} + \frac{C - G}{C \times 2} \]
                </div>
                <p class="text-body">固定上限分赛制：无论加分制或减分制，记上限分为Q。</p>
                <p class="text-body">选手A的比赛结果公式：</p>
                <div class="math-formula" v-pre>
                  \[ S_A = \frac{P_A + Q - P_B}{Q \times 2} \]
                </div>
                <p class="text-body text-note">允许P＞Q或P＜0</p>
                <p class="text-body">还有其它一些机制用以适配当下大枪技击运动发展情况：</p>
                <ul class="event-list text-body">
                  <li>比赛中与非同城同团体对手交手将额外获得等级分：对手赛后等级分的1/600。</li>
                  <li>选手活跃值过低且赛后等级分变更值较大时，可能触发重新定级，即作为无等级分选手计算。</li>
                  <li>若比赛中有无等级分选手参赛，首先在等级分选手间计算赛后值，根据该值定级新选手作为其赛前值，最后重新以赛前值计算全部选手赛后值。</li>
                </ul>

                <div class="spacer" aria-hidden="true"></div>
                <h4 class="sub-title">活跃值</h4>
                <p class="text-body">活跃值计算与三要素相关：</p>
                <ul class="event-list text-body">
                  <li>最近更新时间至当前时间的天数：时间越久活跃值越低。</li>
                  <li>在交手网络中的位置：统计每个选手与其它选手是否有过交手记录，与最多高等级分选手交手过的选手置为第0层（≠最高分选手），与他（们）交手过的为第1层，依次类推。每增加一个新的交手对手可以增加自身权重，但增量系数由对手所在层决定，层越小系数越大，同层对手的累加值有上限，层越小上限越高。</li>
                  <li>当前等级分：当选手等级分越高时，活跃值的自然衰减速度会越慢（因为预期低分选手的等级分在长期不参赛下的不确定性更大），即越不容易触发重新定级。</li>
                </ul>
              </div>
            </div>
          </el-card>
        </section>

        <section id="event-card" class="info-anchor">
          <el-card class="info-card" shadow="never">
            <template #header>
              <div class="card-header">
                <h3 class="section-label"><AppIcon name="trophy" />赛事信息</h3>
              </div>
            </template>
            <div class="card-body">
              <p class="text-body">按拼音顺序排列（括号中为录入起始年份）：</p>
              <ul class="event-list text-body">
                <li>北斗历史剑术联盟大枪示范赛（2021）</li>
                <li>北京藏锋杯大枪交流赛（2025）</li>
                <li>长三角中国武道文化节大枪赛（2025）</li>
                <li>成都览山鉴水兵击赛长枪赛（2024）</li>
                <li>“打金章”擂台赛大枪技击项目（2026）</li>
                <li>钢铁友谊杯国际剑术公开赛大枪赛（2026）</li>
                <li>华步杯大枪赛（2026）</li>
                <li>君迁杯传统大枪对抗赛（2022）</li>
                <li>南京国际大枪竞赛（2024）</li>
                <li>宁波IDO国际大枪邀请赛（2025）</li>
                <li>戚继光杯国际大枪竞赛（2025）</li>
                <li>上海大枪交流会（2024）</li>
                <li>上海大枪赛（2019）</li>
                <li>台湾IDO大枪赛（2023）</li>
                <li>台湾八极拳协会大枪技击赛（2023）</li>
                <li>台湾世界杯武术锦标赛大枪赛（2023）</li>
                <li>台湾中正杯大枪技击赛（2025）</li>
                <li>香港大枪竞技邀请赛（2024）</li>
                <li>一搏成名国术会长兵大枪争霸赛（2025）</li>
                <li>驭龙杯古典武艺大枪公开赛（2023）</li>
              </ul>
              <p class="text-body">上述比赛成绩已采纳为大枪等级分计算数据来源，实际使用数据来自赛事主办方或参赛选手提供（部分赛事成绩不完整）。</p>
              <p class="text-body contact-text">如果您希望录入新的比赛，或提供比赛成绩（完整或局部），可添加微信：<strong>mymcyyt</strong>（申请注明“大枪”）。</p>
            </div>
          </el-card>
        </section>
      </div>
    </div>

    <aside class="toc-panel" aria-label="页面目录">
      <div class="toc-title">目录</div>
      <button class="toc-item" type="button" @click="scrollToSection('rank-card')">
        <span class="toc-label toc-label-desktop"><AppIcon name="ranking" />排名页</span>
        <span class="toc-label toc-label-mobile"><AppIcon name="ranking" />排名</span>
      </button>
      <button class="toc-item" type="button" @click="scrollToSection('formula-card')">
        <span class="toc-label toc-label-desktop"><AppIcon name="formula" />公式汇总</span>
        <span class="toc-label toc-label-mobile"><AppIcon name="formula" />公式</span>
      </button>
      <button class="toc-item" type="button" @click="scrollToSection('event-card')">
        <span class="toc-label toc-label-desktop"><AppIcon name="trophy" />赛事信息</span>
        <span class="toc-label toc-label-mobile"><AppIcon name="trophy" />赛事</span>
      </button>
    </aside>
  </div>
</template>

<script setup>
import { onMounted } from 'vue'
import AppIcon from '../components/AppIcon.vue'

const scrollToSection = (id) => {
  const element = document.getElementById(id)
  if (!element) return

  const offset = window.innerWidth <= 768 ? 140 : 88
  const top = window.scrollY + element.getBoundingClientRect().top - offset
  window.scrollTo({ top, behavior: 'smooth' })
}

const initMathJax = () => {
  window.MathJax = {
    tex: {
      inlineMath: [['\\(', '\\)']],
      displayMath: [['\\[', '\\]']]
    },
    startup: { typeset: false }
  }

  const script = document.createElement('script')
  script.src = 'https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-mml-chtml.js'
  script.async = true
  document.head.appendChild(script)

  script.onload = () => {
    if (window.MathJax && window.MathJax.typesetPromise) {
      window.MathJax.typesetPromise()
    }
  }
}

onMounted(() => {
  initMathJax()
})
</script>

<style scoped>
.info-page { max-width: 1100px; margin: 0 auto; padding: 8px 20px 24px; display: grid; grid-template-columns: minmax(0, 1fr) 160px; gap: 28px; align-items: start; }
.info-main { min-width: 0; }
.cards-layout { display: grid; gap: 20px; }
.info-card { border: 1px solid var(--el-border-color-light); border-radius: var(--panel-radius); background: var(--el-bg-color); }
.info-card :deep(.el-card__header) { padding: 20px 24px; }
.info-card :deep(.el-card__body) { padding: 24px; }
.card-header h3 { margin: 0; font-size: 18px; font-weight: 600; color: var(--el-text-color-primary); line-height: 1.5; }
.text-body { font-size: 16px; line-height: 1.9; color: var(--el-text-color-regular); margin: 0 0 12px; overflow-wrap: anywhere; }
.text-note { font-size: 13px; color: var(--el-text-color-secondary); }
.sub-title { font-size: 17px; font-weight: 600; color: var(--el-text-color-primary); margin: 16px 0 12px; padding-left: 12px; border-left: 2px solid var(--el-color-primary); }
.math-formula { background: var(--el-fill-color-light); border: 1px solid var(--el-border-color-lighter); padding: 14px 18px; margin: 12px 0; border-radius: 8px; overflow-x: auto; font-size: 16px; text-align: center; color: var(--el-text-color-primary); }
.math-formula :deep(mjx-container) { max-width: 100%; overflow-x: auto; overflow-y: hidden; }
.event-list, .bullet-list { padding-left: 22px; margin: 0 0 12px; }
.event-list li, .bullet-list .text-body { margin: 8px 0; }
.contact-text { background: var(--el-color-primary-light-9); padding: 14px 16px; border-radius: 8px; }
.toc-panel { position: sticky; top: 88px; border-left: 1px solid var(--el-border-color); padding: 6px 0 6px 16px; }
.toc-title { font-size: 12px; letter-spacing: 1px; color: var(--el-text-color-secondary); margin: 0 0 12px 8px; }
.toc-item { width: 100%; border: 0; background: transparent; color: var(--el-text-color-regular); text-align: left; padding: 10px 8px; border-radius: 6px; cursor: pointer; font: inherit; font-size: 14px; }
.toc-item:hover { background: var(--el-fill-color-light); color: var(--el-color-primary); }
.toc-item:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }
.toc-label { align-items: center; gap: 8px; }
.toc-label-desktop { display: flex; }
.toc-label-mobile { display: none; }
.spacer { height: 16px; }
.inline-change { display: inline-flex; gap: 6px; align-items: center; }
.rank-change-up { color: #4b946f; }
.rank-change-down { color: #c16d6d; }
.rank-change-new { color: #a7833c; }
@media (max-width: 768px) {
  .info-page { padding: 0 16px 20px; grid-template-columns: 1fr; gap: 20px; }
  .toc-panel { order: -1; display: flex; align-items: center; top: 64px; z-index: 20; padding: 6px; border: 1px solid var(--el-border-color-light); border-radius: 8px; background: var(--el-bg-color); }
  .toc-title { margin: 0 10px; flex: 0 0 auto; }
  .toc-item { flex: 1; text-align: center; padding: 8px 4px; font-size: 13px; }
  .toc-label-mobile { display: flex; justify-content: center; gap: 5px; }
  .toc-label-desktop { display: none; }
  .info-card :deep(.el-card__header) { padding: 16px; }
  .info-card :deep(.el-card__body) { padding: 18px 16px; }
  .math-formula { font-size: 14px; padding: 12px; }
}
</style>
