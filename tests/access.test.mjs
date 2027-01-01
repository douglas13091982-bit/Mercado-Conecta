import test from 'node:test'
import assert from 'node:assert/strict'
import { staffInput, unitInput, workspaceFor } from '../src/access.ts'

const a = { id:'a', name:'Mercado A', area:'Centro' }
const b = { id:'b', name:'Mercado B', area:'Sul' }
const worker = {
  id:'worker', auth_id:'account', unit_id:'a', name:'Teste', active:true,
  role:'market', email:'equipe@example.invalid'
}
const admin = { ...worker, id:'admin', auth_id:'owner', unit_id:null, role:'admin' }

test('conta administrativa vê a equipe e as unidades', () => {
  const data = workspaceFor('owner', [worker, admin], [a, b])
  assert.equal(data.me.id, 'admin')
  assert.equal(data.units.length, 2)
  assert.equal(data.members.length, 2)
})
test('funcionário só pode entrar na sua unidade', () => {
  assert.equal(workspaceFor('account',[worker],[a]).units[0].id, 'a')
  for (const units of [[],[b],[a,b]]) assert.equal(workspaceFor('account',[worker],units), null)
  assert.equal(workspaceFor('account',[worker,admin],[a]), null)
})
test('cadastro inativo ou sem vínculo não abre o painel', () => {
  assert.equal(workspaceFor('other',[worker],[a]), null)
  assert.equal(workspaceFor('account',[{...worker,active:false}],[a]), null)
  assert.equal(workspaceFor('account',[{...worker,role:'admin'}],[a]), null)
})
test('o cadastro do funcionário não envia papel nem identidade da autenticação', () => {
  const data = staffInput({...worker,role:'admin',email:'  TESTE@Example.invalid '},[a])
  assert.deepEqual(data,{name:'Teste', email:'teste@example.invalid', active:true, unit_id:'a'})
  assert.throws(() => staffInput(worker, [b]))
  assert.throws(() => staffInput({...worker,email:'invalido'}, [a]))
})
test('cadastro de unidade limpa espaços e ignora identificadores externos', () => {
  assert.deepEqual(unitInput({...a,name:'  Mercado A '}),{name:a.name,area:a.area})
  assert.throws(() => unitInput({...a,area:' '}))
})
