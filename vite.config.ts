/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Al tocco lo stile «:hover» resta appiccicato all'ultimo pulsante premuto: vale solo dove c'è un vero mouse.
const hoverOnlyWithMouse = {
  postcssPlugin: 'hover-only-with-mouse',
  OnceExit(css: any, { AtRule }: any) {
    css.walkRules((rule: any) => {
      const hover = rule.selectors.filter((s: string) => s.includes(':hover'));
      if (!hover.length || rule.parent.params?.includes('hover: hover')) return;
      const rest = rule.selectors.filter((s: string) => !s.includes(':hover'));
      const media = new AtRule({ name: 'media', params: '(hover: hover)' });
      media.append(rule.clone({ selectors: hover }));
      rule.after(media);
      if (rest.length) rule.selectors = rest; else rule.remove();
    });
  },
};

export default defineConfig({
  css: { postcss: { plugins: [hoverOnlyWithMouse] } },
  base: './',
  plugins: [react()],
  build: { target: 'es2022', assetsInlineLimit: 0 },
  server: {
    proxy: { '/api.php': 'http://127.0.0.1:8787' },
    // il server di sviluppo non deve mai servire il materiale privato
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/private/**'] },
  },
  test: { include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'] },
});
