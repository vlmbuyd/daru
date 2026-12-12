import {test} from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';import {join} from 'node:path';import {tmpdir} from 'node:os';import {execFile} from 'node:child_process';import {promisify} from 'node:util';
const require=createRequire(import.meta.url);const {connectionInfo,connectClaude}=require('../electron/mcpConnection.cjs');const {RENAME_BUNDLE}=require('../electron/brandBundle.cjs');const run=promisify(execFile);
test('MCP registration preserves other integrations and repairs the renamed executable',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'plop-connect-'));
 try {
 const info=await connectionInfo({dataDir:dir,bundle:'/Applications/Daru.app'});
 assert.equal(info.command,'/bin/sh');assert.match(await readFile(info.args[0],'utf8'),/CFBundleExecutable/);
 const file=join(dir,'claude.json');await writeFile(file,JSON.stringify({preferences:{theme:'dark'},mcpServers:{other:{command:'other'},daru:{command:'/Applications/Daru.app/Contents/MacOS/Daru',args:['/Applications/Daru.app/Contents/Resources/app.asar/electron/mcp.cjs']}}}));
 await connectClaude(file,info);const saved=JSON.parse(await readFile(file,'utf8'));
 assert.deepEqual(saved.mcpServers.other,{command:'other'});assert.equal(saved.preferences.theme,'dark');assert.equal(saved.mcpServers.daru.command,'/bin/sh');assert.equal(saved.mcpServers.plop,undefined);
 await writeFile(file,'{broken');await assert.rejects(connectClaude(file,info));assert.equal(await readFile(file,'utf8'),'{broken');
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('bundle name migration happens after exit and never replaces another installation',{skip:process.platform!=='darwin'},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'plop-name-'));const app=join(dir,'Daru.app'),dest=join(dir,'plop.app');
 try {
 await mkdir(join(app,'Contents'),{recursive:true});await writeFile(join(app,'Contents/Info.plist'),'<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>local.daru.desktop</string><key>CFBundleExecutable</key><string>plop</string></dict></plist>');
 await mkdir(dest);await writeFile(join(dest,'keep'),'other');await run('/bin/sh',['-c',RENAME_BUNDLE,'test','999999',app]);assert.equal(await readFile(join(dest,'keep'),'utf8'),'other');
 await rm(dest,{recursive:true});await run('/bin/sh',['-c',RENAME_BUNDLE,'test','999999',app]);assert.ok(await readFile(join(dest,'Contents/Info.plist'),'utf8'));
 }finally{await rm(dir,{recursive:true,force:true});}
});
