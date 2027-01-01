import test from 'node:test'
import assert from 'node:assert/strict'
import {readPaste, cleanItems, maySend, late, duration} from '../src/orderModel.ts'

test('somente número e produtos revisados seguem para a API',()=>{
  const d=readPaste('#0423\n2x Arroz 5 kg\n1x Leite\nCliente: Exemplo\nRua Fictícia 30\n2x R$ 3,00\nObservação avulsa')
  assert.equal(d.number,'0423')
  assert.deepEqual(d.items,[{name:'Arroz 5 kg',qty:2},{name:'Leite',qty:1}])
  assert.equal(d.unknown.length,4)
  assert.ok(!JSON.stringify(d).includes('Fictícia'))
  assert.deepEqual(cleanItems([{...d.items[0],untrusted:'raw'}]),[d.items[0]])
  assert.throws(()=>readPaste('#2\n#3'))
  for (const label of ['R$ 8,50','Telefone 000000000','Rua Fictícia','a@example.invalid','Produto 14,90']) {
    assert.throws(()=>cleanItems([{qty:1,name:label}]))
  }
  for (const qty of [0,1.5,NaN,-1,10000]) assert.throws(()=>cleanItems([{qty,name:'Leite'}]))
})
test('falta e pedido vazio bloqueiam o código',()=>{
  assert.equal(maySend({status:'ready',items:[]}),false)
  assert.equal(maySend({status:'ready',items:[{state:'missing'}]}),false)
  assert.equal(maySend({status:'ready',items:[{state:'done'}]}),true)
})
test('o atraso começa em três minutos e só antes do aceite',()=>{
  const o={status:'sent',created_at:new Date(0).toISOString()}
  assert.equal(late(o,179999),false)
  assert.equal(late(o,180000),true)
  assert.equal(late({...o,status:'work'},240000),false)
  assert.equal(duration(3601),'01:00:01')
})
