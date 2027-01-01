import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'
import { createClient } from '@supabase/supabase-js'
import { readLocalLink } from '../localMail.mjs'

test('dois navegadores com o Supabase local e tela móvel de 360 px', {timeout:115000},async t=>{
  const cli=JSON.parse(execFileSync('supabase',['status','-o','json'],{
    encoding:'utf8',stdio:['ignore','pipe','pipe']
  }))
  const url=new URL(cli.API_URL)
  assert.ok(['http://127.0.0.1:54321','http://localhost:54321'].includes(url.origin))
  assert.ok(cli.PUBLISHABLE_KEY?.startsWith('sb_publishable_'),'Falta a chave pública do ambiente local')
  const vite=await import('vite')
  process.env.VITE_SUPABASE_URL=url.origin
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY=cli.PUBLISHABLE_KEY
  await vite.build({logLevel:'error'})
  const server=await vite.preview({preview:{host:'localhost',port:5173,strictPort:true}})
  t.after(()=>server.httpServer.close())
  const setup=createClient(url.origin,cli.SECRET_KEY||cli.SERVICE_ROLE_KEY,{
    auth:{persistSession:false,autoRefreshToken:false}
  })
  const run=randomUUID()
  const adminEmail='gestao-'+run+'@example.com', teamEmail='loja-'+run+'@example.com'
  const {error}=await setup.from('mc_members').insert({role:'admin',name:'Admin Teste',email:adminEmail})
  if(error)throw Error('Falha ao preparar a conta local')
  const browser=await chromium.launch({channel:'chrome',headless:true})
  t.after(async()=>{
    await browser.close()
    const members=(await setup.from('mc_members').select('id,unit_id,auth_id').in('email',[adminEmail,teamEmail])).data||[]
    const units=(await setup.from('mc_units').select('id').eq('area',run)).data||[]
    for(const u of units) await setup.from('mc_orders').delete().eq('unit_id',u.id)
    for(const m of members){
      await setup.from('mc_members').delete().eq('id',m.id)
      if(m.auth_id) await setup.auth.admin.deleteUser(m.auth_id)
    }
    for(const u of units) await setup.from('mc_units').delete().eq('id',u.id)
  })
  const pages=await Promise.all([1366,360].map(w=>browser.newPage({
    viewport:{width:w,height:810},locale:'pt-BR',timezoneId:'America/Sao_Paulo',isMobile:w===360,hasTouch:w===360
  })))
  const [admin,market]=pages
  let errors=0
  for(const p of pages) {
    p.setDefaultTimeout(9000)
    p.on('pageerror',()=>{errors++})
    p.on('request',r=>{
      if(r.postData()?.includes('Exemplo oculto'))errors++
    })
  }
  const button=(p,name)=>p.getByRole('button',{name,exact:true})
  const click=(p,name)=>button(p,name).click()
  const fits=async p=>assert.ok(await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open]')]
    .every(el=>el.scrollWidth<=el.clientWidth+1)),'Tela com rolagem horizontal')
  async function login(p,email){
    await p.goto('http://localhost:5173')
    await p.getByLabel('E-mail').fill(email)
    await click(p,'Receber link de acesso')
    await p.getByText('Confira seu e-mail').waitFor()
    await fits(p)
    const link=await readLocalLink(email)
    try {await p.goto(link.href)} catch {throw Error('Retorno do login local indisponível')}
    await button(p,'Ativar alertas').waitFor()
    await click(p,'Ativar alertas')
    await button(p,'Alertas ativos').waitFor()
    await fits(p)
  }
  await login(admin,adminEmail)
  await click(admin,'Mercados')
  await click(admin,'Novo mercado')
  await admin.getByLabel('Nome do mercado').fill('Mercado de teste')
  await admin.getByLabel('Bairro ou identificação').fill(run)
  await click(admin,'Cadastrar mercado')
  await click(admin,'Novo usuário')
  await admin.getByLabel('Nome do funcionário').fill('Equipe de teste')
  await admin.getByLabel('E-mail de acesso').fill(teamEmail)
  await click(admin,'Cadastrar usuário')
  await admin.locator('dialog').waitFor({state:'detached'})
  await click(admin,'Usuários')
  await admin.getByText('Equipe de teste',{exact:true}).waitFor()
  await login(market,teamEmail)
  await click(admin,'Pedidos')
  await click(admin,'Novo pedido')
  await admin.getByLabel('Cole o pedido').fill('#4012\n2x Café\nCliente: Exemplo oculto')
  await click(admin,'Gerar lista')
  await admin.getByText(/Linhas não reconhecidas/).waitFor()
  await admin.getByLabel(/Conferi a lista/).check()
  const started=Date.now()
  await click(admin,'Enviar ao mercado')
  await button(market,'Aceitar pedido').waitFor({timeout:5000})
  t.diagnostic('Pedido no navegador do mercado em '+(Date.now()-started)+' ms')
  await fits(market)
  await click(market,'Aceitar pedido')
  await click(market,'Item em falta')
  await click(market,'Avisar falta')
  await admin.locator('.order-row').filter({hasText:'Com falta'}).click()
  await click(admin,'Resolver')
  await admin.getByLabel('Produto substituto').fill('Café especial')
  await admin.getByLabel(/Já fiz esse ajuste/).check()
  await click(admin,'Substituir item')
  await market.getByText('Café especial',{exact:false}).first().waitFor()
  // A marcação é controlada pela revisão devolvida pelo servidor.
  await market.getByRole('checkbox').click()
  await button(market,'Enviar código').waitFor()
  assert.equal(await market.getByRole('checkbox').isChecked(),true)
  await fits(market)
  await click(admin,'Fechar')
  await admin.locator('nav button').filter({hasText:'Códigos'}).click()
  for(const [i,digits] of ['0012','0045'].entries()){
    await market.getByLabel('Código de coleta',{exact:true}).fill(digits)
    const sent=Date.now()
    await click(market,i?'Reenviar código':'Enviar código')
    await admin.locator('.big-code').filter({hasText:digits}).waitFor({timeout:5000})
    t.diagnostic('Código visível no navegador em '+(Date.now()-sent)+' ms')
    assert.equal(await market.getByText('Pode entregar ao motoboy').count(),0)
    await fits(market)
    if(!i) await click(admin,'Código não aceito')
  }
  await click(admin,'Confirmado')
  await click(admin,'Sim, liberar retirada')
  await market.getByText('Pode entregar ao motoboy').first().waitFor()
  await fits(market)
  await click(admin,'Pedidos')
  await admin.locator('.order-row').filter({hasText:'Retirada confirmada'}).click()
  await click(admin,'Marcar como entregue')
  await market.locator('dialog').getByText('Entrega registrada.').waitFor()
  await market.context().setOffline(true)
  await market.getByText('Sem conexão').waitFor()
  await market.context().setOffline(false)
  await market.getByText('Fila de pedidos').waitFor()
  assert.equal(errors,0,'Falha no navegador ou envio de texto pessoal')
})
