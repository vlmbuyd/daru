const http = require('node:http');
const {randomBytes} = require('node:crypto');
/** A short-lived, loopback-only PKCE callback. The verifier stays in the renderer. */
function createCloudAuth(openExternal) {
  let pending;
  function cancel() {if(pending){clearTimeout(pending.timer);pending.server.close();pending.reject?.(Error('Login expired'));pending=undefined;}}
  async function begin() {
    cancel();
    const route = '/auth/callback/' + randomBytes(24).toString('hex');
    let resolve, reject;
    const result = new Promise((ok,no)=>{resolve=ok;reject=no;});
    result.catch(()=>{});
    const server = http.createServer((req,res)=>{
      const url = new URL(req.url,'http://127.0.0.1');
      if(req.method!=='GET'||url.pathname!==route){res.writeHead(404).end();return;}
      const code=url.searchParams.get('code');
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'"});
      res.end('<!doctype html><html lang="ko"><title>plop</title><body style="background:#111a18;color:#d3e7d7;font:18px system-ui;padding:12vh 12vw"><h1>plop.</h1><p>앱에서 로그인을 마무리하고 있어요. 이 창은 닫아도 돼요.</p></body></html>');
      clearTimeout(pending?.timer);server.close();pending=undefined;
      if(code&&code.length<2048)resolve(code);else reject(Error('Login declined'));
    });
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    const redirect=`http://127.0.0.1:${server.address().port}${route}`;
    pending={server,redirect,result,reject,timer:setTimeout(cancel,5*60_000)};
    return redirect;
  }
  async function open(url) {
    if(!pending)throw Error('Start login first');
    const parsed=new URL(url);
    if(parsed.protocol!=='https:'||!/^[-a-z0-9]+\.supabase\.co$/.test(parsed.hostname)||parsed.pathname!=='/auth/v1/authorize'||parsed.searchParams.get('redirect_to')!==pending.redirect)throw Error('Invalid login URL');
    const result=pending.result;
    await openExternal(url);
    return result;
  }
  return {begin,open,cancel};
}
module.exports={createCloudAuth};
