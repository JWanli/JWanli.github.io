import { defineConfig, loadEnv } from 'vite'
import { validatePublicConfig } from './src/config.js'
import vue from '@vitejs/plugin-vue'
import AutoImport from 'unplugin-auto-import/vite'
import Components from 'unplugin-vue-components/vite'
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers'

export default defineConfig(({ mode }) => {
  validatePublicConfig({ ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env })
  return {
    plugins: [
      vue(),
      AutoImport({ resolvers: [ElementPlusResolver()] }),
      Components({ resolvers: [ElementPlusResolver()] }),
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            'vendor-vue': ['vue', 'vue-router'],
            'vendor-element-plus': ['element-plus', '@element-plus/icons-vue'],
            'vendor-supabase': ['@supabase/supabase-js'],
            // Keep the chart core reusable; line/tooltip/zoom features stay lazy
            // with Profile. Do not force the full echarts entry into the graph.
            'vendor-echarts': ['echarts/core', 'vue-echarts'],
          },
        },
      },
    },
  }
})
