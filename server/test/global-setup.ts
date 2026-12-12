import { execFileSync } from 'node:child_process';
export default function () { execFileSync('bash', [new URL('../scripts/testdb.sh', import.meta.url).pathname], { stdio: 'inherit' }); }
