// Web accounts and the tutorial never share application data. Native storage
// keeps its original keys so updating the app cannot strand existing records.
let scope = '';
let listening = false;
export function setWorkspaceScope(value: string) {
  scope = value ? `plop.workspace.${value}.` : '';
  if(!listening){listening=true;window.addEventListener('storage',e=>{
    if(scope && e.key?.startsWith(scope))window.dispatchEvent(new StorageEvent('storage',{key:e.key.slice(scope.length),oldValue:e.oldValue,newValue:e.newValue}));
  });}
}
export function workspaceScope() { return scope; }
export const WORKSPACE_CHANGED = 'plop-workspace-changed';
export const workspaceStorage = {
  getItem(key: string) { return window.localStorage.getItem(scope + key); },
  setItem(key: string, value: string) {
    window.localStorage.setItem(scope + key, value);
    window.dispatchEvent(new window.CustomEvent(WORKSPACE_CHANGED, {detail: key}));
  },
  removeItem(key: string) {
    window.localStorage.removeItem(scope + key);
    window.dispatchEvent(new window.CustomEvent(WORKSPACE_CHANGED, {detail: key}));
  },
};
