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
:root{--bg:#f2f5f7;--surface:#fff;--ink:#10233b;--muted:#4d6178;--line:#c9d6e2;--coral:#ffc94d;--teal:#1b7fb8;--panel:#0d1d33;--panel-ink:#eef4fa}
@media(prefers-color-scheme:dark){:root{--bg:#0a1524;--surface:#122238;--ink:#eef4fa;--muted:#a9bccd;--line:#27405e;--coral:#ffc94d;--teal:#4fb3e8}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font-family:"Libre Franklin",system-ui,sans-serif;line-height:1.65}
a{color:var(--teal)}header.site{background:var(--panel);color:var(--panel-ink);padding:1rem 1.25rem;display:flex;gap:1.5rem;align-items:baseline;flex-wrap:wrap}
header.site .brand{font-family:"Source Serif 4",Georgia,serif;font-weight:900;font-size:1.35rem;color:var(--panel-ink);text-decoration:none}
header.site nav{display:flex;gap:1.1rem;flex-wrap:wrap}header.site nav a{color:var(--panel-ink);text-decoration:none;font-weight:600}
main{max-width:820px;margin:0 auto;padding:2.5rem 1.25rem 4rem}
h1{font-family:"Source Serif 4",Georgia,serif;font-size:clamp(2rem,5vw,3rem);line-height:1.12;margin:.4rem 0 1rem}
h2,h3{font-family:"Source Serif 4",Georgia,serif;line-height:1.25}
.kicker{font-family:"IBM Plex Mono",monospace;text-transform:uppercase;letter-spacing:.08em;font-size:.8rem;color:var(--teal);font-weight:600}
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
.bio-foto{width:150px;height:150px;border-radius:50%;object-fit:cover;border:4px solid var(--coral);display:block;margin:0 auto 1rem}.bio-topo{text-align:center}.bio-links{display:grid;gap:.8rem;margin:1.8rem 0}.bio-links a{display:flex;align-items:center;gap:1rem;background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:1rem 1.2rem;color:var(--ink);text-decoration:none;font-weight:700}.bio-links a svg{width:26px;height:26px;flex:none;color:var(--coral)}.bio-links a span{display:block;color:var(--muted);font-weight:500;font-size:.92rem}.bio-links a:hover{border-color:var(--coral)}
header.site{align-items:center}footer.site{border-top:1px solid var(--line);color:var(--muted);padding:1.6rem 1.25rem;text-align:center;font-size:.92rem}
`;


const ICONES = {
  aulas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
  site: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
  blog: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
  instagram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="0.5" fill="currentColor"/></svg>',
  tiktok: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z"/></svg>',
  youtube: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22.54 6.42a2.78 2.78 0 0 0-1.95-2C18.88 4 12 4 12 4s-6.88 0-8.59.46a2.78 2.78 0 0 0-1.95 2A29 29 0 0 0 1 11.75a29 29 0 0 0 .46 5.33A2.78 2.78 0 0 0 3.41 19c1.71.46 8.59.46 8.59.46s6.88 0 8.59-.46a2.78 2.78 0 0 0 1.95-2 29 29 0 0 0 .46-5.25 29 29 0 0 0-.46-5.33z"/><path d="m9.75 15.02 5.75-3.27-5.75-3.27z" fill="currentColor" stroke="none"/></svg>',
  facebook: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/></svg>',
};

function layout({ title, description, body }) {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<link rel="icon" type="image/png" href="/assets/favicon.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Nerd na Voz">
<meta property="og:title" content="${esc(title)} · Nerd na Voz">
<meta property="og:description" content="${esc(description || 'Nerd na Voz — nerdices musicais.')}">
<meta property="og:image" content="https://nerdnavoz.com/assets/og-image.png">
<meta name="twitter:card" content="summary_large_image">
<title>${esc(title)} · Nerd na Voz</title>
<meta name="description" content="${esc(description || 'Nerd na Voz — nerdices musicais.')}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Source+Serif+4:opsz,wght@8..60,500;8..60,700;8..60,900&family=Libre+Franklin:wght@400;500;600;700;800&family=IBM+Plex+Mono:wght@500;600&display=swap" rel="stylesheet">
<style>${CSS}</style>
</head>
<body>
<header class="site">
  <a class="brand" href="/"><img src="/assets/logo-canario.png" alt="" width="46" height="40" style="vertical-align:middle;margin-right:.5rem">Nerd na Voz</a>
  <nav aria-label="Menu principal">
    <a href="/">Início</a>
    <a href="/blog">Blog</a>
    <a href="/#aulas">Aulas</a>
    <a href="/sobre">Sobre</a>
    <a href="/contato">Contato</a>
  </nav>
</header>
<main>
${body}
<section style="margin-top:3rem"><h2>Nerdices musicais no seu e-mail</h2><p>Receba os artigos novos do Nerd na Voz e fique sabendo primeiro dos cursos e das aulas. Sem spam, só música boa.</p><form action="https://app.kit.com/forms/10411818/subscriptions" method="post" target="kit-frame" onsubmit="this.querySelector('button').textContent='Inscrevendo...';setTimeout(()=>{this.innerHTML='<p style=&quot;font-weight:700&quot;>Inscrição feita! Confira seu e-mail para confirmar.</p>'},1200)" style="display:flex;gap:10px;flex-wrap:wrap;max-width:560px">
<input type="email" name="email_address" required placeholder="Seu melhor e-mail" aria-label="Seu e-mail" style="flex:1;min-width:220px;padding:14px 16px;border:2px solid var(--line,#ccc);border-radius:10px;font:inherit">
<button type="submit" style="padding:14px 22px;border:0;border-radius:10px;background:#ffc94d;color:#10233b;font:inherit;font-weight:800;cursor:pointer">Quero receber</button>
</form>
<iframe name="kit-frame" title="Inscrição" style="display:none"></iframe>
<p style="font-size:.9rem;opacity:.75">Sem spam. Cancele quando quiser.</p></section>
</main>
<footer class="site">Nerd na Voz · nerdnavoz.com · <a href="/sobre">Sobre</a> · <a href="/contato">Contato</a> · <a href="/privacidade">Política de Privacidade</a>
<span class="redes" style="display:flex;gap:12px;flex-wrap:wrap;justify-content:center;margin-top:10px"><a href="https://www.instagram.com/nerdnavoz_/" target="_blank" rel="noopener" aria-label="Instagram do Nerd na Voz" title="Instagram" style="display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border:2px solid var(--line);border-radius:50%"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="0.5" fill="currentColor"/></svg></a><a href="https://www.tiktok.com/@jozielvoz" target="_blank" rel="noopener" aria-label="TikTok do Nerd na Voz" title="TikTok" style="display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border:2px solid var(--line);border-radius:50%"><svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z"/></svg></a><a href="https://www.youtube.com/@nerdnavoz" target="_blank" rel="noopener" aria-label="YouTube do Nerd na Voz" title="YouTube" style="display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border:2px solid var(--line);border-radius:50%"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22.54 6.42a2.78 2.78 0 0 0-1.95-2C18.88 4 12 4 12 4s-6.88 0-8.59.46a2.78 2.78 0 0 0-1.95 2A29 29 0 0 0 1 11.75a29 29 0 0 0 .46 5.33A2.78 2.78 0 0 0 3.41 19c1.71.46 8.59.46 8.59.46s6.88 0 8.59-.46a2.78 2.78 0 0 0 1.95-2 29 29 0 0 0 .46-5.25 29 29 0 0 0-.46-5.33z"/><path d="m9.75 15.02 5.75-3.27-5.75-3.27z" fill="currentColor" stroke="none"/></svg></a><a href="https://www.facebook.com/nerdnavoz" target="_blank" rel="noopener" aria-label="Facebook do Nerd na Voz" title="Facebook" style="display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border:2px solid var(--line);border-radius:50%"><svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/></svg></a></span>
</footer>
<a href="https://wa.me/5511936194445?text=Ol%C3%A1%2C%20Josiel!%20Quero%20saber%20mais%20sobre%20as%20aulas%20de%20canto." target="_blank" rel="noopener" aria-label="Falar com Josiel no WhatsApp" style="position:fixed;right:18px;bottom:18px;z-index:60;width:58px;height:58px;border-radius:50%;background:#25d366;display:flex;align-items:center;justify-content:center;box-shadow:0 6px 18px rgba(0,0,0,.35)"><svg viewBox="0 0 24 24" width="30" height="30" fill="#fff" aria-hidden="true"><path d="M17.5 14.4c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.48-1.77-1.65-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.5 0 1.47 1.07 2.9 1.22 3.1.15.2 2.11 3.22 5.1 4.51.71.31 1.27.49 1.7.63.72.23 1.37.2 1.88.12.57-.09 1.76-.72 2.01-1.42.25-.7.25-1.29.17-1.42-.07-.13-.27-.2-.57-.35M12.04 21.79h-.01a9.87 9.87 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.86 9.86 0 0 1-1.51-5.26c0-5.45 4.44-9.88 9.9-9.88a9.83 9.83 0 0 1 9.88 9.89c0 5.45-4.44 9.88-9.89 9.88m8.42-18.3A11.82 11.82 0 0 0 12.04 0C5.5 0 .16 5.34.16 11.9c0 2.1.55 4.14 1.59 5.95L.06 24l6.3-1.65a11.9 11.9 0 0 0 5.68 1.45h.01c6.55 0 11.89-5.34 11.89-11.9 0-3.18-1.24-6.16-3.48-8.41"/></svg></a>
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
<h1>Nerdices musicais</h1>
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



  // Páginas institucionais (Sobre, Contato, Privacidade) — exigidas para monetização.
  const paginas = {
    sobre: {
      title: 'Sobre',
      description: 'Sobre Josiel Soares e o projeto Nerd na Voz.',
      body: `<p class="kicker">Nerd na Voz</p>
<h1>Sobre</h1>
<p>O <strong>Nerd na Voz</strong> é o projeto de <strong>Josiel Soares</strong> para estudar voz e música misturando ciência musical, teologia, psicologia, antropologia, hinologia, cinema e filosofia — de forma bem-humorada, irreverente e sincera. A apresentação completa dele está na <a href="/#quem-sou">página principal</a>.</p>
<p>Josiel também oferece mentoria e aulas particulares de canto, online e presenciais. Para saber mais, fale pelo <a href="/contato">contato</a> ou pelo Instagram <a href="https://www.instagram.com/nerdnavoz_" rel="noopener">@nerdnavoz_</a>.</p>`,
    },
    contato: {
      title: 'Contato',
      description: 'Fale com Josiel Soares, do Nerd na Voz.',
      body: `<p class="kicker">Nerd na Voz</p>
<h1>Contato</h1>
<p>Para aulas de canto, mentoria, convites, parcerias ou dúvidas sobre o conteúdo do site, fale com Josiel Soares:</p>
<ul>
<li>WhatsApp (aulas e mentoria): <a href="https://wa.me/5511936194445?text=Ol%C3%A1%2C%20Josiel!%20Quero%20saber%20mais%20sobre%20as%20aulas%20de%20canto." rel="noopener">+55 11 93619-4445</a></li>
<li>Instagram: <a href="https://www.instagram.com/nerdnavoz_" rel="noopener">@nerdnavoz_</a></li>
<li>YouTube: <a href="https://www.youtube.com/@nerdnavoz" rel="noopener">@nerdnavoz</a></li>
<li>TikTok: <a href="https://www.tiktok.com/@jozielvoz" rel="noopener">@jozielvoz</a></li>
<li>Facebook: <a href="https://www.facebook.com/nerdnavoz" rel="noopener">facebook.com/nerdnavoz</a></li>
</ul>
<p>Todas as redes em um só lugar: <a href="/bio">nerdnavoz.com/bio</a>.</p>`,
    },
    privacidade: {
      title: 'Política de Privacidade',
      description: 'Política de Privacidade do site nerdnavoz.com.',
      body: `<p class="kicker">Nerd na Voz</p>
<h1>Política de Privacidade</h1>
<p><em>Última atualização: 29 de dezembro de 2026.</em></p>
<h2>Quem somos</h2>
<p>Este site, nerdnavoz.com, é mantido por Josiel Soares, responsável pelo projeto Nerd na Voz. Para questões sobre privacidade, use os canais da página de <a href="/contato">contato</a>.</p>
<h2>Dados que coletamos</h2>
<p>Não pedimos cadastro para ler os artigos. Se você entrar em contato por WhatsApp, e-mail ou redes sociais, usaremos apenas os dados que você enviar (como nome e mensagem) para responder e, se for o caso, combinar aulas ou mentoria.</p>
<h2>Cookies e anúncios</h2>
<p>Este site pode exibir anúncios de parceiros, como o Google AdSense. Esses parceiros podem usar cookies para exibir anúncios com base nas suas visitas a este e a outros sites. Você pode desativar a publicidade personalizada nas <a href="https://adssettings.google.com" rel="noopener">Configurações de anúncios do Google</a> e gerenciar ou bloquear cookies nas configurações do seu navegador.</p>
<h2>Estatísticas</h2>
<p>Podemos usar ferramentas de estatísticas de acesso para entender quais artigos são mais lidos e melhorar o conteúdo. Esses dados são agregados e não identificam você pessoalmente.</p>
<h2>Links externos</h2>
<p>O site contém links para redes sociais e outros sites. Não somos responsáveis pelas práticas de privacidade desses terceiros; recomendamos ler as políticas de cada um.</p>
<h2>Seus direitos</h2>
<p>Conforme a Lei Geral de Proteção de Dados (LGPD), você pode solicitar acesso, correção ou exclusão dos seus dados pessoais que tenhamos recebido. Basta pedir pelos canais de <a href="/contato">contato</a>.</p>
<h2>Alterações</h2>
<p>Esta política pode ser atualizada. A data no topo indica a versão vigente.</p>`,
    },
  };
  for (const [slug, pagina] of Object.entries(paginas)) {
    await mkdir(path.join(dist, slug), { recursive: true });
    await writeFile(path.join(dist, slug, 'index.html'), layout(pagina));
  }

  // /bio — página de links para Instagram e TikTok.
  const bioLinks = [
    ['Aulas de canto com Josiel', 'Mentoria e aulas particulares — chamar no WhatsApp', 'https://wa.me/5511936194445?text=Ol%C3%A1%2C%20Josiel!%20Quero%20saber%20mais%20sobre%20as%20aulas%20de%20canto.', 'aulas'],
    ['YouTube @nerdnavoz', 'Vídeos longos', 'https://www.youtube.com/@nerdnavoz', 'youtube'],
    ['Site Nerd na Voz', 'nerdnavoz.com', 'https://nerdnavoz.com/', 'site'],
    ['Blog', 'Artigos sobre a voz, um pilar de cada vez', 'https://nerdnavoz.com/blog', 'blog'],
    ['Instagram @nerdnavoz_', 'O Nerd na Voz no Instagram', 'https://www.instagram.com/nerdnavoz_', 'instagram'],
    ['TikTok @jozielvoz', 'Vídeos curtos', 'https://www.tiktok.com/@jozielvoz', 'tiktok'],
    ['Facebook @nerdnavoz', 'Página oficial', 'https://www.facebook.com/nerdnavoz', 'facebook'],
  ];
  await mkdir(path.join(dist, 'bio'), { recursive: true });
  await writeFile(path.join(dist, 'bio', 'index.html'), `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<link rel="icon" type="image/png" href="/assets/favicon.png">
<title>Josiel Soares · Nerd na Voz</title>
<meta name="description" content="Todas as redes de Josiel Soares e do Nerd na Voz em um só lugar.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Source+Serif+4:opsz,wght@8..60,500;8..60,700;8..60,900&family=Libre+Franklin:wght@400;500;600;700;800&family=IBM+Plex+Mono:wght@500;600&display=swap" rel="stylesheet">
<style>${CSS}main{max-width:560px;padding-top:3rem}</style>
</head>
<body>
<main>
<div class="bio-topo"><img class="bio-foto" src="/assets/josiel.jpg" alt="Josiel Soares sorrindo ao microfone"><p class="kicker">Josiel Soares · Nerd na Voz</p></div>
<p style="text-align:center">Cantor, professor de canto e diretor musical. Ciência, história, teologia, psicologia e técnica vocal — da voz falada à cantada.</p>
<div class="bio-links">
${bioLinks.map(([nome, desc, url, icone]) => `  <a href="${url}" rel="noopener">${ICONES[icone] || ''}<span style="display:block"><strong>${nome}</strong><span>${desc}</span></span></a>`).join('\n')}
</div>
</main>
</body>
</html>
`);


  // SEO: sitemap, robots e página 404.
  const urls = ['/', '/blog/', '/sobre/', '/contato/', '/privacidade/', '/bio/',
    ...posts.map((p) => `/blog/${p.slug}/`)];
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>https://nerdnavoz.com${u}</loc></url>`).join('\n')}\n</urlset>\n`;
  await writeFile(path.join(dist, 'sitemap.xml'), sitemap);
  await writeFile(path.join(dist, 'robots.txt'), 'User-agent: *\nAllow: /\nDisallow: /admin/\nSitemap: https://nerdnavoz.com/sitemap.xml\n');
  await writeFile(path.join(dist, '404.html'), layout({
    title: 'Página não encontrada',
    description: 'Esta página não existe no Nerd na Voz.',
    body: `<div style="text-align:center;padding:2rem 0"><img src="/assets/logo-canario.png" alt="Canário do Nerd na Voz" width="220" style="max-width:70%"><h1>Essa nota não existe</h1><p>A página que você procura não está aqui. Volte para a <a href="/">página inicial</a> ou leia o <a href="/blog">blog</a>.</p></div>`,
  }));

  // Painel e uploads.
  await cp(path.join(root, 'admin'), path.join(dist, 'admin'), { recursive: true });
  if (existsSync(path.join(root, 'assets'))) {
    await cp(path.join(root, 'assets'), path.join(dist, 'assets'), { recursive: true });
  }

  console.log(`Build OK: home + /blog (${posts.length} artigo(s) publicado(s)) + /bio + /admin -> dist/`);
}

main().catch((err) => { console.error(err); process.exit(1); });
