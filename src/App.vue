<template>
  <div class="layout-container" @pointerover="schedulePrefetch" @pointerout="cancelPrefetch"
    @focusin="schedulePrefetch" @focusout="cancelPrefetch">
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
          <AppIcon :name="isDark ? 'moon' : 'sun'" />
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
import AppIcon from './components/AppIcon.vue'
import logoUrl from './assets/logo-small.webp'
import { useLinkPrefetch } from './composables/useLinkPrefetch.js'

const { schedulePrefetch, cancelPrefetch } = useLinkPrefetch()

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
