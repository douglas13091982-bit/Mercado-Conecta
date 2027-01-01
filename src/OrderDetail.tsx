import { useEffect, useState } from 'react'
import { Check, ChevronDown, CircleCheck, Clock3, Copy, History, PencilLine, Send, X } from 'lucide-react'
import type { Unit } from './access.ts'
import type { Queue } from './useOrders.ts'
import { labels, time, elapsed, duration, resolved, maySend, validName, type EventLine, type Order } from './orderModel.ts'

type Props={q:Queue;o:Order}
export function UnitName({unit}:{unit?:Unit}){
  if(!unit)return <span>Atualizando unidade…</span>
  return <span className="identity">
    <svg className="size-10" aria-hidden="true"><use href={'/markets.svg#market'+(parseInt(unit.id[0],16)%3)}/></svg>
    <span><strong>{unit.name}</strong><small>{unit.area}</small></span>
  </span>
}
export function Badge({o}:{o:Order}){
  return <span className={'badge '+(o.refused?'missing':o.status)}>{o.refused?'Código recusado':labels[o.status]}</span>
}
export function Progress({o}:{o:Order}){
  return <span className="progress"><span><i style={{width:(100*resolved(o)/o.items.length)+'%'}}/></span>
    {resolved(o)} / {o.items.length}</span>
}
export function Release({o}:{o:Order}){
  if(o.status==='authorized')return <div className="signal allow" role="status"><CircleCheck/><strong>Pode entregar ao motoboy</strong></div>
  if(o.status==='cancelled')return <p role="alert">Pedido cancelado. Não entregue a sacola.</p>
  if(o.status==='delivered')return <p className="signal">Entrega registrada.</p>
  if(o.refused)return <p role="alert"><strong>Código não aceito.</strong> Não entregue a sacola. Confira o código e envie de novo.</p>
  if(o.status==='ready' || o.status==='code')return <div className="signal warn">
    <strong>{o.status==='ready'?'Peça o código ao motoboy':'Aguarde a confirmação'}</strong>
    <div>Não entregue a sacola.</div></div>
  if(o.status==='missing')return <p className="signal warn">Falta avisada. Separe os demais itens enquanto aguarda a decisão.</p>
  if(o.status==='work')return <p className="signal">Marque os itens separados. O código será liberado após resolver toda a lista.</p>
  return null
}

export function Pickup({o,q}:Props){
  const [code,setCode]=useState('')
  const [feedback,setFeedback]=useState('')
  const [check,setCheck]=useState(false)
  const [attempt,retry]=useState(0)
  useEffect(()=>{
    if(o.status!=='code' || !q.admin)return
    let ok=true
    setCode('')
    setFeedback('')
    void q.db.rpc('mc_pickup',{p_action:'read',p_id:o.id,p_revision:o.revision})
      .abortSignal(AbortSignal.timeout(5000)).then(({data,error})=>{
        if(!ok)return
        if(error || typeof data!=='string') setFeedback('Falha ao consultar. Tente de novo.')
        else setCode(data)
      })
    return ()=>{ok=false}
  },[o.id,o.status,o.revision,q.admin,q.db,attempt])
  if(!q.admin && maySend(o))return <form className="stack" autoComplete="off" onSubmit={async e=>{
    e.preventDefault()
    if(code && await q.run('send',o,{value:code})) setCode('')
  }}>
    <label>Código de coleta<input type="text" required inputMode="numeric" autoComplete="off"
      className="digits" maxLength={32} pattern="[0-9]+" placeholder="Digite o código" value={code}
      onChange={e=>setCode(e.target.value.replace(/\D/g,''))}/></label>
    <button className="btn primary tall" disabled={q.busy||!code}><Send/>{o.refused?'Reenviar código':'Enviar código'}</button>
  </form>
  if(!q.admin || o.status!=='code')return null
  async function copy(){
    try{await navigator.clipboard.writeText(code);setFeedback('Código copiado.')}
    catch {setFeedback('Selecione o código acima para copiar manualmente.')}
  }
  return <div className="stack pickup">
    <div className="code-box">
      <small>Código de coleta · {time(o.code_at!)}</small>
      <strong className="big-code">{code||'···'}</strong>
      {code?<button className="btn" disabled={q.busy} onClick={copy}><Copy/>Copiar</button>:
        feedback && <button className="btn" onClick={()=>retry(i=>i+1)}>Consultar novamente</button>}
      {feedback && <small role="status">{feedback}</small>}
    </div>
    {check?<div className="stack">
      <p className="signal warn">O iFood aceitou o código do pedido #{o.number}? A confirmação libera a sacola.</p>
      <div className="actions"><button className="btn" onClick={()=>setCheck(false)}>Voltar</button>
        <button className="btn primary" disabled={q.busy||!code} onClick={()=>q.run('confirm',o)}>Sim, liberar retirada</button></div>
    </div>:<div className="actions">
      <button className="btn primary" disabled={q.busy||!code} onClick={()=>setCheck(true)}><Check/>Confirmado</button>
      <button className="btn danger" disabled={q.busy||!code} onClick={()=>q.run('refuse',o)}><X/>Código não aceito</button>
    </div>}
  </div>
}

function Issue({q,o,index,close}:Props&{index:number;close:()=>void}){
  const item=o.items[index]
  const [name,setName]=useState(item.suggestion??'')
  const [adjusted,setAdjusted]=useState(false)
  const [qty,setQty]=useState(item.qty)
  const [replace,setReplace]=useState(o.items.length===1||!!item.suggestion)
  const valid=q.admin?adjusted && (!replace || validName(name) && qty>=1 && qty<=9999 && Number.isInteger(qty)):
    !name.trim() || validName(name)
  async function save(){
    const ok=q.admin?
      await q.run(replace?'replace':'remove',o,replace?{index,adjusted,item:{name,qty}}:{index,adjusted}):
      await q.run('missing',o,{index,suggestion:name.trim()})
    if(ok)close()
  }
  return <div className="issue stack">
    {q.admin && o.items.length>1 && <div className="tabs"><button aria-pressed={!replace} onClick={()=>setReplace(false)}>Remover</button>
      <button aria-pressed={replace} onClick={()=>setReplace(true)}>Substituir</button></div>}
    {(!q.admin||replace) && <label>{q.admin?'Produto substituto':'Sugestão de substituto (opcional)'}
      <input maxLength={120} value={name} autoComplete="off" placeholder="Somente o produto" onChange={e=>setName(e.target.value)}/></label>}
    {q.admin && replace && <label>Quantidade<input type="number" min="1" max="9999" value={qty||''} onChange={e=>setQty(Number(e.target.value))}/></label>}
    {!!name && !validName(name) && (!q.admin||replace) && <p role="alert">Confira o nome. Retire preços ou dados pessoais.</p>}
    {q.admin && <label className="check-line"><input type="checkbox" checked={adjusted} onChange={e=>setAdjusted(e.target.checked)}/>Já fiz esse ajuste no iFood.</label>}
    <div className="actions">
      <button className="btn" onClick={close}>Voltar</button>
      <button className="btn primary" disabled={!valid||q.busy} onClick={save}>
        {q.admin?replace?'Substituir item':'Remover item':'Avisar falta'}</button>
    </div>
  </div>
}
function HistoryList({o,q}:Props){
  const [lines,setLines]=useState<EventLine[]>()
  const [failed,setFailed]=useState(false)
  useEffect(()=>{
    let alive=true
    void q.db.from('mc_events').select('id,actor_name,happened_at,description')
      .eq('order_id',o.id).order('id',{ascending:false}).then(({data,error})=>{
        if(!alive)return
        setFailed(!!error)
        if(data)setLines(data as EventLine[])
      })
    return ()=>{alive=false}
  },[o.id,o.revision,q.db])
  return <div>{failed?<p>Histórico indisponível.</p>:!lines?<p>Carregando…</p>:lines.map(e=><div key={e.id} className="event">
    <strong>{e.description}</strong>
    <small>{e.actor_name} · {new Date(e.happened_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})}</small>
  </div>)}</div>
}

export function Detail({o,q,unit,edit,close}:Props&{unit?:Unit; edit:()=>void; close:()=>void}){
  const [issue,setIssue]=useState<{index:number;revision:number}>()
  const [history,setHistory]=useState(false)
  const [cancelling,setCancelling]=useState(false)
  const canCheck=!q.admin && ['work','missing','ready'].includes(o.status)
  return <div className="stack">
    <div className="between"><UnitName unit={unit}/><Badge o={o}/></div>
    <div className="between text-sm"><span>{new Date(o.created_at).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'})} às {time(o.created_at)}</span>
      <span className="flex items-center gap-2"><Clock3 size={16}/>{duration(elapsed(o,q.now))}</span></div>
    {!q.admin?<Release o={o}/>:o.status==='authorized'?
      <button className="btn primary tall" disabled={q.busy} onClick={()=>q.run('deliver',o)}><CircleCheck/>Marcar como entregue</button>:
      o.refused?<p className="signal warn">Aguardando um novo código do mercado.</p>:null}
    {!q.admin && o.status==='sent' && <button className="btn primary tall" disabled={q.busy} onClick={()=>q.run('accept',o)}><Check/>Aceitar pedido</button>}
    <Pickup q={q} o={o} key={o.id+o.revision}/>
    <div className="between"><h2>Itens do pedido</h2><Progress o={o}/></div>
    <div className="checklist">{o.items.map((item,i)=>{
      const missing=item.state==='missing'
      const button=canCheck&&!missing || (q.admin && missing && o.status==='missing')
      return <div key={i}>
        <div className="between">
          <label className={'check-line '+(item.state==='done'?'done':'')}>
            {canCheck&&!missing?<input type="checkbox" checked={item.state==='done'} disabled={q.busy}
              onChange={e=>q.run('check',o,{index:i,done:e.target.checked})}/>:item.state==='done'?<Check size={19}/>:null}
            <span><strong>{item.qty}×</strong> {item.name}{missing && <small className="danger">Em falta{item.suggestion?' · Sugestão de troca por '+item.suggestion:''}</small>}</span>
          </label>
          {button && <button className="btn secondary danger" onClick={()=>setIssue({index:i,revision:o.revision})}>{q.admin?'Resolver':'Item em falta'}</button>}
        </div>
        {button && issue?.index===i && issue.revision===o.revision && <Issue o={o} q={q} index={i} close={()=>setIssue(undefined)}/>}
      </div>
    })}</div>
    <button className="between border-t pt-4" aria-expanded={history} onClick={()=>setHistory(!history)}>
      <span className="flex items-center gap-2"><History size={19}/>Histórico do pedido</span><ChevronDown size={17}/></button>
    {history && <HistoryList q={q} o={o}/>}
    {q.admin && !o.closed_at && o.status!=='authorized' && (cancelling?<div className="stack">
      <p className="signal warn">Confirme o cancelamento de #{o.number}. Faça também o cancelamento no iFood.</p>
      <div className="actions"><button className="btn" onClick={()=>setCancelling(false)}>Voltar</button>
        <button className="btn danger" disabled={q.busy} onClick={()=>q.run('cancel',o)}>Sim, cancelar pedido</button></div>
    </div>:<div className="actions border-t pt-4">
      <button className="btn danger" onClick={()=>setCancelling(true)}>Cancelar pedido</button>
      <button className="btn" disabled={q.busy} onClick={edit}><PencilLine/>Editar itens</button>
    </div>)}
    {!q.admin && <button className="btn tall" onClick={close}>Voltar à fila</button>}
  </div>
}
