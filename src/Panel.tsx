import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { CalendarDays, ClipboardList, ScanLine, History, LogOut, PencilLine, Plus, Store, UserRoundPlus, Users, X } from 'lucide-react'
import { staffInput, unitInput, type Workspace, type Member, type Unit } from './access.ts'
import { saveRecord } from './api.ts'
import { Orders } from './Orders.tsx'
import { useOrders } from './useOrders.ts'
import { Brand } from './Brand.tsx'

type PanelProps = {
  db: SupabaseClient
  data: Workspace
  reload: () => void
  exit: () => Promise<void>
}
type Editor = { kind: 'unit'; row?: Unit } | { kind: 'member'; row?: Member; unit?: string }

function Account({name}: {name: string}) {
  return <span className="avatar">{name.split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()}</span>
}

function Identity({unit}: {unit: Unit}) {
  const variant = parseInt(unit.id[0], 16) % 3
  return <div className="flex min-w-0 items-center gap-3">
    <svg className="size-10 shrink-0" aria-hidden="true"><use href={'/markets.svg#market'+variant} /></svg>
    <div className="min-w-0"><strong>{unit.name}</strong><small>{unit.area}</small></div>
  </div>
}

function Options({units}: {units: Unit[]}) {
  return units.map(u => <option key={u.id} value={u.id}>{u.name} · {u.area}</option>)
}

function EditForm({edit, close, saved, units, db}: {
  edit: Editor; units: Unit[]; db: SupabaseClient; close: () => void; saved: () => void
}) {
  const modal = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    const el = modal.current!
    el.showModal()
    return () => el.close()
  }, [])
  const title = edit.kind === 'unit'
    ? edit.row ? 'Editar mercado' : 'Novo mercado'
    : edit.row ? 'Editar usuário' : 'Novo usuário'
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setProblem('')
    const form = new FormData(event.currentTarget)
    const name = String(form.get('name') ?? '')
    try {
      if (edit.kind === 'unit') {
        const data = unitInput({name, area: String(form.get('area') ?? '')})
        await saveRecord(db, {table: 'mc_units', data}, edit.row?.id)
      } else {
        const data = staffInput({
          name, email: String(form.get('email') ?? ''), unit_id: String(form.get('unit') ?? ''),
          active: form.has('active'),
        }, units)
        await saveRecord(db, {table: 'mc_members', data}, edit.row?.id)
      }
      saved()
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'Confira o cadastro e tente novamente.')
      setBusy(false)
    }
  }
  return <dialog ref={modal} aria-labelledby="edit-title" onCancel={e => {
    e.preventDefault()
    if (!busy) close()
  }}>
    <form onSubmit={save}>
      <header className="between border-b p-5">
        <h2 id="edit-title">{title}</h2>
        <button type="button" aria-label="Fechar" className="icon" disabled={busy} onClick={close}><X /></button>
      </header>
      <fieldset className="grid min-w-0 gap-5 p-5 sm:p-6" disabled={busy}>
        <label>{edit.kind === 'unit' ? 'Nome do mercado' : 'Nome do funcionário'}
          <input required autoFocus name="name" maxLength={edit.kind === 'unit' ? 55 : 56} defaultValue={edit.row?.name} />
        </label>
        {edit.kind === 'unit' ?
          <label>Bairro ou identificação da unidade<input name="area" maxLength={50} required defaultValue={edit.row?.area} /></label> :
          <>
            <label>E-mail de acesso<input name="email" type="email" maxLength={254} required defaultValue={edit.row?.email} /></label>
            <label>Mercado<select name="unit" required defaultValue={edit.row?.unit_id ?? edit.unit ?? ''}>
              <option value="" disabled>Selecione a unidade</option><Options units={units} />
            </select></label>
            <label className="flex items-center gap-3">
              <input type="checkbox" name="active" defaultChecked={edit.row?.active ?? true} /> Acesso ativo
            </label>
            <p className="text-sm">{edit.row
              ? 'Ao mudar o e-mail, o endereço anterior perde o acesso. Confira a unidade antes de salvar.'
              : 'O funcionário solicitará o link de acesso na tela de login.'}</p>
          </>}
        {problem && <p role="alert">{problem}</p>}
        <div className="flex flex-wrap justify-end gap-3">
          <button className="btn" type="button" onClick={close}>Voltar</button>
          <button className="btn primary" disabled={busy}>{busy ? 'Salvando…' : edit.row
            ? 'Salvar alterações' : edit.kind === 'unit' ? 'Cadastrar mercado' : 'Cadastrar usuário'}</button>
        </div>
      </fieldset>
    </form>
  </dialog>
}

function Header({label, hint, children}: {label: string; hint: string; children?: ReactNode}) {
  return <div className="between mb-6 flex-wrap">
    <div><h1>{label}</h1><p className="mt-1">{hint}</p></div>{children}
  </div>
}

export function Panel({data, db, reload, exit}: PanelProps) {
  const {me, units, members} = data
  const admin = me.role === 'admin'
  const [tab, setTab] = useState<'orders'|'history'|'codes'|'units'|'members'>('orders')
  const q=useOrders(db,me.unit_id)
  const codes=q.rows.filter(o=>o.status==='code').length
  const [filter, setFilter] = useState('')
  const [edit, setEdit] = useState<Editor>()
  const [notice, setNotice] = useState('')
  const filtered = members.filter(m => !filter || m.unit_id === filter)
  const byId = new Map(units.map(unit => [unit.id, unit]))
  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(''), 3000)
    return () => clearTimeout(timeout)
  }, [notice])
  const date = new Date().toLocaleDateString('pt-BR', {weekday:'long', day:'numeric', month:'long'})
  function showMembers(id = '') { setFilter(id); setTab('members') }
  return <div className="layout">
    <aside>
      <Brand />
      <nav aria-label="Menu principal">
        <div className="caption">Operação</div>
        <button aria-pressed={tab==='orders'} onClick={()=>setTab('orders')}><ClipboardList/>{admin?'Pedidos':'Minha fila'}</button>
        {admin ? <>
          <button aria-pressed={tab==='codes'} onClick={()=>setTab('codes')}><ScanLine/>Códigos{codes>0 && <b className="counter">{codes}</b>}</button>
          <div className="caption">Gestão</div>
          <button aria-pressed={tab === 'units'} onClick={() => setTab('units')}><Store />Mercados</button>
          <button aria-pressed={tab === 'members'} onClick={() => showMembers()}><Users />Usuários</button>
        </> : <button aria-pressed={tab==='history'} onClick={()=>setTab('history')}><History/>Histórico</button>}
        <button className="mobile-exit" onClick={exit}><LogOut />Sair</button>
      </nav>
      <div className="profile"><Account name={me.name} />
        <div className="min-w-0 flex-1"><strong>{me.name}</strong><small>{admin?'Administrador':'Funcionário'}</small></div>
        <button className="icon" aria-label="Sair" title="Sair" onClick={exit}><LogOut /></button>
      </div>
    </aside>
    <div className="min-w-0 flex-1">
      <header className="top"><div className="wrap between">
        <div className="flex items-center gap-5">
          <span className={q.mode==='sync'?'online':'pending-line'}>{q.mode==='loading'?'Conectando…':q.mode==='offline'?'Reconectando…':q.live?'Conectado':'Sincronizando a cada 3 s'}</span>
          <span className="hidden items-center gap-2 border-l pl-5 sm:flex"><CalendarDays size={17} />{date}</span>
        </div>
        <div className="flex items-center gap-2"><Account name={me.name} />{me.name}</div>
      </div></header>
      <main className="wrap content">
        {notice && <div role="status" className="notice">{notice}</div>}
        {q.mode==='offline' && <p role="alert" className="mb-4">Sem comunicação com o servidor. Não entregue a sacola até reconectar.</p>}
        {q.audioError && <p role="alert">Confira a permissão de áudio deste navegador.</p>}
        {tab!=='orders' && q.alerts.length>0 && <button className="notice" onClick={()=>setTab('orders')}>Ver pedidos que precisam de atenção ({q.alerts.length})</button>}
        {!admin || tab==='orders' || tab==='codes' ?
          <Orders key={tab} data={data} q={q} codes={tab==='codes'} history={tab==='history'}
            goCodes={()=>setTab('codes')} notify={setNotice} />
        : tab === 'units' ? <>
          <Header label="Mercados" hint="Unidades parceiras e suas equipes.">
            <button className="btn primary" onClick={() => setEdit({kind:'unit'})}><Plus /> Novo mercado</button>
          </Header>
          {!units.length && <div className="panel empty"><Store /><h2>Nenhum mercado cadastrado</h2>
            <p>Cadastre a primeira unidade para liberar o acesso da equipe.</p></div>}
          <div className="market-grid">{units.map(u => {
            const team = members.filter(p => p.unit_id === u.id)
            return <article key={u.id} className="panel grid gap-5 p-5">
              <div className="between">
                <Identity unit={u} />
                <button className="icon" aria-label={'Editar ' + u.name} onClick={() => setEdit({kind:'unit', row:u})}><PencilLine /></button>
              </div>
              <div className="between border-y py-4"><p>Equipe ativa</p>
                <strong className="text-xl">{team.filter(m => m.active).length}</strong></div>
              <div className="flex flex-wrap justify-between gap-2">
                <button className="btn secondary" onClick={() => showMembers(u.id)}><Users />Ver equipe</button>
                <button className="btn" onClick={() => setEdit({kind:'member', unit:u.id})}><UserRoundPlus />Novo usuário</button>
              </div>
            </article>
          })}</div>
        </> : <>
          <Header label="Usuários" hint="Cada funcionário tem acesso a uma única unidade.">
            {units.length ? <button className="btn primary" onClick={() => setEdit({kind:'member', unit:filter})}>
              <UserRoundPlus />Novo usuário</button> :
              <button className="btn primary" onClick={() => setTab('units')}><Store />Cadastrar mercado</button>}
          </Header>
          <section className="panel">
            <div className="between flex-wrap p-5"><h2>Equipe ({filtered.length})</h2>
              <select className="unit-filter" aria-label="Filtrar por unidade" value={filter} onChange={e=>setFilter(e.target.value)}>
                <option value="">Todas as unidades</option><Options units={units} />
              </select>
            </div>
            {filtered.map(m => <div key={m.id} className="person">
              <div className="flex items-center gap-3">
                <Account name={m.name} /><div className="min-w-0"><strong>{m.name}</strong><small>{m.email}</small></div>
              </div>
              <div>{m.role === 'admin'?'Todas as unidades':byId.get(m.unit_id)?.name}
                <small>{m.role === 'admin'?'Administrador':'Funcionário'}</small>
              </div>
              <span className={m.active?'pill':'pill off'}>{m.active?'Ativo':'Inativo'}</span>
              {m.role === 'market' && <button className="icon" aria-label={'Editar ' + m.name}
                onClick={() => setEdit({kind:'member',row:m})}><PencilLine /></button>}
            </div>)}
            {!filtered.length && <p className="border-t p-6">Nenhum funcionário cadastrado nesta unidade.</p>}
          </section>
        </>}
      </main>
    </div>
    {edit && admin && <EditForm db={db} units={units} edit={edit} close={() => setEdit(undefined)}
      saved={() => {
        if (edit.kind === 'member') setFilter('')
        setNotice('Cadastro salvo.')
        setEdit(undefined)
        reload()
      }} />}
  </div>
}
