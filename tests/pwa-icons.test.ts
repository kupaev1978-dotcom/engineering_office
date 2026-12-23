import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('иконка PWA для экрана «Домой» iPhone', () => {
  it('подключает PNG apple-touch-icon и PNG-иконки манифеста', () => {
    const root = process.cwd();
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    expect(html).toContain('rel="apple-touch-icon"');
    expect(html).toMatch(/rel="apple-touch-icon"[^>]*href="[^"]*apple-touch-icon\.png"/);
    expect(html).not.toMatch(/rel="apple-touch-icon"[^>]*\.svg/);
    expect(html).toMatch(/rel="icon"[^>]*href="[^"]*favicon\.png"/);

    const apple = path.join(root, 'public', 'apple-touch-icon.png');
    const favicon = path.join(root, 'public', 'favicon.png');
    expect(fs.existsSync(apple)).toBe(true);
    expect(fs.existsSync(favicon)).toBe(true);
    expect(fs.statSync(apple).size).toBeGreaterThan(1000);
    expect(fs.statSync(favicon).size).toBeGreaterThan(1000);
    // PNG-подпись в начале файла
    expect(fs.readFileSync(apple).subarray(1, 4).toString('ascii')).toBe('PNG');
    expect(fs.readFileSync(favicon).subarray(1, 4).toString('ascii')).toBe('PNG');

    const cfg = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
    expect(cfg).toContain("src: 'favicon.png'");
    expect(cfg).toContain("src: 'apple-touch-icon.png'");

    // Старый дублирующий манифест с зашитым /engineering_office/ не должен перекрывать манифест сборки
    expect(fs.existsSync(path.join(root, 'public', 'manifest.webmanifest'))).toBe(false);
  });
});
