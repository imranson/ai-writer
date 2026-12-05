import type {DocumentSource} from './core.ts'

export type Message = {role:string, content?:string, tool_name?:string, tool_calls?:unknown[]}
type ReadArgs = {field?:'html'|'css', offset?:number, query?:string, message?:number}
export type ContextView = {source:string, count:number, note:string, messages:Message[]}

const encoder = new TextEncoder()
const bytes = (value:unknown) => encoder.encode(JSON.stringify(value)).length
const sourceBudget = 3000
const historyBudget = 7000
const pageLength = 640

function inlineSource(doc:DocumentSource) {
  if (doc.html.length + doc.css.length > sourceBudget) return
  const source = JSON.stringify({html:doc.html, css:doc.css})
  if (bytes(source) <= sourceBudget) return source
}

function position(value:unknown, fallback:number) {
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw Error('Expected a non-negative integer offset or message index.')
  return value
}

function page(source:string, offset:number, query?:string) {
  if (offset > source.length) throw Error('Offset exceeds source length.')
  let start = offset
  if (query) {
    const match = source.indexOf(query, offset)
    if (match < 0) return
    start = Math.max(offset, match - 100)
  }
  if (start > 0 && /[\uDC00-\uDFFF]/.test(source.charAt(start))) start--
  let end = Math.min(source.length, start + pageLength)
  if (/[\uDC00-\uDFFF]/.test(source.charAt(end))) end--
  return {start, next:end < source.length ? end : null, text:source.slice(start,end)}
}

export function readDocument(doc:DocumentSource, args:ReadArgs = {}) {
  const {field,query} = args
  if (field !== undefined && field !== 'html' && field !== 'css') throw Error('Choose html or css.')
  if (!field && !query && args.offset === undefined) {
    const source = inlineSource(doc)
    if (source) return source
  }
  for (const key of field ? [field] : ['html','css'] as const) {
    const result = page(doc[key], position(args.offset,0), query)
    if (result) return JSON.stringify({field:key,...result})
  }
  return 'No literal match.'
}

export function readHistory(messages:Message[], args:ReadArgs = {}, count=messages.length) {
  const first = position(args.message,0)
  for (let i=first; i<count; i++) {
    const entry = messages[i]
    const source = entry.tool_calls?.length ? JSON.stringify({content:entry.content,tool_calls:entry.tool_calls}) : entry.content || ''
    const result = page(source,i===first ? position(args.offset,0) : 0,args.query)
    if (result) return JSON.stringify({message:i,role:entry.role,...result})
  }
  return 'No matching message.'
}

function excerpt(message:Message, index:number, limit:number):Message {
  const content = message.content || ''
  const clean = {role:message.role,content,...(message.tool_name && {tool_name:message.tool_name}),...(message.tool_calls?.length && {tool_calls:message.tool_calls})}
  if (content.length <= limit && bytes(clean) <= limit) return clean
  const pointer = ' [Full message '+index+' via read_history]'
  if (message.tool_calls?.length && bytes({...clean,content:pointer})>limit) return {role:message.role,content:pointer.trim()}
  let size = Math.min(content.length,limit)
  while (size > 0) {
    const clipped = {...clean,content:content.slice(0,size)+pointer}
    if (bytes(clipped) <= limit) return clipped
    size = Math.floor(size/2)
  }
  return {role:message.role,content:pointer.trim()}
}

export function workingNote(args:{note?:string}) {
  if (typeof args.note !== 'string' || bytes(args.note)>800) throw Error('Supply a concise note of at most 800 JSON-encoded UTF-8 bytes.')
  return args.note
}

// Keep the active request even when a single tool round exhausts the history budget.
export function contextView(messages:Message[], doc:DocumentSource, note=''):ContextView {
  const source = inlineSource(doc) ?? 'Use read_document. Field lengths (UTF-16): html='+doc.html.length+', css='+doc.css.length+'.'
  const active = messages.findLastIndex(m=>m.role==='user')
  const request = active < 0 ? [] : [excerpt(messages[active],active,2200)]
  let remaining = historyBudget - bytes(request)
  const recent:Message[][] = []
  let i = messages.length-1
  while (i>=0) {
    if (i===active) {recent.unshift(request); i--; continue}
    const end = i+1
    while (i>=0 && messages[i].role==='tool') i--
    if (i<0 || i===active) break
    const group:Message[] = []
    let cost = 0
    for (let j=i; j<end && cost<=remaining; j++) {
      const m = excerpt(messages[j],j,3200)
      group.push(m)
      cost += bytes(m)+1
    }
    if (cost>remaining || (end>i+1 && !group[0].tool_calls)) {
      if (end===messages.length && end>i+1) {
        const last = messages[end-1]
        recent.unshift([{role:'assistant',content:'Tool round archived (messages '+i+'–'+(end-1)+'). Last result: '+(last.content || '').slice(0,160)}])
      }
      break
    }
    recent.unshift(group)
    remaining -= cost
    i--
  }
  if (active>=0 && i>=active) recent.unshift(request)
  return {source,count:messages.length,note,messages:recent.flat()}
}
