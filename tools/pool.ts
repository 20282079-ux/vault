// W.280 6.5: a small process pool for the slow gates.
//
// drivecheck / gradecheck / playcheck / bargap / runloop each simulate 100+
// independent vaults; one core takes longer than the 5-minute command limit,
// four take about a quarter of it. `poolMap` runs `work(item, i)` for every
// item: the first process spawns up to 4 children of the SAME tool (node
// --import tsx <tool>), each child runs the items where `i % parts === idx`
// (the items are rebuilt from the same code, so nothing is serialized to the
// child), prints its results on one `@@POOL@@` JSON line and exits. The parent
// reassembles them in the original order, so every assertion and every printed
// line is exactly the one the single-process tool produced.
//
// VAULT_POOL_JOBS=1 runs everything in one process (for debugging); the child
// processes are pinned by VAULT_POOL_PARTS / VAULT_POOL_IDX.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PARTS = Number(process.env.VAULT_POOL_PARTS ?? 0);
const IDX = Number(process.env.VAULT_POOL_IDX ?? 0);
const TAG = process.env.VAULT_POOL_TAG ?? '';

export async function poolMap<T, R>(tag: string, script: string, items: T[], work: (item: T, i: number) => R | Promise<R>): Promise<R[]> {
  // A child only works on the pool call it was spawned for; any other poolMap
  // in the same tool (bargap has two) runs locally in the child.
  if (PARTS > 0 && TAG === tag) {
    const out: Array<[number, R]> = [];
    for (let i = IDX; i < items.length; i += PARTS) out.push([i, await work(items[i], i)]);
    process.stdout.write('\n@@POOL@@' + JSON.stringify(out) + '\n');
    process.exit(0);
  }
  const jobs = PARTS > 0 ? 1 : Math.max(1, Math.min(Number(process.env.VAULT_POOL_JOBS ?? 4), items.length));
  if (jobs <= 1) {
    const out: R[] = [];
    for (let i = 0; i < items.length; i++) out.push(await work(items[i], i));
    return out;
  }
  const scriptPath = fileURLToPath(new URL(script, import.meta.url));
  const runChild = (idx: number): Promise<string> =>
    new Promise((res, rej) => {
      execFile(
        process.execPath,
        ['--import', 'tsx', scriptPath],
        { env: { ...process.env, VAULT_POOL_PARTS: String(jobs), VAULT_POOL_IDX: String(idx), VAULT_POOL_TAG: tag }, maxBuffer: 64 * 1024 * 1024, cwd: process.cwd() },
        (err, stdout, stderr) => {
          if (err) rej(new Error(`pool child ${idx} failed: ${String(stderr).slice(-1500) || err.message}`));
          else res(String(stdout));
        },
      );
    });
  const outs = await Promise.all(Array.from({ length: jobs }, (_, idx) => runChild(idx)));
  const out = new Array<R>(items.length);
  let seen = 0;
  for (const s of outs) {
    const m = s.match(/@@POOL@@(.*)/);
    if (!m) throw new Error('a pool child produced no @@POOL@@ line');
    for (const [i, r] of JSON.parse(m[1]) as Array<[number, R]>) {
      out[i] = r;
      seen++;
    }
  }
  if (seen !== items.length) throw new Error(`pool returned ${seen}/${items.length} results`);
  return out;
}
