import { renderProgressChart } from './progress-chart.js';
import {statuses, replayOutcome, blocked, metrics, progress, taskAction, dueReminders} from './domain.js';
const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, character => (
  {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]
));
const day = offset => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0,10);
};
const pretty = date => date ? new Intl.DateTimeFormat('en', {month:'short', day:'numeric', timeZone:'UTC'}).format(new Date(date.slice(0,10) + 'T12:00:00Z')) : 'No date';
const people = [
  {id:'owner', name:'Awais', code:'GPM-8K4Q7M', color:'plum'},
  {id:'sara', name:'Sara', code:'GPM-6P8T2N', color:'peach'},
  {id:'hamza', name:'Hamza', code:'GPM-3Y7R5C', color:'sage'},
  {id:'iman', name:'Iman', code:'GPM-4H8M2V', color:'peach'},
];
const owner = 'owner';
const person = id => people.find(item => item.id === id);
const seed = [
  ['Project brief','owner','done',-6], ['Database draft','hamza','done',-5],
  ['Navigation and shell','sara','done',-4], ['Account ID flow','owner','done',-3],
  ['Dashboard layout','sara','done',-2], ['Project calendar','sara','done',-1],
  ['Integration checklist','owner','done',0], ['Build invitation screen','sara','active',1],
  ['Connect task storage','hamza','active',2], ['Run mobile QA','owner','active',3],
  ['Test member permissions','owner','todo',3,'t9'], ['Demo handoff','hamza','blocked',4,'t11'],
].map(([title,assignee,status,offset,dependency],i)=>({
  id:'t'+(i+1), title, assignee, status, due:day(offset), dependency, createdAt:day(-7),
  completedAt: status==='done' ? day(offset) : null, submissions:[],
  criteria:'Include a link to the work and a short note explaining how to verify it.',
}));
const storageKey = 'gpm-demo-v1';
let state;
try { state = JSON.parse(localStorage.getItem(storageKey)); } catch {}
state ||= { tasks: seed, actor:owner, theme:'terracotta', members:['owner','sara','hamza'],
  invites:[], requests:[], notices:[], activity:[], sent:[],
  checkpoints:[{id:'c1',title:'Integration check',due:day(1)},{id:'c2',title:'Final demo',due:day(4)}]};
let view, filter={}, range=7, calendar=new Date(), checkpoint=3, replayDay=4, timer;
let pageTitle='Project overview';
const save = () => localStorage.setItem(storageKey,JSON.stringify(state));
const say = message => { $('#announcement').textContent=message; };
function notify(to, title, taskId) {
  state.notices.unshift({id:crypto.randomUUID(),to,title,taskId,read:false,at:new Date().toISOString()});
}
function scanReminders() {
  for(const {key,task} of dueReminders(state.tasks,new Date(),state.sent)){
    state.sent.push(key);
    notify(task.assignee,'Due tomorrow: '+task.title,task.id);
  }
  save();
}
const iconPaths = {
  museum:'<path d="M3 9 12 4l9 5H3Zm2 2v7m5-7v7m4-7v7m5-7v7M3 20h18"/>',
  overview:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  timeline:'<path d="M4 5v14m5-12h11m-11 5h8m-8 5h5"/>',
  tasks:'<path d="M9 5h11M9 12h11M9 19h11M4 5h.01M4 12h.01M4 19h.01"/>',
  mine:'<path d="M8 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm6 10H3v-2a5 5 0 0 1 5-5h1m6 3 2 2 4-4"/>',
  friends:'<path d="M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m18 0v-2a4 4 0 0 0-3-3.9M9.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM17 3.2a4 4 0 0 1 0 7.6"/>',
  invitations:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 8 9 6 9-6"/>',
  bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 8h18c0-1-3-1-3-8m-8 12a2 2 0 0 0 4 0"/>',
  copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 4H6a2 2 0 0 0-2 2v10"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  clock:'<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  warning:'<path d="m12 4 9 15H3L12 4Zm0 6v4m0 2h.01"/>',
  flag:'<path d="M5 21V4m0 1h13l-2 4 2 4H5"/>',
  next:'<path d="m9 5 7 7-7 7"/>',
  play:'<path d="m8 5 11 7-11 7V5Z"/>',
  pause:'<path d="M9 5v14m6-14v14"/>',
};
const icon = name => '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+iconPaths[name]+'</svg>';
const museumMark = '<span class="museum-mark" aria-hidden="true"><i></i><i></i><i></i></span>';
const nav = [['overview','Overview'],['timeline','Timeline'],['tasks','Tasks'],['mine','My tasks'],['friends','Friends'],['invitations','Invitations']];
const names = Object.fromEntries(nav);
function avatar(id) {
  const entry=person(id);
  return entry ? '<span class="avatar '+entry.color+'">'+esc(entry.name[0])+'</span>' : '<span class="avatar">?</span>';
}
function shell(content) {
  const unread=state.notices.filter(n=>n.to===state.actor&&!n.read).length;
  const actor=person(state.actor);
  return '<div class="layout"><aside class="sidebar"><a class="brand" href="#museum">'+museumMark+'<span>Group Project<br>Museum</span></a>'+
  '<div class="nav-group">Project</div><nav aria-label="Project">'+nav.slice(0,4).map(navLink).join('')+
  '</nav><div class="nav-group">Team</div><nav aria-label="Team">'+nav.slice(4).map(navLink).join('')+'</nav>'+
  '<div class="sidebar-footer"><a class="exhibit-link" href="#museum">'+icon('play')+'<span>Museum replay</span>'+icon('next')+'</a>'+
  '<div class="profile">'+avatar(actor.id)+'<span><strong>'+actor.name+'</strong><small>'+actor.code+'</small></span><button data-action="copy" class="copy" aria-label="Copy Account ID">'+icon('copy')+'</button></div></div></aside>'+
  '<main id="content"><header class="top"><div><div class="crumb">Software engineering / Team workspace</div><h1>'+ (view==='overview'?'Project overview':esc(pageTitle))+'</h1></div><div class="top-actions">'+
  '<label class="sr" for="theme">Color theme</label><select id="theme"><option value="terracotta">Terracotta Gallery</option><option value="lavender">Cream Studio</option><option value="mint">Dark Terracotta</option></select>'+
  '<button data-action="notifications" class="icon-button" aria-label="Notifications">'+icon('bell')+(unread?'<i>'+unread+'</i>':'')+'</button>'+
  (view==='overview'&&state.members.includes(state.actor)?'<button class="primary" data-action="submit-picker">Submit work</button>':'')+
  (state.actor===owner?'<button class="invite-control" data-action="invite">'+icon('plus')+' Invite teammate</button>':'')+'</div></header>'+
  '<div class="demo-bar"><span>Demo workspace</span>'+(location.protocol==='file:'?'':'<a href="/workspace">Open live workspace</a><a href="/account">Your account</a>')+'<label>Preview as <select id="actor">'+people.map(p=>'<option value="'+p.id+'">'+p.name+(p.id===owner?' (owner)':'')+'</option>').join('')+'</select></label></div>'+content+'</main></div>';
}
function navLink([id,label]) {
  const current = view===id ? ' aria-current="page"' : '';
  return `<a href="#${id}"${current}>${icon(id)}${label}</a>`;
}
function stat(number,label,mark,tone) {
  return '<article class="stat"><div><small>'+label+'</small><strong>'+number+'</strong></div><span class="stat-icon '+tone+'">'+icon(mark)+'</span></article>';
}
function chart() {
  return '<section class="panel chart"><div class="panel-head"><div><h2>Completed tasks</h2><p>Approved submissions against planned deadlines.</p></div><label class="sr" for="range">Chart date range</label><select id="range"><option value="7">7 days</option><option value="14">14 days</option></select></div>'+
  '<div class="legend"><span class="legend-line">Completed</span><span class="legend-line planned">Planned</span></div>'+
  '<div id="demo-progress"></div></section>';
}
function workload() {
  const members=state.members.map(person);
  const maximum=Math.max(1,...members.map(p=>state.tasks.filter(t=>t.assignee===p.id).length));
  return '<section class="panel workload"><div class="panel-head"><div><h2>Team workload</h2><p>Select a teammate or a status segment to inspect tasks.</p></div></div>'+
  '<div class="legend"><span class="dot done">Completed</span><span class="dot remaining">Open</span><span class="dot blocked">Blocked</span></div>'+
  members.map(p=>{
    const tasks=state.tasks.filter(t=>t.assignee===p.id);
    const m={total:tasks.length,done:tasks.filter(t=>t.status==='done').length,blocked:tasks.filter(t=>blocked(t,state.tasks)).length};
    return '<div class="work-row"><button class="member" data-action="work" data-id="'+p.id+'">'+avatar(p.id)+p.name+'</button><div class="bar">'+
    [['done',m.done],['remaining',m.total-m.done-m.blocked],['blocked',m.blocked]].map(([key,count])=>count?'<button class="'+key+'" style="width:'+count*100/maximum+'%" data-action="work" data-id="'+p.id+'" data-status="'+key+'" aria-label="'+p.name+', '+count+' '+key+' tasks">'+count+'</button>':'').join('')+'</div><small>'+m.total+' tasks</small></div>';
  }).join('')+'</section>';
}
function calendarPanel() {
  const year=calendar.getFullYear(), month=calendar.getMonth();
  const first=new Date(year,month,1).getDay(), count=new Date(year,month+1,0).getDate();
  let grid='<div class="cal-grid">'+['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(value=>'<span>'+value+'</span>').join('')+'<span></span>'.repeat(first);
  for(let n=1;n<=count;n++){
    const date=year+'-'+String(month+1).padStart(2,'0')+'-'+String(n).padStart(2,'0');
    const event=state.tasks.some(t=>t.due===date)||state.checkpoints.some(c=>c.due===date);
    grid+='<button class="'+(event?'marked ':'')+(date===day(0)?'today':'')+'" data-action="calendar-day" data-id="'+date+'" aria-label="'+pretty(date)+(event?', has events':'')+'">'+n+'</button>';
  }
  return '<section class="panel calendar"><h2>Project calendar</h2><div class="month"><button data-action="month" data-id="-1" aria-label="Previous month">‹</button><strong>'+calendar.toLocaleDateString('en',{month:'long',year:'numeric'})+'</strong><button data-action="month" data-id="1" aria-label="Next month">›</button></div>'+grid+'</div></section>';
}
function overview() {
  const m=metrics(state.tasks);
  const recent=state.tasks.flatMap(task=>(task.submissions||[]).map(entry=>({task,entry})))
    .sort((a,b)=>b.entry.at.localeCompare(a.entry.at)).slice(0,4);
  const upcoming=state.checkpoints.filter(c=>c.due>=day(0)).sort((a,b)=>a.due.localeCompare(b.due));
  const ledger='<section class="panel ledger"><h2>Recent submissions</h2>'+
    (recent.length?recent.map(({task,entry})=>'<button class="ledger-row" data-action="task" data-id="'+esc(task.id)+'"><strong>'+esc(task.title)+'</strong><span>'+esc(person(entry.by)?.name||'Team member')+'</span><time>'+pretty(entry.at)+'</time></button>').join(''):
    '<p class="ledger-empty">Your team’s handoffs appear here when a member submits work.</p>')+'</section>';
  const agenda='<section class="panel checkpoints"><div class="panel-head"><h2>Up next</h2>'+(state.actor===owner?'<button data-action="checkpoint-edit" aria-label="Add checkpoint">'+icon('plus')+'</button>':'')+'</div>'+
    (upcoming.length?upcoming.map(c=>'<button class="checkpoint" data-action="checkpoint-edit" data-id="'+esc(c.id)+'"><time>'+pretty(c.due)+'</time><strong>'+esc(c.title)+'</strong>'+icon('next')+'</button>').join(''):'<p>No upcoming checkpoints.</p>')+'</section>';
  return '<div class="dashboard editorial"><div>'+chart()+ledger+'</div><div>'+agenda+calendarPanel()+'</div></div>'+
    '<section class="stats" aria-label="Task summary">'+stat(m.total,'Total tasks','tasks','purple')+stat(m.done,'Completed','check','sage')+stat(m.active,'In progress','clock','peach')+stat(m.blocked,'Blocked','warning','rose')+'</section>'+
    '<div class="dashboard">'+workload()+'<section class="panel"><h2>Recent activity</h2>'+(state.activity.length?state.activity.slice(0,4).map(a=>'<p class="activity">'+esc(a)+'</p>').join(''):'<p>Task updates and reviews will appear here.</p>')+'</section></div>';
}
function taskRows(tasks) {
  return tasks.length?tasks.map(t=>'<button class="task-row" data-action="task" data-id="'+t.id+'"><span><strong>'+esc(t.title)+'</strong><small>Due '+pretty(t.due)+'</small></span><span class="task-person">'+avatar(t.assignee)+(person(t.assignee)?.name||'Unassigned')+'</span><span class="pill '+(blocked(t,state.tasks)?'blocked':t.status)+'">'+(blocked(t,state.tasks)?'Blocked':statuses[t.status])+'</span><span aria-hidden="true">›</span></button>').join(''):'<p class="empty">No tasks match this view.</p>';
}
function taskList(){
  let tasks=state.tasks;
  if(view==='mine') tasks=tasks.filter(t=>t.assignee===state.actor);
  if(filter.actor) tasks=tasks.filter(t=>t.assignee===filter.actor);
  if(filter.status) tasks=tasks.filter(t=>filter.status==='blocked'?blocked(t,state.tasks):filter.status==='done'?t.status==='done':t.status!=='done'&&!blocked(t,state.tasks));
  return '<section class="panel"><div class="panel-head"><div><h2>'+ (view==='mine'?'Assigned to you':'Project tasks')+'</h2><p>Open a task to update progress or review a submission.</p></div>'+(state.actor===owner?'<button class="primary" data-action="edit-task">＋ Add task</button>':'')+'</div>'+
  (filter.actor?'<button data-action="clear-filter">Clear filter: '+person(filter.actor).name+(filter.status?' / '+filter.status:'')+' ×</button>':'')+taskRows(tasks)+'</section>';
}
function currentTimeline(){
  const days=Array.from({length:10},(_,i)=>day(i-4));
  return '<section class="panel"><h2>Project timeline</h2><p>Due dates by teammate and checkpoints.</p><div class="table-wrap"><table><thead><tr><th>Teammate</th>'+days.map(d=>'<th>'+pretty(d)+'</th>').join('')+'</tr></thead><tbody>'+state.members.map(id=>'<tr><th>'+person(id).name+'</th>'+days.map(d=>'<td>'+state.tasks.filter(t=>t.assignee===id&&t.due===d).map(t=>'<button data-action="task" data-id="'+t.id+'">'+esc(t.title)+'</button>').join('')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div></section>';
}
function community(){
  const friends=state.requests.filter(r=>r.status==='accepted'&&(r.from===state.actor||r.to===state.actor));
  const entries=(view==='friends'?state.requests:state.invites).filter(r=>r.to===state.actor||r.from===state.actor);
  return '<section class="panel"><div class="panel-head"><div><h2>'+names[view]+'</h2><p>'+ (view==='friends'?'Find a student by their Account ID.':'Accept project invitations addressed to this account.')+'</p></div>'+
  (view==='friends'?'<button class="primary" data-action="friend">＋ Add friend</button>':'')+'</div>'+
  (view==='friends'&&friends.length?'<p>Friends: '+friends.map(f=>person(f.from===state.actor?f.to:f.from).name).join(', ')+'</p>':'')+
  (entries.length?entries.map(r=>'<div class="request"><strong>'+person(r.from).name+' → '+person(r.to).name+'</strong><span>'+esc(r.status)+'</span>'+
  (r.to===state.actor&&r.status==='pending'?'<button data-action="respond" data-mode="'+view+'" data-id="'+r.id+'" data-value="accepted">Accept</button><button data-action="respond" data-mode="'+view+'" data-id="'+r.id+'" data-value="declined">Decline</button>':'')+'</div>').join(''):'<p class="empty">Nothing here yet.</p>')+'</section>';
}
const checkpointLabels=['No checkpoint','Tuesday','Wednesday morning','Thursday morning','Friday'];
const exhibitDays=['Monday','Tuesday','Wednesday','Thursday','Friday'];

function exhibitDisplay(events){
  const rails=['API','Frontend','QA'].map(name=>events.find(event=>event[0]===name));
  return `<figure class="instrument" data-exhibit-display>
    <div class="instrument-stage"><div class="plinth"><div class="rails">
    ${rails.map(([name,,start,length])=>`<div class="machine-row"><span>${name}</span><div class="machine-track"><i style="--start:${start};--length:${length}"></i></div></div>`).join('')}
    <div class="travel"><div class="crossbar" aria-hidden="true"><i></i></div>
    <input class="hardware-range" id="exhibit-marker" type="range" min="0" max="4" step="1" aria-label="Move integration checkpoint" aria-describedby="handle-hint"></div></div>
    <div class="ruler" aria-hidden="true"><div>${['Off','Tue','Wed','Thu','Fri'].map(d=>'<span>'+d+'</span>').join('')}</div></div></div></div>
    <div class="handle-hint" id="handle-hint">Drag the brass handle</div>
    <figcaption><output id="marker-date" for="exhibit-marker"></output><span id="exhibit-result"></span></figcaption></figure>`;
}
function updateCheckpoint(){
  const marker=$('#exhibit-marker');
  if(!marker)return;
  const caught=checkpoint===3;
  const display=marker.closest('[data-exhibit-display]');
  display.dataset.caught=String(caught);
  display.dataset.marker=String(checkpoint!==0);
  display.style.setProperty('--marker-position',(10+checkpoint*20)+'%');
  marker.value=checkpoint;
  marker.setAttribute('aria-valuetext',checkpointLabels[checkpoint]);
  $('#marker-date').textContent=checkpointLabels[checkpoint];
  $('#checkpoint').value=checkpoint;
  $('#exhibit-result').textContent=caught?'Mismatch caught before rehearsal':checkpoint===0?'No checkpoint scheduled':checkpoint<3?'Check passes before the API changes':'Mismatch surfaces at rehearsal';
  $('#checkpoint-outcome').textContent=replayOutcome(checkpoint);
  $('.replay-grid').classList.toggle('caught',caught);
}
function updateReplay(){
  const scrubber=$('#replay-day');
  if(!scrubber)return;
  scrubber.value=replayDay;
  scrubber.setAttribute('aria-valuetext',exhibitDays[replayDay]);
  document.querySelectorAll('[data-replay-day]').forEach((label,index)=>label.classList.toggle('selected',index===replayDay));
  document.querySelectorAll('[data-replay-start]').forEach(event=>event.classList.toggle('faded',Number(event.dataset.replayStart)>replayDay));
  $('[data-action="play"]').innerHTML=icon(timer?'pause':'play')+(timer?'Pause replay':'Play replay');
}
function museum(){
  const events=[['Frontend','Build with the v1 sample',0,2],['API','Response changes to v2',2,1],['Seed data','Prepare sample data',1,2],['QA','Rehearse the demo',3,2]];
  return `<div class="museum"><header><a class="brand" href="#museum">${museumMark}<span>Group Project<br>Museum</span></a></header>
    <main id="content"><section class="museum-hero landing-intro"><h1>Turn team projects into portfolio exhibits</h1><p>Assign work, review submissions, and share what each teammate contributed.</p><div class="landing-actions"><a class="primary" href="#overview">Try sample project</a>${location.protocol==='file:'?'':'<a class="landing-secondary" href="/workspace">Open workspace</a><a class="landing-sample" href="/exhibit?sample=1">View a sample exhibit</a>'}</div></section>
    <div class="museum-hero"><div class="exhibit-intro"><div class="catalogue">Exhibit 01 / Team handoffs</div><h2>The missed handoff</h2><p>Replay the API change that split the team's timeline.</p></div>${exhibitDisplay(events)}</div>
    <div class="exhibit-actions"><button class="primary" data-action="play"></button><button data-action="reset">Reset</button></div>`+
  '<section class="panel replay"><div class="panel-head"><div><h2>Project replay</h2><p>Wednesday changes the API. Thursday is rehearsal.</p></div><label>Checkpoint <select id="checkpoint">'+checkpointLabels.map((label,i)=>'<option value="'+i+'">'+label+'</option>').join('')+'</select></label></div>'+
  '<p class="replay-scroll-hint">Scroll the timeline to see all five days.</p><div class="table-wrap replay-scroll" tabindex="0" role="region" aria-label="Project replay timeline"><div class="replay-grid"><span></span>'+exhibitDays.map(day=>'<strong data-replay-day>'+day+'</strong>').join('')+
  events.map(([label,event,start,length],i)=>'<strong style="grid-row:'+(i+2)+';grid-column:1">'+label+'</strong><span data-replay-start="'+start+'" class="replay-event '+(i<2?'mismatch':'')+'" style="grid-row:'+(i+2)+';grid-column:'+(start+2)+' / span '+length+'">'+event+'</span>').join('')+'</div></div>'+
  '<label class="scrub">Replay day <input id="replay-day" type="range" min="0" max="4" value="'+replayDay+'"></label><div class="outcome"><strong>Checkpoint outcome</strong><p id="checkpoint-outcome"></p></div></section></main></div>';
}
function render(){
  view=location.hash.slice(1)||'museum';
  if(!names[view]&&view!=='museum') view='overview';
  pageTitle=view==='overview'?'Overview':names[view];
  document.documentElement.dataset.theme=state.theme;
  const views={overview, timeline:currentTimeline,tasks:taskList,mine:taskList,friends:community,invitations:community};
  const isMember=state.members.includes(state.actor);
  const isPersonal=['friends','invitations'].includes(view);
  $('#app').innerHTML=view==='museum'?museum():shell(isMember||isPersonal?views[view]():
    '<section class="panel"><h2>No project access</h2><p>Accept a project invitation to open the workspace.</p><p><a href="#invitations">Open invitations</a></p></section>');
  const graph = $('#demo-progress');
  if (graph) {
    const days = Array.from({length: range}, (_, i) => day(i - range + 5));
    renderProgressChart(graph, progress(state.tasks, days), state.tasks.length, pretty, point => {
      modal(pretty(point.date), '<h3>Due that day</h3>' + taskRows(state.tasks.filter(t => t.due === point.date)) +
        '<h3>Completed that day</h3>' + taskRows(state.tasks.filter(t => t.completedAt?.slice(0,10) === point.date)));
    });
  }
  for(const [id,val] of [['theme',state.theme],['actor',state.actor],['range',range],['checkpoint',checkpoint]]) if($('#'+id)) $('#'+id).value=val;
  if(view==='museum'){updateCheckpoint();updateReplay();}
}
function modal(title, content){
  const dialog=$('#dialog');
  dialog.setAttribute('aria-labelledby','dialog-heading');
  dialog.innerHTML='<div class="modal-title"><h2 id="dialog-heading">'+esc(title)+'</h2><button data-action="close" aria-label="Close">×</button></div>'+content;
  if(!dialog.open) dialog.showModal();
}
function form(kind,id,fields,label){
 return '<form data-form="'+kind+'" data-id="'+(id||'')+'">'+fields+'<p class="error" role="alert"></p><button class="primary">'+label+'</button></form>';
}
const field=(label,name,value='',type='text',required=true)=>'<label>'+label+'<input name="'+name+'" type="'+type+'" '+(required?'required ':'')+'value="'+esc(value)+'"></label>';
const opts=(name,label,items,selected)=>'<label>'+label+'<select name="'+name+'">'+items.map(([id,display])=>'<option value="'+id+'" '+(id===selected?'selected':'')+'>'+esc(display)+'</option>').join('')+'</select></label>';
function showTask(id){
  const t=state.tasks.find(x=>x.id===id); if(!t)return;
  const mine=t.assignee===state.actor;
  const action=state.actor===owner;
  const dependency=state.tasks.find(x=>x.id===t.dependency);
  modal(t.title,'<p><strong>'+statuses[t.status]+'</strong> · '+(person(t.assignee)?.name||'Unassigned')+' · Due '+pretty(t.due)+'</p><p>'+esc(t.criteria)+'</p>'+
  (dependency?'<p>Depends on <strong>'+esc(dependency.title)+'</strong></p>':'')+(t.blocker||t.feedback?'<p class="outcome">'+esc(t.status==='changes'?t.feedback:t.blocker||t.feedback)+'</p>':'')+
  (t.submissions.length?'<h3>Submissions</h3>'+[...t.submissions].reverse().map(s=>'<div class="submission"><a href="'+esc(s.url)+'" target="_blank" rel="noopener noreferrer">Open submitted work ↗</a><p>'+esc(s.note)+'</p><small>'+person(s.by).name+' · '+pretty(s.at)+'</small></div>').join(''):'')+
  '<div class="modal-actions">'+(mine&&['todo','blocked','changes'].includes(t.status)?'<button data-action="transition" data-mode="start" data-id="'+id+'">Start work</button>':'')+
  (mine&&['todo','active','changes'].includes(t.status)?'<button data-action="action-form" data-mode="block" data-id="'+id+'">Report blocker</button><button class="primary" data-action="action-form" data-mode="submit" data-id="'+id+'">Submit work</button>':'')+
  (action&&t.status==='review'?'<button data-action="action-form" data-mode="changes" data-id="'+id+'">Request changes</button><button class="primary" data-action="transition" data-mode="approve" data-id="'+id+'">Approve</button>':'')+
  (action?'<button data-action="edit-task" data-id="'+id+'">Edit task</button>':'')+'</div>');
}
function transition(id,action,data){
  const index=state.tasks.findIndex(t=>t.id===id);
  const t=taskAction(state.tasks[index],state.actor,owner,action,data);
  state.tasks[index]=t;
  state.activity.unshift(person(state.actor).name+' · '+statuses[t.status]+' · '+t.title);
  if(action==='submit') notify(owner,'Ready for review: '+t.title,id);
  if(['approve','changes'].includes(action)) notify(t.assignee,statuses[t.status]+': '+t.title,id);
  save(); render(); showTask(id); say(statuses[t.status]);
}
function switchTasks(actor,status){
  filter={actor,status};
  if(location.hash==='#tasks') render();
  else location.hash='tasks';
}
document.addEventListener('click', event=>{
 const el=event.target.closest('[data-action]'); if(!el)return;
 const {action,id,mode,status,value}=el.dataset;
 if(action==='close') $('#dialog').close();
 if(action==='task') showTask(id);
 if(action==='submit-picker'){
   const eligible=state.tasks.filter(task=>task.assignee===state.actor&&['todo','active','changes'].includes(task.status));
   modal('Submit work',eligible.length?'<p>Choose the task you are handing off.</p>'+eligible.map(task=>'<button class="notice" data-action="action-form" data-mode="submit" data-id="'+esc(task.id)+'">'+esc(task.title)+'</button>').join(''):'<p>You have no assigned tasks ready for submission.</p>');
 }
 if(action==='work') switchTasks(id,status);
 if(action==='clear-filter'){filter={};render();}
 if(action==='calendar-day') modal(pretty(id),'<h3>Deadlines</h3>'+taskRows(state.tasks.filter(t=>t.due===id))+'<h3>Checkpoints</h3>'+state.checkpoints.filter(c=>c.due===id).map(c=>'<button data-action="checkpoint-edit" data-id="'+c.id+'">'+esc(c.title)+'</button>').join(''));
 if(action==='month'){calendar=new Date(calendar.getFullYear(),calendar.getMonth()+Number(id),1);render();}
 if(action==='edit-task'&&state.actor===owner){
   const t=state.tasks.find(x=>x.id===id)||{};
   modal(id?'Edit task':'Add task',form(action,id,field('Task name','title',t.title)+field('Due date','due',t.due||day(1),'date')+opts('assignee','Assignee',[['','Unassigned'],...state.members.map(id=>[id,person(id).name])],t.assignee)+opts('dependency','Depends on',[['','None'],...state.tasks.filter(x=>x.id!==id).map(x=>[x.id,x.title])],t.dependency)+field('Acceptance criteria','criteria',t.criteria),'Save task'));
 }
 if(action==='checkpoint-edit'){
   const c=state.checkpoints.find(x=>x.id===id)||{};
   modal(c.title||'Add checkpoint',state.actor===owner?form(action,id,field('Checkpoint name','title',c.title)+field('Date','due',c.due||day(1),'date'),'Save checkpoint'):'<p>'+pretty(c.due)+'</p>');
 }
 if(action==='invite'&&state.actor===owner||action==='friend'){
   const examples=people.filter(p=>p.id!==state.actor).map(p=>p.name+': '+p.code).join(' · ');
   modal(action==='invite'?'Invite teammate':'Add friend','<p>Use a demo Account ID. '+examples+'</p>'+form(action,null,field('Account ID','code'),'Send '+(action==='invite'?'invitation':'request')));
 }
 if(action==='respond'){
   const list=mode==='friends'?state.requests:state.invites;
   const r=list.find(x=>x.id===id&&x.to===state.actor&&x.status==='pending');
   if(!r)return;
   r.status=value;
   if(mode==='invitations'&&value==='accepted'&&!state.members.includes(r.to)) state.members.push(r.to);
   notify(r.from,person(r.to).name+' '+value+' your '+(mode==='friends'?'friend request':'project invitation'));
   save(); render();
 }
 if(action==='transition'){
   try {transition(id,mode,{})} catch(error){say(error.message);}
 }
 if(action==='action-form'){
   const heading={block:'Report blocker',submit:'Submit work',changes:'Request changes'}[mode];
   modal(heading,form(mode,id,(mode==='submit'?field('Submission URL','url','','url'):'')+field(mode==='submit'?'Handoff note':'Details','note'),heading));
 }
 if(action==='notifications'){
   const notices=state.notices.filter(n=>n.to===state.actor);
   modal('Notifications',notices.length?notices.map(n=>n.taskId?'<button class="notice" data-action="task" data-id="'+n.taskId+'">'+esc(n.title)+'</button>':'<p>'+esc(n.title)+'</p>').join(''):'<p>You’re all caught up.</p>');
   notices.forEach(n=>{n.read=true}); save(); render();
 }
 if(action==='copy') navigator.clipboard?.writeText(person(state.actor).code).then(()=>say('Account ID copied.')).catch(()=>say('Select the Account ID to copy it.'));
 if(action==='play'){
   if(timer){clearInterval(timer);timer=null;}
   else {
     replayDay=0;
     timer=setInterval(()=>{replayDay++; if(replayDay>=4){clearInterval(timer);timer=null;}updateReplay();},750);
   }
   updateReplay();
 }
 if(action==='reset'){clearInterval(timer);timer=null;checkpoint=3;replayDay=4;updateCheckpoint();updateReplay();}
});
document.addEventListener('submit',event=>{
 const f=event.target.closest('[data-form]');if(!f)return;
 event.preventDefault();
 const data=Object.fromEntries(new FormData(f));
 const {form:kind,id}=f.dataset;
 try{
   if(['submit','block','changes'].includes(kind)){transition(id,kind,data);return;}
   if(kind==='edit-task'&&state.actor===owner){
     const existing=state.tasks.find(t=>t.id===id);
     const seen=new Set([id]);
     let next=data.dependency;
     while(next){if(seen.has(next))throw new Error('Dependencies cannot form a cycle.');seen.add(next);next=state.tasks.find(t=>t.id===next)?.dependency;}
     const task={id:crypto.randomUUID(),status:'todo',submissions:[],createdAt:day(0),...existing,...data, title:data.title.trim(),criteria:data.criteria.trim()};
     if(!task.title||!task.criteria)throw new Error('Enter a task name and acceptance criteria.');
     if(existing) state.tasks[state.tasks.indexOf(existing)]=task;
     else state.tasks.push(task);
     if(task.assignee&&task.assignee!==existing?.assignee)notify(task.assignee,'Assigned to you: '+task.title,task.id);
     state.activity.unshift(person(state.actor).name+' · '+(existing?'Updated':'Created')+' · '+task.title);
   }
   if(kind==='checkpoint-edit'&&state.actor===owner){
     const existing=state.checkpoints.find(c=>c.id===id);
     if(!data.title.trim())throw new Error('Enter a checkpoint name.');
     if(existing) Object.assign(existing,data);
     else state.checkpoints.push({id:crypto.randomUUID(),...data});
   }
   if(kind==='friend'||kind==='invite'&&state.actor===owner){
     const target=people.find(p=>p.code===data.code.trim().toUpperCase()&&p.id!==state.actor);
     if(!target)throw new Error('No eligible account matches that ID.');
     const list=kind==='friend'?state.requests:state.invites;
     if(kind==='invite'&&state.members.includes(target.id))throw new Error('This student is already a project member.');
     if(list.some(r=>['pending','accepted'].includes(r.status)&&((r.from===state.actor&&r.to===target.id)||(kind==='friend'&&r.to===state.actor&&r.from===target.id))))throw new Error('A request already exists.');
     list.push({id:crypto.randomUUID(),from:state.actor,to:target.id,status:'pending'});
     notify(target.id,person(state.actor).name+' sent a '+(kind==='friend'?'friend request':'project invitation'));
   }
   save();$('#dialog').close();render();say('Saved.');
 }catch(error){f.querySelector('.error').textContent=error.message;}
});
document.addEventListener('change',event=>{
 const {id,value}=event.target;
 if(id==='theme'){state.theme=value;save();render();}
 if(id==='actor'){state.actor=value;filter={};save();render();}
 if(id==='range'){range=Number(value);render();}
 if(id==='checkpoint'){checkpoint=Number(value);updateCheckpoint();say(replayOutcome(checkpoint));}
 if(id==='exhibit-marker')say(replayOutcome(checkpoint));
 if(id==='replay-day'){replayDay=Number(value);updateReplay();}
});
document.addEventListener('input',event=>{
 if(event.target.id!=='exhibit-marker')return;
 checkpoint=Number(event.target.value);
 updateCheckpoint();
});
window.addEventListener('hashchange',()=>{ if(timer){clearInterval(timer);timer=null;} if(location.hash!=='#tasks')filter={};render();window.scrollTo(0,0);});
scanReminders();
render();
