// Build estático do nerdnavoz.com — Node puro, sem dependências.
// Lê content/artigos/*.md e gera dist/ (home, /blog, artigos, /admin, assets).
import { readdir, readFile, writeFile, mkdir, cp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(root, 'dist');
const contentDir = path.join(root, 'content', 'artigos');

export const PILARES = [
  'Ciência musical',
  'Musicologia',
  'Teologia musical',
  'Antropologia vocal e musical',
  'História',
  'Psicologia musical',
  'Voz falada',
  'Voz cantada',
  'Cinema e música',
];

const esc = (s = '') =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function slugify(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function parseFrontmatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { data: {}, body: raw };
  const data = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([\w-]+):\s*(.*)$/);
    if (!kv) continue;
    let v = kv[2].trim().replace(/^["']|["']$/g, '');
    if (v === 'true') v = true;
    else if (v === 'false') v = false;
    data[kv[1]] = v;
  }
  return { data, body: m[2] };
}

// Markdown mínimo e seguro: títulos, parágrafos, listas, citação,
// negrito, itálico, código, links e imagens. HTML bruto é escapado.
function inline(s) {
  return esc(s)
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, '<img alt="$1" src="$2" loading="lazy">')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

function mdToHtml(md) {
  const lines = md.split(/\r?\n/);
  const out = [];
  let list = null, para = [];
  const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } };
  const flushList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const line of lines) {
    const t = line.trim();
    if (!t) { flushPara(); flushList(); continue; }
    const h = t.match(/^(#{1,4})\s+(.*)$/);
    if (h) { flushPara(); flushList(); const n = Math.min(h[1].length + 1, 4); out.push(`<h${n}>${inline(h[2])}</h${n}>`); continue; }
    if (/^(-{3,}|\*{3,})$/.test(t)) { flushPara(); flushList(); out.push('<hr>'); continue; }
    if (t.startsWith('> ')) { flushPara(); flushList(); out.push(`<blockquote><p>${inline(t.slice(2))}</p></blockquote>`); continue; }
    const ul = t.match(/^[-*]\s+(.*)$/), ol = t.match(/^\d+[.)]\s+(.*)$/);
    if (ul || ol) {
      flushPara();
      const tag = ul ? 'ul' : 'ol';
      if (list !== tag) { flushList(); out.push(`<${tag}>`); list = tag; }
      out.push(`<li>${inline((ul || ol)[1])}</li>`);
      continue;
    }
    flushList();
    para.push(t);
  }
  flushPara(); flushList();
  return out.join('\n');
}

const CSS = `
:root{--bg:#f2f5f7;--surface:#fff;--ink:#10233b;--muted:#4d6178;--line:#c9d6e2;--coral:#d94f26;--teal:#0e7c7b;--panel:#0d1d33;--panel-ink:#eef4fa}
@media(prefers-color-scheme:dark){:root{--bg:#0a1524;--surface:#122238;--ink:#eef4fa;--muted:#a9bccd;--line:#27405e;--coral:#ff7a4d;--teal:#3ec6c2}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font-family:"Libre Franklin",system-ui,sans-serif;line-height:1.65}
a{color:var(--teal)}header.site{background:var(--panel);color:var(--panel-ink);padding:1rem 1.25rem;display:flex;gap:1.5rem;align-items:baseline;flex-wrap:wrap}
header.site .brand{font-family:"Source Serif 4",Georgia,serif;font-weight:900;font-size:1.35rem;color:var(--panel-ink);text-decoration:none}
header.site nav{display:flex;gap:1.1rem;flex-wrap:wrap}header.site nav a{color:var(--panel-ink);text-decoration:none;font-weight:600}
main{max-width:820px;margin:0 auto;padding:2.5rem 1.25rem 4rem}
h1{font-family:"Source Serif 4",Georgia,serif;font-size:clamp(2rem,5vw,3rem);line-height:1.12;margin:.4rem 0 1rem}
h2,h3{font-family:"Source Serif 4",Georgia,serif;line-height:1.25}
.kicker{font-family:"IBM Plex Mono",monospace;text-transform:uppercase;letter-spacing:.08em;font-size:.8rem;color:var(--coral);font-weight:600}
.meta{color:var(--muted);font-size:.92rem}
.filters{display:flex;gap:.5rem;flex-wrap:wrap;margin:1.5rem 0}
.filters button{border:1px solid var(--line);background:var(--surface);color:var(--ink);border-radius:999px;padding:.4rem .9rem;font:inherit;font-weight:600;cursor:pointer}
.filters button[aria-pressed="true"]{background:var(--coral);border-color:var(--coral);color:#fff}
.card{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:1.4rem 1.5rem;margin:0 0 1.1rem}
.card h2{margin:.3rem 0 .5rem;font-size:1.45rem}.card h2 a{color:var(--ink);text-decoration:none}
.pillar{display:inline-block;font-family:"IBM Plex Mono",monospace;font-size:.75rem;text-transform:uppercase;letter-spacing:.06em;color:var(--teal);font-weight:600}
.empty{border:1px dashed var(--line);border-radius:14px;padding:2.2rem 1.6rem;text-align:center;color:var(--muted);background:var(--surface)}
article .body{font-size:1.08rem}article .body img{max-width:100%;height:auto;border-radius:10px}
blockquote{border-left:4px solid var(--coral);margin:1.4rem 0;padding:.2rem 0 .2rem 1rem;color:var(--muted)}
.bio-foto{width:150px;height:150px;border-radius:50%;object-fit:cover;border:4px solid var(--coral);display:block;margin:0 auto 1rem}.bio-topo{text-align:center}.bio-links{display:grid;gap:.8rem;margin:1.8rem 0}.bio-links a{display:block;background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:1rem 1.2rem;color:var(--ink);text-decoration:none;font-weight:700}.bio-links a span{display:block;color:var(--muted);font-weight:500;font-size:.92rem}.bio-links a:hover{border-color:var(--coral)}
footer.site{border-top:1px solid var(--line);color:var(--muted);padding:1.6rem 1.25rem;text-align:center;font-size:.92rem}
`;

function layout({ title, description, body }) {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<title>${esc(title)} · Nerd na Voz</title>
<meta name="description" content="${esc(description || 'Nerd na Voz — a voz estudada por todos os lados.')}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Source+Serif+4:opsz,wght@8..60,500;8..60,700;8..60,900&family=Libre+Franklin:wght@400;500;600;700;800&family=IBM+Plex+Mono:wght@500;600&display=swap" rel="stylesheet">
<style>${CSS}</style>
</head>
<body>
<header class="site">
  <a class="brand" href="/">Nerd na Voz</a>
  <nav aria-label="Principal">
    <a href="/">Início</a>
    <a href="/blog">Blog</a>
    <a href="/#aulas">Aulas</a>
    <a href="https://www.instagram.com/nerdnavoz_" rel="noopener">@nerdnavoz_</a>
  </nav>
</header>
<main>
${body}
</main>
<footer class="site">Nerd na Voz · nerdnavoz.com · <a href="https://www.instagram.com/nerdnavoz_" rel="noopener">@nerdnavoz_</a></footer>
</body>
</html>
`;
}

function fmtDate(d) {
  const dt = new Date(`${d}T12:00:00`);
  return isNaN(dt) ? esc(d || '') : dt.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
}

async function main() {
  await rm(dist, { recursive: true, force: true });
  await mkdir(dist, { recursive: true });

  // Página inicial atual, com link "Blog" no menu.
  let home = await readFile(path.join(root, 'index.html'), 'utf8');
  if (!home.includes('href="/blog"')) {
    home = home.replace(/(<a href="#aulas">Aulas<\/a>)/, '$1\n      <a href="/blog">Blog</a>');
    if (!home.includes('href="/blog"')) {
      home = home.replace('</nav>', '      <a href="/blog">Blog</a>\n    </nav>');
    }
  }
  await writeFile(path.join(dist, 'index.html'), home);

  // Artigos publicados (draft: true fica fora).
  const files = existsSync(contentDir)
    ? (await readdir(contentDir)).filter((f) => f.endsWith('.md'))
    : [];
  const posts = [];
  for (const file of files) {
    const raw = await readFile(path.join(contentDir, file), 'utf8');
    const { data, body } = parseFrontmatter(raw);
    if (data.draft === true) continue;
    const slug = slugify(data.slug || file.replace(/\.md$/, ''));
    posts.push({
      slug,
      title: data.title || slug,
      date: String(data.date || '').slice(0, 10),
      pillar: data.pillar || '',
      summary: data.summary || '',
      html: mdToHtml(body),
    });
  }
  posts.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  // /blog — lista com filtro por pilar (ou estado vazio).
  const filters = ['Todos', ...PILARES]
    .map((p, i) => `<button type="button" data-filter="${esc(p)}" aria-pressed="${i === 0}">${esc(p)}</button>`)
    .join('\n      ');
  const cards = posts.map((p) => `
    <article class="card" data-pillar="${esc(p.pillar)}">
      <span class="pillar">${esc(p.pillar)}</span>
      <h2><a href="/blog/${p.slug}/">${esc(p.title)}</a></h2>
      ${p.summary ? `<p>${esc(p.summary)}</p>` : ''}
      <p class="meta">${fmtDate(p.date)}</p>
    </article>`).join('\n');
  const listBody = posts.length
    ? `<div class="filters" role="group" aria-label="Filtrar por pilar">\n      ${filters}\n    </div>\n${cards}\n    <p class="empty" id="sem-resultados" hidden>Nenhum artigo neste pilar ainda.</p>
<script>
document.querySelectorAll('[data-filter]').forEach(function(btn){
  btn.addEventListener('click',function(){
    document.querySelectorAll('[data-filter]').forEach(function(b){b.setAttribute('aria-pressed',String(b===btn));});
    var f=btn.getAttribute('data-filter'),vis=0;
    document.querySelectorAll('.card').forEach(function(c){
      var show=f==='Todos'||c.getAttribute('data-pillar')===f;
      c.hidden=!show; if(show)vis++;
    });
    document.getElementById('sem-resultados').hidden=vis>0;
  });
});
</script>`
    : `<div class="empty"><h2>Os primeiros artigos estão a caminho</h2>
<p>Em breve, estudos sobre ciência musical, teologia, antropologia, psicologia, voz falada, voz cantada e a voz no cinema — um pilar de cada vez.</p></div>`;

  await mkdir(path.join(dist, 'blog'), { recursive: true });
  await writeFile(path.join(dist, 'blog', 'index.html'), layout({
    title: 'Blog',
    description: 'Artigos do Nerd na Voz: ciência musical, musicologia, teologia musical, antropologia vocal, história, psicologia musical, voz falada, voz cantada e cinema e música.',
    body: `<p class="kicker">Nerd na Voz · Blog</p>
<h1>A voz, estudada por todos os lados</h1>
<p>Artigos de Josiel Soares sobre os pilares do Nerd na Voz.</p>
${listBody}`,
  }));

  // /blog/<slug>/ por artigo.
  for (const p of posts) {
    const dir = path.join(dist, 'blog', p.slug);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'index.html'), layout({
      title: p.title,
      description: p.summary,
      body: `<article>
<p class="kicker">${esc(p.pillar)}</p>
<h1>${esc(p.title)}</h1>
<p class="meta">Josiel Soares · ${fmtDate(p.date)}</p>
${p.summary ? `<p><strong>${esc(p.summary)}</strong></p>` : ''}
<div class="body">
${p.html}
</div>
<hr>
<p><a href="/blog">← Todos os artigos</a> · Aulas de canto com Josiel: <a href="https://www.instagram.com/nerdnavoz_" rel="noopener">@nerdnavoz_</a></p>
</article>`,
    }));
  }


  // /bio — página de links para Instagram e TikTok.
  const bioLinks = [
    ['Aulas de canto com Josiel', 'Mentoria e aulas particulares — fale comigo', 'https://www.instagram.com/nerdnavoz_'],
    ['Site Nerd na Voz', 'nerdnavoz.com', 'https://nerdnavoz.com/'],
    ['Blog', 'Artigos sobre a voz, um pilar de cada vez', 'https://nerdnavoz.com/blog'],
    ['Instagram @nerdnavoz_', 'O Nerd na Voz no Instagram', 'https://www.instagram.com/nerdnavoz_'],
    ['TikTok @jozielvoz', 'Vídeos curtos', 'https://www.tiktok.com/@jozielvoz'],
    ['YouTube @nerdnavoz', 'Vídeos longos', 'https://www.youtube.com/@nerdnavoz'],
    ['Facebook Josiel Soares', 'Página oficial', 'https://www.facebook.com/profile.php?id=101177105078549'],
  ];
  await mkdir(path.join(dist, 'bio'), { recursive: true });
  await writeFile(path.join(dist, 'bio', 'index.html'), layout({
    title: 'Links',
    description: 'Todas as redes de Josiel Soares e do Nerd na Voz em um só lugar.',
    body: `<div class="bio-topo"><img class="bio-foto" src="/assets/josiel.jpg" alt="Josiel Soares sorrindo ao microfone"><p class="kicker">Josiel Soares · Nerd na Voz</p></div>
<h1>A voz, estudada por todos os lados</h1>
<p>Cantor, professor de canto e diretor musical. Ciência, história, teologia, psicologia e técnica vocal — da voz falada à cantada.</p>
<div class="bio-links">
${bioLinks.map(([nome, desc, url]) => `  <a href="${url}" rel="noopener">${nome}<span>${desc}</span></a>`).join('\n')}
</div>`,
  }));

  // Painel e uploads.
  await cp(path.join(root, 'admin'), path.join(dist, 'admin'), { recursive: true });
  if (existsSync(path.join(root, 'assets'))) {
    await cp(path.join(root, 'assets'), path.join(dist, 'assets'), { recursive: true });
  }

  console.log(`Build OK: home + /blog (${posts.length} artigo(s) publicado(s)) + /bio + /admin -> dist/`);
}

main().catch((err) => { console.error(err); process.exit(1); });
