const fs = require('node:fs/promises');
const path = require('node:path');
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
/** A stable entry point survives a Daru/plop bundle or executable rename. No credentials. */
async function connectionInfo({dataDir,bundle,command,entry}) {
  if (!bundle) return {command,args:[entry],env:{ELECTRON_RUN_AS_NODE:'1',DARU_DATA_DIR:dataDir},packaged:false};
  const dir = path.join(dataDir,'mcp'), launcher = path.join(dir,'plop-mcp.sh');
  const candidates = [...new Set([bundle,path.join(path.dirname(bundle),'plop.app'),'/Applications/plop.app','/Applications/Daru.app'])];
  const script = ['#!/bin/sh','set -eu',`export ELECTRON_RUN_AS_NODE=1 DARU_DATA_DIR=${quote(dataDir)}`,
    `for app in ${candidates.map(quote).join(' ')}; do`,
    '  plist="$app/Contents/Info.plist"',
    '  [ "$(/usr/bin/plutil -extract CFBundleIdentifier raw -o - "$plist" 2>/dev/null || true)" = "local.daru.desktop" ] || continue',
    '  binary=$(/usr/bin/plutil -extract CFBundleExecutable raw -o - "$plist" 2>/dev/null || true)',
    '  case "$binary" in ""|*/*) continue;; esac',
    '  [ -x "$app/Contents/MacOS/$binary" ] || continue',
    '  exec "$app/Contents/MacOS/$binary" "$app/Contents/Resources/app.asar/electron/mcp.cjs"',
    'done','echo "plop 앱을 찾지 못했어요. 앱을 설치한 뒤 연결 설정을 다시 열어 주세요." >&2','exit 1',''].join('\n');
  await fs.mkdir(dir,{recursive:true});
  await fs.writeFile(launcher+'.tmp',script,{mode:0o700});await fs.rename(launcher+'.tmp',launcher);
  return {command:'/bin/sh',args:[launcher],env:{},packaged:true};
}
async function connectClaude(file,info) {
  let original;
  try { original=await fs.readFile(file,'utf8'); } catch(e) {if(e.code!=='ENOENT')throw e;}
  const config=original ? JSON.parse(original) : {};
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw Error('Claude 설정 형식을 확인해 주세요. 기존 설정은 바꾸지 않았어요.');
  const servers=config.mcpServers || {};
  const owned=value=>value && (value.args?.some(x=>typeof x==='string' && /(?:plop-mcp\.sh|[/\\]mcp\.cjs)$/.test(x))) && (value.command==='/bin/sh'||/[/\\](Daru|plop)\.app[/\\]/.test(value.command||''));
  const key=owned(servers.daru)&&!servers.plop?'daru':'plop';
  if(servers[key]&&!owned(servers[key]))throw Error('같은 이름의 다른 연결이 있어요. 연결 설정을 복사해서 직접 확인해 주세요.');
  config.mcpServers={...servers,[key]:{command:info.command,args:info.args,env:info.env}};
  await fs.mkdir(path.dirname(file),{recursive:true});
  let current;try{current=await fs.readFile(file,'utf8');}catch(e){if(e.code!=='ENOENT')throw e;}
  if(current!==original)throw Error('Claude 설정이 바뀌었어요. 다시 연결해 주세요.');
  await fs.writeFile(file+'.plop-tmp',JSON.stringify(config,null,2)+'\n',{mode:0o600});
  await fs.rename(file+'.plop-tmp',file);
  return {ok:true,message:'연결 설정을 저장했어요. Claude를 다시 열면 플롭 도구를 사용할 수 있어요.'};
}
module.exports={connectionInfo,connectClaude};
