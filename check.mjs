import { spawnSync } from 'node:child_process';
import config from './package.json' with { type: 'json' };

const failures = [];
const projects = [...Object.keys(config.projects), 'integration'];
for (const name of projects) {
  console.log('\n========== ' + name + ' ==========');
  const result = spawnSync(process.execPath, ['--test'], {
    cwd: new URL('./' + name + '/', import.meta.url),
    stdio: 'inherit',
    windowsHide: true
  });
  if (result.error) console.error(result.error.message);
  if (result.error || result.status !== 0) failures.push(name);
  if (result.signal === 'SIGINT') process.exit(130);
}
console.log('\n测试通过的套件 ' + (projects.length - failures.length) + '/' + projects.length);
if (failures.length) {
  console.error('测试未通过的项目 ' + failures.join('、'));
  process.exitCode = 1;
}
