// Bundles each Lambda (and the seed CLI) into one self-contained ESM file with esbuild.
//
// Why not SAM's built-in esbuild builder: it runs `npm install` on the backend folder in
// isolation, which cannot resolve the local workspace package @medicare/shared. Bundling here
// inlines shared code; `infra/template.yaml` points CodeUri at the prebuilt folders.
//
// Output (git-ignored):
//   dist/functions/<name>/index.mjs (+ .map, package.json)   ← Lambda code
//   dist/scripts/seed-admin.mjs                               ← developer CLI
import { build } from 'esbuild';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

/** Lambda name → entry file. Add one line per new domain Lambda. */
export const FUNCTIONS = {
  health: 'src/handlers/health.ts',
  users: 'src/handlers/users.ts',
  'complete-sign-up': 'src/handlers/complete-sign-up.ts',
  'post-confirmation': 'src/handlers/post-confirmation.ts',
};

// Some CommonJS dependencies call require(); give the ESM bundle a real one.
const banner = {
  js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
};

const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: true,
  minify: true,
  keepNames: true,
  legalComments: 'none',
  banner,
  logLevel: 'warning',
  absWorkingDir: root,
};

await rm(dist, { recursive: true, force: true });

for (const [name, entry] of Object.entries(FUNCTIONS)) {
  const outdir = join(dist, 'functions', name);
  await mkdir(outdir, { recursive: true });
  const result = await build({
    ...common,
    entryPoints: [entry],
    outfile: join(outdir, 'index.mjs'),
    metafile: true,
  });
  // Minimal manifest so `sam build` can copy the folder; there are no runtime dependencies.
  await writeFile(
    join(outdir, 'package.json'),
    `${JSON.stringify(
      { name: `medicare-${name}`, version: '1.0.0', private: true, type: 'module' },
      null,
      2,
    )}\n`,
  );
  const bytes = Object.values(result.metafile.outputs).find((o) => o.entryPoint)?.bytes ?? 0;
  process.stdout.write(`  ${name.padEnd(18)} ${(bytes / 1024).toFixed(0).padStart(5)} KB\n`);
}

await build({
  ...common,
  entryPoints: ['src/scripts/seed-admin.cli.ts'],
  outfile: join(dist, 'scripts', 'seed-admin.mjs'),
});
process.stdout.write('  scripts/seed-admin.mjs\n');
