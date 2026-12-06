const svgNS = 'http://www.w3.org/2000/svg';

function node(tag, attrs, text) {
  const item = document.createElementNS(svgNS, tag);
  for (const [name, value] of Object.entries(attrs)) item.setAttribute(name, value);
  if (text !== undefined) item.textContent = text;
  return item;
}

// Horizontal control handles keep each segment between its two daily totals.
export function curve(points) {
  if (!points.length) return '';
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i++) {
    const previous = points[i - 1];
    const current = points[i];
    const midpoint = (previous.x + current.x) / 2;
    path += ` C ${midpoint} ${previous.y}, ${midpoint} ${current.y}, ${current.x} ${current.y}`;
  }
  return path;
}

export function renderProgressChart(container, days, total, formatDate, activate) {
  const left = 50, right = 650, baseline = 204;
  const max = Math.max(4, Math.ceil(total / 4) * 4);
  const y = count => baseline - count * 164 / max;
  const x = i => left + (right - left) * i / Math.max(1, days.length - 1);
  const series = key => days.map((day, i) => ({x: x(i), y: y(day[key])}));
  const completed = curve(series('completed'));
  const svg = node('svg', {viewBox: '0 0 680 246', class: 'chart-svg', role: 'group', 'aria-label': 'Cumulative planned and completed tasks'});
  const defs = node('defs', {});
  const gradient = node('linearGradient', {id: 'progress-fill', x1: 0, x2: 0, y1: 0, y2: 1});
  gradient.append(node('stop', {offset: '0%', 'stop-opacity': '.22'}), node('stop', {offset: '100%', 'stop-opacity': '.025'}));
  defs.append(gradient);
  const grid = node('g', {class: 'grid', 'aria-hidden': 'true'});
  for (let i = 0; i <= 4; i++) {
    const count = max * i / 4;
    grid.append(node('line', {x1: left, x2: right, y1: y(count), y2: y(count)}),
      node('text', {x: 38, y: y(count) + 4, 'text-anchor': 'end'}, count));
  }
  svg.append(defs, grid);
  if (days.length) {
    svg.append(node('path', {d: completed + ` L ${x(days.length-1)} ${baseline} L ${left} ${baseline} Z`, fill: 'url(#progress-fill)'}),
      node('path', {d: curve(series('planned')), class: 'plan-line'}),
      node('path', {d: completed, class: 'complete-line'}));
  }

  const frame = document.createElement('div');
  frame.className = 'progress-plot';
  const tooltip = document.createElement('div');
  tooltip.className = 'progress-tooltip';
  tooltip.hidden = true;
  tooltip.setAttribute('aria-hidden', 'true');
  frame.append(svg, tooltip);
  container.replaceChildren(frame);

  function show(point) {
    tooltip.hidden = false;
    tooltip.textContent = point.getAttribute('aria-label');
    const center = point.cx.baseVal.value / 680 * frame.clientWidth;
    const available = Math.max(0, frame.clientWidth - tooltip.offsetWidth);
    tooltip.style.left = Math.max(0, Math.min(available, center - tooltip.offsetWidth / 2)) + 'px';
    tooltip.style.top = point.cy.baseVal.value / 246 * svg.clientHeight + 'px';
  }
  function restoreFocus() {
    const focused = svg.querySelector('.data-point:focus');
    if (focused) show(focused);
    else tooltip.hidden = true;
  }

  const labels = new Set(Array.from({length: 5}, (_, i) => Math.round(i * (days.length - 1) / 4)));
  days.forEach((day, i) => {
    const date = formatDate(day.date);
    if (days.length <= 7 || labels.has(i)) {
      svg.append(node('text', {x: x(i), y: 233, 'text-anchor': i === days.length - 1 ? 'end' : 'middle'}, date));
    }
    const message = `${date} · ${day.completed} completed · ${day.planned} planned`;
    const point = node('circle', {cx: x(i), cy: y(day.completed), r: 7, class: 'data-point', tabindex: 0, role: 'button', 'aria-label': message});
    point.addEventListener('pointerenter', () => show(point));
    point.addEventListener('pointerleave', restoreFocus);
    point.addEventListener('focus', () => show(point));
    point.addEventListener('blur', () => { tooltip.hidden = true; });
    point.addEventListener('click', () => activate(day, message));
    point.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        activate(day, message);
      }
      if (event.key === 'Escape') tooltip.hidden = true;
    });
    svg.append(point);
  });
}
