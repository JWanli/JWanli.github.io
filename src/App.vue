<template>
  <div class="layout-container">
    <header class="header-box glass-header">
      <RouterLink to="/" class="logo-wrapper" aria-label="大枪等级分主页">
        <img :src="logoUrl" class="header-logo" alt="" width="40" height="40" decoding="async" fetchpriority="low" />
        <span class="logo-text">大枪等级分</span>
      </RouterLink>

      <nav class="main-nav" aria-label="主导航">
        <RouterLink v-for="item in navigation" :key="item.path" :to="item.path"
          class="nav-link" :class="{ 'is-active': activeIndex === item.path }"
          :aria-current="activeIndex === item.path ? 'page' : undefined">
          {{ item.label }}
        </RouterLink>
      </nav>

      <div class="right-actions">
        <button class="theme-switch" type="button" :aria-pressed="isDark"
          :aria-label="isDark ? '切换到浅色模式' : '切换到深色模式'" @click="isDark = !isDark">
          <Moon v-if="isDark" aria-hidden="true" />
          <Sunny v-else aria-hidden="true" />
        </button>
      </div>
    </header>

    <main class="main-box">
      <router-view v-slot="{ Component }">
        <transition name="slide-fade" mode="out-in">
          <component :is="Component" />
        </transition>
      </router-view>
    </main>

    <footer class="footer-box">
      <p class="footer-title">大枪等级分 · 记录竞技表现与成长</p>
      <p class="footer-sub">数据随已收录赛事更新</p>
      <nav class="footer-links" aria-label="网站信息">
        <RouterLink to="/info">数据与评级说明</RouterLink>
        <a href="https://github.com/JWanli/JWanli.github.io" target="_blank" rel="noopener noreferrer">项目源码</a>
      </nav>
      <p class="footer-credit">© {{ currentYear }} JWanli · 大枪等级分</p>
    </footer>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useDark } from '@vueuse/core'
import { Moon, Sunny } from '@element-plus/icons-vue'
import logoUrl from './assets/logo.jpg'

const route = useRoute()
const activeIndex = computed(() => route.path.startsWith('/profile/') ? '/rank' : route.path)
const isDark = useDark()
const currentYear = new Date().getFullYear()
const navigation = [
  { path: '/', label: '主页' },
  { path: '/rank', label: '排行榜' },
  { path: '/events', label: '赛事' },
  { path: '/info', label: '信息' }
]
</script>

<style>
:root {
  --header-height: 64px;
  --glass-bg-light: rgba(255, 255, 255, 0.9);
  --glass-bg-dark: rgba(28, 28, 30, 0.9);
  --border-light: rgba(0, 0, 0, 0.05);
  --border-dark: rgba(255, 255, 255, 0.1);
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", Helvetica, sans-serif;
  background-color: var(--el-bg-color-page);
  color: var(--el-text-color-primary);
}
html { overflow-y: auto; }
body { overflow-y: visible; }
#app, .layout-container { min-height: 100vh; display: flex; flex-direction: column; }
.header-box {
  position: sticky;
  top: 0;
  z-index: 1000;
  flex-shrink: 0;
  height: var(--header-height);
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  padding: 0 24px;
  background-color: var(--glass-bg-light);
  backdrop-filter: blur(20px) saturate(180%);
  -webkit-backdrop-filter: blur(20px) saturate(180%);
  border-bottom: 1px solid var(--border-light);
}
html.dark .header-box { background-color: var(--glass-bg-dark); border-bottom-color: var(--border-dark); }
.logo-wrapper { display: flex; align-items: center; width: fit-content; text-decoration: none; color: inherit; }
.logo-wrapper:hover { opacity: 0.8; }
.header-logo { width: 40px; height: 40px; border-radius: 6px; margin-right: 10px; object-fit: cover; }
.logo-text { font-size: 19px; font-weight: 700; letter-spacing: -0.5px; white-space: nowrap; }
.main-nav { display: flex; align-items: center; justify-content: center; gap: 8px; }
.nav-link {
  display: block;
  padding: 0 20px;
  line-height: 38px;
  border-radius: 12px;
  color: var(--el-text-color-regular);
  font-size: 15px;
  font-weight: 500;
  text-decoration: none;
  white-space: nowrap;
  transition: background-color 0.2s, color 0.2s;
}
.nav-link:hover { background-color: var(--el-fill-color-light); color: var(--el-color-primary); }
.nav-link.is-active { background-color: var(--el-color-primary-light-9); color: var(--el-color-primary); font-weight: 600; }
.right-actions { display: flex; justify-content: flex-end; }
.theme-switch {
  display: grid;
  place-items: center;
  width: 40px;
  height: 30px;
  border: 1px solid var(--el-border-color);
  border-radius: 16px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-primary);
  cursor: pointer;
}
.theme-switch svg { width: 18px; height: 18px; }
.nav-link:focus-visible, .theme-switch:focus-visible, .logo-wrapper:focus-visible, .footer-links a:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 3px;
}
.main-box { flex: 1; width: 100%; max-width: 1200px; margin: 0 auto; padding: 40px 24px; overflow-x: hidden; min-height: 0; }
.footer-box { text-align: center; border-top: 1px solid var(--border-light); color: var(--el-text-color-secondary); padding: 28px 20px; font-size: 13px; line-height: 1.7; }
html.dark .footer-box { border-top-color: var(--border-dark); }
.footer-box p { margin: 4px 0; }
.footer-title { color: var(--el-text-color-regular); font-weight: 600; }
.footer-links { display: flex; justify-content: center; gap: 20px; margin: 10px 0; }
.footer-links a { color: var(--el-color-primary); text-decoration: none; }
.footer-links a:hover { text-decoration: underline; }
.footer-credit { font-size: 12px; }
.slide-fade-enter-active, .slide-fade-leave-active { transition: opacity 0.15s ease, transform 0.15s ease; }
.slide-fade-enter-from { opacity: 0; transform: translateY(4px); }
.slide-fade-leave-to { opacity: 0; }
@media (max-width: 768px) {
  .header-box { padding: 0 12px; grid-template-columns: 48px 1fr 48px; }
  .logo-text { display: none; }
  .header-logo { margin-right: 0; }
  .main-nav { gap: 2px; }
  .nav-link { font-size: 14px; padding: 0 10px; line-height: 34px; }
  .main-box { padding: 20px 0; }
}
@media (prefers-reduced-motion: reduce) {
  .slide-fade-enter-active, .slide-fade-leave-active { transition: none; }
}
</style>
