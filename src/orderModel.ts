export type Status = 'sent'|'work'|'missing'|'ready'|'code'|'authorized'|'delivered'|'cancelled'
export type Item = {name:string; qty:number; state:'open'|'done'|'missing'; suggestion?:string}
export type DraftItem = Pick<Item,'name'|'qty'>
export type Order = {
  id:string; number:string; unit_id:string; status:Status; revision:number
  items:Item[]; created_at:string; closed_at:string|null; code_at:string|null; refused:boolean
}
export type EventLine = {id:number; happened_at:string; actor_name:string; description:string}
export const labels: Record<Status,string> = {
  sent:'Enviado', work:'Em separação', missing:'Com falta', ready:'Separado',
  code:'Código enviado', authorized:'Retirada confirmada', delivered:'Entregue', cancelled:'Cancelado'
}

// O texto bruto nunca sai do componente de revisão.
const restricted = /\b(?:cliente|nome|endere[cç]o|telefone|celular|contato|fone|whatsapp|cpf|cep|bairro|rua|avenida|travessa|complemento|apto|apartamento|destinat[aá]rio|pagamento|pre[cç]o|subtotal|total|observa[cç][aã]o)\b|(?:^|\s)(?:av|r|rod)\.|\d[\d\s()+.-]{6,}\d|@|https?:|R\s*\$|\d+[.,]\d{2}(?:\s|$)|[<>]/iu
export const validName = (s:string) => !!s.trim() && s.trim().length<=120 && !restricted.test(s)
export function cleanItems(items: DraftItem[]) {
  if (!items.length || items.length > 200) throw new Error('Use de 1 a 200 linhas de produtos.')
  return items.map(i=>{
    if (!validName(i.name) || !Number.isInteger(i.qty) || i.qty<1 || i.qty>9999) {
      throw new Error('Confira as quantidades inteiras de 1 a 9999 e remova preços ou dados pessoais.')
    }
    return {qty:i.qty, name:i.name.trim()}
  })
}
export function readPaste(text:string) {
  const items:DraftItem[] = []
  const unknown:string[] = []
  const numbers = new Set<string>()
  text.split(/\r?\n/).forEach((line,n)=>{
    const row=line.trim()
    if (!row) return
    const number = row.match(/^#(\d{1,16})$/)
    if (number) {numbers.add(number[1]);return}
    const item = row.match(/^([1-9]\d{0,3})\s*[xX]\s+(.+)$/)
    if (item && validName(item[2])) items.push({qty:Number(item[1]),name:item[2].trim()})
    else unknown.push('Linha '+(n+1)+' — '+(restricted.test(row)?'possível dado pessoal ou preço ocultado':row.slice(0,140)))
  })
  if (numbers.size>1) throw new Error('O texto contém mais de um número de pedido. Cole um pedido por vez.')
  return {number:[...numbers][0]||'',items,unknown}
}
export const elapsed=(o:Order, now:number)=>Math.max(0,Math.floor(((o.closed_at ? Date.parse(o.closed_at) : now)-Date.parse(o.created_at))/1000))
export const late=(o:Order,now:number)=>o.status==='sent' && elapsed(o,now)>=180
export const resolved=(o:Order)=>o.items.filter(i=>i.state==='done').length
export const time=(d:string)=>new Date(d).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'})
export function duration(seconds:number) {
  const parts=[Math.floor(seconds/60)%60,seconds%60]
  if (seconds>=3600) parts.unshift(Math.floor(seconds/3600))
  return parts.map(n=>String(n).padStart(2,'0')).join(':')
}
export const maySend=(o:Order)=>o.status==='ready' && o.items.length>0 && o.items.every(i=>i.state==='done')
