import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 前端源码放在 client/，构建产物输出到 dist/，由 Express 在 3000 端口统一托管。
export default defineConfig({
  root: 'client',
  plugins: [react()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:3000',
      '/f': 'http://127.0.0.1:3000',
    },
  },
})
