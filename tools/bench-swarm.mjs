// Time of one fixed step of a swarm on the processor: node tools/bench-swarm.mjs [species …]
import { cpus } from 'node:os';
import { createSwarm, SPECIES } from '../src/swarm/index.js';

const WARM = 60;
const asked = process.argv.slice(2);
console.log(`${cpus()[0].model.trim()}, ${cpus().length} threads (one is used), Node ${process.versions.node}, ${process.platform} ${process.arch}`);
console.log('species  members   median ms   95 % below ms');
for (const species of asked.length ? asked : Object.keys(SPECIES)) {
  for (const count of [1000, 5000, 20000]) {
    const size = Math.cbrt(count) * (SPECIES[species]?.spacing ?? 1);
    const swarm = createSwarm({ species, count, seed: 1, obstacles: [{ sphere: [size, size, 0], radius: size / 4 }, { box: [-size, size / 2, 0], size: [size / 4, size, size / 4] }] });
    const times = [];
    for (let k = 1; k <= WARM + 100; k++) {
      const from = performance.now();
      swarm.setTime(k * swarm.step);
      if (k > WARM) times.push(performance.now() - from);
    }
    times.sort((a, b) => a - b);
    console.log(`${species.padEnd(8)} ${String(count).padStart(7)} ${times[50].toFixed(2).padStart(11)} ${times[95].toFixed(2).padStart(15)}`);
  }
}
