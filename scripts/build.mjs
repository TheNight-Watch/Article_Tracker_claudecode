import * as esbuild from 'esbuild';
import { cpSync, mkdirSync, existsSync, rmSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const DIST = resolve(ROOT, 'dist');
const isWatch = process.argv.includes('--watch');
const isClean = process.argv.includes('--clean');

// Clean mode
if (isClean) {
  if (existsSync(DIST)) rmSync(DIST, { recursive: true });
  console.log('Cleaned dist/');
  process.exit(0);
}

// Ensure dist directories exist
const dirs = [
  'dist/background',
  'dist/content',
  'dist/popup',
  'dist/sidepanel',
  'dist/options',
  'dist/assets/icons',
];
for (const dir of dirs) {
  mkdirSync(resolve(ROOT, dir), { recursive: true });
}

// Copy static files
const staticFiles = [
  ['manifest.json', 'manifest.json'],
  ['popup/popup.html', 'popup/popup.html'],
  ['popup/popup.css', 'popup/popup.css'],
  ['sidepanel/sidepanel.html', 'sidepanel/sidepanel.html'],
  ['sidepanel/sidepanel.css', 'sidepanel/sidepanel.css'],
  ['options/options.html', 'options/options.html'],
  ['options/options.css', 'options/options.css'],
];

for (const [src, dest] of staticFiles) {
  const srcPath = resolve(ROOT, src);
  if (existsSync(srcPath)) {
    cpSync(srcPath, resolve(DIST, dest));
  }
}

// Copy icons if they exist
const iconsDir = resolve(ROOT, 'assets/icons');
if (existsSync(iconsDir)) {
  cpSync(iconsDir, resolve(DIST, 'assets/icons'), { recursive: true });
}

// esbuild configurations
const commonConfig = {
  bundle: true,
  minify: !isWatch,
  sourcemap: isWatch ? 'inline' : false,
  target: 'chrome120',
};

// Build entries: 5 entry points
const entries = [
  {
    entryPoints: [resolve(ROOT, 'background/service-worker.js')],
    outfile: resolve(DIST, 'background/service-worker.js'),
    format: 'esm',
  },
  {
    entryPoints: [resolve(ROOT, 'content/content.js')],
    outfile: resolve(DIST, 'content/content.js'),
    format: 'iife',
  },
  {
    entryPoints: [resolve(ROOT, 'popup/popup.js')],
    outfile: resolve(DIST, 'popup/popup.js'),
    format: 'iife',
  },
  {
    entryPoints: [resolve(ROOT, 'sidepanel/sidepanel.js')],
    outfile: resolve(DIST, 'sidepanel/sidepanel.js'),
    format: 'iife',
  },
  {
    entryPoints: [resolve(ROOT, 'options/options.js')],
    outfile: resolve(DIST, 'options/options.js'),
    format: 'iife',
  },
];

async function build() {
  try {
    if (isWatch) {
      const contexts = await Promise.all(
        entries.map((entry) => esbuild.context({ ...commonConfig, ...entry }))
      );
      await Promise.all(contexts.map((ctx) => ctx.watch()));
      console.log('Watching for changes...');
    } else {
      await Promise.all(
        entries.map((entry) => esbuild.build({ ...commonConfig, ...entry }))
      );
      console.log('Build complete → dist/');
    }
  } catch (err) {
    console.error('Build failed:', err);
    process.exit(1);
  }
}

build();
