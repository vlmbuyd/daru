function careerReminders(items,now,sent={}) {
  if(now.minutes<9*60)return [];
  return items.flatMap(x=>{
    if(!x.id.startsWith('moa-')||!x.deadline||x.done||!x.date)return [];
    const days=Math.round((Date.parse(x.date)-Date.parse(now.date))/86400000);
    if(![0,3].includes(days))return [];
    if(days===0&&x.dueTime&&Number(x.dueTime.slice(0,2))*60+Number(x.dueTime.slice(3))<=now.minutes)return [];
    const key=`${x.id}@${x.date}:${days}`;
    return sent[key]?[]:[{id:x.id,key,title:days?'지원 마감 3일 전이에요':'오늘 지원 마감이에요',body:x.title+(x.dueTime?' · '+x.dueTime+'까지':' · '+x.date)}];
  });
}
module.exports={careerReminders};
