// The mat guard's own mutants. Each run is tools/matcheck.ts with one broken
// piece of the mat's absorb; every one MUST exit non-zero. A mutant that passes
// means the guard has a hole where the landing is decided.
import { spawnSync } from 'node:child_process';

const mutants: { key: string; what: string }[] = [
  { key: 'spike', what: 'the base\'s -5.87 -> -8.80 one-frame acceleration (the clamp catching the pelvis)' },
  { key: 'fast', what: 'the sink bottomed in 0.03 s (the old dead stop)' },
  { key: 'shallow', what: 'only 8 cm of sink (the body does not go into the foam)' },
  { key: 'rebound', what: 'a 2 cm rebound that never settles (the body keeps rocking)' },
];

let bad = 0;
console.log("--- the mat guard's mutants (each MUST fail) ---");
for (const m of mutants) {
  const r = spawnSync('node', ['node_modules/tsx/dist/cli.mjs', 'tools/matcheck.ts'], {
    env: { ...process.env, MAT_MUT: m.key },
    encoding: 'utf8',
    timeout: 120_000,
  });
  const out = (r.stdout ?? '') + (r.stderr ?? '');
  const failed = r.status !== 0;
  const last = out.trim().split('\n').filter((l) => l.includes('MATCHECK')).pop() ?? '(no verdict)';
  if (!failed) bad++;
  console.log(`  ${m.key.padEnd(8)} ${failed ? 'FAILED as required' : 'PASSED - THE GUARD MISSED IT'}  ${m.what}`);
  console.log(`           ${last}`);
}
if (bad) {
  console.log(`=== MATMUTANTS FAIL: ${bad} mutant(s) passed the mat check ===`);
  process.exitCode = 1;
} else {
  console.log('=== MATMUTANTS PASS: every mutant is caught ===');
}
