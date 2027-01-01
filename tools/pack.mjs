import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, copyFileSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { resolve } from 'node:path';

mkdirSync('out',{recursive:true});
const cwd = mkdtempSync(resolve('out/consumer-'));
const npm = (...args) => execFileSync(process.execPath,[process.env.npm_execpath,...args],{cwd,encoding:'utf8'});
const [pack] = JSON.parse(npm('pack',process.cwd(),'--ignore-scripts','--json'));
const files = new Set(pack.files.map(file=>file.path));
const pkg = JSON.parse(readFileSync('package.json'));
for (const entry of Object.values(pkg.exports)) {
  for (const path of Object.values(entry)) assert(files.has(path.slice(2)),path);
}
writeFileSync(cwd+'/package.json','{"private":true,"type":"module"}');
npm('install','--offline','--ignore-scripts','--no-audit','--no-fund','./'+pack.filename,resolve('node_modules/three'));
copyFileSync('example/consumer.mjs',cwd+'/consumer.mjs');
const imports = Object.keys(pkg.exports).map(key=>'import "crowdedjs'+key.slice(1)+'";');
writeFileSync(cwd+'/smoke.mjs',[...imports,'import "./consumer.mjs";'].join('\n'));
assert.equal(execFileSync(process.execPath,['smoke.mjs'],{cwd,encoding:'utf8'}).trim(),'10');
console.log(pack.filename,pack.size,'bytes, all entry points loaded');
