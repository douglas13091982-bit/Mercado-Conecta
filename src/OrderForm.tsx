import { useState, type FormEvent } from 'react'
import { ListChecks, Plus, Send, Trash2 } from 'lucide-react'
import type { Workspace } from './access.ts'
import type { Queue } from './useOrders.ts'
import { cleanItems, readPaste, type Order, type DraftItem } from './orderModel.ts'

export function OrderForm({data,q,order,close,saved}:{
  data:Workspace; q:Queue; order?:Order; close:()=>void; saved:()=>void
}){
  const [unit,setUnit]=useState(order?.unit_id??(data.units.length===1?data.units[0].id:''))
  const [number,setNumber]=useState(order?.number??'')
  const [raw,setRaw]=useState('')
  const [unknown,setUnknown]=useState<string[]>([])
  const [items,setItems]=useState<DraftItem[]>(order?.items.map(({name,qty})=>({name,qty}))??[])
  const [review,setReview]=useState(!!order)
  const [error,setError]=useState('')
  const staff=data.members.some(m=>m.unit_id===unit && m.active)
  function generate(){
    try {
      const parsed=readPaste(raw)
      if(parsed.number) setNumber(parsed.number)
      setUnknown(parsed.unknown)
      setItems(parsed.items.length?parsed.items:[{qty:1,name:''}])
      setRaw('')
      setReview(true)
      setError('')
    } catch(e) {if(e instanceof Error) setError(e.message)}
  }
  function update(index:number,changes:Partial<DraftItem>){
    setItems(rows=>rows.map((r,i)=>i===index?{...r,...changes}:r))
  }
  async function submit(e:FormEvent){
    e.preventDefault()
    setError('')
    if(!review){generate();return}
    try{
      const list=cleanItems(items)
      const ok=order?await q.run('edit',order,{items:list}):
        await q.run('create',undefined,{unit_id:unit,number,items:list})
      if(ok) saved()
    }catch(e){if(e instanceof Error) setError(e.message)}
  }
  return <form onSubmit={submit} autoComplete="off">
    <fieldset disabled={q.busy} className="stack">
      <div className="order-fields">
        <label>Mercado<select value={unit} required disabled={!!order} onChange={e=>setUnit(e.target.value)}>
          <option value="">Escolha a unidade</option>
          {data.units.map(u=><option key={u.id} value={u.id}>{u.name} · {u.area}</option>)}
        </select></label>
        <label>Nº do pedido<input placeholder="1234" inputMode="numeric" maxLength={16} pattern="[0-9]+"
          disabled={!!order} required={review} value={number} onChange={e=>setNumber(e.target.value.replace(/\D/g,''))}/></label>
      </div>
      {!order && (!data.units.length || (unit && !staff)) &&
        <p className="signal warn">{!data.units.length?'Cadastre um mercado e um funcionário para começar.':'Cadastre um funcionário ativo em Usuários antes de enviar.'}</p>}
      {!review?<><label>Cole o pedido do iFood<textarea rows={7} autoComplete="off" maxLength={35000} spellCheck={false}
        placeholder={'#1234\n2x Arroz 1 kg\n1x Café 500 g'} value={raw} onChange={e=>setRaw(e.target.value)} /></label>
        <p>Use apenas o número e os produtos. O texto colado é processado neste aparelho e descartado ao gerar a lista.</p>
        <div className="actions">
          <button type="button" className="btn" onClick={()=>{setRaw('');setError('');setReview(true);setItems([{qty:1,name:''}])}}>Adicionar à mão</button>
          <button className="btn primary" type="button" disabled={!raw.trim()} onClick={generate}><ListChecks/>Gerar lista</button>
        </div></>:<>
        {order && order.status!=='sent' && <p className="signal warn">A equipe precisará conferir a lista inteira novamente. Qualquer código em análise perderá a validade.</p>}
        {!!unknown.length && <details className="signal warn" open>
          <summary>Linhas não reconhecidas ({unknown.length})</summary>
          {unknown.map((s,i)=><div key={i}>{s}</div>)}
        </details>}
        <div className="between"><h2>Revise os itens ({items.length})</h2>
          {!order && <button type="button" className="btn secondary" onClick={()=>{setReview(false);setUnknown([]);setError('')}}>Colar de novo</button>}</div>
        <div>{items.map((item,i)=><div key={i} className="item-input">
          <input aria-label={'Quantidade '+(i+1)} type="number" inputMode="numeric" required min={1} max={9999}
            value={item.qty||''} onChange={e=>update(i,{qty:Number(e.target.value)})}/>
          <input aria-label={'Produto '+(i+1)} required placeholder="Nome do produto" maxLength={120}
            value={item.name} onChange={e=>update(i,{name:e.target.value})}/>
          <button type="button" className="icon danger" aria-label={'Excluir item '+(i+1)}
            onClick={()=>setItems(items.filter((_,idx)=>i!==idx))}><Trash2/></button>
        </div>)}</div>
        <button type="button" className="btn" disabled={items.length>=200}
          onClick={()=>setItems([...items,{qty:1,name:''}])}><Plus/> Adicionar item</button>
        <label className="check-line"><input type="checkbox" required key={JSON.stringify([items,number,unit])}/>
          Conferi a lista e retirei preços e dados do cliente.</label>
        <div className="actions"><button type="button" className="btn" onClick={close}>Voltar</button>
          <button type="submit" className="btn primary" disabled={!items.length || (!order && !staff)}>
            <Send/>{q.busy?'Salvando…':order?'Salvar alterações':'Enviar ao mercado'}</button></div>
      </>}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  </form>
}
