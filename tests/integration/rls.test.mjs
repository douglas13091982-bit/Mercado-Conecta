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
  const memberIds = []
  const units = []
  t.after(async () => {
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
})
