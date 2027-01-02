// Line icons for the top-right controls. Phones show only the icon; the
// button's own text stays in the DOM as its accessible name.
const PATHS = {
  soundOn: 'M3 8v4h3l4 3V5L6 8zM13 7.5a3.5 3.5 0 0 1 0 5M15.5 5a7 7 0 0 1 0 10',
  soundOff: 'M3 8v4h3l4 3V5L6 8zM13 8l4 4M17 8l-4 4',
  feedback: 'M3 4h14v9H9l-4 3.5V13H3z',
  controls: 'M6 6h8a4 4 0 0 1 3.9 5l-.7 3.2a1.6 1.6 0 0 1-2.8.6L12.8 13H7.2l-1.6 1.8a1.6 1.6 0 0 1-2.8-.6L2.1 11A4 4 0 0 1 6 6zM7 8.2v2.6M5.7 9.5h2.6M13 9.5h.01',
  moves: 'M3 5h2M8 5h9M3 10h2M8 10h9M3 15h2M8 15h9',
} as const;

export function addIcon(button: HTMLButtonElement, icon: keyof typeof PATHS): void {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', PATHS[icon]);
  svg.append(path);
  button.prepend(svg);
}
