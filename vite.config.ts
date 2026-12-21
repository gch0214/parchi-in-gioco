import { defineConfig } from 'vitest/config';

// 相对路径，部署到任意子目录都可用
export default defineConfig({ base: './', test: { include: ['tests/**/*.test.ts'] } });
