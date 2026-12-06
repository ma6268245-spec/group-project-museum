const $ = selector => document.querySelector(selector);
const status = $('#public-exhibit-status');
const token = new URL(location.href).searchParams.get('id');

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

try {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(token || '')) {
    status.textContent = 'This exhibit link is unavailable.';
  } else {
    const response = await fetch('/config.json');
    if (!response.ok) throw new Error('Config unavailable');
    const {supabase} = await response.json();
    const {data, error} = await window.supabase.createClient(supabase.url, supabase.publishableKey, {
      auth: {persistSession: false, autoRefreshToken: false, detectSessionInUrl: false},
    }).rpc('read_museum_exhibit', {exhibit_token: token});
    if (error) throw error;
    if (!data) {
      status.textContent = 'This exhibit link is unavailable.';
    } else {
      $('#public-exhibit-title').textContent = data.title;
      $('#public-exhibit-summary').textContent = data.summary;
      const work = $('#public-exhibit-work');
      work.append(element('h3', 'Featured work'));
      for (const piece of data.work) {
        const card = element('article', '');
        card.className = 'exhibit-artifact';
        card.append(element('h4', piece.title));
        if (piece.credit) card.append(element('p', piece.credit));
        if (piece.description) card.append(element('p', piece.description));
        if (piece.url) {
          try {
            const url = new URL(piece.url);
            if (url.protocol === 'https:' && !url.username && !url.password) {
              const link = element('a', 'View work');
              Object.assign(link, {href: url.href, target: '_blank', rel: 'noopener noreferrer'});
              card.append(link);
            }
          } catch {
            // An invalid URL leaves the rest of the exhibit accessible.
          }
        }
        work.append(card);
      }
      status.textContent = '';
    }
  }
} catch {
  status.textContent = 'The exhibit could not load. Try again later.';
}
