import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { cloudflare } from '@cloudflare/vite-plugin'

export default defineConfig({
  plugins: [vue(), tailwindcss(), cloudflare()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
    },
  },
  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [
                {
                  name: 'vendor-vue',
                  test: /[\\/]node_modules[\\/](vue|@vue|vue-router|vue-i18n|@intlify|pinia)[\\/]/,
                  priority: 40,
                },
                {
                  name: 'vendor-chart',
                  test: /[\\/]node_modules[\\/]chart\.js[\\/]/,
                  priority: 35,
                },
                {
                  name: 'vendor-naive-shared',
                  test: /[\\/]node_modules[\\/](naive-ui|css-render|@css-render|vooks|seemly|evtd|vdirs|vueuc|treemate|lodash-es|@juggle)[\\/]/,
                  minShareCount: 2,
                  priority: 20,
                },
                {
                  name: 'vendor-icons',
                  test: /[\\/]node_modules[\\/]@lucide[\\/]/,
                  priority: 15,
                },
              ],
            },
          },
        },
      },
    },
  },
})
