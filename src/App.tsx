import {arrangeList, type ListDrop} from './listOrder';
import {MotionTabs} from './components/MotionTabs';
import {useTabScreenMotion} from './useTabMotion';
import {TaskListView} from './components/TaskListView';
import {workspaceStorage as localStorage} from './workspaceStorage';
import {NAVIGATE_EVENT, VIEWS, type NavTarget} from './agentTools';
import {applyReview, type Revision} from './taskReview';
import {ItemContextMenu} from './components/ItemContextMenu';
import {Select} from './components/Select';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  addDays, blank, inMonthView, datesTitle, nowMinutes, endTime, mondayOf, modeLabels, overlaps, parse, rangeTitle, shiftAnchor, shortDate, swipeLabel, today, visibleDates,
  type CalendarMode, type Item,
} from './domain';
import {classify} from './rules';
import {Birthdays} from './components/Birthdays';
import {birthdaysNear, isBirthday} from './birthdays';
import {saveOccurrences, type RepeatChoice} from './series';
import type {NewCategory} from './components/EditorOptions';
import {greeting, organizeAll, routineMessage} from './agent';
import {displayName, dueSlot, retireMemories, refreshMemory, shouldRelearn, type Routine} from './profile';
import {useRecords, type SaveOptions} from './useRecords';
import {rememberUndo, useUndoKeys} from './undo';
import {useProfile} from './useProfile';
import {groupPalette, groupLabels, groupIcons, regroup} from './categoryGroups';
import {MorningBrief} from './components/MorningBrief';
import {useMorning} from './useMorning';
import {usePendingReview} from './pendingReview';
import type {ReviewProps} from './components/PendingReview';
import {RoutinesView} from './components/RoutinesView';
import {allChatEntries, loadChat, pushChat} from './chatStore';
import {isPanelTask, dailyItems, hasSleepRecord, isDaily, isDailyPlan, skipDaily, SLEEP_CHECK} from './daily';
import {askAboutDeadlines} from './deadlineChat';
import {isDue, reminder} from './reminders';
import {NameField} from './components/NameField';
import {CalendarSide, useCompactCalendar} from './components/CalendarTools';
import {playDone} from './sound';
import {hapticStep} from './haptics';
import {storage, type ModelStatus, type UpdateStatus} from './storage';
import {CATEGORY_EVENT, PREFS_KEY, categorySet, loadPrefs, savePrefs, HOUR_MAX, type Prefs} from './prefs';
import {CategoryIconsContext} from './components/CategoryIcon';
import {CategoryDialog} from './components/CategoryDialog';
import {makeScale} from './timeline';
import {useDrag} from './useDrag';
import {slideIn, useSwipe} from './swipe';
import {Icon} from './components/Icon';
import {NavigationRail} from './components/NavigationRail';
import {Timeline} from './components/Timeline';
import {PanelDivider, useDayCount} from './components/PanelDivider';
import {MonthView} from './components/MonthView';
import {YearView} from './components/YearView';
import {TaskPanel} from './components/TaskPanel';
import {ChatPlanner, canPlanItem} from './components/ChatPlanner';
import {morningEntry, titleKey} from './morningPlan';
import {ChatPanel} from './components/AgentChat';
import {DayNotes} from './components/DayNotes';
import {Editor} from './components/Editor';
import {StatsView} from './components/StatsView';
import {DaruSettings, SettingsView, type SettingsTab} from './components/SettingsView';
import {Mascot} from './components/Mascot';
import {actionFor, useKeys, type KeyAction} from './keys';
import {dateLabel, toneStyle} from './components/cards';

type Section = 'calendar' | 'chat' | 'stats' | 'routines' | 'settings';
type Toast = {message: string; undo?: () => void; error?: boolean; id: number; leaving?: boolean};
type SelectionRange = import('./components/Timeline').Range;
type Editing = {selection?: SelectionRange; item: Item; isNew: boolean; warnings: string[]; returnTo: HTMLElement | null};

const MODES: CalendarMode[] = ['day', '5day', 'week', 'month', 'year'];
const isTimeline = (mode: CalendarMode) => mode === 'day' || mode === '5day' || mode === 'week';
export type KeyLike = Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>;
const VIEW_KEYS: Record<string, CalendarMode> = {Digit1: 'day', Digit2: '5day', Digit3: 'week', Digit4: 'month', Digit5: 'year'};
const VIEW_ACTIONS: Partial<Record<KeyAction, CalendarMode>> = {day: 'day', '5day': '5day', week: 'week', month: 'month', year: 'year'};
const GREETED = 'daru.agent.greeted';
const editable = (el: EventTarget | null) => el instanceof HTMLElement && !!el.closest('input,textarea,select,[contenteditable="true"]');
const unitLabel: Record<CalendarMode, string> = {day: '날', '5day': '5일', week: '주', month: '달', agenda: '주', year: '해'};

export function App({initialSection = 'calendar'}: {initialSection?: Section} = {}) {
  const {profile, ready: profileReady, save: saveProfile, ref: profileRef} = useProfile();
  const [section, setSection] = useState<Section>(initialSection);
  const [mode, setModeState] = useState<CalendarMode>('5day');
  const [anchor, setAnchor] = useState(today());
  const {items, ref: itemsRef, ready, loaded, change, status} = useRecords();
  // Saving no longer locks the screen; kept for components that take a busy flag.
  const busy = false;
  const [toast, setToast] = useState<Toast | null>(null);
  const [location, setLocation] = useState('');
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const listLayout = prefs.taskLayout === 'list';
  const [editing, setEditing] = useState<Editing | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [narrow, setNarrow] = useState(() => (window.innerWidth || 1200) < 1024);

  const [scheduleOpen, setScheduleOpen] = useState(() => (window.innerWidth || 1200) >= 760);
  const [chatSettings, setChatSettings] = useState(false);
  const closeChatSettings = () => {
    setChatSettings(false);
    document.getElementById('daru-identity')?.focus({preventScroll:true});
  };
  const [chatDate, setChatDate] = useState(today());
  const [planView, setPlanView] = useState<'day'|'week'>('day');
  const [planFocus, setPlanFocus] = useState(0);

  const [miniOverlayOpen, setMiniOverlayOpen] = useState(false);
  const [minute, setMinute] = useState(() => nowMinutes());
  const [day, setDay] = useState(today);
  useEffect(() => {
    let timer: number;
    const refresh = () => {
      window.clearTimeout(timer);
      const now = new Date();
      setDay(today(now));
      setMinute(nowMinutes(now));
      // Align the date refresh to midnight even if the app was opened mid-minute.
      timer = window.setTimeout(refresh, 30_000 - now.getTime() % 30_000);
    };
    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  const previousDay = useRef(day);
  useEffect(() => {
    const prior = previousDay.current;
    previousDay.current = day;
    if (prior === day) return;
    // Follow today or the live week only. Leave deliberately browsed dates in place.
    const follow = (date: string, week: boolean) =>
      (week ? mondayOf(date) === mondayOf(prior) : date === prior) ? day : date;
    if (isTimeline(mode)) setAnchor(date => follow(date, mode === 'week'));
    setChatDate(date => follow(date, false));
  }, [day, mode]);

  const [birthdays, setBirthdays] = useState<{initial?: Item}>();
  const [chatOpen, setChatOpen] = useState(false);
  const morning = useMorning(prefs.morning, ready && profileReady && !birthdays && !editing && !chatOpen && !chatSettings && !optionsOpen && section !== 'settings' && section !== 'routines');
  const [chatFocus, setChatFocus] = useState(0);
  const [chatRequest, setChatRequest] = useState<{text: string; n: number}>();
  const [nudge, setNudge] = useState<{text: string; deadlineId?: string} | null>(null);
  const openChat = useCallback((request?: string) => {
    setChatOpen(true);
    setNudge(null);
    setChatFocus(n => n + 1);
    if (request) setChatRequest({text: request, n: Date.now()});
  }, []);

  const [connection, setConnection] = useState<ModelStatus>();
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [modelBusy, setModelBusy] = useState(false);
  const [modelMessage, setModelMessage] = useState('');

  const prefsRef = useRef(prefs);
  const lastPinch = useRef<{prefs: Prefs; time: number} | null>(null);
  function setPref(patch: Partial<Prefs>, pinch = false) {
    const before = prefsRef.current;
    const keys = (Object.keys(patch) as (keyof Prefs)[]).filter(k => before[k] !== patch[k]);
    if (!keys.length) return;
    const previous = Object.fromEntries(keys.map(k => [k, before[k]]));
    prefsRef.current = {...before, ...patch};
    setPrefs(prefsRef.current);
    // Chromium sends a stream of wheel events for one pinch. Undo it as one gesture.
    const last = lastPinch.current, time = performance.now();
    lastPinch.current = pinch ? {prefs: prefsRef.current, time} : null;
    if (pinch && last?.prefs === before && time - last.time < 280) return;
    rememberUndo(() => {
      prefsRef.current = {...prefsRef.current, ...previous};
      setPrefs(prefsRef.current);
    });
  }
  const regrouping = useRef(false);
  useEffect(() => {
    if (!ready || prefs.categoryLayoutVersion === 1 || regrouping.current) return;
    regrouping.current = true;
    const old = prefsRef.current;
    try { localStorage.setItem('daru.categories.before-groups', JSON.stringify({palette:old.palette, categoryLabels:old.categoryLabels, categoryIcons:old.categoryIcons})); }
    catch { regrouping.current = false; return; }
    const next = regroup(itemsRef.current, old.categoryLabels);
    void commit(next).then(saved => {
      if (saved) {
        prefsRef.current = {...prefsRef.current, categoryLayoutVersion:1, palette:{...groupPalette}, categoryLabels:{...groupLabels}, categoryIcons:{...groupIcons}, panelCategory:''};
        setPrefs(prefsRef.current);
      }
      else regrouping.current = false;
    });
  }, [ready, prefs.categoryLayoutVersion]);
  const toggleFold = () => setPref({folded: !prefsRef.current.folded});
  const setFoldHours = (foldStart: number, foldEnd: number) => setPref({foldStart, foldEnd});

  // ---------------------------------------------------------------- records
  const showToast = useCallback((message: string, undo?: () => void, error = false) => {
    setToastHeld(false);
    setToast({message, undo, error, id: Date.now()});
  }, []);

  useUndoKeys((message, error) => showToast(message, undefined, error));
  // Persist in the same React commit. Other windows may read the new label as soon as
  // the editor disappears, before passive effects would normally run.
  React.useLayoutEffect(() => {
    if (savePrefs(prefs) === false) showToast('설정을 저장하지 못했어요. 앱을 닫으면 바꾼 설정이 사라져요.', undefined, true);
  }, [prefs, showToast]);

  useEffect(() => {
    void storage.location().then(setLocation);
  }, []);

  // Category names, icons and colors can change from the chat or another window.
  useEffect(() => {
    const reload = (e: Event) => {
      if (e instanceof StorageEvent && e.key !== PREFS_KEY && e.key !== null) return;
      const next = categorySet(loadPrefs());
      const now = prefsRef.current;
      if (JSON.stringify(categorySet(now)) === JSON.stringify(next)) return;
      prefsRef.current = {...now, ...next, panelCategory: Object.hasOwn(next.palette, now.panelCategory) ? now.panelCategory : ''};
      setPrefs(prefsRef.current);
    };
    window.addEventListener(CATEGORY_EVENT, reload);
    window.addEventListener('storage', reload);
    return () => { window.removeEventListener(CATEGORY_EVENT, reload); window.removeEventListener('storage', reload); };
  }, []);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const iconContext = useMemo(() => ({icons: prefs.categoryIcons, palette: prefs.palette}), [prefs.categoryIcons, prefs.palette]);
  const saveCategories = (palette: Prefs['palette'], categoryLabels: Prefs['categoryLabels'], categoryIcons: Prefs['categoryIcons']) => setPref({
    palette, categoryLabels, categoryIcons: Object.fromEntries(Object.entries(categoryIcons).filter(([k]) => Object.hasOwn(palette, k))),
    panelCategory: Object.hasOwn(palette, prefsRef.current.panelCategory) ? prefsRef.current.panelCategory : '',
  });
  const saveItemsChecked = (next: Item[]) => {
    if (items !== itemsRef.current) { showToast('일정이 변경됐어요. 다시 확인해 주세요.', undefined, true); return Promise.resolve(false); }
    return commit(next);
  };

  // Keep the desktop updater reachable from every page, including before a download.
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | undefined>(() => window.daru ? {phase: 'idle', version: ''} : undefined);
  const updateReady = updateStatus?.phase === 'ready' ? updateStatus.nextVersion ?? '' : '';
  useEffect(() => {
    const desktop = window.daru;
    if (!desktop) return;
    const apply = (u: UpdateStatus) => setUpdateStatus(u);
    void desktop.updates().then(apply).catch(() => {});
    const off = desktop.onUpdateStatus?.(apply);
    // A fallback for a missed message; the app also pushes every change.
    const timer = window.setInterval(() => void desktop.updates().then(apply).catch(() => {}), 120000);
    return () => { off?.(); window.clearInterval(timer); };
  }, []);
  // The prompt stays away for a version the person put off, until the next one arrives.
  const [laterFor, setLaterFor] = useState(() => localStorage.getItem('daru.update.later') ?? '');
  const [installing, setInstalling] = useState(false);
  const putOff = () => { localStorage.setItem('daru.update.later', updateReady); setLaterFor(updateReady); };
  const checkUpdate = async () => {
    const desktop = window.daru;
    if (!desktop || ['checking', 'downloading', 'installing'].includes(updateStatus?.phase ?? '')) return;
    setUpdateStatus(s => ({...s, version: s?.version ?? '', phase: 'checking'}));
    try {
      const result = await desktop.checkUpdates();
      setUpdateStatus(result);
      if (result.phase === 'current') showToast('최신 버전을 사용하고 있어요.');
      if (result.phase === 'error') showToast(result.retryAt
        ? new Date(result.retryAt).toLocaleTimeString('ko-KR', {hour:'numeric', minute:'2-digit'}) + ' 이후에 다시 확인할 수 있어요.'
        : result.message || '업데이트를 확인하지 못했어요. 다시 시도해 주세요.', undefined, true);
    } catch {
      setUpdateStatus(s => ({...s, version: s?.version ?? '', phase: 'error'}));
      showToast('업데이트를 확인하지 못했어요. 다시 시도해 주세요.', undefined, true);
    }
  };
  const install = async () => {
    setInstalling(true);
    const ok = await window.daru?.installUpdate().catch(() => false);
    if (!ok) { setInstalling(false); setUpdateStatus(s => ({...s, version: s?.version ?? '', phase: 'error'})); showToast('업데이트를 시작하지 못했어요. 사이드바에서 다시 확인해 주세요.', undefined, true); }
  };

  // Toasts glide out before they go, so closing looks as calm as opening.
  const dismissToast = useCallback((id?: number) => {
    setToast(t => t && (id === undefined || t.id === id) ? {...t, leaving: true} : t);
    window.setTimeout(() => setToast(t => t?.leaving && (id === undefined || t.id === id) ? null : t), 260);
  }, []);
  const toastDuration = toast?.message.match(/’ 완료(?: 취소)?$/) ? 1600 : toast?.undo ? 3200 : 2000;
  const [toastHeld, setToastHeld] = useState(false);
  useEffect(() => {
    if (!toast || toast.error || toast.leaving || toastHeld) return;
    const timer = window.setTimeout(() => dismissToast(toast.id), toastDuration);
    return () => window.clearTimeout(timer);
  }, [toast, toastHeld, dismissToast, toastDuration]);

  async function commit(next: Item[], message?: string, options?: SaveOptions) {
    if (!loaded.current) return false;
    const {saved, undo} = change(next, options);
    if (message) showToast(message, undo);
    try {
      return await saved;
    } catch (e) {
      showToast('저장하지 못했어요. ' + (e as Error).message, undefined, true);
      return false;
    }
  }

  const replace = (next: Item) => itemsRef.current.some(x => x.id === next.id)
    ? itemsRef.current.map(x => x.id === next.id ? next : x)
    : isDaily(next) ? [...itemsRef.current, next] : itemsRef.current;

  async function toggleDone(x: Item) {
    const current = itemsRef.current.find(item => item.id === x.id) ?? x;
    const next = {...current, done: !current.done, updatedAt: new Date().toISOString()};
    const list = replace(next);
    if (list === itemsRef.current) return;
    if (next.done) playDone(prefs.sound);
    const saved = await commit(list, next.done ? `‘${x.title}’ 완료` : `‘${x.title}’ 완료 취소`);
    if (saved && next.done && itemsRef.current.includes(next)) hapticStep();
  }

  // The agent's own work: sort what has no category, and say hello once a day.
  const organized = useRef(false);
  useEffect(() => {
    if (!ready || !profileReady || organized.current) return;
    organized.current = true;
    const sorted = organizeAll(itemsRef.current);
    if (sorted) void commit(sorted.next, `분류가 없던 ${sorted.previous.length}개를 자동으로 분류했어요.`);
    const day = today();
    let greeted = '';
    try { greeted = localStorage.getItem(GREETED) ?? ''; } catch {}
    if (greeted === day) return;
    const startOfDay = Date.parse(`${day}T00:00:00+09:00`);
    if (allChatEntries().some(e => e.proactive && e.at >= startOfDay)) return;
    const hello = greeting(sorted?.next ?? itemsRef.current);
    if (!hello) return;
    hello.text = displayName(profile.name) + hello.text;
    try { localStorage.setItem(GREETED, day); } catch {}
    pushChat({role: 'agent', by: '플롭', proactive: true, text: hello.text, chips: hello.chips});
    setNudge({text: hello.text.split('\n')[0]});
  }, [ready, profileReady]);

  useEffect(() => {
    if (!ready || !profileReady) return;
    const prompt = askAboutDeadlines(itemsRef.current, day);
    if (prompt && section !== 'chat' && !chatOpen) setNudge({text: prompt.text, deadlineId: prompt.check?.id});
    else setNudge(prev => prev?.deadlineId && !items.some(x => x.id === prev.deadlineId && !x.done && x.date === day && isDue(x)) ? null : prev);
  }, [items, day, ready, profileReady, section, chatOpen]);

  async function organizePanel(changes: Revision[]) {
    try {
      const next = applyReview(itemsRef.current, profileRef.current, today(), nowMinutes(), changes);
      const count = (action: Revision['action']) => changes.filter(c => c.action === action).length;
      const result = (['schedule', 'done', 'memo', 'remove'] as const)
        .map((action, i) => count(action) ? ['시간표에 배치', '완료', '메모로 이동', '삭제'][i] + ' ' + count(action) + '건' : '')
        .filter(Boolean).join(' · ');
      const ok = await commit(next, result);
      if (ok) hapticStep();
      return ok;
    } catch (error) {
      showToast((error as Error).message, undefined, true);
      return false;
    }
  }

  // Memory and routines. Memory is relearned from the records once a day; routines are
  // scheduled by the Mac app (so they run while this window is closed) and by this page in the preview.
  useEffect(() => {
    if (!ready || !profileReady) return;
    const next = retireMemories(profileRef.current, items);
    if (next !== profileRef.current) void saveProfile(next, false);
  }, [items, ready, profileReady, saveProfile]);
  useEffect(() => {
    if (!ready || !profileReady || !shouldRelearn(profileRef.current)) return;
    void saveProfile(p => refreshMemory(p, itemsRef.current), false);
  }, [ready, profileReady]);

  const sayRoutine = useCallback((r: Routine, key?: string) => {
    if (key && allChatEntries().some(e => e.routine === key)) return;
    if (key && (r.id === SLEEP_CHECK || r.action === 'upcoming') && !key.startsWith(r.id + '@' + today() + ' ')) return;
    if (key && r.id === SLEEP_CHECK && hasSleepRecord(itemsRef.current)) return;
    if (key && r.action === 'upcoming' && !reminder(itemsRef.current)) return;
    const said = routineMessage(r, itemsRef.current);
    if (r.action === 'upcoming') said.text = displayName(profileRef.current.name) + said.text;
    pushChat({role: 'agent', by: '플롭', proactive: true, routine: key, text: said.text, chips: said.chips});
    setNudge({text: said.text.split('\n')[0]});
  }, []);
  const deliverRoutine = useCallback((fired: {id: string; at: string}) => {
    const r = profileRef.current.routines.find(x => x.id === fired.id);
    if (r?.on) sayRoutine(r, `${fired.id}@${fired.at}`);
  }, [sayRoutine]);
  useEffect(() => {
    const desktop = window.daru;
    if (!desktop || !profileReady || !ready) return;
    void desktop.pendingRoutines().then(list => list.forEach(deliverRoutine)).catch(() => {});
    return desktop.onRoutineFired(deliverRoutine);
  }, [ready, profileReady, deliverRoutine]);
  useEffect(() => {
    if (window.daru || !profileReady || !ready) return;
    const tick = () => {
      const now = today(), clock = nowMinutes();
      const due = profileRef.current.routines.map(r => ({r, at: dueSlot(r, now, clock)})).filter(x => x.at);
      if (!due.length) return;
      for (const {r, at} of due) sayRoutine(r, `${r.id}@${at}`);
      void saveProfile(p => ({...p, routines: p.routines.map(x => { const hit = due.find(d => d.r.id === x.id); return hit ? {...x, lastRun: hit.at} : x; })}), false);
    };
    tick();
    const timer = window.setInterval(tick, 30000);
    return () => window.clearInterval(timer);
  }, [ready, profileReady, sayRoutine]);

  // Brain dump: each line is a note for that day, sorted into a category like everything else.
  function addNotes(date: string, lines: string[]) {
    const stamp = Date.now();
    const notes = lines.map((title, i) => ({
      ...blank(date), kind: 'note' as const, title, category: classify(title, itemsRef.current),
      updatedAt: new Date(stamp + i).toISOString(), source: date ? '하루 메모' : '할 일 패널',
    }));
    return commit([...itemsRef.current, ...notes], lines.length === 1 ? '메모했어요.' : `메모 ${lines.length}개를 적었어요.`);
  }

  function noteToTask(note: Item) {
    const parsed = parse(note.title, note.date || today(), prefs.categoryLabels).item;
    const task: Item = {
      ...note, kind: 'task', title: parsed.title || note.title, date: parsed.date || note.date,
      time: parsed.time && !overlaps({...note, time: parsed.time, duration: parsed.duration}, itemsRef.current) ? parsed.time : '',
      duration: parsed.time ? parsed.duration : note.duration, updatedAt: new Date().toISOString(),
    };
    void commit(replace(task), `‘${task.title}’ 할 일로 바꿨어요.`);
  }

  function describeMove(next: Item, before: Item) {
    const where = next.time ? `${dateLabel(next.date)} ${next.time}–${endTime(next)}` : `${dateLabel(next.date)} ${isDue(next) ? '마감' : '할 일'}`;
    const resized = next.date === before.date && !!before.time && !!next.time
      && next.duration !== before.duration && (next.time === before.time || endTime(next) === endTime(before));
    const clash = overlaps(next, itemsRef.current) ? ' · 다른 일정과 겹쳐요' : '';
    return where + (resized ? '로 길이를 바꿨어요' : next.time ? '로 옮겼어요' : '에 옮겼어요') + clash;
  }

  async function moveCommit(next: Item, before: Item) {
    if (next.kind === before.kind && next.date === before.date && next.time === before.time && next.duration === before.duration && next.deadline === before.deadline) return;
    const list = replace(next);
    if (list === itemsRef.current) return;
    const saved = await commit(list, describeMove(next, before));
    if (saved && itemsRef.current.includes(next)) hapticStep();
    return saved;
  }

  async function moveList(item: Item, target: ListDrop) {
    const current = itemsRef.current.find(x => x.id === item.id);
    if (!current || current.updatedAt !== item.updatedAt) { showToast('일정이 변경됐어요. 다시 확인해 주세요.'); return; }
    try {
      const next = arrangeList(itemsRef.current, item.id, target);
      if (next === itemsRef.current) return;
      const message = !target.date ? '날짜를 비우고 모아 두었어요.' : target.date === item.date ? '순서를 바꿨어요.' : shortDate(target.date) + '로 옮겼어요.';
      if (await commit(next, message)) {
        hapticStep();
        if (target.date && target.date !== item.date) jumpTo(target.date);
      }
    } catch (error) { showToast(error instanceof Error ? error.message : '옮기지 못했어요.'); }
  }

  // ---------------------------------------------------------------- view
  const fold = useMemo(() => ({start: prefs.foldStart, end: prefs.foldEnd, folded: prefs.folded}), [prefs.foldStart, prefs.foldEnd, prefs.folded]);
  const [timelineHeight, setTimelineHeight] = useState(0);
  const scale = useMemo(() => makeScale(prefs.hourHeight, fold, prefs.nextMorningOpen, timelineHeight),
    [prefs.hourHeight, fold, prefs.nextMorningOpen, timelineHeight]);
  const drag = useDrag({scale, busy, onCommit: moveCommit, onListDrop: moveList, onReturn: async item => {
    const next = {...item, kind: 'task' as const, time: '', ...(isDue(item) ? {dueTime: item.dueTime || item.time} : {}), updatedAt: new Date().toISOString()};
    if (await moveCommit(next, item)) { if (section === 'chat') setChatDate(item.date); else selectTaskDate(item.date); }
  }, onTrash: x => void deleteItem(x)});
  const calendarRef = useRef<HTMLElement>(null);
  const dayCount = useDayCount(calendarRef, mode, section === 'calendar' && !listLayout);
  const reducedDays = (mode === 'week' || mode === '5day') && dayCount <= 3;
  const fullWeek = mode === 'week' && !reducedDays;
  const pageLabel = reducedDays ? (dayCount === 1 ? '날' : '3일') : unitLabel[mode];
  // While a swipe slides the timetable, `shift` days are added on top of the anchor.
  const [shift, setShift] = useState(0);
  const dates = reducedDays ? Array.from({length: dayCount}, (_, i) => addDays(anchor, i + shift))
    : visibleDates(mode, anchor).map(d => shift && isTimeline(mode) ? addDays(d, shift) : d);
  const [taskSelection, setTaskSelection] = useState<{anchor: string; date: string}>();
  const taskDate = mode !== 'day' && taskSelection?.anchor === anchor ? taskSelection.date : anchor;
  const taskCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      if (isPanelTask(item) && !item.done) counts.set(item.date, (counts.get(item.date) ?? 0) + 1);
    }
    return counts;
  }, [items]);
  const calendarItems = useMemo(() => birthdaysNear(items, anchor), [items, anchor]);
  const monthlyItems = useMemo(() => calendarItems.filter(inMonthView), [calendarItems]);
  const first = dates[0];
  const timelineItems = useMemo(() => {
    if (!isTimeline(mode) || !profileReady || !ready) return items;
    const buffered = Array.from({length: dates.length + (prefs.nextMorningOpen ? 5 : 4)}, (_, i) => addDays(first, i - 2));
    return dailyItems(calendarItems, profile, buffered, day);
  }, [items, calendarItems, profile, ready, profileReady, mode, first, dates.length, day, prefs.nextMorningOpen]);
  const chatDates = useMemo(() => planView === 'week' ? Array.from({length: 7}, (_, i) => addDays(mondayOf(chatDate), i)) : [chatDate], [chatDate, planView]);
  const chatItems = useMemo(() => section === 'chat' && scheduleOpen
    ? dailyItems(items, profile, chatDates, day) : items,
    [items, profile, section, chatDates, day, scheduleOpen]);
  const title = listLayout ? datesTitle([taskDate]) : isTimeline(mode) ? datesTitle(dates) : rangeTitle(mode, anchor);

  // Month and year views keep their anchor on the 1st or any day; leaving the
  // current month or year lands on today rather than on that arbitrary day.
  function setMode(next: CalendarMode) {
    setPref({taskLayout: 'time'});
    if (next === mode) return;
    const t = today();
    const current = (mode === 'month' && anchor.slice(0, 7) === t.slice(0, 7)) || (mode === 'year' && anchor.slice(0, 4) === t.slice(0, 4));
    const base = current ? t : mode === 'year' && next !== 'month' ? anchor.slice(0, 4) + '-01-01' : anchor;
    setAnchor(base);
    setShift(0);
    setModeState(next);
    setOptionsOpen(false);
  }

  const [jump, setJump] = useState(0);
  function jumpTo(date: string) {
    setJump(n => n + 1);
    setShift(0);
    setTaskSelection(undefined);
    setAnchor(date);
    setMiniOverlayOpen(false);
  }

  function selectTaskDate(date: string) {
    const visible = mode === 'month' ? date.slice(0, 7) === anchor.slice(0, 7)
      : mode === 'year' ? date.slice(0, 4) === anchor.slice(0, 4) : dates.includes(date);
    if (!visible) jumpTo(date);
    setTaskSelection({anchor: visible ? anchor : date, date});
    pending.dismiss();
    setNudge(null);
    setPref({panelOpen: true, panelView: 'today', panelCategory: ''});
  }

  const paneRef = useRef<HTMLDivElement>(null);
  useTabScreenMotion(paneRef, section === 'calendar' ? (listLayout ? 0 : 1) : -1);

  function navigate(direction: number) {
    if (listLayout) { jumpTo(addDays(taskDate, direction)); return; }
    // The timetable glides column by column, the same way a swipe settles.
    if (isTimeline(mode)) { swipe.animateBy(direction * dayCount); return; }
    const next = shiftAnchor(mode, anchor, direction);
    setAnchor(next);
    slideIn(paneRef.current, direction);
  }

  function goToday() {
    setTaskSelection(undefined);
    const t = today();
    if (listLayout) { jumpTo(t); return; }
    if (isTimeline(mode)) {
      // Counted from where the timetable is heading, so 오늘 works mid-glide too.
      const start = fullWeek ? mondayOf : (d: string) => d;
      const days = Math.round((Date.parse(start(t)) - Date.parse(start(anchor))) / 86400000) - swipe.target();
      if (!days) { if (anchor !== t) jumpTo(t); return; }
      if (Math.abs(days) <= 2 * dates.length) { swipe.animateBy(days); return; }
    } else if (mode === 'month' ? anchor.slice(0, 7) === t.slice(0, 7) : anchor.slice(0, 4) === t.slice(0, 4)) { setAnchor(t); return; }
    slideIn(paneRef.current, t > anchor ? 1 : -1);
    setAnchor(t);
    setShift(0);
  }

  function openDay(date: string) {
    setAnchor(date);
    setShift(0);
    setModeState('day');
  }

  // The timetable follows the fingers day by day and settles on a day (a week in 주간).
  // 월간 and 연간 turn one month or year per swipe.
  const swipe = useSwipe({
    area: calendarRef, resetKey: [section, mode, jump, dayCount].join('/'), enabled: section === 'calendar' && !listLayout && !birthdays && !morning.opened && !editing && !drag.view && !optionsOpen,
    continuous: isTimeline(mode), stride: fullWeek ? 7 : 1, shift,
    unit: () => {
      if (!isTimeline(mode)) return 200;
      const view = calendarRef.current?.querySelector<HTMLElement>('.tl-body .tl-viewport');
      return (view?.clientWidth || 700) / dates.length;
    },
    onShift: setShift,
    onCommit: steps => {
      const move = (a: string) => isTimeline(mode) ? addDays(a, steps) : shiftAnchor(mode, a, steps);
      setAnchor(move);
      setShift(0);
    },
    label: (target, direction) => swipeLabel(mode, anchor, target, direction, fullWeek, dates.length),
  });

  function openMonth(month: string) {
    jumpTo(month === today().slice(0, 7) ? today() : month + '-01');
    setModeState('month');
  }

  // View shortcuts use ⌘ (Ctrl elsewhere), matched by physical key so the Korean layout works too.
  // Plain arrows move between periods while nothing editable has focus.
  const shortcut = (e: KeyLike, idle: boolean) => {
    if (e.altKey || e.shiftKey) return false;
    if ((e.metaKey || e.ctrlKey) && e.code === 'KeyK') { openChat(); return true; }
    if ((e.metaKey || e.ctrlKey) && e.code === 'Comma') { setSection('settings'); return true; }
    if (section !== 'calendar') return false;
    if (e.metaKey || e.ctrlKey) {
      // ⌘1~⌘5 and ⌘T still work for those used to them.
      const view = VIEW_KEYS[e.code];
      if (view) { setMode(view); return true; }
      if (e.code === 'KeyT') { goToday(); setOptionsOpen(false); return true; }
      return false;
    }
    if (!idle) return false;
    const action = actionFor(e.code, keys);
    if (action) {
      const view = VIEW_ACTIONS[action];
      if (view) setMode(view);
      else if (action === 'today') { goToday(); setOptionsOpen(false); }
      else if (action === 'newItem') createAt(anchor, '', 60);
      else if (action === 'panel') setPref({panelOpen: !prefs.panelOpen});
      return true;
    }
    if (e.key === 'ArrowLeft') { navigate(-1); return true; }
    if (e.key === 'ArrowRight') { navigate(1); return true; }
    return false;
  };

  useEffect(() => {
    const onResize = () => setNarrow((window.innerWidth || 1200) < 1024);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // ---------------------------------------------------------------- keys
  const keys = useKeys();
  const latest = useRef({shortcut, editing});
  latest.current = {shortcut, editing};

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = latest.current;
      if (!loaded.current || s.editing || e.defaultPrevented || e.isComposing || editable(e.target)) return;
      if ((e.target as HTMLElement)?.closest?.('[role=dialog],.options,.agent')) return;
      if (s.shortcut(e, true)) e.preventDefault();
    };
    const onPointer = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('.cal-side, .mini-toggle')) setMiniOverlayOpen(false);
      if (!(e.target as HTMLElement).closest('.options-wrap')) setOptionsOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, []);

  // ---------------------------------------------------------------- editor
  function openEditor(item: Item, isNew = false, warnings: string[] = [], selection?: SelectionRange) {
    if (!isNew && isBirthday(item)) {
      setBirthdays({initial: itemsRef.current.find(x => x.id === item.id) ?? item});
      return;
    }
    setEditing({item: {...item}, isNew, warnings, selection, returnTo: document.activeElement as HTMLElement | null});
  }

  function closeEditor() {
    const back = editing?.returnTo, id = editing?.item.id;
    setEditing(null);
    window.requestAnimationFrame(() => {
      const fallback = id ? document.querySelector<HTMLElement>(`[data-item-id="${id}"] button`) : null;
      const target = back?.isConnected && back !== document.body ? back : fallback;
      target?.focus({preventScroll: true});
    });
  }

  const editorSaving = useRef(false);
  async function saveEditor(next: Item, repeat: RepeatChoice, category?: NewCategory) {
    if (!editing || editorSaving.current) return;
    const current = itemsRef.current;
    const before = current.find(x => x.id === next.id);
    if (!editing.isNew && !isDailyPlan(editing.item) && (!before || before.updatedAt !== editing.item.updatedAt)) {
      showToast('일정이 바뀌었어요. 창을 닫고 다시 열어 주세요.', undefined, true);
      return;
    }
    const item = {...next, category: next.category ?? (editing.isNew ? classify(next.title, current) : undefined)};
    editorSaving.current = true;
    try {
      const list = saveOccurrences(current, item, before, repeat);
      const message = repeat.mode !== 'once' ? String(repeat.count) + '회 반복하도록 저장했어요.' :
        before ? '저장했어요.' : '‘' + next.title + '’ 추가했어요.';
      // Stage a new label in the form. A cancelled edit never changes the palette.
      const updateCategory = (add: boolean) => {
        if (!category) return;
        const {key, label, color} = category;
        const {palette, categoryLabels} = prefsRef.current;
        const colors = {...palette}, labels = {...categoryLabels};
        if (add) { colors[key] = color; labels[key] = label; }
        else {
          if (labels[key] !== label || colors[key] !== color || itemsRef.current.some(x => x.category === key)) return;
          delete colors[key]; delete labels[key];
        }
        prefsRef.current = {...prefsRef.current, palette: colors, categoryLabels: labels};
        setPrefs(prefsRef.current);
      };
      if (await commit(list, message, {onUndo: () => updateCategory(false)})) {
        updateCategory(true);
        const previous = editing.item;
        if (!editing.isNew && ((!previous.done && next.done) || previous.time !== next.time ||
            previous.date !== next.date || previous.duration !== next.duration)) hapticStep();
        closeEditor();
      }
    } catch (error) {
      showToast((error as Error).message, undefined, true);
    } finally { editorSaving.current = false; }
  }

  async function deleteItem(x: Item, skipPlan = false) {
    const original = itemsRef.current.find(y => y.id === x.id);
    if (skipPlan && (original || !isDailyPlan(x) || x.date !== today())) return;
    if (isDaily(x)) {
      // A materialized daily occurrence and its exception form one user action.
      const index = itemsRef.current.findIndex(y => y.id === x.id);
      if (!await saveProfile(p => skipDaily(p, x), false)) {
        showToast('루틴을 변경하지 못했어요.', undefined, true);
        return;
      }
      if (original && !await commit(itemsRef.current.filter(y => y.id !== x.id), undefined, {skipHistory: true})) {
        await saveProfile(p => skipDaily(p, x, false), false);
        return;
      }
      const undo = rememberUndo(async () => {
        if (!profileRef.current.daily.skipped.includes(x.id)) return 'stale';
        if (original) {
          const restored = [...itemsRef.current];
          const current = restored.find(y => y.id === original.id);
          if (current && JSON.stringify(current) !== JSON.stringify(original)) return 'stale';
          if (!current) {
            restored.splice(index, 0, original);
            if (!await commit(restored, undefined, {skipHistory: true})) return false;
          }
        }
        return saveProfile(p => skipDaily(p, x, false), false);
      });
      showToast('‘' + x.title + (skipPlan ? '’ 일정을 오늘만 건너뛰었어요.' : '’ 일정을 이날만 삭제했어요.'), undo);
      if (!skipPlan) closeEditor();
      return;
    }
    if (!original) return;
    if (await commit(itemsRef.current.filter(y => y.id !== x.id), `‘${original.title}’ 삭제했어요.`)) closeEditor();
  }

  function createAt(date: string, time: string, duration = 60, deadline = false, selection?: SelectionRange) {
    openEditor({...blank(date, time), ...(selection && {id: selection.draft.id}), duration, ...(deadline ? {priority: '높음' as const} : {}), ...(section === 'calendar' && mode === 'month' ? {kind: 'event' as const} : {})}, true, [], selection);
  }

  // ---------------------------------------------------------------- model connection
  useEffect(() => {
    const desktop = window.daru;
    if (!desktop) return;
    void desktop.modelStatus()
      .then(status => setConnection(status))
      .catch(error => setModelMessage((error as Error).message));
  }, []);

  async function changeConnection(action: 'connect' | 'disconnect' | 'forget') {
    const desktop = window.daru;
    if (!desktop || modelBusy) return;
    setModelBusy(true);
    setModelMessage('');
    try {
      const status = action === 'connect' ? await desktop.connectModel() : await desktop.disconnectModel(action === 'forget');
      setConnection(status);
      if (status.connected) setModelMessage('로그인했어요. ‘대화와 받아쓰기’에서 ChatGPT 모델을 선택하세요.');
      else if (status.remoteRevoked === false) setModelMessage('Mac에서 로그아웃했어요. ChatGPT 설정에서 플롭의 접근 권한을 해제할 수 있어요.');
    } catch (error) {
      setModelMessage((error as Error).message);
    } finally {
      setModelBusy(false);
    }
  }

  useEffect(() => {
    const desktop = window.daru;
    if (!desktop) return;
    const offChat = desktop.onChatOpen(() => openChat());
    const offSettings = desktop.onSettingsOpen?.(tab => { setSection('settings'); if (tab) setSettingsTab(tab as SettingsTab); });
    const offItem = desktop.onItemOpen(id => {
      const x = dailyItems(itemsRef.current, profileRef.current, [today()]).find(y => y.id === id);
      if (!x) return;
      setSection('calendar');
      if (x.date) { setAnchor(isBirthday(x) ? today() : x.date); setShift(0); }
      openEditor(x);
    });
    return () => { offChat(); offItem(); offSettings?.(); };
  }, [openChat]);

  // ---------------------------------------------------------------- render
  const panelVisible = section === 'calendar' && (listLayout ? prefs.listPanelOpen : prefs.panelOpen);
  const pending = usePendingReview(items, profile, day, minute, ready && profileReady,
    (section === 'calendar' || section === 'chat') && !chatOpen && !editing && !morning.opened && !optionsOpen);
  const review: ReviewProps = {
    rows: pending.rows,
    onDone: x => { pending.dismiss(); toggleDone(x); },
    onEdit: x => { pending.dismiss(); openEditor(x); },
    onDismiss: row => {
      pending.dismiss();
      if (isDailyPlan(row.item)) { void deleteItem(row.item, true); return; }
      const undo = pending.hide(row);
      if (undo) showToast('‘' + row.item.title + '’ 알림을 숨겼어요.', undo);
    },
  };
  function showPending() {
    pending.dismiss();
    if (section === 'chat') { setChatSettings(false); setChatDate(day); setScheduleOpen(true); }
    else setPref({panelOpen: true, panelView: 'upcoming', panelCategory: ''});
    window.requestAnimationFrame(() => {const details=document.querySelector<HTMLDetailsElement>('.chat-review');if(details)details.open=true;document.querySelector('.pending-review')?.scrollIntoView?.({block:'nearest'});});
  }
  const ghost = drag.view?.source === 'panel' || drag.view?.source === 'list' || drag.view?.overPanel
    ? items.find(x => x.id === drag.view!.id) ?? drag.view.item : undefined;

  const showMini = !listLayout && (mode === '5day' || mode === 'week');
  const compactMini = useCompactCalendar(calendarRef, section === 'calendar' && showMini);
  const miniVisible = compactMini ? miniOverlayOpen : prefs.miniOpen;
  useEffect(() => setMiniOverlayOpen(false), [compactMini, section, mode]);
  function toggleMini(open: boolean) {
    if (compactMini) setMiniOverlayOpen(open);
    else setPref({miniOpen: open});
    // Keep the keyboard on the corresponding control after the previous one unmounts.
    window.requestAnimationFrame(() => {
      if (document.activeElement === document.body) calendarRef.current?.querySelector<HTMLButtonElement>(
        open ? '.mini-close' : '.mini-toggle')?.focus({preventScroll: true});
    });
  }
  // Daru can open a screen from any chat window.
  const navigateRef = useRef<(target: NavTarget) => void>(() => {});
  navigateRef.current = target => {
    if ((MODES as string[]).includes(target.view)) {
      chooseSection('calendar');
      setMode(target.view as CalendarMode);
      if (target.date) jumpTo(target.view === 'month' ? target.date.slice(0, 8) + '01' : target.date);
    } else chooseSection(target.view as Section);
  };
  useEffect(() => {
    const go = (target: unknown) => {
      const t = target as NavTarget;
      if (t && VIEWS.includes(t.view)) navigateRef.current(t);
    };
    const onEvent = (e: Event) => go((e as CustomEvent).detail);
    window.addEventListener(NAVIGATE_EVENT, onEvent);
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(NAVIGATE_EVENT) : undefined;
    if (channel) channel.onmessage = e => go(e.data);
    return () => { window.removeEventListener(NAVIGATE_EVENT, onEvent); channel?.close(); };
  }, []);

  function chooseSection(next: Section) {
    setChatSettings(false);
    if (next === 'chat') {
      if (section === 'calendar') {
        setChatDate(dates.includes(today()) ? today() : anchor);

      }
      setNudge(null);
      setChatFocus(n => n + 1);
    }
    setChatOpen(false);
    setMiniOverlayOpen(false);
    setShift(0);
    setSection(next);
  }
  async function startTodayPlan(ids: string[] = []) {
    const records = itemsRef.current;
    const selected = records.filter(x => ids.includes(x.id) && canPlanItem(x, today()) && (x.date !== today() || x.kind === 'note'));
    if (selected.length && !await commit(records.map(x => selected.includes(x) ? {...x, date: today(), time: '', kind: 'task' as const, updatedAt: new Date().toISOString()} : x), '오늘 할 일에 담았어요.')) return false;
    morning.finish();
    chooseSection('chat');
    setChatDate(today()); setPlanView('day'); setScheduleOpen(true); setPlanFocus(n => n + 1);
    return true;
  }
  async function capturePlan(text: string) {
    const records = itemsRef.current;
    const proposal = morningEntry(text.trim(), records, chatDate);
    if (typeof proposal === 'string') return proposal;
    if (records.some(x => x.date === chatDate && titleKey(x.title) === titleKey(proposal.item.title))) return '이미 이날 할 일에 있어요.';
    return await commit([...records, proposal.item], '할 일을 담았어요.') ? '' : '저장하지 못했어요. 다시 시도해 주세요.';
  }
  async function bringToPlan(item: Item) {
    const records = itemsRef.current;
    if (!records.some(x => x.id === item.id && x.updatedAt === item.updatedAt) || !canPlanItem(item, chatDate)) return false;
    return commit(records.map(x => x.id === item.id ? {...x, kind: 'task' as const, date: chatDate, time: '', updatedAt: new Date().toISOString()} : x), '이날 할 일에 담았어요.');
  }
  const [chatChanged, setChatChanged] = useState<string[]>([]);
  useEffect(() => { if (!chatChanged.length) return; const id = window.setTimeout(() => setChatChanged([]), 2600); return () => clearTimeout(id); }, [chatChanged]);
  async function saveChat(next: Item[], options?: SaveOptions) {
    const before = new Map(itemsRef.current.map(x => [x.id, x.updatedAt]));
    const changed = next.find(x => x.date && before.get(x.id) !== x.updatedAt);
    const saved = await commit(next, undefined, options);
    if (saved && changed) { setChatDate(changed.sleepWakeDate ?? changed.date); setScheduleOpen(true); setChatChanged(next.filter(x => before.get(x.id) !== x.updatedAt).map(x => x.id)); }
    return saved;
  }
  const chatProps = {items, recordsRef: itemsRef, saveProfile, focusSignal: chatFocus, request: chatRequest, save: saveChat, onRequestHandled: () => setChatRequest(undefined)};

  const header = (
    <header className="cal-head">
      {showMini && !miniVisible && <button type="button" aria-label="작은 달력 열기" className="icon-button mini-toggle"
        title="작은 달력 열기" onClick={() => toggleMini(true)}><Icon name="calendar" size={17} /></button>}
      <h1 className="cal-title" aria-live="polite">{title}</h1>
      <div className="cal-nav">
        <button type="button" className="icon-button" aria-label={`이전 ${listLayout ? '날' : pageLabel}`} onClick={() => navigate(-1)}><Icon name="left" /></button>
        <button type="button" className="ghost small" onClick={goToday}>오늘</button>
        <button type="button" className="icon-button" aria-label={`다음 ${listLayout ? '날' : pageLabel}`} onClick={() => navigate(1)}><Icon name="right" /></button>
      </div>
      <div className="cal-tools">
        {!listLayout && <button type="button" className="ghost small plan-today" disabled={!ready || !profileReady} onClick={() => void startTodayPlan()}><Icon name="spark" size={15} />오늘 계획</button>}
        {!listLayout && isTimeline(mode) && (
          <div className="options-wrap">
            <button type="button" className="icon-button" aria-label="시간표 보기 설정" aria-expanded={optionsOpen}
              onClick={() => setOptionsOpen(x => !x)}><Icon name="sliders" /></button>
            {optionsOpen && (
              <div className="options" role="group" aria-label="시간표 보기 설정"
                onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setOptionsOpen(false); } }}>
                <div className="opt-row">
                  <span>시간 칸 높이</span>
                  <button type="button" className="icon-button" aria-label="시간표 축소" disabled={scale.hourHeight <= scale.minHourHeight}
                    onClick={() => setPref({hourHeight: Math.max(Math.floor(scale.minHourHeight), prefs.hourHeight - 12)})}>−</button>
                  <button type="button" className="icon-button" aria-label="시간표 확대" disabled={scale.hourHeight >= HOUR_MAX}
                    onClick={() => setPref({hourHeight: Math.min(HOUR_MAX, Math.round(scale.hourHeight + 12))})}>+</button>
                </div>
                <p className="muted">트랙패드에서 두 손가락을 모으거나 벌려 시간 칸 높이를 조절하세요.</p>
              </div>
            )}
          </div>
        )}
        {!listLayout && <><label className="sr-only" htmlFor="view-mode">보기</label>
        <Select id="view-mode" aria-label="보기" className="view-select" title={`보기 바꾸기 (${MODES.map(m => keys[m as KeyAction] ? `${keys[m as KeyAction]} ${modeLabels[m]}` : '').filter(Boolean).join(', ')})`} value={mode} onChange={e => setMode(e.target.value as CalendarMode)}>
          {MODES.map(m => <option key={m} value={m}>{modeLabels[m]}{m === mode && reducedDays ? ` (현재 ${dayCount}일)` : keys[m as KeyAction] ? ` (${keys[m as KeyAction]})` : ''}</option>)}
        </Select></>}
        {!panelVisible && (
          <button type="button" className="ghost small panel-open" aria-label={listLayout ? '모아 둔 일 열기' : '할 일 열기'} onClick={() => setPref(listLayout ? {listPanelOpen: true} : {panelOpen: true})}>
            <Icon name="panel" size={16} /><span>{listLayout ? '모아 둔 일' : '할 일'}</span>
          </button>
        )}
      </div>
    </header>
  );

  return (
    <CategoryIconsContext.Provider value={iconContext}>
    <div className={`app${panelVisible ? ' with-panel' : ''}${narrow ? ' is-narrow' : ''}`}>
      {status}
      <NavigationRail section={section} order={prefs.railOrder} onChoose={chooseSection}
        onReorder={railOrder => setPref({railOrder})} updateReady={updateReady} updateStatus={installing ? {version: '', phase: 'installing'} : updateStatus} onCheck={() => void checkUpdate()} onInstall={() => void install()} />

      {updateReady && laterFor !== updateReady && (
        <div className="update-prompt" role="alertdialog" aria-labelledby="update-title" aria-describedby="update-text">
          <span className="update-icon" aria-hidden="true"><Icon name="update" /></span>
          <div>
            <strong id="update-title">새 업데이트가 있어요</strong>
            <p id="update-text">{installing ? '설치하는 중이에요. 곧 다시 열려요.' : `플롭 ${updateReady} · 종료할 때 자동으로 설치돼요.`}</p>
          </div>
          <div className="update-actions">
            <button type="button" className="ghost small" disabled={installing} onClick={putOff}>나중에</button>
            <button type="button" className="primary small" disabled={installing} onClick={() => void install()}>{installing ? '설치 중…' : '지금 다시 시작'}</button>
          </div>
        </div>
      )}

      <main className={'workspace'+(section==='calendar'?' has-calendar':'')}>
        {section === 'calendar' && <>
          <div className="calendar-viewbar"><MotionTabs className="calendar-layout" label="할 일 보기 방식" labels={['목록','시간표']} value={listLayout?0:1} onChange={i=>setPref({taskLayout:i===0?'list':'time'})}/></div>
          <section className={"calendar" + (listLayout ? " is-list" : "")} aria-label="캘린더" ref={calendarRef}>
            {header}
            {profileReady && profile.name === undefined && <NameField welcome />}
            <div className="cal-body">
            <div className="swipe-hint swipe-prev" aria-hidden="true"><Icon name="left" size={16} /><span /></div>
            <div className="swipe-hint swipe-next" aria-hidden="true"><span /><Icon name="right" size={16} /></div>
            <div className="cal-pane" ref={paneRef} data-swipe-pane="">
            {listLayout && <TaskListView date={taskDate} items={calendarItems} palette={prefs.palette} labels={prefs.categoryLabels} ready={ready && !busy} drag={drag} onMove={moveList}
              onDate={jumpTo} onOpen={x => openEditor(x)} onToggle={toggleDone}
              onCapture={async (text, date) => {
                if (!date) return await addNotes('', [text.trim()]) ? '' : '저장하지 못했어요.';
                const {item, warnings} = parse(text.trim(), date, prefs.categoryLabels);
                const warning = warnings.find(w => !w.startsWith('날짜가 없어 오늘로'));
                if (warning) return warning;
                if (!item.title.trim()) return '할 일을 입력해 주세요.';
                item.date ||= date;
                item.category ??= classify(item.title, itemsRef.current);
                const saved = await commit([...itemsRef.current, item], '할 일을 담았어요.');
                if (saved && item.date !== date) jumpTo(item.date);
                return saved ? '' : '저장하지 못했어요.';
              }} /> }
            {!listLayout && isTimeline(mode) && (
              <div className={mode === 'day' ? 'day-split' : 'timeline-wrap with-mini'}>
              {showMini && miniVisible && <CalendarSide dates={dates} items={items} palette={prefs.palette}
                overlay={compactMini} onClose={() => toggleMini(false)} onSelect={jumpTo} onMonth={openMonth}
                onOpen={x => { setMiniOverlayOpen(false); openEditor(x); }}
                onBirthdays={() => { setMiniOverlayOpen(false); setBirthdays({}); }} />}
              <Timeline categoryLabels={prefs.categoryLabels} dates={dates} buffer={2} items={timelineItems} palette={prefs.palette} scale={scale} fold={fold} busy={busy} ready={ready} drag={drag}
                selection={editing?.selection} onCreate={createAt} onOpen={x => openEditor(x)} onToggleDone={toggleDone} onAgenda={openDay}
                taskDate={panelVisible && prefs.panelView === 'today' ? taskDate : undefined} taskCounts={taskCounts} onTaskDate={selectTaskDate}
                onNudge={(next, before, fromMorning) => {
                  moveCommit(next, before);
                  window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
                    const selector = `[data-col-date] [data-item-id="${next.id}"]`;
                    const preferred = fromMorning ? '[data-next-date]' : ':not([data-next-date])';
                    const target = document.querySelector<HTMLElement>(`${selector}${preferred} .ev-body`)
                      ?? document.querySelector<HTMLElement>(`${selector} .ev-body`);
                    target?.focus({preventScroll: true});
                  }));
                }}
                onToggleFold={toggleFold} onFoldHours={setFoldHours} onMeasure={setTimelineHeight}
                onToggleMorning={() => setPref({nextMorningOpen: !prefs.nextMorningOpen})}
                onZoom={h => setPref({hourHeight: h}, true)} />
              {mode === 'day' && (
                <DayNotes date={anchor} items={items} palette={prefs.palette} busy={busy}
                  onAdd={lines => addNotes(anchor, lines)} onToTask={noteToTask} onOpen={x => openEditor(x)}
                  onRemove={x => void commit(itemsRef.current.filter(y => y.id !== x.id), '메모를 지웠어요.')}
                  onAsk={() => openChat(`${anchor} 하루 메모를 할 일로 정리하고, 그날 비어 있는 시간에 알맞게 배치해 줘`)} />
              )}
              </div>
            )}
            {!listLayout && mode === 'month' && <MonthView month={anchor.slice(0, 7)} anchor={anchor} items={monthlyItems} palette={prefs.palette} onAgenda={openDay}
              drag={drag} onMonthChange={setAnchor} onCreate={d => createAt(d, '')} onOpen={x => openEditor(x)} onToggleDone={toggleDone} />}
            {!listLayout && mode === 'year' && <YearView year={anchor.slice(0, 4)} items={items} onDay={openDay} onMonth={openMonth} />}
            </div>
            </div>
          </section>
          {panelVisible && !narrow && <PanelDivider width={prefs.panelWidth} onChange={panelWidth => setPref({panelWidth})} />}
          {panelVisible && (
            <TaskPanel collectionOnly={listLayout} onMoveToDay={x => void moveList(x, {date: taskDate})} date={taskDate} onDate={selectTaskDate} onNewTask={() => openEditor(blank(taskDate), true)} review={review} categoryLabels={prefs.categoryLabels} items={items} palette={prefs.palette} view={listLayout ? 'backlog' : prefs.panelView} category={listLayout ? '' : prefs.panelCategory} busy={busy} drag={drag}
              onView={panelView => { if (listLayout) return; pending.dismiss(); setNudge(null); setPref({panelView, panelCategory: ''}); }} onCategory={panelCategory => setPref({panelCategory})} onManageCategories={() => setCategoriesOpen(true)} onClose={() => setPref(listLayout ? {listPanelOpen: false} : {panelOpen: false})}
              onOpen={x => openEditor(x)} onToggleDone={toggleDone} profile={profile} onAdd={lines => addNotes('', lines)} onOrganize={organizePanel} onDelete={x => void deleteItem(x)} />
          )}
        </>}
        {section === 'chat' && <div className={'chat-workspace' + (scheduleOpen ? ' is-planning' : '')}>
          <nav className="mobile-chat-tabs" aria-label="비서 화면"><button type="button" aria-pressed={!scheduleOpen} onClick={() => setScheduleOpen(false)}>대화</button><button type="button" aria-pressed={scheduleOpen} onClick={() => setScheduleOpen(true)}>계획</button></nav>
          <ChatPlanner review={review} hidden={!scheduleOpen} date={chatDate} onDate={setChatDate} items={items} palette={prefs.palette} drag={drag}
            onOpen={x => openEditor(x)} onToggle={toggleDone} view={planView} onView={setPlanView} focusSignal={planFocus}
            onCapture={capturePlan} onBring={bringToPlan} onAsk={() => { if (window.innerWidth < 760) setScheduleOpen(false); setChatRequest({text: `${chatDate}의 할 일과 미완료 일을 함께 살펴보고, 이미 정해진 일정과 마감 날짜를 지키면서 ${planView === 'week' ? '이번 주' : '이날'} 계획을 정리해 줘.`, n: Date.now()}); setChatFocus(n => n + 1); }}
            onCalendar={() => { chooseSection('calendar'); openDay(chatDate); }}>
            <Timeline dates={chatDates} buffer={0} items={chatItems} palette={prefs.palette} categoryLabels={prefs.categoryLabels}
              scale={scale} fold={fold} drag={drag} ready={ready} busy={busy} selection={editing?.selection} highlightIds={chatChanged}
              onCreate={createAt} onOpen={x => openEditor(x)} onToggleDone={toggleDone} onAgenda={setChatDate}
              taskDate={chatDate} taskCounts={taskCounts} onTaskDate={setChatDate} onNudge={moveCommit}
              onToggleFold={toggleFold} onFoldHours={setFoldHours} onMeasure={setTimelineHeight}
              onToggleMorning={() => setPref({nextMorningOpen: !prefs.nextMorningOpen})} onZoom={h => setPref({hourHeight:h}, true)} />
          </ChatPlanner>
          <ChatPanel {...chatProps} fullPage scheduleOpen={scheduleOpen} contextDate={chatDate}
            settingsOpen={chatSettings} onToggleSettings={() => setChatSettings(v => !v)} onToggleItem={toggleDone} onOpenItem={x => openEditor(x)}
            onToggleSchedule={() => setScheduleOpen(v => !v)} onClose={() => chatSettings ? closeChatSettings() : chooseSection('calendar')} />
          {chatSettings && <DaruSettings items={items} onClose={closeChatSettings} onNavigate={tab => { chooseSection('settings'); setSettingsTab(tab); }} />}

        </div>}
        {section === 'stats' && <StatsView categoryLabels={prefs.categoryLabels} items={items} palette={prefs.palette} />}
        {section === 'routines' && <RoutinesView morning={prefs.morning} onMorningChange={morning => setPref({morning})}
          onMorningOpen={morning.show} onRun={r => { sayRoutine(r); openChat(); }} />}
        {section === 'settings' && (
          <SettingsView categoryLabels={prefs.categoryLabels} categoryIcons={prefs.categoryIcons} onSave={saveItemsChecked}
            items={items} ready={ready} location={location} palette={prefs.palette} busy={busy || !!editing}
            onPalette={saveCategories} sound={prefs.sound} onSound={sound => setPref({sound})}
            haptics={prefs.haptics} onHaptics={haptics => setPref({haptics})}
            morning={prefs.morning} onMorningChange={morning => setPref({morning})} onMorningOpen={morning.show}
            tab={settingsTab} onTab={setSettingsTab}
            model={{
              status: connection, busy: modelBusy, message: modelMessage,
              onConnect: () => void changeConnection('connect'), onDisconnect: () => void changeConnection('disconnect'),
              onForget: () => void changeConnection('forget'),
            }} />
        )}
      </main>

      {pending.notice && !chatSettings && <div className="agent-nudge pending-nudge" role="status">
        <button type="button" className="nudge-body" onClick={showPending}>
          <Mascot size={26} mood="happy" /><span><strong>일정 확인하기</strong>{pending.notice}</span>
        </button>
        <button type="button" className="icon-button" aria-label="일정 확인 알림 닫기" onClick={pending.dismiss}><Icon name="close" size={13} /></button>
      </div>}
      {section === 'chat' ? null : chatOpen ? (
        <ChatPanel {...chatProps} onClose={() => setChatOpen(false)} />
      ) : (
        <div className="agent-launcher">
          {nudge && !pending.notice && (
            <div className="agent-nudge" role="status">
              <button type="button" className="nudge-body" onClick={() => openChat()}>
                <Mascot size={26} mood="happy" /><span><strong>플롭</strong>{nudge.text}</span>
              </button>
              <button type="button" className="icon-button" aria-label="알림 닫기" onClick={() => setNudge(null)}><Icon name="close" size={13} /></button>
            </div>
          )}
          <button type="button" className="agent-toggle" aria-label="플롭과 채팅 열기" title="플롭과 채팅 (⌘K)" onClick={() => openChat()}>
            <Mascot size={34} />
            {loadChat().some(e => e.proactive) && nudge && <span className="agent-badge" aria-hidden="true" />}
          </button>
        </div>
      )}

      <ItemContextMenu items={items} onOpen={x => openEditor(x)} onToggle={toggleDone} onDelete={x => void deleteItem(x)} />
      {toast && (
        <div key={toast.id} className={`toast${toast.error ? ' is-error' : ''}${toast.leaving ? ' is-leaving' : ''}${toastHeld ? ' is-held' : ''}`} role={toast.error ? 'alert' : 'status'}
          onPointerEnter={() => setToastHeld(true)} onPointerLeave={() => setToastHeld(false)}>
          <span className="toast-mark" aria-hidden="true">{toast.error ? '!' : <Icon name="check" size={13} />}</span>
          <span className="toast-text">{toast.message}</span>
          {toast.undo && <button type="button" className="toast-undo" disabled={busy} onClick={() => { const undo = toast.undo!; dismissToast(toast.id); undo(); }}>되돌리기</button>}
          <button type="button" className="icon-button" aria-label="알림 닫기" onClick={() => dismissToast(toast.id)}><Icon name="close" size={13} /></button>
          {!toast.error && <span className="toast-timer" style={{animationDuration: toastDuration + 'ms'}} aria-hidden="true" />}
        </div>
      )}

      {drag.view?.moving && !((panelVisible || section === 'chat') && drag.view.returnable) && <div className="panel-trash" data-trash="" aria-hidden="true">
        <Icon name="trash" size={21}/><span>놓으면 삭제</span>
      </div>}
      {ghost && drag.view && (
        <div ref={drag.ghost} className="drag-ghost" style={toneStyle(ghost, prefs.palette)} aria-hidden="true">
          <strong>{ghost.title}</strong>
          <span />
        </div>
      )}

      {birthdays && <Birthdays day={day} items={items} initial={birthdays.initial} onClose={() => setBirthdays(undefined)}
        save={async (before, next) => {
          const records = itemsRef.current;
          if (!loaded.current || (before && !records.some(x => x.id === before.id && x.updatedAt === before.updatedAt))) return false;
          const updated = before ? records.flatMap(x => x.id !== before.id ? [x] : next ? [next] : []) : [...records, next!];
          return commit(updated, next ? '챙길 날을 저장했어요.' : '챙길 날을 지웠어요.');
        }} />}
      {morning.opened && <MorningBrief morningSettings={prefs.morning} onMorningChange={morning => setPref({morning})}
        day={morning.opened} items={items} profile={profile} onClose={morning.close} onPlan={startTodayPlan} />}
      {editing && (
        <Editor categoryLabels={prefs.categoryLabels} draft={editing.item} isNew={editing.isNew} items={dailyItems(items, profile, editing.item.date ? [editing.item.date, addDays(editing.item.date, 1)] : [])} palette={prefs.palette} warnings={editing.warnings} busy={busy}
          profile={profileReady ? profile : undefined} saveProfile={saveProfile}
          onSave={(next, repeat, category) => void saveEditor(next, repeat, category)} onDelete={x => void deleteItem(x)} onClose={closeEditor} onManageCategories={() => setCategoriesOpen(true)} />
      )}
      {categoriesOpen && <CategoryDialog items={items} palette={prefs.palette} labels={prefs.categoryLabels} icons={prefs.categoryIcons}
        busy={busy} onSave={saveCategories} onItems={saveItemsChecked} onClose={() => setCategoriesOpen(false)} />}
    </div>
    </CategoryIconsContext.Provider>
  );
}
