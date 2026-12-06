import { parseSeedAdminArgs, seedAdmin } from './seed-admin.js';

/* Thin CLI entry (bundled to dist/scripts/seed-admin.mjs). Logic and tests: seed-admin.ts. */
try {
  const message = await seedAdmin(parseSeedAdminArgs(process.argv.slice(2)));
  process.stdout.write(`${message}\n`);
} catch (error) {
  process.stderr.write(
    `seed-admin failed: ${error instanceof Error ? error.message : 'unknown'}\n`,
  );
  process.exitCode = 1;
}
