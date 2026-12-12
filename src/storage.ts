import {workspaceStorage as localStorage} from './workspaceStorage';
import {validate, type Item} from './domain';
import {displayDailyItem, isDailyPlan} from './daily';

export type UpdateStatus = {phase: 'disabled' | 'idle' | 'checking' | 'downloading' | 'current' | 'ready' | 'installing' | 'error'; version: string; nextVersion?: string; retryAt?: number; message?: string};
export type ModelStatus = {connected: boolean; pending: boolean; account?: string; persistent: boolean; remoteRevoked?: boolean};
export type ChatMessage = {role: 'user' | 'assistant'; content: string};
export type ShortcutStatus = {accelerator: string; ok: boolean; message: string};
export type McpInfo = {command: string; args: string[]; env: Record<string, string>; packaged: boolean};

import {cleanProfile, emptyProfile, type Profile} from './profile';

export type MacCalendarChoice = {id: string; source: string; title: string};
export type CalendarAccount = {
  connected: boolean; pending: boolean; configured: boolean; writable: boolean; account?: string; remoteRevoked?: boolean;
  method?: 'mac' | 'google'; macAvailable?: boolean; macSelection?: string[];
};
export type ConnectionInfo = {server: string; tools: {name: string; description: string; inputSchema: object}[]};

export type ClaudeStatus = {available: boolean; models: {id: string; name: string}[]};
export type Reminders = {on: boolean; lead: number; atStart: boolean};
export type ShortcutName = 'chat' | 'today';

declare global {
  interface Window {
    daru?: {
      beginCloudLogin?: () => Promise<string>;
      openCloudLogin?: (url: string) => Promise<string>;
      hapticStep?: () => Promise<void>;
      modelStatus: () => Promise<ModelStatus>;
      connectModel: () => Promise<ModelStatus>;
      disconnectModel: (forget?: boolean) => Promise<ModelStatus>;
      listModels: () => Promise<{id: string; name: string}[]>;
      claudeStatus: (refresh?: boolean) => Promise<ClaudeStatus>;
      askRecap?: (provider:'claude'|'chatgpt',id:string,payload:string,requestId:string) => Promise<string>;
      askAgent: (provider: 'chatgpt' | 'claude', history: ChatMessage[], id: string, requestId?: string) => Promise<string>;
      cancelAgent?: (requestId: string) => Promise<void>;
      setShortcutCapture?: (active: boolean) => Promise<void>;
      onShortcutCaptured?: (fn: (accelerator: string) => void) => () => void;
      getShortcut: (name: ShortcutName) => Promise<ShortcutStatus>;
      setShortcut: (name: ShortcutName, value: string) => Promise<ShortcutStatus>;
      getReminders: () => Promise<Reminders>;
      setReminders: (value: Reminders) => Promise<Reminders>;
      testReminder?: () => Promise<boolean>;
      onChatOpen: (fn: () => void) => () => void;
      onChatFocus: (fn: () => void) => () => void;
      onTodayFocus: (fn: () => void) => () => void;
      onItemOpen: (fn: (id: string) => void) => () => void;
      openMain: (id?: string) => Promise<void>;
      openChat: () => Promise<void>;
      copyText?: (text: string) => Promise<boolean>;
      hideWindow: () => Promise<void>;
      onRecordsChanged: (fn: () => void) => () => void;
      getProfile: () => Promise<Profile>;
      setProfile: (value: Profile) => Promise<Profile>;
      onProfileChanged: (fn: () => void) => () => void;
      onRoutineFired: (fn: (fired: {id: string; at: string}) => void) => () => void;
      pendingRoutines: () => Promise<{id: string; at: string}[]>;
      calendarStatus: () => Promise<CalendarAccount>;
      macCalendars: () => Promise<MacCalendarChoice[]>;
      selectMacCalendars: (ids: string[]) => Promise<CalendarAccount>;
      connectCalendar: (readOnly: boolean) => Promise<CalendarAccount>;
      disconnectCalendar: () => Promise<CalendarAccount>;
      calendarList: (from: string, to: string) => Promise<Item[]>;
      calendarSend: (item: Item) => Promise<Item>;
      inspectConnection: (url: string) => Promise<ConnectionInfo>;
      readConnection: (url: string, name: string, args: object) => Promise<unknown>;
      connectClaudeMcp?: () => Promise<{ok:boolean;message:string}>;
      checkMcp?: () => Promise<{ok:boolean;tools?:number;message:string}>;
      mcpInfo: () => Promise<McpInfo>;
      read: () => Promise<unknown>;
      write: (items: Item[]) => Promise<void>;
      location: () => Promise<string>;
      updates: () => Promise<UpdateStatus>;
      checkUpdates: () => Promise<UpdateStatus>;
      installUpdate: () => Promise<boolean>;
      onUpdateStatus?: (fn: (status: UpdateStatus) => void) => () => void;
      dictationStatus?: () => Promise<{available: boolean; reason?: string}>;
      startDictation?: (options: {polish: boolean}) => Promise<{ok: boolean; message?: string}>;
      stopDictation: () => Promise<void>;
      cancelDictation: () => Promise<void>;
      onDictation?: (fn: (event: import('./useDictation').DictationEvent) => void) => () => void;
      openSettings?: (tab?: string) => Promise<void>;
      onSettingsOpen?: (fn: (tab?: string) => void) => () => void;
    };
  }
}

const KEY = 'daru.preview.records.v1';

/** Desktop app: Electron userData file. Browser preview: this browser's localStorage only. */
export const storage = {
  async read(): Promise<Item[]> {
    const data = window.daru ? await window.daru.read() : JSON.parse(localStorage.getItem(KEY) || '[]');
    validate(data);
    // Old previews could include generated placeholders. They are derived from the
    // profile again on demand, never treated as saved tasks or written on load.
    return data.filter(x => !isDailyPlan(x)).map(displayDailyItem);
  },
  async write(items: Item[]) {
    // The Mac app checks the rules again in the main process before writing.
    if (window.daru) {await window.daru.write(items); window.dispatchEvent(new Event('plop-local-write')); return;}
    validate(items);
    try { localStorage.setItem(KEY, JSON.stringify(items)); }
    catch { throw Error('이 브라우저에 저장하지 못했어요. 저장 공간이나 비공개 창 설정을 확인해 주세요.'); }
  },
  async location() {
    return window.daru ? window.daru.location() : '브라우저 저장 공간';
  },
  desktop: () => !!window.daru,
};

// ---------------------------------------------------------------------------
// Profile (memory and routines): profile.json on the Mac, this browser in the preview.
// ---------------------------------------------------------------------------
const PROFILE_KEY = 'daru.preview.profile.v1';
const PROFILE_EVENT = 'daru-profile';

export const profileStore = {
  async read(): Promise<Profile> {
    if (window.daru) return cleanProfile(await window.daru.getProfile());
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      return raw ? cleanProfile(JSON.parse(raw)) : emptyProfile();
    } catch { return emptyProfile(); }
  },
  async write(value: Profile): Promise<Profile> {
    const clean = cleanProfile(value);
    const saved = window.daru ? await window.daru.setProfile(clean) : clean;
    if (!window.daru) localStorage.setItem(PROFILE_KEY, JSON.stringify(clean));
    window.dispatchEvent(new Event(PROFILE_EVENT));
    window.dispatchEvent(new Event('plop-local-write'));
    return saved;
  },
  onChange(fn: () => void) {
    const off = window.daru?.onProfileChanged(fn);
    window.addEventListener(PROFILE_EVENT, fn);
    return () => { off?.(); window.removeEventListener(PROFILE_EVENT, fn); };
  },
};
