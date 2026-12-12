// v0.24 and older look for Daru-*.zip and Daru.app. Keep a signed bundle copy
// under that name for the transition; a fresh install uses plop.app.
const {mkdtempSync,rmSync,existsSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join,resolve} = require('node:path');
const {execFileSync} = require('node:child_process');
const {version} = require('../package.json');
for(const [arch,dir] of [['arm64','mac-arm64'],['x64','mac'],['universal','mac-universal']]) {
  const bundle=resolve('release',dir,'plop.app');
  if(!existsSync(bundle))continue;
  const temp=mkdtempSync(join(tmpdir(),'plop-legacy-'));
  try{
    execFileSync('/usr/bin/ditto',[bundle,join(temp,'Daru.app')]);
    execFileSync('/usr/bin/codesign',['--verify','--deep','--strict',join(temp,'Daru.app')]);
    execFileSync('/usr/bin/ditto',['-c','-k','--sequesterRsrc','--keepParent',join(temp,'Daru.app'),resolve('release',`Daru-${version}-${arch}.zip`)]);
  }finally{rmSync(temp,{recursive:true,force:true});}
}
