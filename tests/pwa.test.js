import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('PWA manifest and assets', () => {
  it('has a valid manifest.json with required installability fields and existing icons', () => {
    const manifestPath = path.join(ROOT, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.start_url, './');
    assert.equal(manifest.scope, './');
    assert.ok(manifest.name && manifest.short_name);
    assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);

    const sizes = new Set(manifest.icons.map((i) => i.sizes));
    assert.ok(sizes.has('192x192'), 'manifest must include 192x192 PNG icon');
    assert.ok(sizes.has('512x512'), 'manifest must include 512x512 PNG icon');

    const hasMaskable = manifest.icons.some((i) => String(i.purpose).includes('maskable'));
    assert.ok(hasMaskable, 'manifest must include a maskable icon');

    for (const icon of manifest.icons) {
      const filePath = path.join(ROOT, icon.src);
      assert.ok(fs.existsSync(filePath), `Icon file missing: ${icon.src}`);
      assert.ok(fs.statSync(filePath).size > 0, `Icon file empty: ${icon.src}`);
    }
  });

  it('precaches only files that exist on disk in sw.js', () => {
    const swSource = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const match = swSource.match(/const PRECACHE_ASSETS = \[([\s\S]*?)\];/);
    assert.ok(match, 'PRECACHE_ASSETS array not found in sw.js');

    const entries = [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    assert.ok(entries.length >= 10, 'Expected full app shell in PRECACHE_ASSETS');

    for (const asset of entries) {
      if (asset === './') continue;
      const rel = asset.replace(/^\.\//, '');
      const fullPath = path.join(ROOT, rel);
      assert.ok(fs.existsSync(fullPath), `Precached asset missing on disk: ${asset}`);
    }
  });

  it('includes sw.js and icons in GitHub Pages deployment workflow', () => {
    const wf = fs.readFileSync(
      path.join(ROOT, '.github/workflows/deploy-pages.yml'),
      'utf8'
    );
    assert.match(wf, /sw\.js/, 'deploy-pages.yml must stage sw.js');
    assert.match(wf, /icons/, 'deploy-pages.yml must stage icons directory');
  });
});
