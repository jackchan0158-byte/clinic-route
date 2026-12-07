"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { performance } = require("node:perf_hooks");
const C = require("./optimizer.js");
const average = values => values.reduce((sum, x) => sum + x, 0) / values.length;
const median = values => {
  const s = [...values].sort((a, b) => a - b);
  return (s[Math.floor((s.length - 1) / 2)] + s[Math.floor(s.length / 2)]) / 2;
};
assert.deepEqual(C.orderCrossover([1, 3, 5, 0, 2, 4], [5, 2, 1, 4, 3, 0], 2, 4),
  [4, 3, 5, 0, 2, 1]);
const summary = {};
const rows = ["scenario,seed,distance_m,exact_m,gap_pct,elapsed_ms,route"];
for (const [id, model] of Object.entries(C.scenarios)) {
  const fixedOrder = C.repair(model, model.stops);
  const fixed = C.total(model, fixedOrder);
  const greedy = C.greedy(model);
  const optimum = C.exact(model);
  assert(C.feasible(model, greedy.order) && C.feasible(model, optimum.order));
  C.genetic(model, 99); // warm-up before measured trials
  const runs = [];
  for (let seed = 1; seed <= 30; seed++) {
    const t0 = performance.now();
    const run = C.genetic(model, seed);
    const elapsed = performance.now() - t0;
    assert(C.feasible(model, run.order));
    assert.equal(run.cost, C.total(model, run.order));
    assert(run.cost >= optimum.cost);
    assert(run.history.every((v, i, h) => !i || v <= h[i - 1]));
    runs.push({ seed, ...run, elapsed });
    rows.push([id, seed, run.cost, optimum.cost, (100 * (run.cost / optimum.cost - 1)).toFixed(4),
      elapsed.toFixed(3), ["R", ...run.order, "R"].join(" ")].join(","));
  }
  const costs = runs.map(r => r.cost);
  summary[id] = { name: model.name, stops: model.stops.length, fixed, greedy, optimum,
    mean: average(costs), median: median(costs), min: Math.min(...costs), max: Math.max(...costs),
    hits: costs.filter(x => x === optimum.cost).length, medianMs: median(runs.map(r => r.elapsed)),
    meanGap: 100 * (average(costs) / optimum.cost - 1),
    seed7: runs[6] };
}
fs.writeFileSync(process.argv[2] || "benchmark.csv", rows.join("\n") + "\n");
console.log(JSON.stringify({ node: process.version, arch: process.arch, platform: process.platform, config: C.config, summary }, null, 2));
