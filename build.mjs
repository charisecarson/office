import * as esbuild from 'esbuild';
import { rm } from 'node:fs/promises';

const outdir = 'theme/office-app/assets/dist';
const watch = process.argv.includes('--watch');

const common = {
  bundle: true,
  minify: !watch,
  logLevel: 'info',
  outdir,
  legalComments: 'none',
};

const builds = [
  {
    ...common,
    entryPoints: { app: 'src/js/app.js' },
    format: 'esm',
    splitting: true,
    target: ['es2022'],
    chunkNames: 'chunks/[name]-[hash]',
  },
  {
    ...common,
    entryPoints: { app: 'src/css/main.css', phone: 'src/css/phone.css', login: 'src/css/login.css' },
    external: ['*.woff2'],
    target: ['chrome120', 'firefox121', 'safari17'],
  },
];

await rm(outdir, { recursive: true, force: true });

if (watch) {
  for (const options of builds) {
    const ctx = await esbuild.context(options);
    await ctx.watch();
  }
} else {
  await Promise.all(builds.map((options) => esbuild.build(options)));
}
