import {usePersona} from '../persona';
import {workspaceStorage as localStorage} from '../workspaceStorage';
import {appSnapshot, applyAppOps, navigate, type AppSnapshot} from '../agentTools';
import {copyText} from '../clipboard';
import {saveCategorySet} from '../prefs';
import React, {useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {AMBIGUOUS_HALF, koreanTime, shortDate, today, type Item} from '../domain';
import {DaruToday} from './DaruToday';
import {applyDrafts, openIssues, type Draft} from '../commands';
import {describeDraft} from '../modelActions';
import {briefingText, moveBacklog, organizeAll, runAgent, undoChanges} from '../agent';
import {resolveChoice, useChoice, useModelOptions} from '../modelChoice';
import {DaruSettings} from './SettingsView';
import {Mascot} from './Mascot';
import {ChatReply} from './ChatReply';
import {useDictation} from '../useDictation';
import {
  loadChats, pushChat, readDraft, selectedChat, setChatReview, updateChat, useChats, useDraft,
  writeDraft, type ChatEntry, type Chip, type Undo,
} from '../chatStore';
import {appliedVersions, canUndo, previewChanges, staleReview} from '../chatChanges';
import {Icon} from './Icon';
import {askAboutDeadlines, deadlineAnswer, pendingDeadline} from '../deadlineChat';
import {addMemory, displayName} from '../profile';
import {useProfile} from '../useProfile';
import {guidanceRequest} from '../replyGuidance';
import {profileStore} from '../storage';
import type {SaveOptions} from '../useRecords';

type Props = {
  variant: 'panel' | 'window' | 'page';
  items: Item[];
  recordsRef?: React.RefObject<Item[]>;
  saveProfile?: ReturnType<typeof useProfile>['save'];
  save: (next: Item[], options?: SaveOptions) => Promise<boolean>;
  onClose: () => void;
  focusSignal?: number;
  request?: {text: string; n: number};
  onRequestHandled?: () => void;
  style?: React.CSSProperties;
  onHeaderPointerDown?: (e: React.PointerEvent) => void;
  children?: React.ReactNode;
  fullPage?: boolean;
  settingsOpen?: boolean;
  onToggleSettings?: () => void;
  scheduleOpen?: boolean;
  onToggleSchedule?: () => void;
  contextDate?: string;
  /** 플롭 tab: open an item from today's cards. */
  onToggleItem?: (item: Item) => void;
  onOpenItem?: (item: Item) => void;
};

const STARTERS = ['이번 주에 뭐 있어요?', '오늘 브리핑해 줘', '내일 일정 알려 줘', '못 끝낸 일 오늘로 옮겨 줘'];
const time = new Intl.DateTimeFormat('ko-KR', {hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Seoul'});
const date = new Intl.DateTimeFormat('ko-KR', {month: 'long', day: 'numeric', weekday: 'short', timeZone: 'Asia/Seoul'});
function stamp(at: number) {
  const d = date.format(at);
  if (!at) return '이전 대화';
  const day = d === date.format(Date.now()) ? '오늘' : d === date.format(Date.now() - 86400000) ? '어제' : d;
  return day + ' ' + time.format(at);
}

type Request = {controller: AbortController; input: string; thread: string};

// The renderer owns pending work. Switching tabs can replace every chat view.
type Activity = {request?: Request; saving?: boolean};
const pending = new Map<string, Activity>();
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
function activity(thread: string, next?: Activity) {
  if (next) pending.set(thread, next);
  else pending.delete(thread);
  for (const notify of listeners) notify();
}

function interrupt(request: Request) {
  request.controller.abort();
  pushChat({role: 'agent', by: '플롭', text: '답변을 중단했어요.', error: true, retry: request.input}, request.thread);
}

export function AgentChat(props: Props) {
  const persona = usePersona();
  const {variant, items, save} = props;
  const chats = useChats();
  const {id, entries: historyLog, review} = selectedChat(chats);
  // Keep older conversations readable without changing which messages go to the provider.
  const log = useMemo(() => chats.threads.flatMap(t => t.entries.map(e => ({
    ...e, thread: t.id, at: Number.isFinite(new Date(e.at).getTime()) ? e.at : 0,
  })))
    .sort((a, b) => a.at - b.at), [chats]);
  const [limit, setLimit] = useState(80);
  const [search, setSearch] = useState('');
  const [result, setResult] = useState(0);
  const query = search.trim().toLowerCase();
  const hits = useMemo(() => query ? log.filter(e => e.text.toLowerCase().includes(query)).reverse() : [], [query, log]);
  const match = hits.length ? hits[result % hits.length] : undefined;
  // In the 플롭 tab each day starts fresh; earlier days wait behind "이전 대화 보기".
  const [pastOpen, setPastOpen] = useState(false);
  const dayStart = new Date(today() + 'T00:00:00+09:00').getTime();
  useEffect(() => setPastOpen(false), [dayStart]);
  const freshDay = !!props.fullPage && !pastOpen && !query;
  // The live plan replaces the saved launch summary. Keep its original in history/search.
  const shownLog = freshDay ? log.filter(e => e.at >= dayStart &&
    !(e.proactive && e.chips?.some(c => c.label === '이번 주 일정') && !e.routine)) : log;
  const hiddenPast = freshDay && log.some(e => e.at < dayStart);
  const visible = shownLog.slice(-limit);
  const searchRef = useRef<HTMLInputElement>(null);
  const targetRef = useRef<HTMLLIElement>(null);
  const [modelRefresh, setModelRefresh] = useState(0);
  const {groups, loaded} = useModelOptions(modelRefresh);
  const {profile, ready: profileReady, ref: profileRef, save: localSaveProfile} = useProfile();
  const saveProfile = props.saveProfile ?? localSaveProfile;
  const choice = useChoice();
  const text = useDraft(id);
  const setText = (value: string) => writeDraft(id, value);
  const [localSettings,setLocalSettings]=useState(false);
  const settingsOpen=props.onToggleSettings?props.settingsOpen:localSettings;
  const toggleSettings=props.onToggleSettings??(()=>setLocalSettings(v=>!v));
  const [finding, setFinding] = useState(false);
  const [edited, setEdited] = useState<{original: string; draft: string}>();
  const [copied, setCopied] = useState('');
  const [notice, setNotice] = useState('');
  const [away, setAway] = useState(false);
  const active = useSyncExternalStore(subscribe, () => pending.get(id), () => undefined);
  const thinking = !!active?.request;
  const saving = !!active?.saving;
  const busy = !!active;
  const setSaving = (value: boolean) => activity(id, value ? {saving: true} : undefined);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const composing = useRef(false);
  const sendAfterCompose = useRef(false);
  const lastSent = useRef({text: '', at: 0});
  const fallback = useRef(items);
  fallback.current = items;
  const itemsRef = props.recordsRef ?? fallback;
  const current = resolveChoice(choice, groups, loaded);
  const checkingModel = current.provider !== 'local' && !loaded;
  const modelBlocked = checkingModel || !!current.unavailable;
  const dictation = useDictation({
    sessionKey: id,
    getText: () => inputRef.current?.value ?? text,
    getSelection: () => { const el = inputRef.current; return el && document.activeElement === el ? [el.selectionStart, el.selectionEnd] : undefined; },
    setText: (value, selection) => { setText(value); if (selection) requestAnimationFrame(() => { const el = inputRef.current; if (el && document.activeElement === el && el.value === value && !composing.current) el.setSelectionRange(...selection); }); },
    onSend: value => void send(value),
  });

  const focusInput = () => inputRef.current?.focus({preventScroll: true});
  function scrollToEnd() {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
    setAway(false);
  }
  function stop() {
    const request = pending.get(id)?.request;
    if (!request) return;
    interrupt(request);
    activity(id);
  }
  useEffect(() => {
    if (finding) searchRef.current?.focus();
    else focusInput();
  }, [props.focusSignal, finding]);
  useLayoutEffect(() => {
    if (!match) return;
    const offset = log.length - log.indexOf(match);
    if (offset > limit) setLimit(offset + 10);
    else targetRef.current?.scrollIntoView?.({block: 'center'});
  }, [match, limit]);
  function closeFind() {
    setFinding(false);
    setSearch('');
    setResult(0);
  }
  function showEarlier() {
    const list = listRef.current;
    if (!list) return;
    const offset = list.scrollHeight - list.scrollTop;
    setAway(true);
    setLimit(n => n + 80);
    requestAnimationFrame(() => { list.scrollTop = list.scrollHeight - offset; });
  }
  useLayoutEffect(() => {
    scrollToEnd();
    setEdited(undefined);
    setNotice('');
    lastSent.current = {text: '', at: 0};
  }, [id]);
  useLayoutEffect(() => {
    if (!away && !finding) scrollToEnd();
  }, [log.at(-1)?.id, thinking, review?.length]);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || away || finding || typeof ResizeObserver === 'undefined') return;
    // Resizing a panel or expanding deadlines must leave the newest reply visible.
    const observer = new ResizeObserver(() => { list.scrollTop = list.scrollHeight; });
    observer.observe(list);
    return () => observer.disconnect();
  }, [away, finding]);
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    if (el.scrollHeight) el.style.height = el.scrollHeight + 2 + 'px';
  }, [text, props.scheduleOpen]);
  useEffect(() => {
    if (!copied && !notice) return;
    const timer = window.setTimeout(() => { setCopied(''); setNotice(''); }, 2600);
    return () => window.clearTimeout(timer);
  }, [copied, notice]);

  const say = (entry: Omit<ChatEntry, 'id' | 'at' | 'role'>) => pushChat({role: 'agent', by: '플롭', ...entry}, id);
  async function persist(next: Item[], onSaved: () => ChatEntry | void, reversing?: ChatEntry) {
    if (pending.has(id)) return;
    setSaving(true);
    try {
      const undoKey = reversing?.undoKey ?? crypto.randomUUID();
      let message: ChatEntry | void;
      const onUndo = () => { if (message) updateChat(message.id, {undone: true}, id); };
      if (await save(next, {undoKey, onUndo, reversing: !!reversing})) {
        message = onSaved();
        if (message) updateChat(message.id, {undoKey}, id);
      }
      else say({error: true, text: '일정을 저장하지 못했어요. 다시 시도해 주세요.'});
    } catch (e) {
      say({error: true, text: (e as Error).message});
    } finally {
      setSaving(false);
    }
  }

  // A separate chat window can also be the only open window on macOS.
  useEffect(() => {
    if (variant !== 'window') return;
    const check = () => { if (!document.hidden) askAboutDeadlines(itemsRef.current); };
    check();
    const timer = window.setInterval(check, 60_000);
    window.addEventListener('focus', check);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', check); };
  }, [variant, items, props.focusSignal]);

  async function answerDeadline(entry: ChatEntry & {thread: string}, answer: 'done' | 'keep', typed?: string) {
    if (pending.has(id) || review || !entry.check) return;
    const current = itemsRef.current;
    const deadline = pendingDeadline(entry, current);
    if (!deadline) {
      setNotice('일정이 바뀌었어요. 시간표에서 다시 확인해 주세요.');
      return;
    }
    const check = {...entry.check, answer};
    const reply = () => {
      updateChat(entry.id, {check}, entry.thread);
      pushChat({role: 'user', text: typed || (answer === 'done' ? '완료로 표시해 줘' : '아직 남겨 둬')}, id);
      if (typed) setText('');
      setAway(false);
    };
    if (answer === 'keep') {
      reply();
      say({text: '‘' + deadline.title + '’ 일정은 그대로 뒀어요.'});
      return;
    }
    const next = current.map(x => x.id === deadline.id ? {...x, done: true, updatedAt: new Date().toISOString()} : x);
    const undo = {previous: [deadline], added: []};
    await persist(next, () => {
      reply();
      return say({text: '‘' + deadline.title + '’ 일정을 완료로 표시했어요.', undo, applied: appliedVersions(next, undo)});
    });
  }

  async function send(raw?: string, retry = false) {
    const input = (raw ?? inputRef.current?.value ?? text).trim();
    sendAfterCompose.current = false;
    if (!input || pending.has(id) || loadChats().active !== id) return;
    if (review) { setNotice('먼저 아래 변경 내용을 저장하거나 취소해 주세요.'); scrollToEnd(); return; }
    const last = log.at(-1);
    if (raw === undefined && !edited && last?.check && !last.check.answer) {
      const answer = deadlineAnswer(input);
      if (answer) return answerDeadline(last, answer, input);
    }
    const localOnly = !!guidanceRequest(input, profileRef.current.replyGuidance);
    if (modelBlocked && !localOnly) {
      if (raw && !retry && !text) setText(input);
      return;
    }
    if (edited && input === edited.original) { setNotice('내용을 바꾼 뒤 보내 주세요.'); return; }
    if (!retry && input === lastSent.current.text && Date.now() - lastSent.current.at < 400) return;
    lastSent.current = {text: input, at: Date.now()};
    if (raw === undefined || raw === readDraft(id)) setText(edited?.draft ?? '');
    setEdited(undefined);
    setNotice('');
    setAway(false);
    const request = {controller: new AbortController(), input, thread: id};
    activity(id, {request});
    const baseline = itemsRef.current;
    const history = retry ? historyLog.slice(0, -2) : historyLog;
    pushChat({role: 'user', text: input, ...(localOnly ? {localOnly} : {})}, id);
    try {
      const snapshot = profileReady ? profileRef.current : await profileStore.read();
      const reply = await runAgent(input, baseline, current, history, current.provider === 'local' ? '플롭' : current.label,
        snapshot, props.contextDate, request.controller.signal);
      if (request.controller.signal.aborted || loadChats().active !== id) return;
      // Once saving starts, cancellation must not suggest an already-saved action was stopped.
      activity(id);
      if (reply.localOnly) {
        if (reply.guidance !== undefined) {
          setSaving(true);
          try {
            const saved = await saveProfile(p => ({...p, replyGuidance: reply.guidance ?? undefined}));
            if (!saved) {
              say({text: '답변 지침을 저장하지 못했어요. 다시 시도해 주세요.', localOnly:true, error:true, retry:input});
              return;
            }
          } finally { setSaving(false); }
        }
        say({text: reply.text, localOnly:true});
        return;
      }
      if (reply.next && baseline !== itemsRef.current && JSON.stringify(baseline) !== JSON.stringify(itemsRef.current)) {
        say({text: '답변하는 동안 일정이 바뀌어 저장하지 않았어요. 최신 일정으로 다시 시도해 주세요.', error: true, retry: input});
        return;
      }
      if (reply.next && (retry || edited) && reply.undo) {
        setChatReview(id, previewChanges(baseline, reply.next, reply.undo));
        say({text: '앞서 저장한 일정은 유지돼요. 변경할 내용을 확인해 주세요.'});
        return;
      }
      const categoryUndo = reply.categories?.previous;
      if (reply.categories && !saveCategorySet(reply.categories.next)) {
        say({text: '분류를 저장하지 못했어요. 다시 시도해 주세요.', error: true, retry: input});
        return;
      }
      let profileUndo: AppSnapshot | undefined;
      if (reply.app) {
        let failed = '';
        const ops = reply.app.ops;
        const saved = !ops.some(op => (op as {op?: unknown})?.op !== 'open') || await saveProfile(p => {
          const result = applyAppOps(p, ops);
          if ('error' in result) { failed = result.error; return p; }
          profileUndo = appSnapshot(p);
          return result.profile;
        });
        if (!saved || failed) {
          say({text: failed ? `앱 설정을 바꾸지 못했어요. ${failed}` : '앱 설정을 저장하지 못했어요. 다시 시도해 주세요.', error: true, retry: input});
          return;
        }
        if (reply.app.open) navigate(reply.app.open);
      }
      if (reply.next) {
        const {next, by, changes, undo, chips} = reply;
        await persist(next, () => say({text: reply.text, by, changes, undo, chips, categoryUndo, profileUndo, applied: appliedVersions(next, undo)}));
        if (reply.remember) void saveProfile(p => addMemory(p, reply.remember!, 'conversation'));
      } else {
        const {by, chips, error, changes} = reply;
        say({text: reply.text, by, chips, error, changes, categoryUndo, profileUndo, retry: !reply.review && !reply.remember && !categoryUndo && !profileUndo ? input : undefined});
        if (reply.review) setChatReview(id, reply.review);
        if (reply.remember) void saveProfile(p => addMemory(p, reply.remember!, 'conversation'));
      }
    } catch (e) {
      if (!request.controller.signal.aborted) say({error: true, text: (e as Error).message, retry: input});
    } finally {
      if (pending.get(id)?.request === request) activity(id);
    }
  }

  const handled = useRef<number | undefined>(undefined);
  useEffect(() => {
    const request = props.request;
    if (!request || !profileReady || handled.current === request.n || busy || review || checkingModel || dictation.state !== 'off') return;
    handled.current = request.n;
    props.onRequestHandled?.();
    void send(request.text);
  }, [props.request?.n, profileReady, busy, review, checkingModel, dictation.state]);

  async function chip(c: Chip) {
    if (busy || review) return;
    if (c.prompt) return send(c.prompt);
    if (c.action === 'brief') { say(briefingText(itemsRef.current)); return; }
    if (c.action === 'move-backlog') {
      const {next, moved, previous} = moveBacklog(itemsRef.current);
      if (!moved.length) { say({text: '지난 할 일을 모두 끝냈어요.'}); return; }
      const undo = {previous, added: []};
      await persist(next, () => say({text: `급한 할 일 ${moved.length}개를 오늘 일정에 넣었어요.`,
        changes: moved.map(x => `‘${x.title}’ → 오늘${x.time ? ' ' + koreanTime(x.time) : ''}`), undo, applied: appliedVersions(next, undo)}));
    }
    if (c.action === 'organize') {
      const sorted = organizeAll(itemsRef.current);
      if (!sorted) { say({text: '분류할 일정이 없어요.'}); return; }
      const undo = {previous: sorted.previous, added: []};
      await persist(sorted.next, () => say({text: `${sorted.previous.length}개를 분류했어요.`, changes: sorted.lines, undo, applied: appliedVersions(sorted.next, undo)}));
    }
  }

  async function undo(entry: ChatEntry & {thread: string}) {
    if (entry.undo && !canUndo(itemsRef.current, entry)) return;
    if (entry.categoryUndo) saveCategorySet(entry.categoryUndo);
    if (entry.profileUndo) {
      const snapshot = entry.profileUndo;
      if (!await saveProfile(p => ({...p, ...snapshot}))) { say({text: '앱 설정을 되돌리지 못했어요. 다시 시도해 주세요.', error: true}); return; }
    }
    if (!entry.undo) { updateChat(entry.id, {undone: true}, entry.thread); return; }
    await persist(undoChanges(itemsRef.current, entry.undo), () => updateChat(entry.id, {undone: true}, entry.thread), entry);
  }

  async function saveReview() {
    if (!review || pending.has(id) || staleReview(itemsRef.current, review) || !selectedChat().review) return;
    try {
      const next = applyDrafts(itemsRef.current, review);
      const undo: Undo = {previous: review.filter(d => d.before).map(d => d.before!), added: review.filter(d => !d.before).map(d => d.item.id)};
      await persist(next, () => {
        setChatReview(id);
        return say({text: review.every(d => d.remove) ? `일정 ${review.length}개를 삭제했어요.` : `${review.length}개 저장했어요.`,
          changes: review.map(describeDraft), undo, applied: appliedVersions(next, undo)});
      });
    } catch (e) { say({text: (e as Error).message, error: true}); }
  }

  function editMessage(entry: ChatEntry) {
    setEdited({original: entry.text, draft: edited?.draft ?? text});
    setText(entry.text);
    focusInput();
    requestAnimationFrame(() => inputRef.current?.select());
  }
  function cancelEdit() {
    if (edited) setText(edited.draft);
    setEdited(undefined);
    focusInput();
  }
  async function copy(entry: ChatEntry) {
    try {
      const text = [entry.text, ...(entry.changes ?? [])].join('\n');
      await copyText(text);
      setCopied(entry.id);
    } catch { setNotice('복사하지 못했어요. 메시지를 선택해 복사해 주세요.'); }
  }

  const plainEnter = (e: React.KeyboardEvent) => e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey;
  function keyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.code === 'KeyD' && dictation.available && !busy) { e.preventDefault(); dictation.toggle(); return; }
    if (e.nativeEvent.isComposing || composing.current || e.keyCode === 229) {
      if (plainEnter(e) && dictation.state === 'off') sendAfterCompose.current = true;
      return;
    }
    if (e.key === 'ArrowUp' && !text && !edited && !busy && !review && dictation.state === 'off') {
      const previous = [...log].reverse().find(entry => entry.role === 'user');
      if (previous) { e.preventDefault(); editMessage(previous); }
    }
    if (dictation.state !== 'off' && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); dictation.stop(true); return; }
    if (dictation.state !== 'off') return;
    if (plainEnter(e)) {
      e.preventDefault();
      if (dictation.state === 'off') void send();
    }
  }

  function compositionEnd() {
    composing.current = false;
    dictation.compositionEnd();
    if (!sendAfterCompose.current) return;
    window.setTimeout(() => { if (sendAfterCompose.current && inputRef.current) void send(); }, 0);
  }

  const issues = review?.map(d => openIssues(d, items, review)) ?? [];
  const stale = review && staleReview(items, review);
  const setDraft = (key: string, patch: Partial<Draft>) => setChatReview(id, review?.map(d => d.key === key ? {...d, ...patch} : d));
  const locked = busy || dictation.state !== 'off';
  const removing = review?.filter(d => d.remove).length ?? 0;


  return (
    <section className={`agent agent-${variant}`} aria-label="플롭 채팅" style={props.style}
      onKeyDown={e => {
        if (e.defaultPrevented || e.nativeEvent.isComposing) return;
        if ((e.metaKey || e.ctrlKey) && e.code === 'KeyF') { e.preventDefault(); setFinding(true); searchRef.current?.select(); }
        if (e.key !== 'Escape') return;
        e.preventDefault();
        if (localSettings) setLocalSettings(false);
        else if (finding) closeFind();
        else if (dictation.state !== 'off') dictation.cancel();
        else if (thinking && props.fullPage) stop();
        else if (thinking) props.onClose();
        else if (edited) cancelEdit();
        else if (review && !saving) setChatReview(id);
        else props.onClose();
      }}>
      <header className="agent-head" onPointerDown={props.onHeaderPointerDown}>
        <button type="button" id="daru-identity" className="daru-identity" aria-label="플롭 설정" title="플롭 설정" onClick={toggleSettings}
          aria-expanded={!!settingsOpen} aria-controls={settingsOpen?'daru-preferences':undefined}>
          <Mascot size={28} mood={dictation.state==='listening'?'listening':thinking?'thinking':'idle'} />
          <strong>{persona.name} <Icon name="right" size={12}/></strong>
        </button>
        <button type="button" className="icon-button" aria-label="메시지 검색" title="메시지 검색 (⌘F)"
          aria-expanded={finding} onClick={() => finding ? closeFind() : setFinding(true)}><Icon name="search" size={17} /></button>
        {props.fullPage && props.onToggleSchedule && (
          <button type="button" className="icon-button chat-schedule-toggle" aria-label={props.scheduleOpen ? '일정 패널 닫기' : '일정 패널 열기'}
            title={props.scheduleOpen ? '일정 패널 닫기' : '일정 패널 열기'} aria-expanded={!!props.scheduleOpen} onClick={props.onToggleSchedule}>
            <Icon name="panel" size={18} />
          </button>
        )}
        {!props.fullPage && <button type="button" className="icon-button" aria-label="채팅 닫기" title="닫기 (Esc)" onClick={props.onClose}><Icon name="close" size={16} /></button>}
      </header>
      {localSettings && !props.onToggleSettings && <DaruSettings items={items} onClose={()=>setLocalSettings(false)} />}
      {finding && <div className="message-find" role="search" aria-label="대화 검색">
        <input ref={searchRef} type="text" aria-label="메시지 내용" placeholder="메시지 찾기" value={search}
          onChange={e => { setSearch(e.target.value); setResult(0); }}
          onKeyDown={e => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || !hits.length) return;
            e.preventDefault();
            setResult(i => (i + (e.shiftKey ? -1 : 1) + hits.length) % hits.length);
          }} />
        <span role="status">{query && (hits.length ? (result % hits.length + 1) + ' / ' + hits.length : '결과 없음')}</span>
        <button type="button" className="icon-button" aria-label="이전 메시지" disabled={hits.length < 2}
          onClick={() => setResult(i => (i + 1) % hits.length)}><Icon name="left" size={15} /></button>
        <button type="button" className="icon-button" aria-label="다음 메시지" disabled={hits.length < 2}
          onClick={() => setResult(i => (i + hits.length - 1) % hits.length)}><Icon name="right" size={15} /></button>
        <button type="button" className="icon-button" aria-label="검색 닫기" onClick={closeFind}><Icon name="close" size={14} /></button>
      </div>}

      <div className="chat-scroll">
        <ol className="agent-log" ref={listRef} aria-live="polite" onScroll={e => {
          const list = e.currentTarget;
          setAway(list.scrollHeight - list.scrollTop - list.clientHeight > 48);
        }}>
          {props.fullPage && hiddenPast && <li className="chat-earlier"><button type="button" className="ghost small" onClick={() => {
            const list = listRef.current, offset = list ? list.scrollHeight - list.scrollTop : 0;
            setAway(true);
            setPastOpen(true);
            requestAnimationFrame(() => { if (list) list.scrollTop = list.scrollHeight - offset; });
          }}>이전 대화 보기</button></li>}
          {props.fullPage && pastOpen && !query && <li className="chat-earlier"><button type="button" className="ghost small" onClick={() => setPastOpen(false)}>오늘 대화로 돌아가기</button></li>}
          {props.fullPage && freshDay && <DaruToday compact={props.scheduleOpen} key={dayStart} onToggle={props.onToggleItem} items={items} name={profile.name} onOpen={props.onOpenItem} starters={STARTERS}
            onAsk={s => void send(s)} />}
          {!log.length && !props.fullPage && (
            <li className="agent-empty">
              <h2>{displayName(profile.name)}오늘은 어떤 계획이 있어요?</h2>
              <div className="agent-chips">{STARTERS.map(s => <button type="button" key={s} onClick={() => void send(s)}>{s}</button>)}</div>
            </li>
          )}
          {shownLog.length > limit && <li className="chat-earlier"><button type="button" className="ghost small" onClick={showEarlier}>이전 메시지 보기</button></li>}
          {visible.map((entry, index) => (
            <React.Fragment key={entry.id}>
              {(!index || entry.at - visible[index - 1].at >= 30 * 60_000 || date.format(visible[index - 1].at) !== date.format(entry.at)) &&
                <li className="chat-date"><time dateTime={new Date(entry.at).toISOString()}>{stamp(entry.at)}</time></li>}
              <li ref={entry === match ? targetRef : undefined} data-found={entry === match || undefined} className={`msg msg-${entry.role}${entry.error ? ' is-error' : ''}${entry.proactive ? ' is-proactive' : ''}`}>
                {entry.role === 'agent' ? <ChatReply text={entry.text} /> : <p className="msg-text">{entry.text}</p>}
                {(entry.changes?.length || entry.undo || entry.categoryUndo || entry.profileUndo) ? (
                  <div className={`msg-changes${entry.undone ? ' is-undone' : ''}`}>
                    {entry.changes?.length ? <ul>{entry.changes.map((c, i) => <li key={i}>{c}</li>)}</ul> : null}
                    {(entry.undo || entry.categoryUndo || entry.profileUndo) && (entry.undone
                      ? <span className="muted">되돌렸어요</span>
                      : !entry.undo || canUndo(items, entry)
                        ? <button type="button" className="link" disabled={busy} onClick={() => void undo(entry)}>되돌리기</button>
                        : <span className="muted">일정이 다시 변경되어 되돌릴 수 없어요.</span>)}
                  </div>
                ) : null}
                {entry.check && !entry.check.answer && pendingDeadline(entry, items) && (
                  <div className="agent-chips deadline-choices" role="group" aria-label={entry.check.title + ' 완료 확인'}>
                    <button type="button" disabled={locked || !!review} onClick={() => void answerDeadline(entry, 'done')}>완료로 표시</button>
                    <button type="button" disabled={locked || !!review} onClick={() => void answerDeadline(entry, 'keep')}>아직 남겨 두기</button>
                  </div>
                )}
                {entry.chips && entry.chips.length > 0 && (
                  <div className="agent-chips">{entry.chips.map(c => <button type="button" key={c.label} disabled={locked || !!review} onClick={() => void chip(c)}>{c.label}</button>)}</div>
                )}
                <div className="msg-tools">
                  <time>{time.format(entry.at)}</time>
                  <button type="button" onClick={() => void copy(entry)}>{copied === entry.id ? '복사했어요' : '복사'}</button>
                  {entry.role === 'user' && <button type="button" disabled={locked || !!review} onClick={() => editMessage(entry)}>수정</button>}
                  {entry.retry && entry.thread === id && index === visible.length - 1 && visible[index - 1]?.role === 'user' && (
                    <button type="button" disabled={locked || !!review || !!edited} onClick={() => void send(entry.retry, true)}>{entry.error ? '다시 시도' : '다시 답변'}</button>
                  )}
                </div>
              </li>
            </React.Fragment>
          ))}
          {thinking && <li className="msg msg-agent is-thinking" aria-label="답을 준비하는 중"><Mascot size={22} mood="thinking" /><span /><span /><span /></li>}
          {review && (
            <li className="msg msg-agent agent-review" aria-label="저장 전 확인">
              <ul>
                {review.map((d, i) => (
                  <li key={d.key}>
                    <p className={d.remove ? 'draft-desc danger' : 'draft-desc'}>{d.before ? describeDraft(d) : d.item.title}</p>
                    {!d.remove && <div className="draft-when">
                      <input type="date" aria-label={`${i + 1}번째 날짜`} value={d.item.date} disabled={saving}
                        onChange={e => setDraft(d.key, {item: {...d.item, date: e.target.value}})} />
                      {d.timeChoices?.length ? (
                        <span className="choices" role="group" aria-label={`${i + 1}번째 시간 고르기`}>
                          {d.timeChoices.map(t => (
                            <button type="button" key={t} onClick={() => setDraft(d.key, {timeChoices: undefined, warnings: d.warnings.filter(w => w !== AMBIGUOUS_HALF), item: {...d.item, time: t}})}>
                              {koreanTime(t)}
                            </button>
                          ))}
                        </span>
                      ) : (
                        <input type="time" step={900} aria-label={`${i + 1}번째 시간`} value={d.item.time} disabled={saving || !d.item.date}
                          onChange={e => setDraft(d.key, {item: {...d.item, time: e.target.value}})} />
                      )}
                    </div>}
                    {[...issues[i].blocking, ...issues[i].notes, ...d.warnings.filter(w => w !== AMBIGUOUS_HALF)]
                      .filter((w, j, all) => all.indexOf(w) === j).map(w => <p key={w} className="draft-warn">{w}</p>)}
                  </li>
                ))}
              </ul>
              {stale && <p role="alert">검토 중에 일정이 바뀌었어요. 취소한 뒤 다시 요청해 주세요.</p>}
              <footer>
                <button type="button" className="ghost small" disabled={saving} onClick={() => setChatReview(id)}>취소</button>
                <button type="button" className={removing ? 'ghost small danger' : 'primary small'} disabled={busy || stale || issues.some(x => x.blocking.length)} onClick={() => void saveReview()}>
                  {removing ? removing === review.length ? `${removing}개 삭제` : `${removing}개 삭제 포함, ${review.length}개 변경` : `${review.length}개 저장`}
                </button>
              </footer>
            </li>
          )}
        </ol>
        {away && <button type="button" className="chat-latest ghost small" onClick={scrollToEnd}>↓ 최신 메시지</button>}
      </div>

      {chats.unsaved && <p className="chat-notice" role="alert">저장 공간이 부족해 대화 기록을 이 창에서만 볼 수 있어요.</p>}
      {checkingModel && <p className="chat-notice" role="status">연결을 확인하고 있어요.</p>}
      {current.unavailable && <p className="chat-notice" role="alert">
        연결할 수 없어요. 설정에서 계정과 대화 모델을 확인해 주세요.{' '}
        {window.daru && <button type="button" className="link" onClick={() => setModelRefresh(value => value + 1)}>다시 확인</button>}
      </p>}
      {notice && <p className="chat-notice" role="status">{notice}</p>}
      {edited && <div className="chat-edit-notice"><span>수정한 내용을 새 메시지로 보내요. 이전 일정은 유지돼요.</span><button type="button" className="link" onClick={cancelEdit}>취소</button></div>}
      {dictation.state !== 'off' && (
        <div className={`dictation-bar is-${dictation.state}`} role="status">
          <span className="dictation-wave" aria-hidden="true">{[0, 1, 2, 3, 4].map(i => <i key={i} style={{'--lv': dictation.level, '--i': i} as React.CSSProperties} />)}</span>
          <span>{dictation.state === 'starting' ? '마이크를 켜는 중…' : dictation.state === 'polishing' ? '받아쓴 내용을 다듬고 있어요. 직접 수정해도 괜찮아요.' : dictation.state === 'paused' ? '잠시 멈췄어요. 내용을 고치거나 이어서 말하세요.' : '듣고 있어요. 입력하거나 문장을 고쳐도 괜찮아요.'}</span>
          {dictation.state === 'listening' && <button type="button" className="link" onClick={dictation.pause}>잠시 멈추기</button>}
          {dictation.state === 'paused' && <button type="button" className="link" onClick={() => void dictation.resume()}>이어서 말하기</button>}
          <button type="button" className="link" onClick={() => dictation.state === 'paused' ? dictation.stop() : dictation.cancel()}>끝내기</button>
        </div>
      )}
      {dictation.error && dictation.state === 'off' && <p className="dictation-error" role="alert">{dictation.error}</p>}
      <form className={`agent-form${dictation.state === 'listening' ? ' is-listening' : ''}`} onSubmit={e => { e.preventDefault(); if (dictation.state !== 'off') dictation.stop(true); else void send(); }}>
        <label className="sr-only" htmlFor={`agent-input-${variant}`}>플롭에게 말하기</label>
        <textarea id={`agent-input-${variant}`} ref={inputRef} rows={1} value={text}
          placeholder={`${persona.name}에게 말하기`}
          spellCheck={false} autoComplete="off"
          onCompositionStart={() => { composing.current = true; dictation.compositionStart(); }}
          onCompositionEnd={compositionEnd}
          onChange={e => dictation.edit(e.target.value)} onKeyDown={keyDown} />
        {dictation.available && (
          <button type="button" className={`mic${dictation.state !== 'off' ? ' is-on' : ''}`} aria-pressed={dictation.state !== 'off'}
            aria-label={dictation.state === 'off' ? '받아쓰기 시작' : dictation.state === 'paused' ? '받아쓰기 재개' : '받아쓰기 끝내기'} title="받아쓰기 (⌘D)"
            disabled={busy || dictation.state === 'polishing' || dictation.state === 'starting'} onClick={() => dictation.toggle()}>
            <Icon name="mic" size={16} />
          </button>
        )}
        {thinking
          ? <button type="button" className="primary send" aria-label="답변 중단" title={props.fullPage ? "답변 중단 (Esc)" : "답변 중단"} onClick={stop}><span className="chat-stop" /></button>
          : <button type="submit" className="primary send" aria-label="보내기" disabled={!text.trim() || (modelBlocked && !guidanceRequest(text, profile.replyGuidance) && !(log.at(-1)?.check && deadlineAnswer(text))) || saving || !!review || dictation.state === 'polishing' || dictation.state === 'starting'}><Icon name="send" size={17} /></button>}
      </form>
      {props.children}
      {props.fullPage && <div className="chat-hints">
        <span>{props.contextDate ? `선택한 날짜  ${shortDate(props.contextDate)}` : dictation.state === 'off' ? 'Enter로 보내기' : '말하면서 바로 수정해 보세요'}</span>
        <span>{dictation.state === 'off' ? 'Shift + Enter 줄바꿈' : 'Enter 줄바꿈 · ⌘Enter 보내기'}</span>
      </div>}
    </section>
  );
}
// ---------------------------------------------------------------------------
// The draggable, resizable panel inside the main window
// ---------------------------------------------------------------------------

type Box = {right: number; bottom: number; width: number; height: number};
const BOX_KEY = 'daru.chat.panel';
const defaultBox: Box = {right: 16, bottom: 16, width: 380, height: 540};

function loadBox(): Box {
  try {
    const v = JSON.parse(localStorage.getItem(BOX_KEY) || '{}');
    if ([v.right, v.bottom, v.width, v.height].every(Number.isFinite)) return v;
  } catch {}
  return defaultBox;
}

export function ChatPanel(props: Omit<Props, 'variant' | 'style' | 'onHeaderPointerDown' | 'children'>) {
  if (props.fullPage) return <AgentChat {...props} variant="page" />;
  return <FloatingChat {...props} />;
}

function FloatingChat(props: Omit<Props, 'variant' | 'style' | 'onHeaderPointerDown' | 'children'>) {
  const [box, setBox] = useState<Box>(loadBox);
  const boxRef = useRef(box);
  boxRef.current = box;

  const clamp = (b: Box): Box => {
    const vw = window.innerWidth || 1200, vh = window.innerHeight || 800;
    const width = Math.min(Math.max(300, b.width), vw - 24), height = Math.min(Math.max(320, b.height), vh - 24);
    return {width, height, right: Math.min(Math.max(8, b.right), vw - width - 8), bottom: Math.min(Math.max(8, b.bottom), vh - height - 8)};
  };

  function track(e: React.PointerEvent, apply: (start: Box, dx: number, dy: number) => Box) {
    if (e.button !== 0) return;
    e.preventDefault();
    const start = boxRef.current, x = e.clientX, y = e.clientY;
    // Move the panel directly while dragging; React only hears about the final box.
    const el = (e.currentTarget as HTMLElement).closest<HTMLElement>('.agent-panel');
    let latest = start, frame = 0;
    el?.classList.add('is-moving');
    const move = (m: PointerEvent) => {
      latest = clamp(apply(start, m.clientX - x, m.clientY - y));
      if (frame || !el) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        Object.assign(el.style, {right: `${latest.right}px`, bottom: `${latest.bottom}px`, width: `${latest.width}px`, height: `${latest.height}px`});
      });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (frame) cancelAnimationFrame(frame);
      el?.classList.remove('is-moving');
      boxRef.current = latest;
      setBox(latest);
      try { localStorage.setItem(BOX_KEY, JSON.stringify(latest)); } catch {}
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  return (
    <AgentChat {...props} variant="panel" style={{right: box.right, bottom: box.bottom, width: box.width, height: box.height}}
      onHeaderPointerDown={e => {
        if ((e.target as HTMLElement).closest('button,select,input')) return;
        track(e, (s, dx, dy) => ({...s, right: s.right - dx, bottom: s.bottom - dy}));
      }}>
      <span className="agent-resize" aria-hidden="true" title="크기 조절"
        onPointerDown={e => track(e, (s, dx, dy) => ({...s, width: s.width - dx, height: s.height - dy}))} />
    </AgentChat>
  );
}
