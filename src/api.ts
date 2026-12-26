import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { workspaceFor, type Member, type StaffInput, type Unit, type UnitInput } from './access.ts'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()

export function connect() {
  if (!url || !key || !key.startsWith('sb_publishable_')) return null
  try {
    const host = new URL(url)
    if (host.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(host.hostname)) return null
    return createClient(url, key, {
      auth: { flowType: 'pkce', persistSession: true, detectSessionInUrl: true },
    })
  } catch {
    return null
  }
}

export async function fetchWorkspace(db: SupabaseClient, uid: string) {
  const bound = await db.rpc('mc_bind_account')
  if (bound.error) throw new Error('Não foi possível consultar as permissões.')
  if (!bound.data) return null
  const [members, units] = await Promise.all([
    db.from('mc_members').select('id,auth_id,name,email,unit_id,active,role').order('name'),
    db.from('mc_units').select('id,name,area').order('name'),
  ])
  if (members.error || units.error) throw new Error('Não foi possível carregar a unidade.')
  return workspaceFor(uid, members.data as Member[], units.data as Unit[])
}

export async function saveRecord(
  db: SupabaseClient,
  change: { table: 'mc_members'; data: StaffInput } | { table: 'mc_units'; data: UnitInput },
  id?: string,
) {
  const request = id
    ? db.from(change.table).update(change.data).eq('id', id)
    : change.table === 'mc_members'
      ? db.from('mc_members').insert(change.data)
      : db.from('mc_units').insert(change.data)
  const { error } = await request.select('id').single()
  if (!error) return
  if (error.code === '23505') {
    throw new Error(change.table === 'mc_members'
      ? 'Já existe uma conta com esse e-mail.' : 'Essa unidade já está cadastrada.')
  }
  if (error.code === '42501' || error.code === 'PGRST116') {
    throw new Error('Sem permissão para concluir. Atualize o painel.')
  }
  throw new Error('Não foi possível salvar. Confira os campos e a conexão.')
}
