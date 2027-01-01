import { useCallback, useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { late, type Order } from './orderModel.ts'

export type Action = 'create'|'check'|'missing'|'accept'|'remove'|'replace'|'cancel'|'edit'|'send'|'refuse'|'confirm'|'deliver'
const problems:Record<string,string> = {
  MC_STALE:'O pedido mudou em outra tela. Confira a versão atual antes de continuar.',
  MC_DUPLICATE:'Esse número já foi usado hoje ou ainda está em aberto nesta unidade.',
  MC_PRODUCT:'Confira produtos e quantidades. Remova preços e dados pessoais.',
  MC_ITEM:'Este item mudou. Confira a lista atualizada.',
  MC_LAST:'Substitua o último item ou cancele o pedido.',
  MC_CODE:'Digite o código numérico que o entregador informou.',
  MC_NUMBER:'Confira o número do pedido.',
  MC_NO_STAFF:'Cadastre um funcionário ativo nessa unidade antes de enviar.',
  MC_DENIED:'Acesso indisponível. Confira a sua unidade.',
  MC_STATE:'A situação do pedido mudou. Confira o que falta fazer.'
}

export function useOrders(db:SupabaseClient, unitId:string|null) {
  const [rows,setRows] = useState<Order[]>([])
  const [now,setNow] = useState(Date.now)
  const [mode,setMode] = useState<'loading'|'sync'|'offline'>('loading')
  const [live,setLive] = useState(false)
  const [sound,setSound] = useState(false)
  const [audioError,setAudioError] = useState(false)
  const context = useRef<AudioContext|null>(null)
  const recent = useRef(new Map<string,number>())
  const refresh = useRef<()=>Promise<void>>(async()=>{})
  const [busy,setBusy] = useState(false)
  const pending = useRef(false)
  const [problem,setProblem] = useState('')
  const admin=unitId===null

  useEffect(()=>{
    let alive=true
    let running:Promise<void>|null=null
    let again=false
    let lastClosed=0
    let previous=''
    let closed:Order[]=[]
    const clock=window.setInterval(()=>setNow(Date.now()),1000)
    async function load() {
      try {
        const signal=AbortSignal.timeout(4500)
        const ids=await db.from('mc_orders').select('id,revision')
          .is('closed_at',null).order('created_at',{ascending:false}).order('id').abortSignal(signal)
        if(ids.error) throw Error()
        const signature=JSON.stringify(ids.data)
        const changed=signature!==previous
        if (!changed && Date.now()-lastClosed<30000) {
          if(alive) setMode('sync')
          return
        }
        const [active,history]=await Promise.all([
          db.from('mc_orders').select('*').is('closed_at',null)
            .order('created_at',{ascending:false}).order('id').abortSignal(signal),
          db.from('mc_orders').select('*').not('closed_at','is',null)
            .order('closed_at',{ascending:false}).limit(100).abortSignal(signal)
        ])
        if(active.error || history.error) throw Error()
        if(!alive) return
        closed=history.data as Order[]
        const orders=[...(active.data as Order[]).filter(o=>!closed.some(h=>h.id===o.id)),...closed]
        if(unitId && orders.some(o=>o.unit_id!==unitId)) throw Error()
        previous=signature
        lastClosed=Date.now()
        setRows(orders)
        setMode('sync')
      } catch {
        if(alive) {
          previous=''
          setRows([])
          setMode('offline')
        }
      }
    }
    function sync():Promise<void>{
      if(!alive) return Promise.resolve()
      if(running) {again=true;return running}
      running=(async()=>{
        do {again=false;await load()} while(again && alive)
        running=null
      })()
      return running
    }
    refresh.current=sync
    void sync()
    const feed=db.channel('fila-'+crypto.randomUUID()).on('postgres_changes',{
      event:'*',schema:'public',table:'mc_orders',...(unitId?{filter:'unit_id=eq.'+unitId}:{})
    },()=>{lastClosed=0;void sync()}).subscribe(state=>{
      if(!alive) return
      setLive(state==='SUBSCRIBED')
      if(state==='SUBSCRIBED') void sync()
    })
    const poll=window.setInterval(sync,3000)
    window.addEventListener('focus',sync)
    return ()=>{
      alive=false
      clearInterval(clock)
      clearInterval(poll)
      window.removeEventListener('focus',sync)
      void db.removeChannel(feed)
    }
  },[db,unitId])

  const ring=useCallback(()=>{
    const ctx=context.current
    if(!ctx || ctx.state!=='running') return
    for(const [i,hz] of [740,988].entries()) {
      const osc=ctx.createOscillator(),gain=ctx.createGain(),at=ctx.currentTime+i*.18
      osc.frequency.value=hz
      gain.gain.setValueAtTime(.001,at)
      gain.gain.exponentialRampToValueAtTime(.14,at+.025)
      gain.gain.exponentialRampToValueAtTime(.001,at+.23)
      osc.connect(gain).connect(ctx.destination)
      osc.start(at)
      osc.stop(at+.25)
    }
  },[])
  async function toggle(){
    if(sound){setSound(false);return}
    try{
      context.current??=new AudioContext()
      await context.current.resume()
      if(context.current.state!=='running') throw Error()
      setAudioError(false)
      setSound(true)
      ring()
    }catch{setAudioError(true)}
  }
  useEffect(()=>()=>{void context.current?.close()},[])
  const alerts=rows.filter(o=>admin
    ? o.status==='missing' || o.status==='code' || late(o,now)
    : o.status==='sent' || o.refused || o.status==='authorized')
  useEffect(()=>{
    if(!sound) return
    let play=false
    const active=new Set<string>()
    for(const o of alerts) {
      const key=o.id+':'+o.status+':'+(o.refused?'refused':o.status==='missing'?o.items.filter(i=>i.state==='missing').length:'')
      active.add(key)
      const at=recent.current.get(key)
      if(at===undefined || (!admin && o.status==='sent' && now-at>=15000)) {
        recent.current.set(key,now)
        play=true
      }
    }
    for(const key of recent.current.keys()) if(!active.has(key)) recent.current.delete(key)
    if(play) ring()
  },[alerts,admin,now,sound,ring])
  async function run(action:Action,o?:Order,data:Record<string,unknown>={}) {
    if(pending.current || mode!=='sync' || !navigator.onLine) return false
    pending.current=true
    setBusy(true)
    setProblem('')
    try{
      const args={p_action:action,p_id:o?.id??null,p_revision:o?.revision??null}
      const {error}=await (['send','refuse','confirm','deliver'].includes(action)
        ?db.rpc('mc_pickup',{...args,p_value:data.value??null})
        :db.rpc('mc_change',{...args,p_data:data})).abortSignal(AbortSignal.timeout(10000))
      await refresh.current()
      if(error) {
        setProblem(problems[error.message]??'Sem confirmação. Atualize a fila antes de tentar novamente.')
        return false
      }
      return true
    }catch{
      setProblem('Falha na conexão. Confira o pedido antes de repetir.')
      return false
    }finally{pending.current=false;setBusy(false)}
  }
  return {db,rows,admin,mode,live,now,sound,toggle,audioError,run,problem,setProblem,busy,alerts}
}
export type Queue=ReturnType<typeof useOrders>
