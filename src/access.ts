export type Unit = { id: string; name: string; area: string }
export type Member = {
  id: string
  auth_id: string | null
  name: string
  email: string
  active: boolean
} & ({ role: 'admin'; unit_id: null } | { role: 'market'; unit_id: string })

export type StaffInput = Pick<Member, 'name' | 'email' | 'active'> & { unit_id: string }
export type UnitInput = Omit<Unit, 'id'>
export type Workspace = { me: Member; units: Unit[]; members: Member[] }

export function normalizeEmail(value: string) {
  return value.trim().toLowerCase()
}

export function staffInput(input: StaffInput, units: Unit[]): StaffInput {
  const name = input.name.trim()
  const email = normalizeEmail(input.email)
  if (!name || name.length > 56) throw new Error('Informe o nome do funcionário.')
  if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new Error('Confira o e-mail.')
  }
  if (!units.some(u => u.id === input.unit_id)) throw new Error('Escolha uma unidade válida.')
  return { name, email, unit_id: input.unit_id, active: input.active }
}

export function unitInput(input: UnitInput): UnitInput {
  const name = input.name.trim()
  const area = input.area.trim()
  if (!name || !area || name.length > 55 || area.length > 50) {
    throw new Error('Preencha o nome e o bairro da unidade.')
  }
  return { name, area }
}

// A RLS filtra a consulta. A interface também recusa um resultado incoerente.
export function workspaceFor(uid: string, members: Member[], units: Unit[]): Workspace | null {
  if (!uid) return null
  const me = members.find(m => m.active && m.auth_id === uid)
  if (!me) return null
  if (me.role === 'admin' && me.unit_id === null) return { me, members, units }
  if (me.role !== 'market' || !me.unit_id || members.length !== 1 ||
      units.length !== 1 || units[0].id !== me.unit_id) return null
  return { me, members: [me], units }
}
