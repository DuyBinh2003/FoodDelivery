import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import ts from 'typescript';

const nestConfig = JSON.parse(readFileSync('nest-cli.json', 'utf8'));
const services = Object.entries(nestConfig.projects).filter(([, project]) => project.type === 'application');
const diagnosticHost = {
  getCanonicalFileName: (file) => file,
  getCurrentDirectory: ts.sys.getCurrentDirectory,
  getNewLine: () => ts.sys.newLine,
};

function readConfig(configPath) {
  const config = ts.getParsedCommandLineOfConfigFile(resolve(configPath), { noEmit: true }, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic(diagnostic) {
      throw new Error(ts.formatDiagnosticsWithColorAndContext([diagnostic], diagnosticHost));
    },
  });

  if (config.errors.length > 0) {
    throw new Error(ts.formatDiagnosticsWithColorAndContext(config.errors, diagnosticHost));
  }

  return config;
}

function check(label, rootNames, config) {
  if (rootNames.length === 0) {
    throw new Error(`No TypeScript files found for ${label}.`);
  }

  console.log(`Typechecking ${label} (${rootNames.length} files)...`);
  const program = ts.createProgram({ rootNames, options: config.options, projectReferences: config.projectReferences });
  const diagnostics = ts.getPreEmitDiagnostics(program);

  if (diagnostics.length > 0) {
    console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, diagnosticHost));
    process.exitCode = 1;
  }
}

if (services.length === 0) {
  throw new Error('No Nest applications found in nest-cli.json.');
}

const rootConfig = readConfig('tsconfig.json');
const checkedServiceFiles = new Set();

for (const [name, project] of services) {
  const serviceDirectory = resolve(project.root) + sep;
  const serviceFiles = rootConfig.fileNames.filter((file) => resolve(file).startsWith(serviceDirectory));
  const config = readConfig(project.compilerOptions.tsConfigPath);
  check(name, serviceFiles, config);
  serviceFiles.forEach((file) => checkedServiceFiles.add(file));
}

const otherFiles = rootConfig.fileNames.filter((file) => !checkedServiceFiles.has(file));
const appsDirectory = resolve('apps') + sep;
const unregisteredFiles = otherFiles.filter((file) => resolve(file).startsWith(appsDirectory));

if (unregisteredFiles.length > 0) {
  throw new Error(`TypeScript files under apps/ are missing a Nest application: ${unregisteredFiles.join(', ')}`);
}

check('shared backend files', otherFiles, rootConfig);
