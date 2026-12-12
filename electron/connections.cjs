// Calendar reads only. The renderer chooses a listed tool, never an RPC method or headers.
const modern = '2026-07-28';
const legacy = ['2025-11-25', '2025-06-18', '2025-03-26'];
const clientInfo = {name: 'daru', version: require('../package.json').version};
const isObject = x => !!x && typeof x === 'object' && !Array.isArray(x);
const resultLimit = 2 * 1024 * 1024;
const formatError = '이 앱의 응답을 읽지 못했어요. 캘린더 연결 주소를 확인해 주세요.';

function endpoint(address) {
  const url = typeof address === 'string' && address.length <= 2048 && URL.canParse(address) ? new URL(address) : null;
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
    throw Error('https로 시작하는 연결 주소를 입력해 주세요. 로그인 정보와 추가 옵션은 빼 주세요.');
  return url.href;
}

const secretName = /password|passwd|auth(?:orization)?(?:_?token)?$|api[-_]?key|secret|credential|(?:access|refresh|bearer)[-_]?token|^token$|cookie/i;

function calendarTool(t) {
  if (typeof t?.name !== 'string' || t.name.length > 128 || !isObject(t.inputSchema) || t.inputSchema.type !== 'object') return false;
  if (t.annotations?.readOnlyHint !== true || t.annotations.destructiveHint === true) return false;
  if (!/calendar|events?|schedule|agenda|일정|캘린더|달력/i.test(t.name + ' ' + (t.title ?? ''))) return false;
  if (/create|delete|cancel|reschedule|update|remove|insert|post_|patch|send|invite|write|move_|예약하기|추가|삭제|수정|등록/.test(t.name.toLowerCase())) return false;
  return !Object.keys(t.inputSchema.properties ?? {}).some(key => secretName.test(key));
}

function headerValue(value) {
  const text = String(value);
  if (/^[ -~]+$/.test(text) && text.trim() === text && !/^=\?base64\?.*\?=$/.test(text)) return text;
  return '=?base64?' + Buffer.from(text).toString('base64') + '?=';
}

async function readMessage(response, id) {
  const stream = /text\/event-stream/i.test(response.headers.get('content-type') ?? '');
  if (!response.body) return null;
  let body = '', size = 0;
  const decoder = new TextDecoder();
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > resultLimit) throw Error('일정이 너무 많아요. 조회 기간을 줄여 주세요.');
    body += decoder.decode(chunk, {stream: true});
    if (!stream) continue;
    const events = body.split(/\r?\n\r?\n/);
    body = events.pop();
    for (const event of events) {
      const raw = event.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
      if (!raw) continue;
      const message = JSON.parse(raw);
      if (message?.id === id && !message.method) return message;
    }
  }
  if (stream || !body) return null;
  return JSON.parse(body + decoder.decode());
}

function createConnections({request = fetch} = {}) {
  async function visit(address, target, args) {
    const url = endpoint(address);
    const signal = AbortSignal.timeout(25000);
    let version = modern, session = '', serial = 0;
    async function rpc(method, params = {}, tool) {
      const headers = {'Content-Type': 'application/json', Accept: 'application/json, text/event-stream'};
      const notify = method === 'notifications/initialized';
      const id = notify ? undefined : ++serial;
      if (method !== 'initialize') headers['MCP-Protocol-Version'] = version;
      if (session) headers['Mcp-Session-Id'] = session;
      if (version === modern) {
        headers['Mcp-Method'] = method;
        params._meta = {
          'io.modelcontextprotocol/protocolVersion': version,
          'io.modelcontextprotocol/clientInfo': clientInfo,
          'io.modelcontextprotocol/clientCapabilities': {},
        };
        if (tool) {
          headers['Mcp-Name'] = headerValue(tool.name);
          for (const [key, field] of Object.entries(tool.inputSchema.properties ?? {})) {
            const label = field?.['x-mcp-header'];
            if (!label || !Object.hasOwn(args, key) || args[key] == null) continue;
            if (!/^[a-z0-9_-]{1,64}$/i.test(label)) throw Error(formatError);
            headers['Mcp-Param-' + label] = headerValue(args[key]);
          }
        }
      }
      const response = await request(url, {
        method: 'POST', headers, signal, redirect: 'error', credentials: 'omit',
        body: JSON.stringify({jsonrpc: '2.0', id, method, params}),
      });
      if ([401, 403].includes(response.status)) throw Error('이 연결은 로그인이 필요해요. 캘린더 앱에서 바로 조회할 수 있는 주소를 확인해 주세요.');
      if (notify && response.ok) return;
      if (method === 'initialize') session = response.headers.get('Mcp-Session-Id') ?? '';
      const message = await readMessage(response, id).catch(error => {
        if (error instanceof SyntaxError) return null;
        throw error;
      });
      if (method === 'server/discover') {
        const code = message?.error?.code;
        const modernError = [-32020, -32021, -32022].includes(code);
        if ((!modernError && response.status === 400) || code === -32601) return null;
      }
      if (!response.ok || message?.error) throw Error(method === 'tools/call'
        ? '일정을 불러오지 못했어요. 조회 조건과 기간을 확인해 주세요.' : '캘린더 연결을 확인하지 못했어요. 주소를 확인하고 다시 시도해 주세요.');
      if (message?.jsonrpc !== '2.0' || message.id !== id || !isObject(message.result)) throw Error(formatError);
      return message.result;
    }
    try {
      let server = await rpc('server/discover');
      if (!server) {
        version = legacy[0];
        server = await rpc('initialize', {protocolVersion: version, capabilities: {}, clientInfo});
        if (!legacy.includes(server.protocolVersion)) throw Error('이 캘린더와 플롭이 지원하는 연결 방식이 달라요.');
        version = server.protocolVersion;
        await rpc('notifications/initialized');
      }
      if (!server.capabilities?.tools) throw Error('이 주소에서는 일정을 조회할 수 없어요.');
      const tools = [];
      let cursor;
      for (let page = 0; page < 12; page++) {
        const result = await rpc('tools/list', cursor ? {cursor} : {});
        if (!Array.isArray(result.tools)) throw Error(formatError);
        for (const tool of result.tools.filter(calendarTool)) {
          const description = typeof tool.description === 'string' ? tool.description.slice(0, 350) : '';
          tools.push({name: tool.name, description, inputSchema: tool.inputSchema});
        }
        cursor = result.nextCursor;
        if (!cursor) break;
        if (typeof cursor !== 'string' || page === 11) throw Error('연결할 기능이 너무 많아요. 캘린더 전용 주소를 확인해 주세요.');
      }
      if (target === undefined) {
        const serverName = server.serverInfo?.title || server.serverInfo?.name;
        return {server: typeof serverName === 'string' ? serverName.slice(0, 100) : new URL(url).hostname, tools};
      }
      const tool = tools.find(t => t.name === target);
      if (!tool) throw Error('이 기능으로 일정을 조회할 수 없어요. 연결을 다시 확인해 주세요.');
      if (!isObject(args) || JSON.stringify(args).length > 12000 || Object.entries(args).some(([key, value]) =>
        !Object.hasOwn(tool.inputSchema.properties ?? {}, key) || secretName.test(key) || !['string', 'number', 'boolean'].includes(typeof value))) {
        throw Error('조회 조건을 확인해 주세요.');
      }
      const result = await rpc('tools/call', {name: target, arguments: args}, tool);
      if (result.isError || result.resultType === 'input_required') throw Error('일정 조회에 실패했어요. 연결한 앱에서 접근 권한과 조회 조건을 확인해 주세요.');
      if (result.structuredContent != null) return result.structuredContent;
      const blocks = (Array.isArray(result.content) ? result.content : []).filter(x => x?.type === 'text');
      if (!blocks.length) throw Error(formatError);
      const values = blocks.map(x => JSON.parse(x.text));
      return values.length === 1 ? values[0] : values.flat();
    } catch (error) {
      if (error instanceof SyntaxError) throw Error('조회한 일정을 읽지 못했어요. 일정 목록을 제공하는 기능을 선택해 주세요.');
      if (signal.aborted) throw Error('연결에 시간이 오래 걸려요. 잠시 후 다시 시도해 주세요.');
      if (error instanceof TypeError) throw Error('캘린더에 연결할 수 없어요. 인터넷 연결과 주소를 확인해 주세요.');
      throw error;
    } finally {
      if (session) {
        await request(url, {method: 'DELETE', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(2000),
          headers: {'Mcp-Session-Id': session, 'MCP-Protocol-Version': version}}).catch(() => {});
      }
    }
  }
  return {
    inspect: address => visit(address),
    read: async (address, target, args = {}) => {
      if (typeof target !== 'string' || !target) throw Error('일정을 조회할 기능을 선택해 주세요.');
      return visit(address, target, args);
    },
  };
}
module.exports = {createConnections};
