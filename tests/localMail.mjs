// O Mailpit só recebe mensagens geradas no ambiente do CLI. Nunca imprime o link.
export async function readLocalLink(email) {
  const mailbox = 'http://127.0.0.1:54324/api/v1'
  for (let attempt = 0; attempt < 25; attempt++) {
    const {messages} = await (await fetch(mailbox + '/messages')).json()
    const entry = messages.find(m => m.To.some(to => to.Address === email))
    if (entry) {
      const {HTML} = await (await fetch(mailbox + '/message/' + encodeURIComponent(entry.ID))).json()
      const href = HTML.match(/href="([^"]+\/auth\/v1\/verify\?[^"]+)"/i)?.[1]
      if (!href) throw new Error('Link de confirmação ausente no e-mail local')
      const link = new URL(href.replaceAll('&amp;', '&'))
      if (!['http://127.0.0.1:54321','http://localhost:54321'].includes(link.origin)) {
        throw new Error('Link de teste fora da instância local')
      }
      return link
    }
    await new Promise(resolve => setTimeout(resolve, 400))
  }
  throw new Error('O e-mail local não chegou')
}
