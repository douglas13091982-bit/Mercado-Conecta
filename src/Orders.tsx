import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronRight, ClipboardList, Clock3, Plus, ScanLine, Search, TriangleAlert, Volume2, VolumeX, X } from 'lucide-react'
import type { Workspace } from './access.ts'
import type { Queue } from './useOrders.ts'
import { Badge, Detail, Pickup, Progress, Release, UnitName } from './OrderDetail.tsx'
import { OrderForm } from './OrderForm.tsx'
import { duration, elapsed, late, time, type Order } from './orderModel.ts'
import './orders.css'

function Modal({title,close,children,busy}:{title:string;close:()=>void;children:ReactNode;busy:boolean}){
  const modal=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const d=modal.current!
    d.showModal()
    return ()=>d.close()
  },[])
  return <dialog className="order-modal" ref={modal} onCancel={e=>{e.preventDefault();if(!busy)close()}} aria-labelledby="modal-title">
    <header className="between border-b"><h2 id="modal-title">{title}</h2>
      <button className="icon" aria-label="Fechar" disabled={busy} onClick={close}><X/></button></header>
    <div className="modal-body">{children}</div>
  </dialog>
}

type Props={q:Queue;data:Workspace;codes:boolean;history:boolean;goCodes:()=>void;notify:(message:string)=>void}
type Mode='open'|'closed'|'all'|'sent'|'missing'|'active'
type Form={kind:'new'}|{kind:'view';id:string}|{kind:'edit';order:Order}

export function Orders({q,data,codes,history,goCodes,notify}:Props){
  const {admin,rows,now}=q
  const [mode,change]=useState<Mode>(history?'closed':'open')
  const [term,search]=useState('')
  const [unit,filter]=useState('')
  const [form,setForm]=useState<Form>()
  const unitFor=(o:Order)=>data.units.find(u=>u.id===o.unit_id)
  const target=form?.kind==='view'?rows.find(o=>o.id===form.id):undefined
  const active=rows.filter(o=>!o.closed_at)
  const count=(state:string)=>active.filter(o=>o.status===state).length
  const overdue=rows.filter(o=>late(o,now))
  const filtered=rows.filter(o=>{
    if(unit && o.unit_id!==unit || !o.number.includes(term.trim().replace(/^#/,'')))return false
    if(codes)return o.status==='code'
    if(mode==='all')return true
    if(mode==='open')return !o.closed_at
    if(mode==='closed')return !!o.closed_at
    if(mode==='active')return !o.closed_at && o.status!=='sent'
    return o.status===mode
  })
  function show(f?:Form){q.setProblem('');setForm(f)}
  function view(o:Order){show({kind:'view',id:o.id})}
  function reset(m:Mode){change(m);search('');filter('')}
  function saved(){
    notify(form?.kind==='new'?'Pedido enviado ao mercado.':'Lista atualizada.')
    show()
    reset('open')
  }
  const tabs:[Mode,string][]=admin?[['open','Em aberto'],['closed','Encerrados'],['all','Todos']]:
    [['open','Todos'],['sent','Novos'],['active','Em andamento']]
  const alerts=<button className="btn alert-toggle" aria-pressed={q.sound} onClick={q.toggle}>
    {q.sound?<Volume2/>:<VolumeX/>}{q.sound?'Alertas ativos':'Ativar alertas'}</button>
  const age=(o:Order)=><span className={'age '+(late(o,now)?'danger':'')}><Clock3 size={15}/>{duration(elapsed(o,now))}</span>
  if(q.mode==='loading')return <p role="status">Carregando pedidos…</p>
  if(q.mode==='offline')return null
  return <>
    {admin?<div className="between board-title">
      <h1>{codes?'Códigos de coleta':'Painel de pedidos'}</h1>
      <div className="actions">{alerts}
        {!codes && <button className="btn primary" onClick={()=>show({kind:'new'})}><Plus/>Novo pedido</button>}
      </div>
    </div>:<>
      <div className="between board-title"><UnitName unit={data.units[0]}/>{alerts}</div>
      <h1 className="mb-4">{history?'Histórico':'Fila de pedidos'}</h1>
    </>}
    {admin && !codes && <div className="metrics">
      <button onClick={()=>reset('open')}><span>Pedidos em aberto<strong>{active.length}</strong></span></button>
      <button onClick={()=>reset('sent')}><span>Aguardando aceite<strong>{count('sent')}</strong></span><Clock3/></button>
      <button onClick={()=>reset('missing')}><span>Com falta<strong>{count('missing')}</strong></span><TriangleAlert/></button>
      <button onClick={goCodes}><span>Códigos pendentes<strong>{count('code')}</strong></span><ScanLine/></button>
    </div>}
    {admin && !codes && overdue.length>0 && <button className="signal warn mb-4 w-full text-left" onClick={()=>reset('sent')}>
      <strong>Aceite atrasado · </strong>{overdue.map(o=>'#'+o.number).join(', ')} há pelo menos 3 minutos.
    </button>}
    {!form && q.problem && <p role="alert" className="mb-4">{q.problem}</p>}
    <section className={admin && !codes?'panel':'market-queue'}>
      <div className="toolbar">
        {!codes && !history && <div className="tabs">
          {tabs.map(([value,title])=><button key={value} aria-pressed={mode===value} onClick={()=>change(value)}>{title}</button>)}
          {admin && (mode==='sent'||mode==='missing') && <button aria-pressed="true" onClick={()=>reset('open')}>{mode==='sent'?'Aguardando':'Com falta'} <X size={15}/></button>}
        </div>}
        {(admin || history) && <div className="filters">
          <label><Search size={17}/><input aria-label="Buscar pedido" placeholder="Buscar pedido" value={term} onChange={e=>search(e.target.value)}/></label>
          {admin && <select value={unit} aria-label="Filtrar mercado" onChange={e=>filter(e.target.value)}>
            <option value="">Todas as unidades</option>
            {data.units.map(u=><option key={u.id} value={u.id}>{u.name} · {u.area}</option>)}
          </select>}
        </div>}
      </div>
      {filtered.length===0?<div className="empty">{codes?<ScanLine/>:<ClipboardList/>}
        <h2>{codes?'Nenhum código pendente':term || unit || mode!=='open'?'Nenhum pedido encontrado':'Nenhum pedido na fila'}</h2>
        <p>{term || unit?'Confira o número ou os filtros.':codes?'Os códigos enviados pelos mercados aparecerão aqui.':
          history?'Os pedidos encerrados aparecerão aqui.':admin?'Use Novo pedido para enviar uma lista ao mercado.':'Os pedidos da sua unidade aparecerão aqui.'}</p>
      </div>:codes?<div className="code-grid">
        {filtered.map(o=><article key={o.id} className="stack panel p-5">
          <div className="between"><UnitName unit={unitFor(o)}/><strong>#{o.number}</strong></div>
          <Pickup key={o.id+o.revision} o={o} q={q}/>
          <button className="btn secondary" onClick={()=>view(o)}>Ver pedido <ChevronRight/></button>
        </article>)}
      </div>:admin?<div className="order-table">
        <div className="order-row row-head"><span>Pedido</span><span>Mercado</span><span>Status</span><span>Itens</span><span>Horário</span><span>Tempo</span></div>
        {filtered.map(o=><button key={o.id} className="order-row" onClick={()=>view(o)}>
          <strong>#{o.number}</strong><UnitName unit={unitFor(o)}/><Badge o={o}/><Progress o={o}/>
          <span>{time(o.created_at)}</span>{age(o)}<ChevronRight size={17}/>
        </button>)}
      </div>:<div className="code-grid">
        {filtered.map(o=><article key={o.id} className="stack panel p-4">
          <div className="between"><h2>#{o.number}</h2><Badge o={o}/></div>
          <div className="between text-sm"><p>{new Date(o.created_at).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'})} às {time(o.created_at)}</p>{age(o)}</div>
          {['sent','work'].includes(o.status)?<p>{o.items.slice(0,2).map(i=>i.qty+'× '+i.name).join(' · ')}{o.items.length>2?' e mais '+(o.items.length-2):''}</p>:<Release o={o}/>}
          <div className="between text-sm"><span>Itens separados</span><Progress o={o}/></div>
          {o.status==='sent'?<button className="btn primary tall" disabled={q.busy} onClick={async()=>{
            if(await q.run('accept',o)){reset('open');view(o)}
          }}><Check/>Aceitar pedido</button>:
            <button className={'btn tall '+(o.status==='ready'||o.status==='work'?'primary':'')} onClick={()=>view(o)}>
              {o.status==='ready'?'Informar código':o.status==='work'?'Continuar separação':'Ver pedido'}<ChevronRight/></button>}
        </article>)}
      </div>}
      {(history || mode==='closed' || mode==='all') && <small className="p-4">Histórico dos 100 pedidos encerrados mais recentes.</small>}
    </section>
    {form && <Modal key={form.kind} title={form.kind==='edit'?'Editar pedido #'+form.order.number:form.kind==='new'?'Novo pedido':'Pedido #'+(target?.number??'')}
      busy={q.busy} close={()=>show()}>
      {form.kind==='new' || form.kind==='edit'?
        <OrderForm q={q} data={data} order={form.kind==='edit'?form.order:undefined}
          close={()=>show()} saved={saved}/>:target?
        <Detail q={q} o={target} unit={unitFor(target)} close={()=>show()} edit={()=>show({kind:'edit',order:target})}/>:
        <p>Pedido indisponível. Volte para a fila.</p>}
      {q.problem && <p role="alert" className="mt-4">{q.problem}</p>}
    </Modal>}
  </>
}
