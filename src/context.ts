import type {DocumentSource} from './core.ts'

export type Message = {role:string, content?:string, tool_name?:string, tool_calls?:unknown[]}
type ReadArgs = {field?:'html'|'css', offset?:number, query?:string, message?:number}
export type ContextView = {source:string, count:number, historyAvailable:boolean, research?:{evidence:string[], finish:boolean, appliedEdits:number, wrapUp:boolean}, note:string, messages:Message[]}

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
  if (message.role==='tool' && message.tool_name==='web_search') {
    try {
      const {results} = JSON.parse(content)
      if (Array.isArray(results)) {
        const hits:string[] = []
        for (const hit of results) {
          if (typeof hit?.url!=='string') continue
          const line = [String(hit.title || '').slice(0,140),hit.url,String(hit.content || '').slice(0,240)].join(' — ')
          if (bytes({...clean,content:[...hits,line].join('\n')}) <= limit-100) hits.push(line)
        }
        if (hits.length) return {...clean,content:hits.join('\n')+' [Full message '+index+' via read_history]'}
      }
    } catch { /* Preserve non-JSON tool errors as ordinary excerpts. */ }
  }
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

// Carry a small set of citable sources through the writing phase even when
// the original web tool rounds are too large to fit together in context.
function researchContext(messages:Message[], active:number) {
  const sources = new Map<string,string>()
  let rounds = 0, modelTurns = 0, appliedEdits = 0, verificationRounds = 0
  for (let i=active+1; i<messages.length; i++) {
    const m = messages[i]
    if (m.role==='tool' && m.tool_name==='edit_document' && m.content==='Edit applied') {
      appliedEdits++
      verificationRounds=0
    }
    if (m.role!=='assistant') continue
    modelTurns++
    let usedWeb = false
    const calls = m.tool_calls as {function?:{name?:string,arguments?:{url?:string}}}[] | undefined
    for (const [index,call] of (calls ?? []).entries()) {
      const name = call.function?.name
      if (name!=='web_search' && name!=='web_fetch') continue
      usedWeb = true
      const result = messages[i+index+1]
      if (result?.role!=='tool' || result.tool_name!==name) continue
      try {
        const data = JSON.parse(result.content || '')
        const hits = name==='web_search' ? data?.results : [{...data,url:call.function?.arguments?.url}]
        if (!Array.isArray(hits)) continue
        for (const hit of hits.slice(0,3)) {
          if (typeof hit?.url!=='string' || !/^https?:\/\//i.test(hit.url) || typeof hit.content!=='string' || !hit.content.trim()) continue
          const summary = hit.url+' '+String(hit.title || '').slice(0,100)+' — '+hit.content.replace(/\s+/g,' ').trim().slice(0,360)
          if (bytes(summary)>950) continue
          if (name==='web_fetch') sources.delete(hit.url)
          sources.set(hit.url,summary)
        }
      } catch { /* Failed lookups still consume a research round. */ }
    }
    if (usedWeb) rounds++
    if (appliedEdits && calls?.length && calls.every(call=>call.function?.name==='read_document')) verificationRounds++
    else verificationRounds=0
  }
  if (!rounds) return
  const evidence:string[] = []
  for (const source of Array.from(sources.values()).reverse()) {
    if (bytes([...evidence,source])<=2500) evidence.push(source)
  }
  return {evidence,finish:rounds>=4 || modelTurns>=9,appliedEdits,wrapUp:appliedEdits>0 && (verificationRounds>=2 || modelTurns>=12)}
}

export function researchReceipt(view:ContextView) {
  if (view.research?.wrapUp) return 'Research finished with '+view.research.appliedEdits+' document edit'+(view.research.appliedEdits===1 ? '' : 's')+' applied.'
}

// Keep the active request even when a single tool round exhausts the history budget.
export function contextView(messages:Message[], doc:DocumentSource, note=''):ContextView {
  const source = inlineSource(doc) ?? 'Use read_document. Field lengths (UTF-16): html='+doc.html.length+', css='+doc.css.length+'.'
  const active = messages.findLastIndex(m=>m.role==='user')
  const request = active < 0 ? [] : [excerpt(messages[active],active,2200)]
  const research = researchContext(messages,active)
  let remaining = historyBudget - bytes(request) - (research ? bytes(research) : 0)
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
  const visible = recent.flat()
  const incomplete = visible.length < messages.length || visible.some(m=>m.content?.includes(' via read_history]'))
  // Two identical reads in succession add no evidence. Resume archive access
  // after a different tool runs or a new user request arrives.
  const last = messages.at(-1)
  let repeated = false
  if (last?.role==='tool' && last.tool_name==='read_history') {
    for (let j=messages.length-2; j>active; j--) {
      if (messages[j].role!=='tool') continue
      repeated = messages[j].tool_name==='read_history' && messages[j].content===last.content
      break
    }
  }
  const visibleRequest = visible.findLastIndex(m=>m.role==='user')
  const priorContextMissing = visibleRequest<active || visible.slice(0,visibleRequest+1).some(m=>m.content?.includes(' via read_history]'))
  const historyAvailable = incomplete && !repeated && !research?.finish && (!research || priorContextMissing)
  if (!historyAvailable && research) {
    for (const m of visible) {
      if (m.role==='tool' && m.tool_name?.startsWith('web_')) m.content=m.content?.replace(/ \[Full message \d+ via read_history\]$/, ' [Excerpt]')
    }
  }
  return {source,count:messages.length,historyAvailable,research,note,messages:visible}
}
