// The head, stylesheet and footer every plain HTML page on the site shares.
export const SITE = 'https://bashfighter.com';

export interface PageInfo {
  /** Address on the site, with a slash at both ends. */
  path: string;
  title: string;
  description: string;
  stylesheet: string;
}

export const PAGES: readonly (readonly [path: string, label: string])[] = [
  ['/guide/', 'How to play'],
  ['/play-with-friends/', 'Play with friends'],
  ['/browser-platform-fighters/', 'Other platform fighters in the browser'],
];

export function renderPage({ path, title, description, stylesheet }: PageInfo, body: string): string {
  const otherPages = PAGES.filter(([other]) => other !== path).map(([other, label]) => `<a href="${other}">${label}</a>`);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${SITE}${path}">
<meta name="theme-color" content="#0b0d10">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Bash Fighter">
<meta property="og:url" content="${SITE}${path}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${SITE}/link-preview.jpg">
<meta name="twitter:card" content="summary_large_image">
<style>
${stylesheet}</style>
</head>
<body>
${body}
<footer>${otherPages.join('')}<a href="https://github.com/Bash-Entertainment/bash-fighter">Bash Fighter is open source on GitHub</a></footer>
</body>
</html>
`;
}
