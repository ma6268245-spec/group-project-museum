import { renderProgressChart } from './progress-chart.js';
import { formatProjectCalendar, metrics, progress, statuses } from './domain.js';
import { renderExhibitCards } from './exhibit-content.js';

const $ = selector => document.querySelector(selector);
const status = $('#workspace-status');
const errorMessage = $('#workspace-error');
const content = $('#workspace-content');
const refresh = $('#refresh-workspace');
const projectPicker = $('#active-project');
const pageTitle = $('#workspace-page-title');
const motion = $('#gallery-motion');
const motionVideo = $('#gallery-motion-video');
const motionToggle = $('#gallery-motion-toggle');
const motionPreference = matchMedia('(min-width: 1081px) and (prefers-reduced-motion: no-preference)');
let motionPaused = false;
const pages = {
  overview: 'Project overview', 'my-tasks': 'My Tasks', calendar: 'Project deadlines', timeline: 'Project activity', exhibit: 'Project exhibit',
  projects: 'Projects', friends: 'Friends', invitations: 'Project invitations',
};
let client;
let busy = false;
let signedInUserId;
let myTasksFilter = 'all';
let projectTaskFilters = {projectId: null, query: '', status: 'all'};
let activeProjectId;
let projects = [];
let chartRange = 7;
let calendarProjectId;
let timelineFilter = 'all';
let calendarMonth;
let calendarDay;
let currentPage;
let taskProject;
let projectTasks = [];
let focusedTaskId;
const taskDialog = $('#focused-task');
const workspaceMenu = $('#workspace-menu');
workspaceMenu.addEventListener('click', () => {
  workspaceMenu.setAttribute('aria-expanded', String(workspaceMenu.getAttribute('aria-expanded') === 'false'));
});
$('#workspace-navigation').addEventListener('click', event => {
  if (event.target.closest('a')) workspaceMenu.setAttribute('aria-expanded', 'false');
});
taskDialog.addEventListener('close', () => { focusedTaskId = null; });
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const dayFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthFormat = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
const workspaceDate = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Karachi',
});

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, action) {
  const node = element('button', text);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

function syncHeaderMotion() {
  motion.hidden = currentPage !== 'overview' || content.hidden;
  motionToggle.hidden = !motionPreference.matches;
  if (motion.hidden || motionPaused || !motionPreference.matches || document.hidden) {
    motionVideo.pause();
    if (!motionPreference.matches && motionVideo.hasAttribute('src')) {
      motionVideo.removeAttribute('src');
      motionVideo.load();
    }
    return;
  }
  if (!motionVideo.hasAttribute('src')) motionVideo.src = '/gallery-motion.mp4';
  motionVideo.play().catch(() => {
    motionToggle.textContent = 'Play animation';
  });
}

motionToggle.addEventListener('click', () => {
  motionPaused = !motionVideo.paused;
  syncHeaderMotion();
});
motionVideo.addEventListener('playing', () => { motionToggle.textContent = 'Pause animation'; });
motionVideo.addEventListener('pause', () => { motionToggle.textContent = 'Play animation'; });
motionPreference.addEventListener('change', syncHeaderMotion);
document.addEventListener('visibilitychange', syncHeaderMotion);

function showPage(page, focus = false) {
  if (!Object.hasOwn(pages, page)) page = 'overview';
  if (page === currentPage) return;
  currentPage = page;
  document.body.dataset.workspaceView = page;
  workspaceMenu.setAttribute('aria-expanded', 'false');
  syncHeaderMotion();
  pageTitle.textContent = pages[page];
  for (const view of document.querySelectorAll('[data-workspace-page]')) {
    view.toggleAttribute('data-active', view.dataset.workspacePage === page);
  }
  for (const link of document.querySelectorAll('.sidebar nav a')) {
    if (link.hash === '#' + page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (focus) {
    pageTitle.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

function navigate(page) {
  showPage(page, true);
  location.hash = page;
}

function syncProjectPicker() {
  const project = projects.find(item => item.id === activeProjectId);
  projectPicker.value = project?.id || '';
  $('#project-context').textContent = project ? project.title + ' / Team workspace' : 'Team workspace';
  $('#overview-empty').hidden = Boolean(project);
  $('#calendar-empty').hidden = Boolean(project);
  $('#timeline-empty').hidden = Boolean(project);
  $('#exhibit-empty').hidden = Boolean(project);
}

function actions(handler) {
  const row = element('div', '', 'modal-actions');
  row.append(button('Accept', () => handler(true)), button('Decline', () => handler(false)));
  return row;
}

async function rpc(name, args) {
  const { data, error } = await client.rpc(name, args);
  if (error) throw error;
  return data;
}

async function run(operation, success) {
  if (busy) return;
  busy = true;
  const feedback = taskDialog.open ? $('#focused-task-status') : status;
  const errorOutput = taskDialog.open ? $('#focused-task-error') : errorMessage;
  errorOutput.textContent = '';
  feedback.textContent = 'Working…';
  try {
    await operation();
    feedback.textContent = success;
  } catch (error) {
    feedback.textContent = '';
    errorOutput.textContent = error.code === 'PGRST202'
      ? 'The database migration for this workspace feature still needs to be applied.'
      : error.message || 'The workspace could not be updated.';
    errorOutput.focus();
  } finally {
    busy = false;
  }
}

function mutate(name, args, success, form, afterSave) {
  return run(async () => {
    await rpc(name, args);
    afterSave?.();
    form?.reset();
    try {
      await loadWorkspace();
    } catch {
      const target = taskDialog.open ? $('#focused-task-error') : errorMessage;
      target.textContent = 'Your change was saved. Use Refresh workspace to reload the lists.';
    }
  }, success);
}

function bindForm(form, name, args, success, afterSave) {
  form.addEventListener('submit', event => {
    event.preventDefault();
    const fields = new FormData(form);
    mutate(name, args(fields), success, form, () => afterSave?.(fields));
  });
}

function renderList(selector, records, renderRow, empty) {
  const children = records.length ? records.map(renderRow) : [element('p', empty)];
  $(selector).replaceChildren(...children);
}

function projectRow(project) {
  const row = element('article', '', 'workspace-entry');
  row.append(element('h3', project.title));
  if (project.deadline) {
    const deadline = new Date(project.deadline + 'T12:00:00Z');
    row.append(element('p', 'Due ' + dateFormat.format(deadline)));
  }
  const members = element('ul', '', 'workspace-members');
  for (const member of project.members ?? []) {
    members.append(element('li', member.name + (member.owner ? ' (owner)' : '')));
  }
  row.append(members);
  if (project.owner) {
    row.append(editProjectDetails(project));
    const form = element('form', '', 'workspace-form');
    const label = element('label', 'Teammate’s Account ID');
    const input = element('input');
    Object.assign(input, { name: 'accountId', required: true, maxLength: 16, placeholder: 'GPM-…', spellcheck: false });
    input.id = 'invite-' + project.id;
    const submit = element('button', 'Invite teammate', 'primary');
    label.append(input);
    form.append(label, submit, button('Copy my Account ID', copyWorkspaceId));
    bindForm(form, 'send_museum_project_invite', fields => ({
      target_project_id: project.id, target_account_id: fields.get('accountId'),
    }), 'Project invitation sent.');
    row.append(form);
  }
  const open = button('View tasks', () => run(async () => {
    activeProjectId = project.id;
    syncProjectPicker();
    navigate('projects');
    await loadTasks();
    $('#task-heading').focus();
  }, ''));
  open.setAttribute('aria-label', 'View tasks for ' + project.title);
  open.setAttribute('aria-controls', 'project-tasks');
  row.append(open);
  return row;
}

function inputField(name, label, input) {
  const field = element('label', label);
  input.name = name;
  input.required = true;
  field.append(input);
  return field;
}

function editProjectDetails(project) {
  const drawer = element('details', '', 'task-drawer');
  const form = element('form', '', 'workspace-form');
  const name = element('input');
  name.maxLength = 150;
  name.value = project.title;
  const deadline = element('input');
  Object.assign(deadline, {type: 'date', name: 'deadline', value: project.deadline || ''});
  const deadlineLabel = element('label', 'Project deadline (optional)');
  deadlineLabel.append(deadline);
  form.append(inputField('title', 'Project name', name), deadlineLabel, element('button', 'Save project', 'primary'));
  bindForm(form, 'edit_museum_project', values => ({
    target_project_id: project.id,
    project_title: values.get('title'),
    project_deadline: values.get('deadline') || null,
    previous_title: project.title,
    previous_deadline: project.deadline || null,
  }), 'Project settings saved.');
  drawer.append(element('summary', 'Edit project settings'), form);
  return drawer;
}

function taskDetailsFields(task) {
  const title = element('input');
  title.maxLength = 150;
  title.value = task?.title ?? '';
  const due = element('input');
  due.type = 'date';
  due.value = task?.due ?? '';
  const criteria = element('textarea');
  criteria.maxLength = 2000;
  criteria.rows = 2;
  criteria.value = task?.criteria ?? '';
  return {
    title: inputField('title', 'Task title', title),
    due: inputField('due', 'Due date', due),
    criteria: inputField('criteria', 'Acceptance criteria', criteria),
  };
}

function assignmentForm(project, members) {
  const form = element('form', '', 'workspace-form task-form');
  const {title, due, criteria} = taskDetailsFields();
  const assignee = element('select');
  const placeholder = element('option', 'Choose a teammate');
  Object.assign(placeholder, { value: '', disabled: true, selected: true });
  assignee.append(placeholder);
  for (const member of members) {
    const option = element('option', member.name + ' · ' + member.account_id);
    option.value = member.id;
    assignee.append(option);
  }
  form.append(
    title,
    due,
    inputField('assignee', 'Assign to', assignee),
    criteria,
    element('button', 'Assign task', 'primary'),
  );
  bindForm(form, 'assign_museum_task', fields => ({
    target_project_id: project.id,
    task_title: fields.get('title'),
    task_criteria: fields.get('criteria'),
    due_date: fields.get('due'),
    assignee: fields.get('assignee'),
  }), 'Task assigned.');
  return form;
}

function editTaskDetails(task) {
  const drawer = element('details', '', 'task-drawer');
  const form = element('form', '', 'workspace-form task-form');
  const {title, due, criteria} = taskDetailsFields(task);
  form.append(title, due, criteria, element('button', 'Save changes', 'primary'));
  bindForm(form, 'edit_museum_task', fields => ({
    target_task_id: task.id,
    task_title: fields.get('title'),
    task_criteria: fields.get('criteria'),
    due_date: fields.get('due'),
    previous_title: task.title,
    previous_criteria: task.criteria,
    previous_due_date: task.due,
  }), 'Task details saved.');
  drawer.append(element('summary', 'Edit task details'), form);
  return drawer;
}

function taskActionPanel(task, action, title, noteLabel, success) {
  const drawer = element('details', '', 'task-drawer');
  drawer.append(element('summary', title));
  const form = element('form', '', 'workspace-form task-form');
  if (action === 'submit') {
    const url = element('input');
    url.type = 'url';
    url.maxLength = 2048;
    form.append(inputField('url', 'Work link', url));
  }
  const note = element('textarea');
  note.maxLength = 2000;
  note.rows = 2;
  form.append(inputField('note', noteLabel, note), element('button', title, 'primary'));
  bindForm(form, 'update_museum_task', fields => ({
    target_task_id: task.id, task_action: action, task_note: fields.get('note'),
    submission_url: fields.get('url'),
    expected_submission_id: action === 'changes' ? task.submissions[0].id : null,
  }), success);
  drawer.append(form);
  return drawer;
}

function submissionRow(submission) {
  const entry = element('li', '', 'task-submission');
  entry.append(element('strong', submission.author || 'Former member'));
  entry.append(element('p', submission.note));
  try {
    const url = new URL(submission.url);
    if (['https:', 'http:'].includes(url.protocol)) {
      const link = element('a', 'Open submitted work');
      Object.assign(link, { href: url.href, target: '_blank', rel: 'noopener noreferrer' });
      entry.append(link);
    }
  } catch {
    // Older records may contain links a browser cannot open.
  }
  return entry;
}

function editPrerequisites(task, project, tasks) {
  const drawer = element('details', '', 'task-drawer');
  const form = element('form', '', 'prerequisite-form');
  const choices = element('fieldset');
  choices.append(element('legend', 'Finish these tasks first'));
  const selected = (task.prerequisites || []).map(item => item.id);
  for (const candidate of tasks) {
    if (candidate.id === task.id) continue;
    const checkbox = element('input');
    Object.assign(checkbox, {type: 'checkbox', name: 'prerequisite', value: candidate.id, checked: selected.includes(candidate.id)});
    const label = element('label');
    label.append(checkbox, element('span', candidate.title));
    choices.append(label);
  }
  form.append(choices, element('button', 'Save prerequisites', 'primary'));
  bindForm(form, 'set_museum_prerequisites', values => ({
    target_project_id: project.id, target_task_id: task.id,
    prerequisite_ids: values.getAll('prerequisite'), previous_ids: selected,
  }), 'Prerequisites saved.');
  drawer.append(element('summary', 'Edit prerequisites'), form);
  return drawer;
}

function waitsForPrerequisites(task, prerequisites) {
  return !['review', 'done'].includes(task.status) && prerequisites.some(item => item.status !== 'done');
}

const taskDisplayStatus = task => task.waiting ? 'blocked' : task.status;

function taskRow(task, project, tasks) {
  const row = element('article', '', 'workspace-entry live-task');
  const title = element('h3', task.title);
  title.id = 'task-' + task.id;
  title.tabIndex = -1;
  const assignee = task.assignee || 'Unassigned';
  const due = dateFormat.format(new Date(task.due + 'T12:00:00Z'));
  const displayStatus = taskDisplayStatus(task);
  row.append(title, element('p', assignee + ' · Due ' + due), element('span', statuses[displayStatus], 'pill ' + displayStatus));
  row.append(element('p', 'Acceptance criteria: ' + task.criteria));
  if (task.prerequisites?.length) {
    const list = element('ul', '', 'task-prerequisites');
    for (const prerequisite of task.prerequisites) {
      list.append(element('li', prerequisite.title + ' (' + statuses[prerequisite.status] + ')'));
    }
    row.append(element('p', task.waiting ? 'Waiting for prerequisites' : 'Prerequisites'), list);
  }
  if (project.owner) {
    row.append(editTaskDetails(task));
    if (!['review', 'done'].includes(task.status) && tasks.length > 1) row.append(editPrerequisites(task, project, tasks));
  }
  if (task.blocker) row.append(element('p', 'Blocker: ' + task.blocker));
  if (task.feedback) row.append(element('p', 'Review feedback: ' + task.feedback));
  if (task.submissions.length) {
    const history = element('details', '', 'task-drawer');
    history.open = task.status === 'review';
    const entries = element('ol', '', 'task-submissions');
    entries.append(...task.submissions.map(submissionRow));
    history.append(element('summary', 'Submission history (' + task.submissions.length + ')'), entries);
    row.append(history);
  }
  if (task.mine && !task.waiting && ['todo', 'blocked', 'changes'].includes(task.status)) {
    row.append(button('Start work', () => mutate('update_museum_task', {
      target_task_id: task.id, task_action: 'start',
    }, 'Task started.')));
  }
  if (task.mine && ['todo', 'active', 'changes'].includes(task.status)) {
    if (!task.waiting) row.append(taskActionPanel(task, 'submit', 'Submit work', 'Handoff note', 'Work submitted for review.'));
    row.append(taskActionPanel(task, 'block', 'Report blocker', 'What is blocking your work?', 'Blocker reported.'));

  }
  if (project.owner && task.status === 'review' && task.submissions.length) {
    row.append(
      button('Approve work', () => mutate('update_museum_task', {
        target_task_id: task.id, task_action: 'approve', expected_submission_id: task.submissions[0].id,
      }, 'Work approved.')),
      taskActionPanel(task, 'changes', 'Request changes', 'Review feedback', 'Changes requested.'),
    );
  }
  return row;
}

function svgNode(tag, attrs, label) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (label) node.textContent = label;
  return node;
}

function projectProgress(tasks) {
  const chart = element('section', '', 'panel chart');
  const legend = element('div', '', 'legend');
  legend.append(element('span', 'Completed', 'legend-line'), element('span', 'Planned', 'legend-line planned'));
  const rangeLabel = element('label', '', 'live-chart-range');
  const range = element('select');
  range.setAttribute('aria-label', 'Chart date range');
  for (const days of [7, 14, 30]) {
    const option = element('option', days + ' days');
    option.value = String(days);
    range.append(option);
  }
  range.value = String(chartRange);
  rangeLabel.append(range);
  const graph = element('div');
  const detail = element('p');
  detail.setAttribute('role', 'status');
  const title = element('div', '', 'panel-head');
  const intro = element('div');
  intro.append(element('h2', 'Completed tasks'), element('p', 'Approved submissions against planned deadlines.'));
  const rangeNote = element('p', '', 'chart-range-note');
  title.append(intro, rangeLabel);
  chart.append(title, rangeNote, legend, graph, detail);

  function draw() {
    const days = Array.from({ length: chartRange }, (_, i) => {
      const date = new Date(workspaceDate.format(new Date()) + 'T12:00:00Z');
      date.setUTCDate(date.getUTCDate() + i - chartRange + 5);
      return date.toISOString().slice(0, 10);
    });
    const values = progress(tasks.map(task => ({ ...task, completedAt: task.completed_at })), days);
    rangeNote.hidden = tasks.some(task => task.due >= days[0] && task.due <= days.at(-1));
    rangeNote.textContent = 'No task deadlines fall in this date range.';
    renderProgressChart(graph, values, tasks.length,
      date => dayFormat.format(new Date(date + 'T12:00:00Z')),
      (_point, message) => { detail.textContent = message; });
    detail.textContent = '';
  }

  range.addEventListener('change', () => {
    chartRange = Number(range.value);
    draw();
  });
  draw();
  return chart;
}

function galleryIcon(name) {
  const svg = svgNode('svg', { class: 'ui-icon', 'aria-hidden': 'true' });
  svg.append(svgNode('use', { href: '#g-' + name }));
  return svg;
}

function openProjectTask(task, submit = false) {
  const current = projectTasks.find(item => item.id === task.id);
  if (!current || !taskProject) return false;
  const row = taskRow(current, taskProject, projectTasks);
  row.querySelector('h3').removeAttribute('id');
  focusedTaskId = current.id;
  $('#focused-task-content').replaceChildren(element('p', taskProject.title, 'exhibit-preview-label'), row);
  if (!taskDialog.open) {
    $('#focused-task-status').textContent = '';
    $('#focused-task-error').textContent = '';
    taskDialog.showModal();
  }
  const input = submit && row.querySelector('input[name="url"]');
  if (input) {
    input.closest('details').open = true;
    input.focus();
  } else row.querySelector('h3').focus();
  return true;
}

function pickTask(title, tasks, submit = false) {
  const dialog = $('#task-picker');
  $('#picker-title').textContent = title;
  const rows = tasks.map(task => {
    const row = button('', () => {
      dialog.close();
      openProjectTask(task, submit);
    });
    row.className = 'ledger-row picker-row';
    const displayStatus = taskDisplayStatus(task);
    row.append(element('strong', task.title), element('span', statuses[displayStatus], 'pill ' + displayStatus), galleryIcon('next'));
    return row;
  });
  $('#picker-list').replaceChildren(...(rows.length ? rows : [element('p', 'No tasks in this group.')]));
  dialog.showModal();
}

function taskStats(tasks) {
  const summary = element('section', '', 'stats');
  summary.setAttribute('aria-label', 'Task summary');
  const totals = metrics(tasks.map(task => ({...task, status: taskDisplayStatus(task)})));
  for (const [key, label, icon, tone] of [
    ['total', 'Total tasks', 'tasks', 'purple'], ['done', 'Completed', 'check', 'sage'],
    ['active', 'In progress', 'clock', 'peach'], ['blocked', 'Blocked', 'warning', 'rose'],
  ]) {
    const card = element('article', '', 'stat');
    const text = element('div');
    text.append(element('small', label), element('strong', String(totals[key])));
    const badge = element('span', '', 'stat-icon ' + tone);
    badge.append(galleryIcon(icon));
    card.append(text, badge);
    summary.append(card);
  }
  return summary;
}

function teamWorkload(members, tasks, assignments) {
  const panel = element('section', '', 'panel workload');
  panel.append(element('h2', 'Team workload'), element('p', 'Select a teammate or a status segment to inspect tasks.'));
  const groups = [['done', 'Completed'], ['remaining', 'Open'], ['blocked', 'Blocked']];
  const legend = element('div', '', 'legend');
  legend.append(...groups.map(([key, label]) => element('span', label, 'dot ' + key)));
  panel.append(legend);
  const teams = members.map(member => ({member, tasks: tasks.filter(task => assignments.get(task.id) === member.id)}));
  const max = Math.max(1, ...teams.map(team => team.tasks.length));
  for (const [index, team] of teams.entries()) {
    const {member, tasks: assigned} = team;
    const row = element('div', '', 'work-row');
    const person = button('', () => pickTask(member.name, assigned));
    person.className = 'member';
    person.append(element('span', Array.from(member.name)[0], 'avatar ' + ['plum', 'peach', 'sage'][index % 3]), element('span', member.name));
    const bar = element('div', '', 'bar');
    for (const [key, label] of groups) {
      const subset = assigned.filter(task => (['done', 'blocked'].includes(taskDisplayStatus(task)) ? taskDisplayStatus(task) : 'remaining') === key);
      if (!subset.length) continue;
      const segment = button(String(subset.length), () => pickTask(member.name + ' · ' + label, subset));
      segment.className = key;
      segment.style.width = 100 * subset.length / max + '%';
      segment.setAttribute('aria-label', member.name + ', ' + subset.length + ' ' + label.toLowerCase());
      bar.append(segment);
    }
    row.append(person, bar, element('small', assigned.length + (assigned.length === 1 ? ' task' : ' tasks')));
    panel.append(row);
  }
  return panel;
}

function showDashboard(project, members, tasks, assignments, checkpoints, calendarError) {
  const panel = $('#project-dashboard');
  const heading = element('h2', project.title + ' overview', 'sr');
  heading.id = 'live-dashboard-heading';
  const ledger = element('section', '', 'panel ledger');
  ledger.append(element('h2', 'Recent submissions'));
  const submissions = tasks.flatMap(task => task.submissions.map(entry => ({task, entry})))
    .sort((a, b) => Date.parse(b.entry.at) - Date.parse(a.entry.at));
  for (const {task, entry} of submissions.slice(0, 4)) {
    const row = button('', () => openProjectTask(task));
    row.className = 'ledger-row';
    row.append(element('strong', task.title), element('span', entry.author || 'Former member'), element('time', dayFormat.format(new Date(entry.at))));
    ledger.append(row);
  }
  if (!submissions.length) ledger.append(element('p', 'Team submissions will appear here.', 'ledger-empty'));
  const primary = element('div');
  primary.append(projectProgress(tasks), ledger);

  const aside = element('div');
  const agenda = element('section', '', 'panel checkpoints');
  agenda.append(element('h2', 'Up next'));
  const today = workspaceDate.format(new Date());
  const events = [...checkpoints.map(c => ({title: c.title, date: c.due_at.slice(0, 10)})),
    ...tasks.filter(t => t.status !== 'done').map(t => ({title: t.title, date: t.due}))];
  if (project.deadline) events.push({title: project.title, date: project.deadline});
  const upcoming = events.filter(e => e.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4);
  for (const event of upcoming) {
    const row = button('', () => {
      selectCalendarDate(event.date);
      navigate('calendar');
      showCalendar(project, tasks, checkpoints, calendarError);
    });
    row.className = 'checkpoint';
    row.append(element('time', dayFormat.format(new Date(event.date + 'T12:00:00Z'))), element('strong', event.title), galleryIcon('next'));
    agenda.append(row);
  }
  if (!upcoming.length) agenda.append(element('p', 'No upcoming deadlines or checkpoints.'));
  const calendar = element('section', '', 'panel calendar');
  calendar.id = 'overview-calendar';
  aside.append(agenda, calendar);
  const columns = element('div', '', 'dashboard editorial');
  columns.append(primary, aside);

  const activity = element('section', '', 'panel');
  activity.append(element('h2', 'Recent activity'));
  const updates = [...submissions.map(({task, entry}) => ({task, at: entry.at, label: 'Submitted'})),
    ...tasks.filter(task => task.completed_at).map(task => ({task, at: task.completed_at, label: 'Completed'}))]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 4);
  for (const update of updates) {
    const row = button('', () => openProjectTask(update.task));
    row.className = 'checkpoint';
    row.append(element('time', dayFormat.format(new Date(update.at))), element('strong', update.task.title), element('small', update.label));
    activity.append(row);
  }
  if (!updates.length) activity.append(element('p', 'Submissions and approvals will appear here.'));
  const lower = element('div', '', 'dashboard');
  lower.append(teamWorkload(members, tasks, assignments), activity);
  const priority = element('section', '', 'dashboard-priority');
  const mine = tasks.filter(task => task.mine && task.status !== 'done').sort((a, b) => a.due.localeCompare(b.due));
  const review = tasks.filter(task => task.status === 'review');
  const next = upcoming[0];
  priority.append(
    element('h2', 'Next steps'),
    button(mine.length ? 'Your next task: ' + mine[0].title : 'View My Tasks', () => {
      if (mine.length) openProjectTask(mine[0]);
      else navigate('my-tasks');
    }),
  );
  if (next) priority.append(element('p', 'Next deadline: ' + next.title + ' · ' + dayFormat.format(new Date(next.date + 'T12:00:00Z'))));
  if (project.owner && review.length) priority.append(button('Review submissions (' + review.length + ')', () => pickTask('Review submissions', review)));
  panel.replaceChildren(heading, priority, columns, taskStats(tasks), lower);
  panel.hidden = false;

  const eligible = tasks.filter(t => t.mine && !t.waiting && ['todo', 'active', 'changes'].includes(t.status));
  const submit = $('#submit-work-shortcut');
  submit.hidden = eligible.length === 0;
  submit.onclick = () => pickTask('Submit work', eligible, true);
  const invite = $('#invite-shortcut');
  invite.hidden = !project.owner;
  invite.onclick = () => {
    navigate('projects');
    document.getElementById('invite-' + project.id)?.focus();
  };
}

function selectCalendarDate(date) {
  calendarDay = date;
  calendarMonth = new Date(date.slice(0, 7) + '-01T12:00:00Z');
}

function checkpointForm(project, date, checkpoint) {
  const form = element('form', '', 'workspace-form');
  const title = element('input');
  title.maxLength = 150;
  title.value = checkpoint?.title || '';
  const due = element('input');
  due.type = 'date';
  due.value = date;
  form.append(
    inputField('title', 'Checkpoint title', title),
    inputField('date', 'Checkpoint date', due),
    element('button', checkpoint ? 'Save checkpoint' : 'Add checkpoint', 'primary'),
  );
  bindForm(form, 'save_museum_checkpoint', fields => ({
    target_project_id: project.id,
    checkpoint_title: fields.get('title'),
    checkpoint_date: fields.get('date'),
    target_checkpoint_id: checkpoint?.id ?? null,
  }), checkpoint ? 'Checkpoint updated.' : 'Checkpoint added.', fields => selectCalendarDate(fields.get('date')));
  return form;
}

function showCalendar(project, tasks, checkpoints, calendarError) {
  const panel = $('#project-calendar');
  const title = element('h2', 'Project calendar');
  title.id = 'live-calendar-heading';
  const compact = $('#overview-calendar');
  if (calendarError) {
    compact.replaceChildren(element('h2', 'Project calendar'), element('p', 'Calendar unavailable. Refresh to try again.'));
    panel.replaceChildren(title, element('p', 'Could not load project checkpoints. Use Refresh workspace to try again.'));
    panel.hidden = false;
    return;
  }
  const today = workspaceDate.format(new Date());
  if (calendarProjectId !== project.id) {
    calendarProjectId = project.id;
    selectCalendarDate(today);
  }
  const events = new Map();
  function add(date, event) {
    if (!events.has(date)) events.set(date, []);
    events.get(date).push(event);
  }
  for (const checkpoint of checkpoints) {
    add(new Date(checkpoint.due_at).toISOString().slice(0, 10), { ...checkpoint, kind: 'Checkpoint', calendarId: 'checkpoint-' + checkpoint.id });
  }
  for (const task of tasks) add(task.due, { ...task, kind: statuses[taskDisplayStatus(task)] + ' task', calendarId: 'task-' + task.id });
  if (project.deadline) add(project.deadline, { title: project.title, kind: 'Project deadline', calendarId: 'project-' + project.id });

  const titleRow = element('div', '', 'panel-head');
  const todayButton = button('Today', () => {
    selectCalendarDate(today);
    drawMonth();
  });
  const exportButton = button('Export calendar', () => {
    const blob = new Blob([formatProjectCalendar(project.title, events)], {type: 'text/calendar;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const download = element('a');
    const filename = project.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim() || 'Project';
    download.download = filename + '.ics';
    download.href = url;
    document.body.append(download);
    download.click();
    download.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  exportButton.disabled = events.size === 0;
  const controls = element('div', '', 'calendar-actions');
  controls.append(todayButton, exportButton);
  titleRow.append(title, controls);
  const monthControls = element('div', '', 'month');
  const label = element('strong');
  label.setAttribute('aria-live', 'polite');
  const shiftMonth = offset => {
    const next = new Date(calendarMonth);
    next.setUTCMonth(next.getUTCMonth() + offset);
    const prefix = next.toISOString().slice(0, 7);
    selectCalendarDate([...events.keys()].sort().find(date => date.startsWith(prefix)) || prefix + '-01');
    drawMonth();
  };
  const previous = button('‹', () => shiftMonth(-1));
  previous.setAttribute('aria-label', 'Previous calendar month');
  const next = button('›', () => shiftMonth(1));
  next.setAttribute('aria-label', 'Next calendar month');
  monthControls.append(previous, label, next);
  const grid = element('div', '', 'cal-grid live-calendar-grid');
  const dayPanel = element('section', '', 'calendar-day-agenda');
  const content = element('div', '', 'live-calendar-content');
  const monthView = element('div');
  monthView.append(monthControls, grid);
  content.append(monthView, dayPanel);
  panel.replaceChildren(titleRow, content);

  function drawDay() {
    const heading = element('h3', dateFormat.format(new Date(calendarDay + 'T12:00:00Z')));
    const dates = events.get(calendarDay) || [];
    dayPanel.replaceChildren(heading);
    if (!dates.length) dayPanel.append(element('p', 'No deadlines or checkpoints on this date.'));
    for (const item of dates) {
      const row = element('article', '', 'workspace-entry');
      row.append(element('strong', item.title), element('p', item.kind));
      if (project.owner && item.kind === 'Checkpoint') {
        const editor = element('details', '', 'task-drawer');
        editor.append(element('summary', 'Edit ' + item.title), checkpointForm(project, calendarDay, item));
        row.append(editor);
      }
      dayPanel.append(row);
    }
    if (project.owner) {
      const editor = element('details', '', 'task-drawer');
      editor.append(element('summary', 'New checkpoint'), checkpointForm(project, calendarDay));
      dayPanel.append(editor);
    }
    const upcoming = [...events.keys()].filter(date => date >= today && date !== calendarDay).sort().slice(0, 3);
    if (upcoming.length) {
      const agenda = element('section', '', 'calendar-upcoming');
      agenda.append(element('h3', 'Upcoming dates'));
      for (const date of upcoming) {
        const label = dayFormat.format(new Date(date + 'T12:00:00Z'));
        const names = events.get(date).map(item => item.title).join(', ');
        agenda.append(button(label + ' · ' + names, () => {
          selectCalendarDate(date);
          drawMonth();
          grid.querySelector('[data-day="' + date + '"]')?.focus();
        }));
      }
      dayPanel.append(agenda);
    }
  }

  function renderDays(target, openAgenda) {
    target.replaceChildren(...['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(name => element('span', name)));
    for (let i = 0; i < calendarMonth.getUTCDay(); i++) target.append(element('span'));
    const prefix = calendarMonth.toISOString().slice(0, 7);
    const last = new Date(Date.UTC(calendarMonth.getUTCFullYear(), calendarMonth.getUTCMonth() + 1, 0)).getUTCDate();
    for (let day = 1; day <= last; day++) {
      const date = prefix + '-' + String(day).padStart(2, '0');
      const count = events.get(date)?.length || 0;
      const cell = button(String(day), () => {
        calendarDay = date;
        for (const group of [grid, compactGrid]) {
          group.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
          group.querySelector('[data-day="' + date + '"]')?.setAttribute('aria-pressed', 'true');
        }
        if (openAgenda) navigate('calendar');
        drawDay();
      });
      if (count) cell.classList.add('marked');
      if (date === today) cell.setAttribute('aria-current', 'date');
      cell.setAttribute('aria-label', dateFormat.format(new Date(date + 'T12:00:00Z')) + (count ? ', ' + count + (count === 1 ? ' event' : ' events') : ''));
      cell.setAttribute('aria-pressed', String(date === calendarDay));
      cell.dataset.day = date;
      target.append(cell);
    }
  }

  const compactControls = element('div', '', 'month');
  const compactLabel = element('strong');
  const compactGrid = element('div', '', 'cal-grid live-calendar-grid');
  const back = button('‹', () => shiftMonth(-1));
  back.setAttribute('aria-label', 'Previous month');
  const forward = button('›', () => shiftMonth(1));
  forward.setAttribute('aria-label', 'Next month');
  compactControls.append(back, compactLabel, forward);
  compact.replaceChildren(element('h2', 'Project calendar'), compactControls, compactGrid);
  function drawMonth() {
    compactLabel.textContent = label.textContent = monthFormat.format(calendarMonth);
    renderDays(grid, false);
    renderDays(compactGrid, true);
    drawDay();
  }
  drawMonth();
  panel.hidden = false;
}

function exhibitPublishPanel(project, approved, selected) {
  let currentToken = null;
  const panel = element('section', '', 'public-exhibit-editor');
  panel.hidden = true;
  panel.append(element('h3', 'Publish a public exhibit'));
  const notice = element('p', 'Anyone with the link can see the title, summary, and work details entered here. Use contributor names only with their permission.');
  const result = element('p');
  result.setAttribute('role', 'status');
  const sharing = element('div', '', 'modal-actions');
  const publicLink = element('a', 'Open public exhibit');
  const copy = button('Copy public link', async () => {
    try {
      await navigator.clipboard.writeText(publicLink.href);
      result.textContent = 'Public link copied.';
    } catch { result.textContent = 'Open the public exhibit to copy its address.'; }
  });
  const revoke = button('Unpublish exhibit', () => run(async () => {
    await rpc('unpublish_museum_exhibit', {target_project_id: project.id, expected_token: currentToken});
    showLink(null);
  }, 'Public exhibit unpublished.'));
  sharing.append(publicLink, copy, revoke);

  const form = element('form', '', 'exhibit-publish-form');
  const title = element('input');
  Object.assign(title, {maxLength: 150, value: project.title});
  const summary = element('textarea');
  Object.assign(summary, {maxLength: 1500, rows: 3});
  form.append(inputField('title', 'Public exhibit title', title), inputField('summary', 'Project summary for visitors', summary));
  const pieces = approved.map(task => {
    const fields = element('fieldset');
    fields.append(element('legend', task.title));
    const workTitle = element('input');
    Object.assign(workTitle, {maxLength: 150, value: task.title});
    const credit = element('input');
    credit.maxLength = 120;
    const description = element('textarea');
    Object.assign(description, {maxLength: 600, rows: 2});
    const creditLabel = element('label', 'Public credit (optional)');
    creditLabel.append(credit);
    const descriptionLabel = element('label', 'Public description (optional)');
    descriptionLabel.append(description);
    const url = element('input');
    Object.assign(url, {type: 'url', maxLength: 2048, placeholder: 'https://'});
    const urlLabel = element('label', 'Public demo or repository URL (optional)');
    urlLabel.append(url);
    fields.append(inputField('workTitle', 'Work title', workTitle), creditLabel, descriptionLabel, urlLabel);
    form.append(fields);
    return {task, fields, workTitle, credit, description, url};
  });
  const acknowledge = element('label', '', 'exhibit-publish-consent');
  const consent = element('input');
  Object.assign(consent, {type: 'checkbox', required: true});
  acknowledge.append(consent, element('span', 'I’m ready to make these details public.'));
  const publish = element('button', 'Publish exhibit', 'primary');
  const draft = () => ({
    title: title.value,
    summary: summary.value,
    work: pieces.filter(({task}) => selected.has(task.submissions[0].id))
      .map(({task, workTitle, credit, description, url}) => ({
        task_id: task.id, title: workTitle.value, credit: credit.value, description: description.value, url: url.value,
      })),
  });
  const preview = button('Preview public exhibit', () => {
    const current = draft();
    const cards = element('section', '', 'exhibit-work');
    if (current.work.length) renderExhibitCards(cards, current.work);
    else cards.append(element('p', 'Select approved work to include it in this exhibit.'));
    $('#public-preview-content').replaceChildren(element('h3', current.title), element('p', current.summary), cards);
    $('#public-preview').showModal();
  });
  const controls = element('div', '', 'modal-actions exhibit-publish-actions');
  controls.append(preview, publish);
  form.append(acknowledge, controls);
  panel.append(notice, sharing, form, result);

  function showLink(token) {
    currentToken = token;
    sharing.hidden = !token;
    if (token) publicLink.href = '/exhibit?id=' + encodeURIComponent(token);
    else publicLink.removeAttribute('href');
    publish.textContent = token ? 'Update public exhibit' : 'Publish exhibit';
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const {title, summary, work} = draft();
    if (work.length < 1 || work.length > 12) {
      result.textContent = 'Choose between one and twelve approved submissions.';
      return;
    }
    void run(async () => {
      const token = await rpc('publish_museum_exhibit', {
        target_project_id: project.id, exhibit_title: title, exhibit_summary: summary, exhibit_work: work,
        expected_token: currentToken,
      });
      showLink(token);
      consent.checked = false;
      result.textContent = '';
    }, 'Public exhibit saved.');
  });

  void rpc('museum_exhibit_link', {target_project_id: project.id}).then(token => {
    showLink(token);
    panel.hidden = false;
  }).catch(() => {});
  return {
    panel,
    updateSelection() {
      for (const piece of pieces) {
        piece.fields.disabled = piece.fields.hidden = !selected.has(piece.task.submissions[0].id);
      }
    },
  };
}

function showProjectExhibit(project, tasks) {
  const panel = $('#project-exhibit');
  const heading = element('h2', project.title);
  heading.id = 'exhibit-preview-title';
  const label = element('p', 'Private preview', 'exhibit-preview-label');
  const header = element('header', '', 'exhibit-preview-header');
  header.append(label, heading);

  const approved = tasks
    .filter(task => task.status === 'done' && task.completed_at && task.submissions.length)
    .sort((a, b) => Date.parse(b.completed_at) - Date.parse(a.completed_at));
  if (!approved.length) {
    panel.replaceChildren(header, element('p', 'Approved submissions will appear here.'));
    panel.hidden = false;
    return;
  }

  const key = 'museum-exhibit/' + signedInUserId + '/' + project.id;
  let selected = new Set(approved.map(task => task.submissions[0].id));
  try {
    const draft = JSON.parse(localStorage.getItem(key));
    if (Array.isArray(draft)) selected = new Set(draft);
  } catch {
    // With local storage unavailable, selection still works while the page is open.
  }

  const curator = element('details', '', 'task-drawer exhibit-curator');
  curator.append(element('summary', 'Choose work to feature'),
    element('p', 'Your selection is saved in this browser.'));
  const saveStatus = element('p', '', 'exhibit-selection-status');
  saveStatus.setAttribute('role', 'status');
  const work = element('section', '', 'exhibit-work');
  const contributions = element('section', '', 'exhibit-contributions');
  const publishing = project.owner ? exhibitPublishPanel(project, approved, selected) : null;

  function render() {
    const featured = approved.filter(task => selected.has(task.submissions[0].id));
    publishing?.updateSelection();
    const credits = element('ul');
    work.replaceChildren(element('h3', 'Featured work'));
    contributions.replaceChildren(element('h3', 'Contributions'));
    if (!featured.length) {
      work.append(element('p', 'Select an approved submission to feature it.'));
      return;
    }
    for (const task of featured) {
      const entry = task.submissions[0];
      const contributor = entry.author || 'Former member';
      const card = element('article', '', 'exhibit-artifact');
      const date = element('time', dateFormat.format(new Date(task.completed_at)));
      date.dateTime = task.completed_at;
      card.append(element('h4', task.title), element('p', contributor), date);
      const open = button('View approved submission', () => {
        if (openProjectTask(task)) taskDialog.querySelector('.task-submissions')?.closest('details').setAttribute('open', '');
      });
      card.append(open);
      work.append(card);
      const item = element('li');
      item.append(element('strong', contributor), element('span', task.title));
      credits.append(item);
    }
    contributions.append(credits);
  }

  const choices = element('fieldset');
  choices.append(element('legend', 'Approved submissions'));
  for (const task of approved) {
    const id = task.submissions[0].id;
    const choice = element('input');
    Object.assign(choice, {type: 'checkbox', checked: selected.has(id)});
    const option = element('label');
    option.append(choice, element('span', task.title));
    choices.append(option);
    choice.addEventListener('change', () => {
      if (choice.checked) selected.add(id);
      else selected.delete(id);
      try {
        localStorage.setItem(key, JSON.stringify([...selected]));
        saveStatus.textContent = '';
      } catch { saveStatus.textContent = 'This browser could not save your selection.'; }
      render();
    });
  }
  curator.append(choices, saveStatus);
  panel.replaceChildren(header, curator, work, contributions);
  if (publishing) panel.append(publishing.panel);
  render();
  panel.hidden = false;
}

function showTimeline(project, tasks, checkpoints, calendarError) {
  const timeline = $('#project-timeline');
  const heading = element('h2', project.title);
  heading.id = 'timeline-heading';
  const header = element('header', '', 'panel-head');
  const filter = element('select');
  filter.setAttribute('aria-label', 'Timeline events');
  for (const [value, label] of [['all', 'All events'], ['dates', 'Deadlines and checkpoints'], ['activity', 'Submissions and approvals']]) {
    const option = element('option', label);
    option.value = value;
    filter.append(option);
  }
  filter.value = timelineFilter;
  header.append(heading, filter);
  const list = element('div', '', 'timeline-days');
  const info = element('p', undefined, 'timeline-info');
  info.setAttribute('role', 'status');
  timeline.replaceChildren(header, info, list);

  const openDate = date => {
    selectCalendarDate(date);
    navigate('calendar');
    showCalendar(project, tasks, checkpoints, calendarError);
  };
  const planned = (date, title, kind, task) => ({
    date, title, kind, time: Date.parse(date + 'T00:00:00Z'), group: 'dates',
    open: task ? () => openProjectTask(task) : () => openDate(date),
  });
  const activity = (timestamp, task, kind, contributor) => ({
    date: workspaceDate.format(new Date(timestamp)), title: task.title, kind, contributor,
    time: Date.parse(timestamp), group: 'activity', open: () => openProjectTask(task),
  });
  const events = checkpoints.map(checkpoint =>
    planned(checkpoint.due_at.slice(0, 10), checkpoint.title, 'Checkpoint'));
  if (project.deadline) events.push(planned(project.deadline, project.title, 'Project deadline'));
  for (const task of tasks) {
    events.push(planned(task.due, task.title, 'Task deadline', task));
    for (const entry of task.submissions) {
      events.push(activity(entry.at, task, 'Submitted', entry.author || 'Former member'));
    }
    if (task.completed_at) events.push(activity(task.completed_at, task, 'Approved'));
  }
  events.sort((a, b) => b.date.localeCompare(a.date) || b.time - a.time);

  function render() {
    const matching = events.filter(event => timelineFilter === 'all' || event.group === timelineFilter);
    info.textContent = calendarError && timelineFilter !== 'activity' ? 'Checkpoints could not be loaded.' : '';
    list.replaceChildren();
    let previousDate;
    let dayEvents;
    for (const event of matching) {
      if (event.date !== previousDate) {
        const day = element('section', '', 'timeline-day');
        const title = element('h3');
        const time = element('time', dateFormat.format(new Date(event.date + 'T12:00:00Z')));
        time.dateTime = event.date;
        title.append(time);
        dayEvents = element('ul');
        day.append(title, dayEvents);
        list.append(day);
        previousDate = event.date;
      }
      const row = element('li');
      const link = button('', event.open);
      link.className = 'timeline-event';
      link.append(element('span', event.kind, 'pill'), element('strong', event.title));
      if (event.contributor) link.append(element('small', event.contributor));
      link.append(galleryIcon('next'));
      row.append(link);
      dayEvents.append(row);
    }
    if (!matching.length) list.append(element('p', 'No events match this view.'));
  }
  filter.addEventListener('change', () => {
    timelineFilter = filter.value;
    render();
  });
  render();
  timeline.hidden = false;
}

function projectTaskList(project, tasks) {
  if (!tasks.length) return element('p', 'No tasks assigned yet.');

  if (projectTaskFilters.projectId !== project.id) {
    projectTaskFilters = {projectId: project.id, query: '', status: 'all'};
  }
  const group = element('div');
  const controls = element('div', '', 'workspace-form project-task-filters');
  const searchLabel = element('label', 'Search tasks');
  const search = element('input');
  search.type = 'search';
  search.placeholder = 'Task title or teammate';
  search.value = projectTaskFilters.query;
  searchLabel.append(search);
  const statusLabel = element('label', 'Task status');
  const statusPicker = element('select');
  for (const [value, label] of [['all', 'All statuses'], ...Object.entries(statuses)]) {
    const option = element('option', label);
    option.value = value;
    statusPicker.append(option);
  }
  statusPicker.value = projectTaskFilters.status;
  statusLabel.append(statusPicker);
  const resultCount = element('p', '', 'project-task-count');
  resultCount.setAttribute('role', 'status');
  const rows = tasks.map(task => ({
    task,
    row: taskRow(task, project, tasks),
    searchText: [task.title, task.assignee].filter(Boolean).join(' ').toLocaleLowerCase(),
  }));

  function filterRows() {
    projectTaskFilters.query = search.value;
    projectTaskFilters.status = statusPicker.value;
    const query = search.value.trim().toLocaleLowerCase();
    let count = 0;
    for (const {task, row, searchText} of rows) {
      const matchesStatus = statusPicker.value === 'all' || statusPicker.value === taskDisplayStatus(task);
      row.hidden = !matchesStatus || !searchText.includes(query);
      if (!row.hidden) count++;
    }
    resultCount.textContent = count ? 'Showing ' + count + ' of ' + tasks.length + ' tasks' : 'No tasks match your filters.';
  }

  const clear = button('Clear filters', () => {
    search.value = '';
    statusPicker.value = 'all';
    filterRows();
  });
  clear.id = 'clear-project-task-filters';
  search.addEventListener('input', filterRows);
  statusPicker.addEventListener('change', filterRows);
  controls.append(searchLabel, statusLabel, clear);
  group.append(controls, resultCount, ...rows.map(({row}) => row));
  filterRows();
  return group;
}

async function loadTasks() {
  const panel = $('#project-tasks');
  panel.hidden = true;
  $('#project-dashboard').hidden = true;
  $('#project-calendar').hidden = true;
  $('#project-timeline').hidden = true;
  $('#project-exhibit').hidden = true;
  const project = projects.find(item => item.id === activeProjectId);
  taskProject = project;
  projectTasks = [];
  $('#submit-work-shortcut').hidden = true;
  $('#invite-shortcut').hidden = true;
  if (!project) return;
  const [{ members, tasks }, { data: assigned, error: assignmentError }, { data: checkpoints, error: calendarError }, { data: dependencies, error: dependencyError }] = await Promise.all([
    rpc('museum_project_tasks', { target_project_id: project.id }),
    client.from('tasks').select('id,assignee_id').eq('project_id', project.id),
    client.from('checkpoints').select('id,title,due_at').eq('project_id', project.id).order('due_at').order('id'),
    client.from('task_dependencies').select('task_id,prerequisite_id').eq('project_id', project.id),
  ]);
  if (assignmentError || dependencyError) throw assignmentError || dependencyError;
  const taskMap = new Map(tasks.map(task => [task.id, task]));
  for (const {task_id, prerequisite_id} of dependencies) {
    const task = taskMap.get(task_id);
    const prerequisite = taskMap.get(prerequisite_id);
    if (task && prerequisite) (task.prerequisites ||= []).push(prerequisite);
  }
  for (const task of tasks) {
    task.waiting = waitsForPrerequisites(task, task.prerequisites || []);
  }
  projectTasks = tasks;
  if (focusedTaskId && !openProjectTask({ id: focusedTaskId })) taskDialog.close();
  showDashboard(project, members, tasks, new Map(assigned.map(task => [task.id, task.assignee_id])), checkpoints || [], calendarError);
  showCalendar(project, tasks, checkpoints, calendarError);
  showTimeline(project, tasks, checkpoints || [], calendarError);
  showProjectExhibit(project, tasks);
  const heading = element('h3', project.title + ' tasks');
  heading.id = 'task-heading';
  heading.tabIndex = -1;
  panel.replaceChildren(heading);
  if (project.owner) {
    const ownerActions = element('div', '', 'modal-actions');
    const assign = button('Assign a task', () => {
      const form = panel.querySelector('.task-form');
      form?.querySelector('input')?.focus();
      form?.scrollIntoView({ block: 'nearest' });
    });
    const review = tasks.filter(task => task.status === 'review');
    const reviewButton = button('Review submissions (' + review.length + ')', () => pickTask('Review submissions', review));
    reviewButton.disabled = review.length === 0;
    ownerActions.append(assign, reviewButton);
    panel.append(ownerActions, assignmentForm(project, members));
  }
  panel.append(projectTaskList(project, tasks));
  panel.hidden = false;
}

async function loadMyTasks() {
  const panel = $('#my-tasks');
  const heading = element('h2', 'Assigned to you');
  heading.id = 'my-tasks-heading';
  const title = element('div', '', 'panel-head');
  title.append(heading);
  panel.replaceChildren(title);
  panel.hidden = false;
  const progressMessage = element('p', 'Loading your assignments…');
  panel.append(progressMessage);

  const projectNames = new Map(projects.map(project => [project.id, project.title]));
  const tasks = [];
  const pageSize = 250;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client.from('tasks')
      .select(`
        id,project_id,title,due_at,status,
        dependencies:task_dependencies!task_dependencies_project_id_task_id_fkey(
          prerequisite:tasks!task_dependencies_project_id_prerequisite_id_fkey(title,status)
        )
      `)
      .eq('assignee_id', signedInUserId)
      .order('due_at').order('id')
      .range(offset, offset + pageSize - 1);
    if (error) {
      progressMessage.textContent = 'Could not load your assignments. Use Refresh workspace to try again.';
      return;
    }
    for (const task of data) {
      if (!projectNames.has(task.project_id)) continue;
      const prerequisites = task.dependencies.map(link => link.prerequisite).filter(Boolean);
      task.waiting = waitsForPrerequisites(task, prerequisites);
      task.pendingPrerequisites = prerequisites.filter(item => item.status !== 'done');
      tasks.push(task);
    }
    if (data.length < pageSize) break;
  }

  const count = tasks.filter(task => task.status !== 'done').length;
  const countMessage = count === 1 ? '1 open assignment' : count + ' open assignments';
  progressMessage.textContent = countMessage + ' across your projects.';
  const label = element('label', 'Show assignments', 'live-chart-range');
  const filter = element('select');
  for (const [value, name] of [['all', 'All'], ['open', 'Open'], ['blocked', 'Blocked'], ['overdue', 'Overdue'], ['completed', 'Completed']]) {
    const option = element('option', name);
    option.value = value;
    filter.append(option);
  }
  filter.value = myTasksFilter;
  label.append(filter);
  title.append(label);
  const list = element('ul', '', 'my-task-list');
  const empty = element('p');
  empty.setAttribute('role', 'status');
  panel.append(list, empty);

  function showAssignments() {
    const today = workspaceDate.format(new Date());
    const results = tasks.filter(task => {
      switch (myTasksFilter) {
        case 'open': return task.status !== 'done';
        case 'blocked': return taskDisplayStatus(task) === 'blocked';
        case 'overdue': return task.status !== 'done' && task.due_at.slice(0, 10) < today;
        case 'completed': return task.status === 'done';
        default: return true;
      }
    });
    list.replaceChildren(...results.map(task => {
      const row = element('li');
      const info = element('div');
      const date = dateFormat.format(new Date(task.due_at));
      const projectTitle = projectNames.get(task.project_id);
      info.append(element('strong', task.title), element('p', projectTitle + ' · Due ' + date));
      if (task.waiting) {
        info.append(element('p', 'Waiting for ' + task.pendingPrerequisites.map(item => item.title).join(', ')));
      }
      const open = button('Open task', () => run(async () => {
        activeProjectId = task.project_id;
        syncProjectPicker();
        if (taskProject?.id !== task.project_id) await loadTasks();
        if (!openProjectTask(task)) throw new Error('This task is unavailable. Refresh your workspace for the latest assignments.');
      }, ''));
      open.setAttribute('aria-label', 'Open ' + task.title + ' in ' + projectTitle);
      const displayStatus = taskDisplayStatus(task);
      open.replaceChildren(info, element('span', statuses[displayStatus], 'pill ' + displayStatus), galleryIcon('next'));
      open.className = 'task-row assignment-row';
      row.append(open);
      return row;
    }));
    empty.hidden = results.length > 0;
    empty.textContent = results.length ? '' : (myTasksFilter === 'all' ? 'No tasks assigned to you yet.' : 'No assignments match this filter.');
  }

  filter.addEventListener('change', () => {
    myTasksFilter = filter.value;
    showAssignments();
  });
  showAssignments();
}

function friendRow(friend) {
  const row = element('article', '', 'workspace-entry');
  const label = { pending: friend.incoming ? 'Incoming request' : 'Request sent', accepted: 'Friend', declined: 'Declined' };
  row.append(element('h3', friend.name), element('p', friend.account_id + ' · ' + label[friend.status]));
  if (friend.incoming && friend.status === 'pending') {
    row.append(actions(accept => mutate('respond_to_museum_friend_request', {
      requester_account_id: friend.account_id, accept_request: accept,
    }, accept ? 'Friend request accepted.' : 'Friend request declined.')));
  }
  return row;
}

function invitationRow(invitation) {
  const row = element('article', '', 'workspace-entry');
  const other = (invitation.incoming ? 'From ' : 'To ') + invitation.name;
  row.append(element('h3', invitation.title), element('p', other + ' · ' + invitation.status));
  if (invitation.incoming && invitation.status === 'pending') {
    row.append(actions(accept => mutate('respond_to_museum_project_invite', {
      invitation_id: invitation.id, accept_invitation: accept,
    }, accept ? 'You joined the project.' : 'Project invitation declined.')));
  }
  return row;
}

const bell = $('#notification-bell');
const inbox = $('#notification-inbox');
const notificationStatus = $('#notification-status');
const notificationList = $('#notification-list');
let reminderRequest;

function refreshReminders() {
  if (reminderRequest) return reminderRequest;
  reminderRequest = loadReminders().finally(() => { reminderRequest = null; });
  return reminderRequest;
}

async function loadReminders() {
  try {
    await rpc('museum_refresh_reminders');
    const [{data, error}, {count, error: countError}] = await Promise.all([
      client.from('notifications').select('id,title,task_id,read_at,destination').order('created_at', {ascending: false}).order('id').limit(30),
      client.from('notifications').select('id', {count: 'exact', head: true}).is('read_at', null),
    ]);
    if (error || countError) throw error || countError;
    const badge = $('#notification-count');
    badge.hidden = count === 0;
    badge.textContent = count > 99 ? '99+' : String(count);
    bell.setAttribute('aria-label', count ? 'Notifications, ' + count + ' unread' : 'Notifications');
    notificationStatus.textContent = data.length ? '' : 'No notifications yet.';
    notificationList.replaceChildren(...data.map(notice => {
      const row = element('li', '', 'workspace-entry');
      row.append(element('strong', notice.title));
      if (notice.task_id) row.append(button('Open task', () => run(async () => {
        const {data: task, error: failure} = await client.from('tasks').select('id,project_id').eq('id', notice.task_id).maybeSingle();
        if (failure) throw failure;
        if (!task || !projects.some(project => project.id === task.project_id)) throw new Error('This task is no longer available.');
        await rpc('museum_read_reminder', {notice_id: notice.id});
        activeProjectId = task.project_id;
        syncProjectPicker();
        await loadTasks();
        inbox.close();
        openProjectTask(task);
        void refreshReminders();
      }, '').then(() => {
        if (inbox.open && errorMessage.textContent) notificationStatus.textContent = errorMessage.textContent;
      })));
      if (['friends', 'invitations'].includes(notice.destination)) {
        const label = notice.destination === 'friends' ? 'Open Friends' : 'Open Invitations';
        row.append(button(label, () => run(async () => {
          await rpc('museum_read_reminder', {notice_id: notice.id});
          await loadWorkspace();
          inbox.close();
          navigate(notice.destination);
        }, '').then(() => {
          if (inbox.open && errorMessage.textContent) notificationStatus.textContent = errorMessage.textContent;
        })));
      }
      if (!notice.read_at) row.append(button('Mark as read', async () => {
        try {
          await rpc('museum_read_reminder', {notice_id: notice.id});
          await refreshReminders();
          notificationStatus.textContent = 'Notification marked as read.';
        } catch {
          notificationStatus.textContent = 'Could not mark this notification as read. Try again.';
        }
      }));
      return row;
    }));
  } catch (error) {
    notificationStatus.textContent = error.code === 'PGRST202'
      ? 'Reminders are waiting for the database update.'
      : 'Could not load notifications. Reopen notifications to try again.';
  }
}

bell.addEventListener('click', () => {
  notificationStatus.textContent = 'Loading notifications…';
  inbox.showModal();
  void refreshReminders();
});
function refreshVisibleInbox() {
  if (!document.hidden && !bell.hidden && (!inbox.open || !notificationList.contains(document.activeElement))) {
    void refreshReminders();
  }
}

document.addEventListener('visibilitychange', refreshVisibleInbox);
setInterval(refreshVisibleInbox, 60_000);

async function loadWorkspace() {
  const data = await rpc('museum_workspace');
  if (!data?.account) {
    location.replace('/account');
    return;
  }
  $('#workspace-identity').textContent = data.account.name;
  $('#workspace-account-id').textContent = data.account.account_id;
  $('#workspace-avatar').textContent = Array.from(data.account.name)[0]?.toUpperCase() || 'G';
  projects = data.projects;
  if (!projects.some(project => project.id === activeProjectId)) activeProjectId = projects[0]?.id;
  projectPicker.replaceChildren(...projects.map(project => {
    const option = element('option', project.title);
    option.value = project.id;
    return option;
  }));
  $('#project-switch-control').hidden = projects.length === 0;
  syncProjectPicker();
  renderList('#project-list', projects, projectRow, 'Create a project or accept an invitation.');
  renderList('#friend-list', data.friends, friendRow, 'No friend requests yet.');
  const inbox = data.invitations.filter(invitation => invitation.incoming && invitation.status === 'pending');
  renderList('#invite-list', inbox, invitationRow, 'No pending invitations.');
  renderList('#invite-history', data.invitations.filter(invitation => !inbox.includes(invitation)), invitationRow, 'No invitation history.');
  content.hidden = false;
  syncHeaderMotion();
  bell.hidden = false;
  await Promise.all([loadTasks(), loadMyTasks(), refreshReminders()]);
}

bindForm($('#create-project'), 'create_museum_project', fields => ({
  project_title: fields.get('title'), project_deadline: fields.get('deadline') || null,
}), 'Project created.');
bindForm($('#send-friend'), 'send_museum_friend_request', fields => ({
  target_account_id: fields.get('accountId'),
}), 'Friend request sent.');
refresh.addEventListener('click', () => run(loadWorkspace, 'Workspace refreshed.'));
async function copyWorkspaceId() {
  const accountId = $('#workspace-account-id').textContent;
  try {
    await navigator.clipboard.writeText(accountId);
    status.textContent = 'Account ID copied.';
  } catch {
    status.textContent = 'Your Account ID is ' + accountId + '.';
  }
}
for (const id of ['copy-invite-id', 'copy-invite-history-id']) {
  $('#' + id).addEventListener('click', copyWorkspaceId);
}
projectPicker.addEventListener('change', () => {
  if (busy) {
    syncProjectPicker();
    return;
  }
  activeProjectId = projectPicker.value;
  syncProjectPicker();
  run(loadTasks, '');
});
window.addEventListener('hashchange', () => showPage(location.hash.slice(1), true));
showPage(location.hash.slice(1));

await run(async () => {
  const response = await fetch('/config.json');
  if (!response.ok) throw new Error('Could not load the workspace configuration.');
  const { supabase } = await response.json();
  if (!supabase) throw new Error('Supabase is not configured for this server.');
  client = window.supabase.createClient(supabase.url, supabase.publishableKey, { auth: { flowType: 'pkce' } });
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  if (!data.session) {
    location.replace('/account');
    return;
  }
  signedInUserId = data.session.user.id;
  refresh.hidden = false;
  client.auth.onAuthStateChange(event => {
    if (event === 'SIGNED_OUT') location.replace('/account');
  });
  await loadWorkspace();
}, '');
