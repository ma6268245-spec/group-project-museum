export function renderExhibitCards(container, pieces) {
  const node = (tag, text, className) => {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    return element;
  };
  container.replaceChildren(node('h2', 'Featured work'));
  for (const piece of pieces) {
    const card = node('article', '', 'exhibit-artifact');
    card.append(node('h3', piece.title));
    if (piece.credit) card.append(node('p', piece.credit, 'exhibit-credit'));
    if (piece.description) card.append(node('p', piece.description));
    if (piece.url) {
      const url = URL.parse(piece.url);
      if (url?.protocol === 'https:' && !url.username && !url.password) {
        const link = node('a', 'View work: ' + piece.title, 'exhibit-evidence');
        Object.assign(link, {href: url.href, target: '_blank', rel: 'noopener noreferrer'});
        card.append(link);
      }
    }
    container.append(card);
  }
}
