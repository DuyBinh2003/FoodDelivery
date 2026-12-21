import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { replaceTscAliasPaths } from 'tsc-alias';

const nestConfig = JSON.parse(readFileSync('nest-cli.json', 'utf8'));
const services = Object.entries(nestConfig.projects).filter(([, project]) => project.type === 'application');

if (services.length === 0) {
  throw new Error('No Nest applications found in nest-cli.json.');
}

console.log('Resolving aliases for shared libs...');
await replaceTscAliasPaths({ configFile: 'tsconfig.json', outDir: 'dist/libs' });

for (const [name, project] of services) {
  console.log(`Resolving aliases for ${name}...`);
  await replaceTscAliasPaths({
    configFile: project.compilerOptions.tsConfigPath,
    outDir: join('dist', project.root),
  });
}

console.log('All aliases resolved successfully.');
