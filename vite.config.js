import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 前端开发服务器；/api 请求代理到 Express 后端（3001）
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: process.env.MM_API_TARGET || 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
  },
})
