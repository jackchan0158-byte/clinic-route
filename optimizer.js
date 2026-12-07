/* BME6145 health-check routing prototype. All layout data are synthetic. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Clinic = api;
})(globalThis, function () {
  "use strict";

  // Points represent rooms on a synthetic rectilinear walking grid, in metres.
  const rooms = {
    R: ["Reception", 12, 12], V: ["Vitals", 24, 12],
    E: ["ECG", 72, 12], H: ["Hearing", 84, 30],
    B: ["Blood collection", 26, 52], U: ["Ultrasound", 62, 49],
    C: ["Consultation", 34, 72], X: ["X-ray", 91, 66],
    D: ["Vision", 49, 25], S: ["Spirometry", 13, 38],
    N: ["Nurse review", 66, 73], A: ["Audiology desk", 99, 42],
  };
  const scenarios = {
    basic: { name: "Basic package", stops: [..."VEHBUC"], pairs: ["BC", "VC"] },
    extended: { name: "Extended package", stops: [..."VEHBXUDC"], pairs: ["BC", "VC", "UC"] },
    alternate: { name: "Extended package + corridor work", stops: [..."VEHBXUDC"], pairs: ["BC", "VC", "UC"], crossing: 34 },
    stress: { name: "Stress test", stops: [..."VEHBXUDSNAC"], pairs: ["BC", "VC", "UC", "EN", "HN", "HA"], crossing: 34 },
  };
  const config = Object.freeze({ population: 48, generations: 90, tournament: 3, elite: 2, crossover: 0.90, mutation: 0.20 });

  function rng(seed) {
    let state = (seed >>> 0) || 0x9e3779b9;
    return () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) / 4294967296;
    };
  }

  function distance(model, a, b) {
    const [, x1, y1] = rooms[a];
    const [, x2, y2] = rooms[b];
    const crossed = (x1 < 55) !== (x2 < 55);
    return Math.abs(x1 - x2) + Math.abs(y1 - y2) + (crossed ? model.crossing || 0 : 0);
  }

  function total(model, order) {
    const path = ["R", ...order, "R"];
    return path.slice(1).reduce((sum, to, i) => sum + distance(model, path[i], to), 0);
  }

  function feasible(model, order) {
    return order.length === model.stops.length &&
      new Set(order).size === order.length &&
      order.every(id => model.stops.includes(id)) &&
      model.pairs.every(([a, b]) => order.indexOf(a) < order.indexOf(b));
  }

  function ready(model, id, remaining) {
    return model.pairs.every(([a, b]) => b !== id || !remaining.includes(a));
  }

  // Stable topological repair preserves the candidate's priority where feasible.
  function repair(model, order) {
    const remaining = [...order];
    const result = [];
    while (remaining.length) {
      const index = remaining.findIndex(id => ready(model, id, remaining));
      if (index < 0) throw new Error("Cyclic precedence rules");
      result.push(remaining.splice(index, 1)[0]);
    }
    return result;
  }

  function shuffle(items, random) {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  function twoPositions(n, random) {
    const a = Math.floor(random() * n);
    const pick = Math.floor(random() * (n - 1));
    const b = pick >= a ? pick + 1 : pick;
    return a < b ? [a, b] : [b, a];
  }

  function orderCrossover(a, b, lo, hi) {
    const child = new Array(a.length);
    const segment = a.slice(lo, hi + 1);
    segment.forEach((id, i) => { child[lo + i] = id; });
    let write = (hi + 1) % a.length;
    for (let i = 1; i <= b.length; i++) {
      const id = b[(hi + i) % b.length];
      if (segment.includes(id)) continue;
      child[write] = id;
      write = (write + 1) % a.length;
    }
    return child;
  }

  function genetic(model, seed, options = config) {
    const random = rng(seed);
    const evaluate = order => ({ order, cost: total(model, order) });
    let population = Array.from({ length: options.population }, () =>
      evaluate(repair(model, shuffle(model.stops, random))));
    const rank = () => population.sort((a, b) => a.cost - b.cost);
    function tournament() {
      const entrants = new Set();
      while (entrants.size < options.tournament) {
        entrants.add(Math.floor(random() * population.length));
      }
      return population[Math.min(...entrants)].order;
    }
    rank();
    const history = [population[0].cost];
    for (let generation = 0; generation < options.generations; generation++) {
      const next = population.slice(0, options.elite);
      while (next.length < options.population) {
        const parent = tournament();
        let child = [...parent];
        if (random() < options.crossover) {
          const [lo, hi] = twoPositions(child.length, random);
          child = orderCrossover(parent, tournament(), lo, hi);
        }
        if (random() < options.mutation) {
          const [a, b] = twoPositions(child.length, random);
          [child[a], child[b]] = [child[b], child[a]];
        }
        next.push(evaluate(repair(model, child)));
      }
      population = next;
      rank();
      history.push(population[0].cost);
    }
    return { ...population[0], history };
  }

  function greedy(model) {
    const remaining = [...model.stops];
    const order = [];
    let at = "R";
    while (remaining.length) {
      const eligible = remaining.filter(id => ready(model, id, remaining));
      if (!eligible.length) throw new Error("Cyclic precedence rules");
      const next = eligible.reduce((a, b) => distance(model, at, a) <= distance(model, at, b) ? a : b);
      remaining.splice(remaining.indexOf(next), 1);
      order.push(next);
      at = next;
    }
    return { order, cost: total(model, order) };
  }

  function exact(model) {
    // For the small test cases, enumerate every precedence-feasible route.
    let result = { order: [], cost: Infinity, count: 0 };
    function visit(order, remaining, at, cost) {
      if (!remaining.length) {
        result.count++;
        const closed = cost + distance(model, at, "R");
        if (closed < result.cost) result = { ...result, order, cost: closed };
        return;
      }
      for (const id of remaining) {
        if (ready(model, id, remaining)) {
          visit([...order, id], remaining.filter(other => other !== id), id, cost + distance(model, at, id));
        }
      }
    }
    visit([], model.stops, "R", 0);
    return result;
  }

  return { rooms, scenarios, config, distance, total, feasible, repair, orderCrossover, genetic, greedy, exact };
});
