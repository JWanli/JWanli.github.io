import { defineConfig, loadEnv } from 'vite'
import { validatePublicConfig } from './src/config.js'
import vue from '@vitejs/plugin-vue'
import AutoImport from 'unplugin-auto-import/vite'
import Components from 'unplugin-vue-components/vite'
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers'
import { prerenderMath } from './scripts/prerender-math.mjs'

export default defineConfig(({ mode }) => {
  validatePublicConfig({ ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env })
  return {
    plugins: [
      prerenderMath(),
      vue(),
      AutoImport({ resolvers: [ElementPlusResolver()] }),
      Components({ resolvers: [ElementPlusResolver()] }),
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            'vendor-vue': ['vue', 'vue-router'],
            // Let component code follow the routes that use it. A shared
            // Element Plus chunk also forces the table into the home page.
            // Chart code is behind its own dynamic import, so profile details
            // and API reads do not wait for the chart core or line features.
            'vendor-echarts': ['echarts/core', 'vue-echarts'],
          },
        },
      },
    },
  }
})
