# Nerd na Voz — nerdnavoz.com

Site estático: página inicial + blog em `/blog` + painel de publicação
em `/admin` (Decap CMS). Sem imagem gerada por IA. Instagram: @jozielvoz.

## Estrutura

- `index.html` — página inicial atual (o build injeta o link "Blog" no menu)
- `content/artigos/*.md` — artigos em Markdown
  (frontmatter: `title`, `date`, `pillar`, `summary`, `draft`)
- `admin/` — painel Decap CMS (`index.html` + `config.yml`)
- `assets/uploads/` — imagens enviadas pelo painel
- `build.mjs` — gerador estático em Node puro, sem dependências
- `dist/` — saída do build (não vai para o Git)

## Build (Cloudflare Pages)

- Comando de build: `node build.mjs` (ou `npm run build`)
- Pasta de saída: `dist`
- Gera: `dist/index.html`, `dist/blog/index.html`,
  `dist/blog/<slug>/index.html` por artigo publicado,
  `dist/admin/` e `dist/assets/`.
- Artigo com `draft: true` não é publicado.

## Como o Josiel publica pelo painel

1. Abrir `https://nerdnavoz.com/admin` e entrar com a conta GitHub.
2. **Artigos do blog → Novo artigo**: título, data, pilar, resumo e texto.
3. Para guardar sem publicar, ligar **Rascunho**. Para publicar, deixar
   desligado e clicar em **Publicar**.
4. O painel faz commit no GitHub e o Cloudflare Pages reconstrói o site
   sozinho em poucos minutos. O artigo aparece em `nerdnavoz.com/blog`.

## Como o Alfred publica um artigo

1. Criar `content/artigos/<slug>.md` com o frontmatter acima
   (`draft: false` para publicar) e o texto em Markdown.
2. `git add`, `git commit` e `git push` para a branch `main`.
3. O Cloudflare Pages detecta o push, roda `node build.mjs` e publica.

Vale também para edições na página inicial: editar `index.html` e push.

## Pendências para ligar tudo

1. Criar o repositório `jozielvoz/nerd-na-voz` no GitHub e fazer o
   primeiro push desta pasta.
2. No Cloudflare Pages, conectar o projeto ao repositório
   (build `node build.mjs`, saída `dist`), mantendo os domínios
   `nerdnavoz.com` e `www.nerdnavoz.com` já ligados.
3. Autenticação do Decap com GitHub: o backend `github` precisa de um
   provedor OAuth (ex.: um Worker gratuito de OAuth no Cloudflare,
   como o `decap-cms-github-oauth` / Sveltia CMS Authenticator)
   apontado em `base_url`/`auth_endpoint` no `admin/config.yml`,
   ou usar o Git Gateway do Netlify. Sem isso, o `/admin` abre mas o
   login não conclui.
