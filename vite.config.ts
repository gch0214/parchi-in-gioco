import { execSync } from 'node:child_process';
import { defineConfig } from 'vitest/config';

/** 提交号；有未提交的改动时加“+”。 */
function commit(): string {
  try {
    const run = (c: string): string => execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return run('git rev-parse --short=7 HEAD') + (run('git status --porcelain --untracked-files=no') ? '+' : '');
  } catch { return '未知'; }
}

// 相对路径，部署到任意子目录都可用
export default defineConfig({ base: './', define: { __BUILD__: JSON.stringify(commit()) }, test: { include: ['tests/**/*.test.ts'] } });
