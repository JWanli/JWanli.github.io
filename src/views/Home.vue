<template>
  <div class="home-content">
    <header class="hero-section">
      <div class="hero-caption"><span class="hero-rule"></span>记录竞技表现与成长<span class="hero-rule"></span></div>
      <h1>大枪等级分 <span class="version-tag">Beta</span></h1>
      <p class="subtitle">基于 Elo 算法的古典武艺竞技对抗评估系统</p>
    </header>
    <div class="cards-layout">
      <RouterLink to="/info" class="action-card info-card">
        <div class="card-symbol"><AppIcon name="book" /></div>
        <div class="action-content">
          <h2>什么是大枪等级分？</h2>
          <p>记录真实的实战与比赛结果，通过等级分呈现选手的竞技状态与成长轨迹。</p>
          <span class="card-label">了解数据与评级规则</span>
        </div>
      </RouterLink>
      <RouterLink to="/rank" class="action-card">
        <div class="card-symbol"><AppIcon name="ranking" /></div>
        <div class="action-content">
          <h2>综合排行榜</h2>
          <p>查看选手排名、段位及地区分布。</p>
          <span class="card-label">浏览选手</span>
        </div>
      </RouterLink>
      <RouterLink to="/events" class="action-card">
        <div class="card-symbol"><AppIcon name="calendar" /></div>
        <div class="action-content">
          <h2>赛事时间轴</h2>
          <p>回顾历届赛事、参赛名单与获奖记录。</p>
          <span class="card-label">查看历届赛事</span>
        </div>
      </RouterLink>
    </div>
  </div>
</template>

<script setup>
import AppIcon from '../components/AppIcon.vue'
</script>

<style scoped>
.home-content { max-width: 860px; margin: 0 auto; padding: 48px 20px 56px; }
.hero-section { text-align: center; margin-bottom: 40px; }
.hero-caption { display: flex; align-items: center; justify-content: center; gap: 14px; font-size: 13px; letter-spacing: 2px; color: var(--el-text-color-secondary); }
.hero-rule { width: 32px; height: 1px; background: var(--el-border-color); }
h1 { font-size: 44px; font-weight: 650; letter-spacing: -1.5px; margin: 16px 0 12px; line-height: 1.3; }
.version-tag { display: inline-block; font-size: 11px; letter-spacing: .3px; vertical-align: middle; border: 1px solid var(--el-border-color); color: var(--el-text-color-secondary); padding: 3px 7px; border-radius: 4px; font-weight: 500; }
.subtitle { font-size: 16px; color: var(--el-text-color-regular); line-height: 1.8; margin: 0; }
.cards-layout { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.action-card { display: flex; align-items: flex-start; gap: 18px; padding: 26px; border: 1px solid var(--el-border-color-light); border-radius: var(--panel-radius); background: var(--el-bg-color); text-decoration: none; color: inherit; transition: border-color .15s, box-shadow .15s; }
.info-card { grid-column: 1 / -1; }
.action-card:hover { border-color: var(--el-color-primary-light-5); box-shadow: 0 4px 18px #162d4710; }
.action-card:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 4px; }
.card-symbol { display: grid; place-items: center; width: 44px; height: 44px; flex: 0 0 auto; border: 1px solid var(--el-color-primary-light-8); border-radius: 10px; background: var(--el-color-primary-light-9); color: var(--el-color-primary); font-size: 21px; }
h2 { font-size: 19px; font-weight: 600; margin: 1px 0 10px; line-height: 1.5; }
.action-card p { font-size: 15px; color: var(--el-text-color-regular); line-height: 1.8; margin: 0; }
.card-label { display: inline-block; margin-top: 18px; font-size: 13px; color: var(--el-color-primary); }
@media (max-width: 600px) {
  .home-content { padding: 28px 16px; }
  .hero-section { margin-bottom: 28px; }
  .hero-caption { font-size: 12px; gap: 10px; }
  h1 { font-size: 34px; }
  .subtitle { font-size: 14px; }
  .cards-layout { grid-template-columns: 1fr; gap: 12px; }
  .action-card { padding: 20px; gap: 14px; }
  .card-symbol { width: 38px; height: 38px; font-size: 19px; }
  h2 { font-size: 18px; }
  .card-label { margin-top: 12px; }
}
</style>
