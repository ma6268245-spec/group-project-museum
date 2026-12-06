import { replayOutcome } from './domain.js';

const $ = selector => document.querySelector(selector);
const museumMark = '<span class="museum-mark" aria-hidden="true"><i></i><i></i><i></i></span>';
const playPath = '<path d="m8 5 11 7-11 7V5Z"/>';
const pausePath = '<path d="M9 5v14m6-14v14"/>';
const icon = name => '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (name === 'pause' ? pausePath : playPath) + '</svg>';
let checkpoint = 3;
let replayDay = 4;
let timer;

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
  const events=[['Frontend','Build with the v1 response',0,2],['API','Response changes to v2',2,1],['Seed data','Prepare test data',1,2],['QA','Rehearse the presentation',3,2]];
  return `<div class="museum"><header><a class="brand" href="#museum">${museumMark}<span>Group Project<br>Museum</span></a></header>
    <main id="content"><section class="museum-hero landing-intro"><h1>Turn team projects into portfolio exhibits</h1><p>Assign work, review submissions, and share what each teammate contributed.</p><div class="landing-actions"><a class="primary" href="/workspace">Open workspace</a></div></section>
    <div class="museum-hero"><div class="exhibit-intro"><div class="catalogue">Exhibit 01 / Team handoffs</div><h2>The missed handoff</h2><p>Replay the API change that split the team's timeline.</p></div>${exhibitDisplay(events)}</div>
    <div class="exhibit-actions"><button class="primary" data-action="play"></button><button data-action="reset">Reset</button></div>`+
  '<section class="panel replay"><div class="panel-head"><div><h2>Project replay</h2><p>Wednesday changes the API. Thursday is rehearsal.</p></div><label>Checkpoint <select id="checkpoint">'+checkpointLabels.map((label,i)=>'<option value="'+i+'">'+label+'</option>').join('')+'</select></label></div>'+
  '<p class="replay-scroll-hint">Scroll the timeline to see all five days.</p><div class="table-wrap replay-scroll" tabindex="0" role="region" aria-label="Project replay timeline"><div class="replay-grid"><span></span>'+exhibitDays.map(day=>'<strong data-replay-day>'+day+'</strong>').join('')+
  events.map(([label,event,start,length],i)=>'<strong style="grid-row:'+(i+2)+';grid-column:1">'+label+'</strong><span data-replay-start="'+start+'" class="replay-event '+(i<2?'mismatch':'')+'" style="grid-row:'+(i+2)+';grid-column:'+(start+2)+' / span '+length+'">'+event+'</span>').join('')+'</div></div>'+
  '<label class="scrub">Replay day <input id="replay-day" type="range" min="0" max="4" value="'+replayDay+'"></label><div class="outcome"><strong>Checkpoint outcome</strong><p id="checkpoint-outcome"></p></div></section></main></div>';
}

$('#app').innerHTML = museum();
updateCheckpoint();
updateReplay();

$('#exhibit-marker').addEventListener('input', event => {
  checkpoint = Number(event.target.value);
  updateCheckpoint();
});
$('#checkpoint').addEventListener('change', event => {
  checkpoint = Number(event.target.value);
  updateCheckpoint();
});
$('#replay-day').addEventListener('input', event => {
  replayDay = Number(event.target.value);
  updateReplay();
});
$('[data-action="play"]').addEventListener('click', () => {
  if (timer) {
    clearInterval(timer);
    timer = null;
  } else {
    replayDay = 0;
    timer = setInterval(() => {
      replayDay++;
      if (replayDay >= 4) {
        clearInterval(timer);
        timer = null;
      }
      updateReplay();
    }, 750);
  }
  updateReplay();
});
$('[data-action="reset"]').addEventListener('click', () => {
  clearInterval(timer);
  timer = null;
  checkpoint = 3;
  replayDay = 4;
  updateCheckpoint();
  updateReplay();
});
