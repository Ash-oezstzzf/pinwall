// After the GitHub Pages build: give every page its own HTML file, title, description and
// link-preview tags.
//
// GitHub Pages has no server-side routing. Before this, /services was answered by 404.html
// (the app still loaded, but with HTTP status 404 and the home page's title), so search engines
// skipped the page and a shared link showed no preview. GitHub Pages serves /services from
// services.html, so writing one copy of index.html per page fixes both.
//
// Usage: node scripts/static-pages.mjs <dist dir> <config json>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const [distDir, configPath] = process.argv.slice(2);
const config = JSON.parse(readFileSync(configPath, 'utf8'));
const template = readFileSync(join(distDir, 'index.html'), 'utf8');

const escape = (text) =>
  text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function render(page, { canonical = true } = {}) {
  const url = config.siteUrl + page.path;
  const title = escape(page.title);
  const description = escape(page.description);
  const image = config.siteUrl + config.image;
  const tags = [
    canonical ? `<link rel="canonical" href="${url}">` : '',
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${escape(config.siteName)}">`,
    `<meta property="og:title" content="${title}">`,
    `<meta property="og:description" content="${description}">`,
    canonical ? `<meta property="og:url" content="${url}">` : '',
    `<meta property="og:image" content="${image}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="${escape(config.imageAlt)}">`,
    config.locale ? `<meta property="og:locale" content="${config.locale}">` : '',
    `<meta name="twitter:card" content="summary_large_image">`,
  ]
    .filter(Boolean)
    .join('\n  ');
  let html = template.replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`);
  html = /<meta name="description"[^>]*>/.test(html)
    ? html.replace(
        /<meta name="description"[^>]*>/,
        `<meta name="description" content="${description}">`,
      )
    : html.replace('</head>', `  <meta name="description" content="${description}">\n</head>`);
  return html.replace('</head>', `  ${tags}\n</head>`);
}

const write = (file, html) => {
  const target = join(distDir, file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, html);
};

const [home, ...pages] = config.pages;
write('index.html', render(home));
for (const page of pages) write(`${page.path.replace(/\/$/, '')}.html`, render(page));
// Every other address (links with ids, unknown pages) still loads the app from 404.html.
write('404.html', render(config.fallback ?? home, { canonical: false }));

const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...config.pages
    .filter((page) => page.index !== false)
    .map((page) => `  <url><loc>${config.siteUrl}${page.path}</loc></url>`),
  '</urlset>',
  '',
].join('\n');
writeFileSync(join(distDir, 'sitemap.xml'), sitemap);
console.log(`static pages: ${config.pages.length} pages, 404.html and sitemap.xml in ${distDir}`);
