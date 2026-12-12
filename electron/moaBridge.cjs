const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const {Store} = require('./storage.cjs');
const dayOf = (now) => new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
const dateOK = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;
const owned = x => x?.source?.startsWith('Moa 채용 마감');
const same = (a,b) => ['title','date','time','deadline','dueTime','category','priority','done'].every(k => a?.[k] === b?.[k]);
function deadlineRecords(state, now = new Date()) {
  if (!state?.settings?.daru || !Array.isArray(state.jobs)) return [];
  const day = dayOf(now), end = new Date(Date.parse(day) + 7*86400000).toISOString().slice(0,10);
  return state.jobs.filter(j => typeof j.id === 'string' && j.company && !j.archived && j.status !== '마감' &&
    ['관심 기업','서류 작성'].includes(j.stage) && dateOK(j.deadline) && j.deadline >= day && j.deadline <= end).map(j => ({
      id: 'moa-' + crypto.createHash('sha256').update(j.id).digest('hex').slice(0,32),
      title: j.company + ' 지원 마감' + (j.status === '재확인' ? ' (공고 재확인)' : ''), kind:'task',
      date:j.deadline, time:'', duration:30, done:false, deadline:true,
      ...(/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(j.time || '') ? {dueTime:j.time} : {}),
      category:'프로젝트', priority:'높음', monthly:true, list:'모아 채용', tags:'',
      source:'Moa 채용 마감' + (/^https?:\/\//.test(j.url || '') ? ' · ' + j.url : ''), updatedAt:now.toISOString(),
    }));
}
/** Only Moa job deadlines enter Daru. Reads no Daru content into Moa. */
function createMoaBridge({dataDir, moaFile, now = () => new Date()}) {
  const store = new Store(dataDir), cacheFile = path.join(dataDir,'moa-sync.json');
  let running;
  const sync = () => running ||= (async () => {
    let state;
    try { state = JSON.parse(await fs.readFile(moaFile,'utf8')); } catch (e) { if (e.code === 'ENOENT') return; throw e; }
    const incoming = deadlineRecords(state, now()), day = dayOf(now());
    let cache = {};
    try { cache = JSON.parse(await fs.readFile(cacheFile,'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    const byId = new Map(incoming.map(x => [x.id,x]));
    await store.update(items => {
      const next = [];
      let changed = false;
      for (const item of items) {
        const fresh = byId.get(item.id), prior = cache[item.id];
        if (fresh) {
          byId.delete(item.id);
          if (owned(item) && !item.done && (!prior || same(item,prior))) {
            next.push(same(item,fresh) ? item : fresh); changed ||= !same(item,fresh);
            cache[item.id] = fresh;
          } else next.push(item);
        } else if (prior && owned(item) && !item.done && item.date >= day && same(item,prior)) {
          // A future closing date withdrawn or postponed in Moa must not keep reminding.
          delete cache[item.id]; changed = true;
        } else next.push(item);
      }
      for (const fresh of byId.values()) {
        // A person deleted this reminder. Do not resurrect it on the next poll.
        if (cache[fresh.id]) continue;
        next.push(fresh); cache[fresh.id] = fresh; changed = true;
      }
      return changed ? next : undefined;
    });
    await fs.writeFile(cacheFile + '.tmp', JSON.stringify(cache), {mode:0o600});
    await fs.rename(cacheFile + '.tmp',cacheFile);
  })().finally(() => { running = undefined; });
  return {sync};
}
module.exports = {deadlineRecords, createMoaBridge};
