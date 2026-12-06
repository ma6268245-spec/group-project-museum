export const statuses = {
  todo: 'To do', active: 'In progress', blocked: 'Blocked',
  review: 'In review', changes: 'Changes requested', done: 'Completed',
};

export function replayOutcome(checkpoint) {
  if (!checkpoint) return 'No integration check. The mismatch surfaces during Thursday's rehearsal.';
  if (checkpoint < 3) return 'The check passes. The API changes on Wednesday, after this checkpoint.';
  if (checkpoint === 3) return 'Wednesday's API change is caught at the checkpoint. The team has time to fix it.';
  return 'The mismatch surfaces during Thursday's rehearsal. This checkpoint comes later.';
}

export function blocked(task, tasks) {
  return task.status === 'blocked' || (
    ['todo', 'active', 'changes'].includes(task.status) &&
    Boolean(task.dependency && tasks.some(item => item.id === task.dependency && item.status !== 'done'))
  );
}

export function metrics(tasks) {
  return {
    total: tasks.length,
    done: tasks.filter(task => task.status === 'done').length,
    active: tasks.filter(task => ['active', 'review', 'changes'].includes(task.status) && !blocked(task, tasks)).length,
    blocked: tasks.filter(task => blocked(task, tasks)).length,
  };
}

export function progress(tasks, days) {
  return days.map(date => ({
    date,
    planned: tasks.filter(task => task.due && task.due <= date).length,
    completed: tasks.filter(task => task.status === 'done' && task.completedAt && task.completedAt.slice(0, 10) <= date).length,
  }));
}

export function taskAction(task, actor, projectOwner, action, data = {}, now = new Date().toISOString()) {
  const owner = actor === projectOwner;
  const assignee = actor === task.assignee;
  if (action === 'start' && assignee && ['todo', 'blocked', 'changes'].includes(task.status)) {
    return {...task, status: 'active'};
  }
  if (action === 'block' && assignee && ['todo', 'active', 'changes'].includes(task.status) && data.note?.trim()) {
    return {...task, status: 'blocked', blocker: data.note.trim()};
  }
  if (action === 'submit' && assignee && ['todo', 'active', 'changes'].includes(task.status) && data.note?.trim()) {
    const url = new URL(data.url);
    if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Use an HTTP or HTTPS submission link.');
    const entry = {url: url.href, note: data.note.trim(), by: actor, at: now};
    return {...task, status: 'review', submissions: [...(task.submissions || []), entry]};
  }
  if (action === 'approve' && owner && task.status === 'review') {
    return {...task, status: 'done', completedAt: now};
  }
  if (action === 'changes' && owner && task.status === 'review' && data.note?.trim()) {
    return {...task, status: 'changes', feedback: data.note.trim()};
  }
  throw new Error('This task action is unavailable.');
}

export function dueReminders(tasks, now, sent, timeZone = 'Asia/Karachi') {
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone, year: 'numeric', month: '2-digit', day: '2-digit'}).format(now);
  const tomorrow = new Date(parts + 'T12:00:00Z');
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const day = tomorrow.toISOString().slice(0, 10);
  return tasks.filter(task => task.due === day && task.assignee && !['review', 'done'].includes(task.status))
    .map(task => ({key: task.id + ':' + task.assignee + ':' + day, task}))
    .filter(item => !sent.includes(item.key));
}

const encoder = new TextEncoder();

function calendarText(value) {
  return value.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n')
    .replace(/[,;]/g, character => '\\' + character)
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');
}

function fold(line) {
  let output = '';
  let bytes = 0;
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (bytes + size > 75) {
      output += '\r\n ';
      bytes = 1;
    }
    output += character;
    bytes += size;
  }
  return output;
}

export function formatProjectCalendar(projectTitle, dates, exportedAt = new Date()) {
  const stamp = exportedAt.toISOString().slice(0, 19).replace(/[-:]/g, '') + 'Z';
  const output = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Group Project Museum//Project Calendar//EN',
    'X-WR-CALNAME:' + calendarText(projectTitle),
  ];

  for (const [date, events] of [...dates].sort(([a], [b]) => a.localeCompare(b))) {
    for (const event of events) {
      output.push(
        'BEGIN:VEVENT', 'UID:' + event.calendarId + '@group-project-museum',
        'DTSTAMP:' + stamp, 'DTSTART;VALUE=DATE:' + date.replaceAll('-', ''),
        'SUMMARY:' + calendarText(event.title), 'DESCRIPTION:' + calendarText(event.kind),
        'TRANSP:TRANSPARENT', 'END:VEVENT',
      );
    }
  }
  return output.map(fold).join('\r\n') + '\r\nEND:VCALENDAR\r\n';
}
