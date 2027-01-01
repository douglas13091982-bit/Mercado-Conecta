import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { SupabaseClient } from '@supabase/supabase-js'
import { CircleAlert, LoaderCircle, LogOut, MailCheck, WifiOff } from 'lucide-react'
import { normalizeEmail, type Workspace } from './access.ts'
import { connect, fetchWorkspace } from './api.ts'
import { Panel } from './Panel.tsx'
import './style.css'

import { Brand } from './Brand.tsx'

const client = connect()

function Card({children}: {children: ReactNode}) {
  return <main className="grid min-h-dvh place-items-center p-4">
    <section className="panel grid w-full max-w-[435px] gap-6 p-6 sm:p-8"><Brand />{children}</section>
  </main>
}

function Login({db}: {db: SupabaseClient}) {
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [problem, setProblem] = useState('')
  const [email, setEmail] = useState('')
  async function enter(e: FormEvent) {
    e.preventDefault()
    if (busy || !email.trim()) return
    setBusy(true)
    setProblem('')
    try {
      const {error} = await db.auth.signInWithOtp({
        email: normalizeEmail(email),
        options: { emailRedirectTo: window.location.origin + '/', shouldCreateUser: true },
      })
      if (error?.status === 429) setProblem('Aguarde um minuto antes de pedir outro link.')
      else if (error && (!error.status || error.status >= 500)) {
        setProblem('Não foi possível enviar o link. Tente novamente.')
      } else setSent(true)
    } catch {
      setProblem('Verifique a conexão e tente novamente.')
    } finally {
      setBusy(false)
    }
  }
  return <Card>
    {sent ? <>
      <MailCheck size={35} className="text-emerald-700" />
      <div><h1>Confira seu e-mail</h1>
        <p className="mt-2">Se o cadastro estiver autorizado, você receberá um link de acesso. Abra no mesmo navegador em que fez o pedido.</p></div>
      <button className="btn" onClick={() => setSent(false)}>Voltar para o login</button>
    </> : <>
      <div><h1>Entrar no painel</h1>
        <p className="mt-2">Use o e-mail cadastrado pelo administrador.</p></div>
      <form onSubmit={enter} className="grid gap-5">
        <label>E-mail<input type="email" autoComplete="email" required maxLength={254}
          placeholder="seu@email.com" value={email} onChange={e => setEmail(e.target.value)} /></label>
        {problem && <p role="alert">{problem}</p>}
        <button className="btn primary min-h-12" disabled={busy}>
          {busy ? 'Enviando…' : 'Receber link de acesso'}
        </button>
      </form>
    </>}
  </Card>
}

function Session({db}: {db: SupabaseClient}) {
  const [uid, setUid] = useState<string | null>()
  const [revision, setRevision] = useState(0)
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const [state, setState] = useState<'loading'|'ready'|'denied'|'error'>('loading')
  const [online, setOnline] = useState(navigator.onLine)
  const [signOutError, setSignOutError] = useState(false)
  useEffect(() => {
    function connection() {
      setOnline(navigator.onLine)
      if (!navigator.onLine) setWorkspace(null)
    }
    window.addEventListener('offline', connection)
    window.addEventListener('online', connection)
    const {data: {subscription}} = db.auth.onAuthStateChange((_event, session) => {
      setUid(session?.user.id ?? null)
      if (!session) {
        setWorkspace(null)
        setSignOutError(false)
      }
    })
    return () => {
      subscription.unsubscribe()
      window.removeEventListener('offline', connection)
      window.removeEventListener('online', connection)
    }
  }, [db])

  useEffect(() => {
    if (!uid || !online) return
    let current = true
    let fetching = false
    const user = uid
    async function refresh() {
      if (fetching || !current) return
      fetching = true
      try {
        const workspace = await fetchWorkspace(db, user)
        if (current) {
          setWorkspace(workspace)
          setState(workspace ? 'ready' : 'denied')
        }
      } catch {
        if (current) {
          setWorkspace(null)
          setState('error')
        }
      } finally {
        fetching = false
      }
    }
    void refresh()
    const interval = window.setInterval(refresh, 30000)
    window.addEventListener('focus', refresh)
    return () => {
      current = false
      clearInterval(interval)
      window.removeEventListener('focus', refresh)
    }
  }, [db, uid, revision, online])

  function reload() { setRevision(n => n + 1) }
  async function exit() {
    setSignOutError(false)
    try {
      const {error} = await db.auth.signOut({scope: 'local'})
      if (error) setSignOutError(true)
    } catch { setSignOutError(true) }
  }
  if (!online) return <Card><WifiOff /><h1>Sem conexão</h1><p>O painel será atualizado quando a internet voltar.</p></Card>
  if (uid === null) return <Login db={db} />
  if (uid === undefined || state === 'loading') {
    return <Card><p className="flex gap-3" role="status"><LoaderCircle className="animate-spin" /> Verificando o acesso…</p></Card>
  }
  if (!workspace || workspace.me.auth_id !== uid) {
    return <Card><CircleAlert className="text-amber-700" />
      <h1>{state === 'denied' ? 'Acesso indisponível' : 'Não foi possível abrir o painel'}</h1>
      <p>{state === 'denied'
        ? 'Peça ao administrador para conferir seu cadastro, unidade e situação de acesso.'
        : 'Verifique sua conexão e tente novamente.'}</p>
      <button className="btn primary" onClick={reload}>Tentar novamente</button>
      <button className="btn" onClick={exit}><LogOut /> Sair</button>
      {signOutError && <p role="alert">Falha ao sair. Tente novamente.</p>}
    </Card>
  }
  return <>
    {signOutError && <p role="alert">Falha ao sair. Tente novamente.</p>}
    <Panel key={workspace.me.id+(workspace.me.unit_id??'admin')} db={db} data={workspace} reload={reload} exit={exit} />
  </>
}

createRoot(document.getElementById('root')!).render(
  client ? <Session db={client} /> :
    <main className="demo"><div>Demonstração · Use apenas dados fictícios. Conecte o Supabase para operar.</div>
      <iframe title="Prévia interativa do Mercado Conecta" src="/demonstracao.html" /></main>
)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {
    // O acesso pelo navegador continua disponível se a instalação estiver bloqueada.
  })
}
