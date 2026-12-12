const {app, BrowserWindow, ipcMain, globalShortcut, shell, safeStorage, screen, Notification, clipboard, Menu} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const {Store} = require('./storage.cjs');
const {createUpdates} = require('./updates.cjs');
const {createShortcuts} = require('./shortcut.cjs');
const {createClaude} = require('./claude.cjs');
const {createDictation} = require('./dictation.cjs');

// Keep records, credentials and Chromium storage through the product rename.
const {dataDirectory, recoverRenamedRecords} = require('./dataDirectory.cjs');
app.setPath('userData', dataDirectory(app.getPath('appData'), process.env.DARU_TEST_DATA));
app.setName('plop');
const cloudAuth = require('./cloudAuth.cjs').createCloudAuth(url => shell.openExternal(url));
ipcMain.handle('cloud:begin', () => cloudAuth.begin());
ipcMain.handle('cloud:open', (_event,url) => cloudAuth.open(url));
app.on('before-quit', () => cloudAuth.cancel());

const INDEX = path.join(__dirname, '../dist/index.html');
const PRELOAD = path.join(__dirname, 'preload.cjs');
const DEFAULT_SHORTCUTS = {chat: 'Alt+Space', today: 'Alt+Shift+Space'};

/** Reads a small JSON file from userData, or undefined. */
async function readJson(file) {
  try { return JSON.parse(await fsp.readFile(file, 'utf8')); } catch { return undefined; }
}
async function writeJson(file, value) {
  await fsp.mkdir(path.dirname(file), {recursive: true});
  await fsp.writeFile(file + '.tmp', JSON.stringify(value), {mode: 0o600});
  await fsp.rename(file + '.tmp', file);
}

/** Local date and minutes of the day in Seoul, like the renderer's today(). */
function seoulNow() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map(p => [p.type, p.value]));
  return {date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute)};
}

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(async () => {
  if (!process.env.DARU_TEST_DATA) {
    const {validate} = await import('./core.mjs');
    await recoverRenamedRecords(app.getPath('userData'), validate).catch(error => console.warn('Record recovery:', error.message));
  }
  const store = new Store(app.getPath('userData'));
  const moa = require('./moaBridge.cjs').createMoaBridge({dataDir:app.getPath('userData'), moaFile:path.join(app.getPath('appData'), 'Moa', 'Library', 'state.json')});
  const syncMoa = () => moa.sync().catch(e => console.warn('Moa sync:', e.message));
  void syncMoa();
  const moaTimer = setInterval(syncMoa, 15 * 60 * 1000);
  const dataFile = name => path.join(app.getPath('userData'), name);
  let win, chatWin, todayWin, quitting = false;
  app.on('before-quit', () => { quitting = true; });

  const windows = () => [win, chatWin, todayWin].filter(w => w && !w.isDestroyed());
  const trusted = e => {
    if (!windows().some(w => e.sender === w.webContents && e.senderFrame === w.webContents.mainFrame)) throw Error('허용되지 않은 호출');
  };
  const notifyChanged = except => {
    for (const w of windows()) if (w.webContents !== except) w.webContents.send('records:changed');
  };

  // Records. Writes are checked against the shared rules and refuse to
  // overwrite changes made elsewhere (for example by the local MCP server).
  // Background reads (reminders and calendar export) must not acknowledge a
  // new revision on behalf of a different, possibly stale, editor window.
  const editorStores = new WeakMap();
  ipcMain.handle('records:read', async e => {
    trusted(e);
    let editor = editorStores.get(e.sender);
    if (!editor) {
      editor = new Store(app.getPath('userData'));
      editorStores.set(e.sender, editor);
    }
    await editor.queue;
    return editor.read();
  });
  ipcMain.handle('records:write', async (e, items) => {
    trusted(e);
    const {validate} = await import('./core.mjs');
    validate(items);
    const editor = editorStores.get(e.sender);
    if (!editor || editor.seen === null) throw Error('일정을 먼저 불러와 주세요.');
    try { await editor.write(items); }
    catch (error) { if (error.code === 'CONFLICT') notifyChanged(); throw error; }
    notifyChanged(e.sender);
  });
  ipcMain.handle('records:location', e => { trusted(e); return store.file; });
  let feedback, lastStep = -Infinity;
  ipcMain.handle('feedback:step', e => {
    trusted(e);
    if (process.platform !== 'darwin' || !e.sender.isFocused() || feedback === null) return;
    const now = performance.now();
    if (now - lastStep < 24) return;
    lastStep = now;
    try {
      feedback ??= require(path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, '../native/build'), 'daru-haptic.node'));
      feedback.step();
    } catch { feedback = null; } // A missing optional device or module must not interrupt editing.
  });
  fs.watchFile(store.file, {interval: 1000}, async () => {
    for (const w of windows()) {
      try {
        const editor = editorStores.get(w.webContents);
        if (await editor?.changedOutside()) w.webContents.send('records:changed');
      } catch {}
    }
  });

  // Updates: found and downloaded in the background, announced to every window,
  // and installed on the next quit even if the person never presses the button.
  const updates = createUpdates(app, () => require('electron-updater').autoUpdater, process.platform, process.resourcesPath, {
    onChange: state => { for (const w of windows()) w.webContents.send('updates:changed', state); },
  });
  ipcMain.handle('updates:status', e => { trusted(e); return updates.status(); });
  ipcMain.handle('updates:check', e => { trusted(e); return updates.check(); });
  ipcMain.handle('updates:install', e => { trusted(e); return updates.install(); });
  updates.start();
  app.on('browser-window-focus', () => updates.checkSoon());
  let installedOnQuit = false, brandQueued = false;
  app.on('before-quit', () => {
    if (!installedOnQuit) installedOnQuit = updates.installOnQuit();
    if (!installedOnQuit && updates.status().phase !== 'installing' && !brandQueued && app.isPackaged && process.platform === 'darwin') {
      brandQueued = true;
      require('./brandBundle.cjs').rebrandAfterExit(path.resolve(process.execPath,'../../..'),process.pid);
    }
  });

  const direct = require('./googleCalendar.cjs').createGoogleCalendar({app, shell, safeStorage});
  const calendar = require('./macCalendar.cjs').createCalendarService({app, direct});
  const remote = require('./connections.cjs').createConnections();
  ipcMain.handle('calendar:status', e => { trusted(e); return calendar.status(); });
  ipcMain.handle('calendar:mac-choices', e => { trusted(e); return calendar.choices(); });
  ipcMain.handle('calendar:mac-select', (e, ids) => { trusted(e); return calendar.select(ids); });
  ipcMain.handle('calendar:connect', (e, readOnly) => { trusted(e); return calendar.connect({readOnly: readOnly !== false}); });
  ipcMain.handle('calendar:disconnect', e => { trusted(e); return calendar.disconnect(); });
  ipcMain.handle('calendar:list', (e, from, to) => { trusted(e); return calendar.list(from, to); });
  ipcMain.handle('calendar:send', async (e, item) => {
    trusted(e);
    const {validate} = await import('./core.mjs');
    validate([item]);
    const current = (await store.read()).find(x => x.id === item.id);
    if (!current || current.updatedAt !== item.updatedAt) throw Error('일정이 바뀌었어요. 다시 선택해 주세요.');
    return calendar.send(current);
  });
  ipcMain.handle('connection:inspect', (e, address) => { trusted(e); return remote.inspect(address); });
  ipcMain.handle('connection:read', (e, address, name, args) => { trusted(e); return remote.read(address, name, args); });

  // MCP connection info for the settings screen.
  const mcpInfo = () => require('./mcpConnection.cjs').connectionInfo({
    dataDir:app.getPath('userData'),bundle:app.isPackaged ? path.resolve(process.execPath,'../../..') : undefined,
    command:process.execPath,entry:path.join(__dirname,'mcp.cjs')});
  ipcMain.handle('mcp:info', e => {trusted(e);return mcpInfo();});
  ipcMain.handle('mcp:check', async e => {trusted(e);return require('./mcpHealth.cjs').checkMcp(await mcpInfo());});
  ipcMain.handle('mcp:connect-claude', async e => {
    trusted(e);
    if(!app.isPackaged)throw Error('설치한 plop 앱에서 연결해 주세요.');
    const info=await mcpInfo(),health=await require('./mcpHealth.cjs').checkMcp(info);
    if(!health.ok)return health;
    return require('./mcpConnection.cjs').connectClaude(path.join(app.getPath('appData'),'Claude','claude_desktop_config.json'),info);
  });

  // Models: ChatGPT through its own sign-in, Claude through the local Claude Code CLI.
  const model = require('./chatgpt.cjs').createChatGPT(app, shell, safeStorage);
  const claude = createClaude();
  ipcMain.handle('model:status', e => { trusted(e); return model.status(); });
  ipcMain.handle('model:connect', async e => { trusted(e); await model.signIn(); return model.status(); });
  ipcMain.handle('model:disconnect', (e, forget) => { trusted(e); return model.signOut({forget: forget === true}); });
  ipcMain.handle('model:list', e => { trusted(e); return model.listModels(); });
  ipcMain.handle('claude:status', (e, refresh) => { trusted(e); return claude.status(refresh === true); });
  // Dictation: the Mac's speech recognizer live, ChatGPT transcription to tidy up when signed in.
  const dictation = createDictation({
    app,
    transcribe: file => model.transcribe(file),
    canPolish: async () => (await model.status()).connected,
  });
  ipcMain.handle('dictation:status', e => { trusted(e); return dictation.status(); });
  ipcMain.handle('dictation:start', (e, options) => {
    trusted(e);
    const target = e.sender;
    const send = event => { if (!target.isDestroyed()) target.send('dictation:event', event); };
    target.once('destroyed', () => dictation.release(send));
    return dictation.start(send, {polish: options?.polish !== false});
  });
  ipcMain.handle('dictation:stop', e => { trusted(e); dictation.stop(); });
  ipcMain.handle('dictation:cancel', e => { trusted(e); dictation.cancel(); });
  const requests = new Map();
  ipcMain.handle('agent:cancel', (e, requestId) => {
    trusted(e);
    requests.get(e.sender.id + ':' + requestId)?.abort();
  });
  ipcMain.handle('agent:recap', async (e,provider,id,payload,requestId) => {
    trusted(e);
    if(typeof payload!=='string'||payload.length>60000) throw Error('회고 기록이 너무 많아요.');
    const key=e.sender.id+':'+requestId, controller=new AbortController();requests.set(key,controller);
    const cancel=()=>controller.abort();e.sender.once('destroyed',cancel);
    try {
      const {RECAP_RULES: rules}=await import('./core.mjs');
      const history=[{role:'user',content:payload}];
      if(provider==='claude')return await claude.ask(history,id,rules,controller.signal);
      if(provider==='chatgpt')return await model.ask(history,id,rules,controller.signal);
      throw Error('연결한 모델을 선택해 주세요.');
    } finally {requests.delete(key);e.sender.removeListener('destroyed',cancel);}
  });
  ipcMain.handle('agent:ask', async (e, provider, history, id, requestId) => {
    trusted(e);
    const key = e.sender.id + ':' + requestId;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    requests.set(key, controller);
    e.sender.once('destroyed', cancel);
    try {
      const {AGENT_RULES} = await import('./core.mjs');
      controller.signal.throwIfAborted();
      if (provider === 'claude') return await claude.ask(history, id, AGENT_RULES, controller.signal);
      if (provider === 'chatgpt') return await model.ask(history, id, AGENT_RULES, controller.signal);
      throw Error('모델을 골라 주세요.');
    } finally {
      requests.delete(key);
      e.sender.removeListener('destroyed', cancel);
    }
  });

  // ---------------------------------------------------------------- windows
  function harden(w) {
    w.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
    w.webContents.on('will-navigate', e => e.preventDefault());
    w.webContents.session.setPermissionRequestHandler((_w, permission, cb) => cb(permission === 'clipboard-sanitized-write'));
    // Electron shows no menu on right-click by itself: offer the usual text commands.
    w.webContents.on('context-menu', (_e, p) => {
      const items = p.isEditable
        ? [{role: 'cut', label: '잘라내기', enabled: p.editFlags.canCut}, {role: 'copy', label: '복사', enabled: p.editFlags.canCopy},
          {role: 'paste', label: '붙여넣기', enabled: p.editFlags.canPaste}, {type: 'separator'}, {role: 'selectAll', label: '모두 선택'}]
        : p.selectionText.trim() ? [{role: 'copy', label: '복사'}] : [];
      if (items.length) Menu.buildFromTemplate(items).popup({window: w});
    });
  }
  // Floating panels may get keys while the app menu is not active: handle the edit shortcuts here.
  function editKeys(w) {
    const roles = {c: 'copy', x: 'cut', v: 'paste', a: 'selectAll', z: 'undo'};
    w.webContents.on('before-input-event', (e, input) => {
      if (input.type !== 'keyDown' || !input.meta || input.control || input.alt) return;
      const key = String(input.key).toLowerCase();
      const role = input.shift && key === 'z' ? 'redo' : !input.shift && roles[key];
      if (!role) return;
      e.preventDefault();
      w.webContents[role]();
    });
  }

  function create() {
    win = new BrowserWindow({
      width: 1440, height: 940, minWidth: 760, minHeight: 600, title: '플롭', backgroundColor: '#121317', acceptFirstMouse: true,
      webPreferences: {preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true},
    });
    harden(win);
    win.loadFile(INDEX);
    return win;
  }

  /** Shows the main window, creating it if it was closed, then runs `then` once it can receive messages. */
  function showMain(then) {
    const fresh = !win || win.isDestroyed();
    if (fresh) create();
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    if (then) {
      if (fresh || win.webContents.isLoading()) win.webContents.once('did-finish-load', then);
      else then();
    }
  }

  // Small floating windows: they stay alive while hidden so a chat can continue.
  function popup(kind, options) {
    const w = new BrowserWindow({
      show: false, frame: false, transparent: true, backgroundColor: '#00000000', vibrancy: 'hud', visualEffectState: 'active',
      type: 'panel', alwaysOnTop: true, fullscreenable: false, minimizable: false, maximizable: false, skipTaskbar: true,
      hasShadow: true, roundedCorners: true, acceptFirstMouse: true, title: kind === 'chat' ? '플롭 채팅' : '오늘 할 일', ...options,
      webPreferences: {preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true},
    });
    w.setVisibleOnAllWorkspaces(true, {visibleOnFullScreen: true, skipTransformProcessType: true});
    harden(w);
    editKeys(w);
    w.loadFile(INDEX, {hash: kind});
    w.on('close', e => { if (!quitting) { e.preventDefault(); w.hide(); } });
    return w;
  }

  function reveal(w, after) {
    const go = () => { w.show(); w.focus(); after?.(); };
    if (w.webContents.isLoading()) w.webContents.once('did-finish-load', go);
    else go();
  }

  const workArea = () => screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const chatBoundsFile = dataFile('chat-window.json');
  let chatSave;

  async function toggleChat() {
    // In front of the main window, the chat opens inside it.
    if (win && !win.isDestroyed() && win.isFocused()) { win.webContents.send('chat:open'); return; }
    if (!chatWin || chatWin.isDestroyed()) {
      const saved = await readJson(chatBoundsFile);
      const area = workArea();
      const fits = saved && [saved.x, saved.y, saved.width, saved.height].every(Number.isFinite) && screen.getAllDisplays().some(d => {
        const a = d.workArea;
        return saved.x >= a.x - 40 && saved.y >= a.y - 40 && saved.x + 120 <= a.x + a.width && saved.y + 80 <= a.y + a.height;
      });
      const size = {width: 400, height: 580};
      const bounds = fits ? saved : {...size, x: area.x + area.width - size.width - 20, y: area.y + area.height - size.height - 20};
      chatWin = popup('chat', {...bounds, minWidth: 320, minHeight: 380, resizable: true});
      const remember = () => {
        clearTimeout(chatSave);
        chatSave = setTimeout(() => { if (!chatWin.isDestroyed()) void writeJson(chatBoundsFile, chatWin.getBounds()).catch(() => {}); }, 400);
      };
      chatWin.on('moved', remember);
      chatWin.on('resized', remember);
    }
    if (chatWin.isVisible() && chatWin.isFocused()) { chatWin.hide(); return; }
    reveal(chatWin, () => chatWin.webContents.send('chat:focus'));
  }

  let todayShownAt = 0;
  function toggleToday() {
    if (!todayWin || todayWin.isDestroyed()) {
      todayWin = popup('today', {width: 360, height: 500, resizable: false});
      // Hide when the person clicks elsewhere, but not on the blur macOS may send
      // while the panel is still coming to the front from another app.
      todayWin.on('blur', () => {
        if (todayWin.webContents.isDevToolsOpened() || Date.now() - todayShownAt < 600) return;
        todayWin.hide();
      });
    }
    if (todayWin.isVisible() && todayWin.isFocused()) { todayWin.hide(); return; }
    const area = workArea();
    todayWin.setPosition(area.x + area.width - 360 - 16, area.y + 12);
    todayShownAt = Date.now();
    reveal(todayWin, () => { todayShownAt = Date.now(); todayWin.webContents.send('today:focus'); });
  }

  ipcMain.handle('window:hide', e => {
    trusted(e);
    const w = BrowserWindow.fromWebContents(e.sender);
    if (w && w !== win) w.hide();
  });
  ipcMain.handle('window:open-main', (e, id) => {
    trusted(e);
    if (todayWin && !todayWin.isDestroyed()) todayWin.hide();
    showMain(() => { if (typeof id === 'string') win.webContents.send('item:open', id); });
  });
  ipcMain.handle('window:open-settings', (e, tab) => {
    trusted(e);
    showMain(() => win.webContents.send('settings:open', typeof tab === 'string' ? tab : undefined));
  });
  ipcMain.handle('clipboard:write', (e, text) => {
    trusted(e);
    if (typeof text !== 'string' || text.length > 200000) return false;
    clipboard.writeText(text);
    return true;
  });
  ipcMain.handle('window:open-chat', e => {
    trusted(e);
    if (todayWin && !todayWin.isDestroyed()) todayWin.hide();
    void toggleChat();
  });

  // ---------------------------------------------------------------- global shortcuts
  const shortcutFile = dataFile('shortcuts.json');
  const shortcuts = createShortcuts({
    native: globalShortcut,
    commands: {chat: () => void toggleChat(), today: toggleToday},
    defaults: DEFAULT_SHORTCUTS,
    saved: await readJson(shortcutFile),
    persist: values => writeJson(shortcutFile, values),
  });
  ipcMain.handle('shortcut:get', (e, name) => { trusted(e); return shortcuts.get(name); });
  ipcMain.handle('shortcut:set', (e, name, value) => { trusted(e); return shortcuts.set(name, value); });

  // An accelerator already registered with macOS goes to its native callback,
  // not to the focused button. During recording route it back to the recorder.
  let endCapture;
  ipcMain.handle('shortcut:capture', (e, active) => {
    trusted(e);
    const sender = e.sender;
    if (sender !== win?.webContents) return;
    endCapture?.();
    if (active !== true || !win.isFocused()) return;
    const owner = win;
    sender.setIgnoreMenuShortcuts(true);
    shortcuts.onCapture(value => {
      if (sender.isDestroyed() || !owner.isFocused()) return false;
      sender.send('shortcut:captured', value);
      return true;
    });
    endCapture = () => {
      shortcuts.onCapture(undefined);
      if (!sender.isDestroyed()) sender.setIgnoreMenuShortcuts(false);
      owner.removeListener('blur', endCapture);
      sender.removeListener('destroyed', endCapture);
      sender.removeListener('did-start-navigation', endCapture);
      endCapture = undefined;
    };
    owner.once('blur', endCapture);
    sender.once('destroyed', endCapture);
    sender.once('did-start-navigation', endCapture);
  });

  // ---------------------------------------------------------------- reminders
  // A system notification a few minutes before a timed item starts, even while Daru is hidden.
  const reminderFile = dataFile('reminders.json');
  let reminders = {on: true, lead: 10, atStart: true, ...(await readJson(reminderFile))};
  const reminded = new Set();
  const careerFile=dataFile('career-reminders.json');
  const careerSent=(await readJson(careerFile))||{};
  ipcMain.handle('reminders:get', e => { trusted(e); return reminders; });
  ipcMain.handle('reminders:set', async (e, next) => {
    trusted(e);
    const lead = [5, 10, 15, 30].includes(next?.lead) ? next.lead : reminders.lead;
    reminders = {on: next?.on !== false, lead, atStart: next?.atStart !== false};
    await writeJson(reminderFile, reminders).catch(() => {});
    return reminders;
  });
  // Lets the person check that macOS shows Daru's notifications at all.
  ipcMain.handle('reminders:test', e => {
    trusted(e);
    if (!Notification.isSupported()) return false;
    new Notification({title: '플롭 알림이 이렇게 와요', body: '일정 시작 전과 정각에 알려 드릴게요.'}).show();
    return true;
  });
  async function remind() {
    if (!reminders.on || !Notification.isSupported()) return;
    let items;
    try { items = await store.read(); } catch { return; }
    const {displayDailyItem} = await import('./core.mjs');
    const now = seoulNow();
    for(const alert of require('./careerReminders.cjs').careerReminders(items,now,careerSent)) {
      careerSent[alert.key]=now.date;
      await writeJson(careerFile,careerSent).catch(()=>{});
      const note=new Notification({title:alert.title,body:alert.body});
      note.on('click',()=>showMain(()=>win.webContents.send('item:open',alert.id)));note.show();
    }
    for (const x of items) {
      if (x.done || x.kind === 'note' || x.date !== now.date || !/^\d\d:\d\d$/.test(x.time)) continue;
      const left = Number(x.time.slice(0, 2)) * 60 + Number(x.time.slice(3)) - now.minutes;
      const key = `${x.id}@${x.date} ${x.time}`;
      const show = title => {
        const note = new Notification({title, body: displayDailyItem(x).title});
        note.on('click', () => showMain(() => win.webContents.send('item:open', x.id)));
        note.show();
      };
      // On the hour: the minute it starts (the timer ticks every 30 seconds).
      if (left === 0 && reminders.atStart && !reminded.has(key + '@start')) {
        reminded.add(key + '@start');
        show('지금 시작해요');
        continue;
      }
      if (left <= 0 || left > reminders.lead || reminded.has(key)) continue;
      reminded.add(key);
      show(`${left}분 뒤 시작해요`);
    }
  }
  const reminderTimer = setInterval(() => { void remind(); void runRoutines(); }, 30000);

  // ---------------------------------------------------------------- memory and routines
  // profile.json holds what Daru remembers about the person and their routines;
  // the MCP server reads the same file so every AI sees the same memory.
  const profileFile = dataFile('profile.json');
  const pendingRoutines = [];
  async function loadProfile() {
    const {cleanProfile, emptyProfile} = await import('./core.mjs');
    const raw = await readJson(profileFile);
    return raw ? cleanProfile(raw) : emptyProfile();
  }
  let profileWrite = Promise.resolve();
  const saveProfile = value => {
    const job = profileWrite.then(() => writeJson(profileFile, value));
    profileWrite = job.catch(() => {});
    return job;
  };
  ipcMain.handle('profile:get', async e => { trusted(e); return loadProfile(); });
  ipcMain.handle('profile:set', async (e, value) => {
    trusted(e);
    const {cleanProfile} = await import('./core.mjs');
    const clean = cleanProfile(value);
    // A routine may have run while this window held an older copy: keep the later run.
    const current = await loadProfile();
    for (const r of clean.routines) {
      const ran = current.routines.find(x => x.id === r.id)?.lastRun;
      if (ran && (!r.lastRun || ran > r.lastRun)) r.lastRun = ran;
    }
    await saveProfile(clean);
    for (const w of windows()) if (w.webContents !== e.sender) w.webContents.send('profile:changed');
    return clean;
  });
  ipcMain.handle('routine:pending', e => { trusted(e); return pendingRoutines.splice(0); });

  function deliver(fired) {
    const target = win && !win.isDestroyed() && !win.webContents.isLoading() ? win : chatWin && !chatWin.isDestroyed() ? chatWin : null;
    if (target) target.webContents.send('routine:fired', fired);
    else pendingRoutines.push(fired);
  }

  let routinesBusy = false;
  async function runRoutines() {
    if (routinesBusy) return;
    routinesBusy = true;
    try {
      const {dueSlot, routineNotice, hasSleepRecord} = await import('./core.mjs');
      const profile = await loadProfile();
      const now = seoulNow();
      const due = profile.routines.map(r => ({r, at: dueSlot(r, now.date, now.minutes)})).filter(x => x.at);
      if (!due.length) return;
      const items = await store.read();
      for (const {r, at} of due) {
        r.lastRun = at;
        if (r.id === 'sleep-check' && hasSleepRecord(items, now.date)) continue;
        if (r.action === 'upcoming' && !routineNotice(r, items, now.date, now.minutes).body) continue;
        deliver({id: r.id, at});
        if (r.notify && Notification.isSupported()) {
          const {title, body} = routineNotice(r, items, now.date, now.minutes);
          const note = new Notification({title, body});
          note.on('click', () => showMain(() => win.webContents.send('chat:open')));
          note.show();
        }
      }
      await saveProfile(profile);
      for (const w of windows()) w.webContents.send('profile:changed');
    } catch { /* try again next tick */ } finally {
      routinesBusy = false;
    }
  }
  setTimeout(() => void runRoutines(), 4000);

  app.on('will-quit', () => { globalShortcut.unregisterAll(); fs.unwatchFile(store.file); clearInterval(reminderTimer); clearInterval(moaTimer); });

  create();
  app.on('activate', () => { if (!win || win.isDestroyed()) create(); else if (!win.isVisible()) win.show(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
