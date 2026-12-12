// Lägger in påhittad testdata lokalt (samma som testerna) och skriver ut tvåfaktornycklarna för testkontona.
// Bara för den egna datorn. Används aldrig i drift.
import { seed } from '../test/helpers.js';
import { writeFileSync } from 'node:fs';
const s = await seed();
writeFileSync(process.argv[2], JSON.stringify(Object.fromEntries(Object.entries(s.u).map(([k, v]) => [k, v])), null, 2));
console.log('demodata klar');
process.exit(0);
