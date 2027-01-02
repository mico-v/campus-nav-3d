import { defineConfig } from 'vite'
import { resolve } from 'node:path'
import { campusApiPlugin } from './vite-plugin-campus-api.ts'
import { writeBuildInfo } from './scripts/write-build-info.mjs'

export default defineConfig({
  base: './',
  server: {
    host: true, // 监听所有网卡，允许局域网/其他设备通过 IP 访问
    port: 5173,
  },
  plugins: [
    campusApiPlugin(),
    {
      name: 'write-build-info',
      // Vite 会先清空 outDir，必须在产物写完后生成，不能放 prebuild。
      async writeBundle(options) {
        if (!options.dir) return
        await writeBuildInfo({ outDir: options.dir })
      },
    },
  ],
  build: {
    rolldownOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        capture: resolve(__dirname, 'capture.html'),
        structure: resolve(__dirname, 'structure.html'),
        demo: resolve(__dirname, 'demo.html'),
        plan: resolve(__dirname, 'plan.html'),
        editor: resolve(__dirname, 'editor.html'),
      },
      output: {
        // Keep Three.js and the shared renderer independently cacheable. The
        // editor and the public map both use them, while their entry modules
        // remain small enough to load quickly on the first visit.
        codeSplitting: {
          // Do not pull WebGL and Shihu data into the campus selection page via shared helpers.
          groups: [
            { name: 'preload-helper', test: /vite\/preload-helper/, priority: 10 },
            { name: 'three-vendor', test: /node_modules[\\/]three[\\/](?!.*GLTFLoader)/ },
            { name: 'campus-data', test: /(?:packs|src[\\/]data|packages[\\/]campus-schema)[\\/]/ },
            { name: 'scene', test: /src[\\/]scene[\\/]/ },
          ],
        },
      },
    },
  },
})
