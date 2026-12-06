import { renderExhibitCards } from './exhibit-content.js';

const $ = selector => document.querySelector(selector);
const status = $('#public-exhibit-status');
const params = new URL(location.href).searchParams;
const token = params.get('id');

function showExhibit(data) {
  document.title = data.title + ' | Group Project Museum';
  $('#public-exhibit-title').textContent = data.title;
  $('#public-exhibit-summary').textContent = data.summary;
  renderExhibitCards($('#public-exhibit-work'), data.work);
  status.textContent = '';
}

function showUnavailable(message) {
  status.textContent = message;
  $('#public-exhibit-home').hidden = false;
}

try {
  if (!params.has('id') && params.get('sample') === '1') {
    $('#public-exhibit-label').hidden = false;
    $('#public-exhibit-replay').hidden = false;
    showExhibit({
      title: 'Campus Atlas',
      summary: 'How a student team designed a campus map for step-free routes and caught an API mismatch before its demo rehearsal.',
      work: [
        {
          title: 'Step-free route prototype',
          credit: 'Sara · Frontend and interaction design',
          description: 'Built the campus map interaction and made the step-free entrance visible at phone width. The interactive replay shows the frontend work and the API handoff that affected it.',
        },
        {
          title: 'Integration checkpoint',
          credit: 'Hamza · QA and integration',
          description: 'Compared the frontend behavior with the revised API response at the checkpoint. The replay shows how moving that checkpoint changes whether the mismatch is caught before rehearsal.',
        },
      ],
    });
  } else if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(token || '')) {
    showUnavailable('This exhibit link is unavailable. Ask the project owner for a current link.');
  } else {
    const response = await fetch('/config.json');
    if (!response.ok) throw new Error('Config unavailable');
    const {supabase} = await response.json();
    const {data, error} = await window.supabase.createClient(supabase.url, supabase.publishableKey, {
      auth: {persistSession: false, autoRefreshToken: false, detectSessionInUrl: false},
    }).rpc('read_museum_exhibit', {exhibit_token: token});
    if (error) throw error;
    if (data) showExhibit(data);
    else showUnavailable('This exhibit link is unavailable. Ask the project owner for a current link.');
  }
} catch {
  showUnavailable('The exhibit could not load. Try again later.');
}
