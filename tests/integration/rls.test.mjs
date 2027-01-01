import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'

// Este teste só aceita o Supabase CLI local deste repositório.
// Não usa chaves nem URLs recebidas por variáveis de ambiente.
const cli = JSON.parse(execFileSync('supabase', ['status', '-o', 'json'], {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
}))
const url = new URL(cli.API_URL)
assert.ok(['http://127.0.0.1:54321', 'http://localhost:54321'].includes(url.origin))
const client = key => createClient(url.origin, key, {
  auth: {persistSession:false, autoRefreshToken:false, detectSessionInUrl:false}
})
const publicKey = cli.PUBLISHABLE_KEY || cli.ANON_KEY
const setup = client(cli.SECRET_KEY || cli.SERVICE_ROLE_KEY)
const fresh = () => client(publicKey)
const ok = async request => {
  const result = await request
  if (result.error) throw new Error('Falha na API local: '+(result.error.code || result.error.status || 'erro'))
  return result.data
}
async function denied(request) {
  const {error, data} = await request
  assert.ok(error?.code === '42501' || (!error && Array.isArray(data) && data.length === 0),
    'Operação indevida não foi bloqueada pela API')
}

test('isolamento por unidade na API REST e bloqueio na sessão já aberta', async t => {
  const run = randomUUID()
  const accounts = []
  const orderIds = []
  const memberIds = []
  const units = []
  t.after(async () => {
    for (const id of orderIds) await ok(setup.from('mc_orders').delete().eq('id',id))
    for (const id of memberIds) await ok(setup.from('mc_members').delete().eq('id', id))
    for (const id of accounts) await ok(setup.auth.admin.deleteUser(id))
    for (const id of units) await ok(setup.from('mc_units').delete().eq('id', id))
  })

  async function login(who, unit, creator) {
    const email = who+'-'+run+'@example.com'
    const fields = {name:who,email,unit_id:unit}
    if (!unit) fields.role = 'admin'
    const member = await ok(creator.from('mc_members').insert(fields).select('id').single())
    memberIds.push(member.id)
    const pw = randomUUID()+'A1!'
    const {user} = await ok(setup.auth.admin.createUser({email,password:pw,email_confirm:true}))
    accounts.push(user.id)
    const db = fresh()
    await ok(db.auth.signInWithPassword({email,password:pw}))
    assert.deepEqual(await ok(db.from('mc_units').select('id')), [])
    assert.equal(await ok(db.rpc('mc_bind_account')), true)
    return {db,id:member.id}
  }

  const {db:admin} = await login('admin', null, setup)
  for (const name of ['A','B']) {
    const u = await ok(admin.from('mc_units').insert({name,area:run}).select('id').single())
    units.push(u.id)
  }
  const [a,b] = units
  const {db:one,id:me} = await login('one', a, admin)
  const {db:two,id:other} = await login('two', b, admin)
  await denied(fresh().from('mc_units').select('*'))
  assert.equal((await ok(admin.from('mc_units').select('id').in('id',units))).length,2)
  assert.deepEqual(await ok(one.from('mc_units').select('id')),[{id:a}])
  assert.deepEqual(await ok(two.from('mc_units').select('id')),[{id:b}])
  assert.deepEqual(await ok(one.from('mc_members').select('id')),[{id:me}])
  await denied(one.from('mc_units').select('*').eq('id',b))
  await denied(one.from('mc_members').select('*').eq('id',other))
  await denied(one.from('mc_audit').select('*'))
  await denied(one.from('mc_units').update({name:'sem direito'}).eq('id',b).select())
  await denied(one.from('mc_units').insert({name:'fora',area:run}).select())
  await denied(one.from('mc_members').update({unit_id:b}).eq('id',me).select())
  await denied(one.from('mc_members').update({role:'admin',unit_id:null}).eq('id',me).select())
  await denied(admin.from('mc_members').update({role:'admin'}).eq('id',me).select())
  await denied(one.from('mc_members').delete().eq('id',me).select())

  const change=(db,action,id,revision,data={})=>db.rpc('mc_change',{
    p_action:action,p_id:id,p_revision:revision,p_data:data
  })
  const rejectedChange=async req=>{
    const result=await req
    assert.ok(/^MC_/.test(result.error?.message||''),'Permissão ou transição inválida foi aceita')
  }
  const data={unit_id:a,number:'1042',items:[
    {qty:2,name:'Arroz 1 kg',ignored:'untrusted'},{qty:1,name:'Café'}
  ]}
  await rejectedChange(change(one,'create',null,null,data))
  await rejectedChange(change(admin,'create',null,null,{...data,items:[{qty:1,name:'Rua Fictícia 30'}]}))
  async function observe(db,event,filter) {
    const events=[]
    const {data:{session}}=await db.auth.getSession()
    await db.realtime.setAuth(session.access_token)
    const channel = db.channel('orders-'+randomUUID()).on('postgres_changes',
      {event,schema:'public',table:'mc_orders',filter}, e=>events.push(e.new))
    t.after(async()=>{await db.removeChannel(channel); db.realtime.disconnect()})
    await new Promise((resolve,reject)=>{
      const limit=setTimeout(()=>reject(new Error('Realtime indisponível')),12000)
      channel.on('system',{},event=>{t.diagnostic('Canal '+event.extension+' '+event.status)})
      channel.subscribe(status=>{
        if(status==='SUBSCRIBED'){clearTimeout(limit);resolve()}
      })
    })
    // O primeiro canal da instância inicia a replicação do Postgres.
    await new Promise(resolve=>setTimeout(resolve,700))
    return events
  }
  const beyond=[]
  async function delivered(events,since,verify,what) {
    while (Date.now()-since<5000 && !events.some(verify))
      await new Promise(resolve=>setTimeout(resolve,25))
    if(!events.some(verify) || Date.now()-since>=5000) {beyond.push(what);return}
    t.diagnostic(what+' via Realtime em '+(Date.now()-since)+' ms')
  }
  const queue = await observe(one,'INSERT','unit_id=eq.'+a)
  const forbidden = await observe(two,'INSERT','unit_id=eq.'+a)
  const created=Date.now()
  const remote=await ok(change(admin,'create',null,null,data))
  orderIds.push(remote)
  await delivered(queue,created,o=>o.id===remote,'Pedido')
  const pickup=(db,action,revision,value=null,id=remote)=>db.rpc('mc_pickup',{
    p_action:action,p_id:id,p_revision:revision,p_value:value
  })
  await rejectedChange(change(admin,'create',null,null,{...data,number:'01042'}))
  const second=await ok(change(admin,'create',null,null,{...data,unit_id:b}))
  orderIds.push(second)
  const read=async (db,id=remote)=>ok(db.from('mc_orders').select('*').eq('id',id).single())
  const first=await read(one)
  assert.equal(first.items[0].ignored,undefined)
  assert.equal(first.status,'sent')
  await denied(two.from('mc_orders').select('*').eq('id',remote))
  await denied(two.from('mc_events').select('*').eq('order_id',remote))
  await denied(one.from('mc_orders').update({status:'authorized'}).eq('id',remote).select())
  await rejectedChange(change(two,'accept',remote,1))
  await ok(change(one,'accept',remote,1))
  await rejectedChange(change(one,'check',remote,1,{index:0,done:true}))
  await ok(change(one,'missing',remote,2,{index:0,suggestion:'Arroz integral'}))
  await ok(change(one,'check',remote,3,{index:1,done:true}))
  assert.equal((await read(admin)).status,'missing')
  await rejectedChange(pickup(one,'send',4,'004217'))
  await rejectedChange(change(one,'remove',remote,4,{index:0,adjusted:true}))
  await rejectedChange(change(admin,'remove',remote,4,{index:0}))
  await ok(change(admin,'replace',remote,4,{index:0,adjusted:true,item:{name:'Arroz integral',qty:2}}))
  assert.equal((await read(one)).status,'work')
  await ok(change(one,'check',remote,5,{index:0,done:true}))
  assert.equal((await read(admin)).status,'ready')
  await ok(change(admin,'edit',second,1,{items:data.items}))
  await ok(change(two,'accept',second,2))
  await ok(change(two,'missing',second,3,{index:0}))
  await ok(change(admin,'remove',second,4,{index:0,adjusted:true}))
  await ok(change(admin,'cancel',second,5))
  await rejectedChange(change(two,'check',second,6,{index:0,done:true}))
  assert.equal((await read(two,second)).status,'cancelled')
  const updates=await observe(admin,'UPDATE','id=eq.'+remote)
  await rejectedChange(pickup(two,'send',6,'004217'))
  await rejectedChange(pickup(admin,'send',6,'004217'))
  await rejectedChange(pickup(one,'send',6,'abc'))
  const posted=Date.now()
  await ok(pickup(one,'send',6,'004217'))
  await delivered(updates,posted,o=>o.status==='code','Aviso de coleta')
  assert.equal((await ok(pickup(admin,'read',7)))==='004217',true)
  if(Date.now()-posted>=5000) beyond.push('Consulta do código')
  await rejectedChange(pickup(two,'read',7))
  await rejectedChange(pickup(one,'confirm',7))
  await rejectedChange(pickup(admin,'deliver',7))
  await ok(pickup(admin,'refuse',7))
  assert.equal((await read(one)).refused,true)
  await rejectedChange(pickup(admin,'read',8))
  await ok(pickup(one,'send',8,'000777'))
  await rejectedChange(pickup(admin,'confirm',7))
  assert.equal((await ok(pickup(admin,'read',9)))==='000777',true)
  await ok(pickup(admin,'confirm',9))
  assert.equal((await read(one)).status,'authorized')
  await rejectedChange(change(admin,'cancel',remote,10))
  await rejectedChange(pickup(one,'deliver',10))
  await ok(pickup(admin,'deliver',10))
  assert.equal((await read(one)).status,'delivered')
  await rejectedChange(pickup(admin,'read',11))
  await rejectedChange(change(admin,'create',null,null,data))
  const history=await ok(one.from('mc_events').select('*').eq('order_id',remote))
  assert.ok(history.every(e=>e.actor_id && e.happened_at && e.actor_name))
  assert.ok(history.length>=11)
  assert.ok(!/004217|000777/.test(JSON.stringify([history,updates,await read(admin)])))
  assert.equal(forbidden.length,0)
  assert.ok((await one.schema('mc_private').from('pickup').select('*')).error)
  await ok(one.auth.updateUser({data:{role:'admin',unit_id:b}}))
  assert.deepEqual(await ok(one.from('mc_units').select('id')),[{id:a}])
  await ok(admin.from('mc_members').update({unit_id:b}).eq('id',me).select().single())
  assert.deepEqual(await ok(one.from('mc_units').select('id')),[{id:b}])
  await ok(admin.from('mc_members').update({active:false}).eq('id',me).select().single())
  assert.equal(await ok(one.rpc('mc_bind_account')),false)
  await denied(one.from('mc_units').select('id'))
  await denied(one.from('mc_members').select('id'))
  const audit = await ok(admin.from('mc_audit').select('actor_id,action,occurred_at').eq('entity_id',me))
  assert.ok(audit.some(row=>row.action==='member_disabled' && row.actor_id===accounts[0] && row.occurred_at))
  assert.ok(audit.some(row=>row.action==='account_bound' && row.actor_id===accounts[1]))
  const rejected = await fresh().auth.signInWithOtp({email:'blocked-'+run+'@example.com'})
  assert.ok(rejected.error, 'O hook deve negar cadastro de e-mail não autorizado')
  assert.deepEqual(beyond,[],'Eventos fora dos 5 segundos')
})

// O Mailpit só recebe mensagens geradas no ambiente do CLI. Nunca imprime o link.
async function readLocalLink(email) {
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

test('primeiro login com link local, verificação PKCE e vínculo de e-mail', async t => {
  const email = 'login-'+randomUUID()+'@example.com'
  const member = await ok(setup.from('mc_members').insert({
    email, name: 'Admin de teste', role: 'admin'
  }).select('id').single())
  t.after(async () => {
    const record = await ok(setup.from('mc_members').delete().eq('id',member.id).select('auth_id').single())
    if (record.auth_id) await ok(setup.auth.admin.deleteUser(record.auth_id))
  })

  const db = createClient(url.origin, publicKey, {
    auth: {flowType:'pkce', persistSession:false, autoRefreshToken:false, detectSessionInUrl:false},
  })
  await ok(db.auth.signInWithOtp({
    email, options: {emailRedirectTo:'http://localhost:5173/',shouldCreateUser:true}
  }))
  const link = await readLocalLink(email)
  const result = await fetch(link,{redirect:'manual'})
  const target = new URL(result.headers.get('location') || 'http://localhost/')
  const code = target.searchParams.get('code')
  if (!code || target.origin !== 'http://localhost:5173') throw new Error('Falha no retorno PKCE')
  await ok(db.auth.exchangeCodeForSession(code))
  assert.equal(await ok(db.rpc('mc_bind_account')),true)
  const profile = await ok(db.from('mc_members').select('role').eq('id',member.id).single())
  assert.equal(profile.role,'admin')
  await ok(db.auth.signOut())
})
