import { build } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const outBase = path.join(repoRoot, 'apps/forge-app/static/custom-ui');

const entries = [
  'issue-panel',
  'project-page',
  'validator-config',
  'confluence-byline',
];

for (const entry of entries) {
  const entryRoot = path.join(__dirname, 'src/entries', entry);
  const outDir = path.join(outBase, entry);
  console.log(`\n[capalattice/ui] Building ${entry} -> ${path.relative(repoRoot, outDir)}`);
  await build({
    configFile: false,
    root: entryRoot,
    base: './',
    plugins: [react(), tailwindcss()],
    build: {
      outDir,
      emptyOutDir: true,
      assetsDir: 'assets',
      target: 'es2022',
      sourcemap: false,
    },
  });
}

console.log('\n[capalattice/ui] All 4 Custom UI bundles built cleanly.');
