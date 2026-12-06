import {test} from 'node:test';
import assert from 'node:assert/strict';
import {replayOutcome,metrics,taskAction,dueReminders,progress} from '../public/domain.js';

test('replay distinguishes a check before the API change from a catch before rehearsal',()=>{
  assert.match(replayOutcome(2),/passes/);
  assert.match(replayOutcome(3),/caught/);
  assert.match(replayOutcome(4),/later/);
});

test('a dependency blocks work until its prerequisite is complete',()=>{
  const tasks=[{id:'api',status:'active'},{id:'web',status:'todo',dependency:'api'}];
  assert.equal(metrics(tasks).blocked,1);
  tasks[0].status='done';
  assert.equal(metrics(tasks).blocked,0);
});

test('only the assignee can submit, only owner can review, and resubmission keeps history',()=>{
  const now='2026-12-04T08:00:00Z';
  const initial={id:'t1',assignee:'sara',status:'active',due:'2026-12-04',submissions:[]};
  const handoff={url:'https://example.com/',note:'Check the mobile view.'};
  assert.throws(()=>taskAction(initial,'hamza','owner','submit',handoff),/unavailable/);
  assert.throws(()=>taskAction(initial,'sara','owner','submit',{...handoff,url:'javascript:alert(1)'}),/HTTPS/);
  const submitted=taskAction(initial,'sara','owner','submit',handoff,now);
  assert.throws(()=>taskAction(submitted,'sara','owner','approve'),/unavailable/);
  const returned=taskAction(submitted,'owner','owner','changes',{note:'Repair the chart legend.'});
  const resubmitted=taskAction(returned,'sara','owner','submit',handoff,now);
  assert.equal(resubmitted.submissions.length,2);
  const approved=taskAction(resubmitted,'owner','owner','approve',{},now);
  assert.equal(approved.completedAt,now);
  assert.deepEqual(progress([approved],['2026-12-03','2026-12-04']).map(p=>p.completed),[0,1]);
});

test('reminders exclude review and completed work and deduplicate across scans',()=>{
  const date=new Date('2026-12-04T21:01:00Z');
  const open={id:'t1',assignee:'sara',due:'2026-12-06',status:'active'};
  const tasks=[open,{...open,id:'t2',status:'review'},{...open,id:'t3',status:'done'}];
  const first=dueReminders(tasks,date,[]);
  assert.equal(first.length,1);
  assert.deepEqual(dueReminders(tasks,date,[first[0].key]),[]);
});
