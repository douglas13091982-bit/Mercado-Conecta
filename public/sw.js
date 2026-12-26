// Não persiste respostas autenticadas, páginas, redirecionamentos ou URLs de acesso.
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin) return
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Mercado Conecta</title><body style="font:1rem system-ui;padding:10%;color:#075641"><h1>Sem conexão</h1><p>Reconecte-se para consultar a unidade.</p><a href="/">Tentar novamente</a></body></html>',
    {headers:{'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-store'}}
  )))
})
