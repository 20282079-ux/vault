// The seam guard's own mutants. Each run is tools/seamcheck.ts with one broken
// piece of the release seam; every one MUST exit non-zero. A mutant that passes
// means the guard has a hole where it matters most.
import { spawnSync } from 'node:child_process';

const mutants: { key: string; what: string }[] = [
  { key: 'vy', what: 'a pole -> air seam with no velocity hand-over (the drawn root keeps the flight\'s own step: a 4.77 -> 1.89 vy step class)' },
  { key: 'window', what: 'the hand-over window set to 0.09 s (the old pop)' },
  { key: 'roll', what: 'the roll begins at a standing rate (the release attitude rate steps off the pole\'s)' },
];

let bad = 0;
console.log('--- the seam guard\'s mutants (each MUST fail) ---');
for (const m of mutants) {
  const r = spawnSync('node', ['node_modules/tsx/dist/cli.mjs', 'tools/seamcheck.ts'], {
    env: { ...process.env, SEAM_MUT: m.key },
    encoding: 'utf8',
    timeout: 120_000,
  });
  const out = (r.stdout ?? '') + (r.stderr ?? '');
  const failed = r.status !== 0;
  const last = out.trim().split('\n').filter((l) => l.includes('SEAMCHECK')).pop() ?? '(no verdict)';
  if (!failed) bad++;
  console.log(`  ${m.key.padEnd(6)} ${failed ? 'FAILED as required' : 'PASSED - THE GUARD MISSED IT'}  ${m.what}`);
  console.log(`         ${last}`);
}
if (bad) {
  console.log(`=== SEAMMUTANTS FAIL: ${bad} mutant(s) passed the seam check ===`);
  process.exitCode = 1;
} else {
  console.log('=== SEAMMUTANTS PASS: every mutant is caught ===');
}
