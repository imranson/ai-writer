import type {DocumentSource} from './core.ts'

export type Message = {role:string, content?:string, tool_name?:string, tool_calls?:unknown[]}
type ReadArgs = {field?:'html'|'css', offset?:number, query?:string, message?:number}
export type ContextView = {readProgress?:string, source:string, count:number, historyAvailable:boolean, research?:{evidence:string[], writingDue:boolean, appliedEdits:number}, note:string, messages:Message[]}

export const maxModelRounds = 10_000

const encoder = new TextEncoder()
const bytes = (value:unknown) => encoder.encode(JSON.stringify(value)).length
const sourceBudget = 3000
const historyBudget = 7000
const pageLength = 640

function inlineSource(doc:DocumentSource, budget=sourceBudget) {
  if (doc.html.length + doc.css.length > budget) return
  const source = JSON.stringify({html:doc.html, css:doc.css})
  if (bytes(source) <= budget) return source
}

// Use conservative byte budgets. Keep navigation and the requested passage pinned
// when the full draft cannot fit, including on the first call before model metadata arrives.
function documentContext(doc:DocumentSource, request:string, budget:number) {
  const full = inlineSource(doc,budget)
  if (full) return full
  const parts = ['Use read_document. Field lengths (UTF-16): html='+doc.html.length+', css='+doc.css.length+'.']
  const add = (part:string) => {
    if (bytes([...parts,part].join('\n'))<=budget) parts.push(part)
  }
  if (doc.html.length && doc.html.length<budget) add('Live HTML: '+doc.html)
  if (parts.length===1) {
    for (const match of request.matchAll(/["“]([^"”\n]{8,})["”]/g)) {
      const quote=match[1].replace(/(?:\.{3}|…)$/,'').trim()
      if (!quote) continue
      const index=doc.html.indexOf(quote)
      if (index<0) continue
      const start=Math.max(0,index-200)
      add('Live HTML near offset '+index+': '+doc.html.slice(start,index+quote.length+600))
    }
    const section=request.match(/\b(?:point|section)\s+(\d+)\b/i)?.[1]
    const headings:string[]=[]
    for (const match of doc.html.matchAll(/<h[1-6]\b[^>]*>([^]*?)<\/h[1-6]>/gi)) {
      const title=match[1].replace(/<[^>]+>/g,'').trim().slice(0,100)
      if (section && title.match(/^\d+\b/)?.[0]===section && parts.length===1) {
        add('Live HTML at offset '+match.index+': '+doc.html.slice(match.index,match.index+850))
      }
      if (headings.length<20) headings.push(match.index+' '+title)
      if (headings.length===20 && (!section || parts.length>1)) break
    }
    if (headings.length) add('Heading offsets: '+headings.join(' | '))
  }
  return parts.join('\n')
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

// Keep paging state outside the compacted transcript for one user request.
export class DocumentReader {
  private fields = new Map<string,{source:string, pages:Map<number,number>, next:number}>()
  private refusals = 0

  progress(doc:DocumentSource) {
    const lines:string[] = []
    for (const [field,state] of this.fields) {
      if (doc[field as keyof DocumentSource]!==state.source) {
        this.fields.delete(field)
        this.refusals=0
      } else if (state.next>0) {
        lines.push(field+' already read 0–'+state.next+' of '+state.source.length+
          (state.next===state.source.length ? ' (end of field)' : ' (next unread offset '+state.next+')'))
      }
    }
    return lines.join('. ')
  }

  read(doc:DocumentSource,args:ReadArgs={}) {
    this.progress(doc)
    const field=args.field ?? 'html'
    if (args.query) {
      const result=readDocument(doc,args)
      this.refusals=0
      return result
    }
    const offset=position(args.offset,0)
    const state=this.fields.get(field) ?? {source:doc[field],pages:new Map<number,number>(),next:0}
    if (offset<state.next || state.pages.has(offset)) {
      this.refusals++
      return 'Already read this page. '+this.progress(doc)+'. Use a literal query for a specific passage, apply the edit, or answer.'
    }
    const result=readDocument(doc,args)
    const parsed=JSON.parse(result)
    const inline=typeof parsed.html==='string'
    for (const key of inline ? ['html','css'] as const : [field]) {
      const entry=key===field ? state : {source:doc[key],pages:new Map<number,number>(),next:0}
      entry.pages.set(offset,inline ? doc[key].length : parsed.next ?? doc[key].length)
      while (entry.pages.has(entry.next)) {
        const end=entry.pages.get(entry.next)!
        if (end<=entry.next) break
        entry.pages.delete(entry.next)
        entry.next=end
      }
      this.fields.set(key,entry)
    }
    this.refusals=0
    return result
  }

  checkProgress() {
    if (this.refusals>=3) throw Error('Stopped after repeated requests for document pages already read.')
  }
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
  let rounds = 0, appliedEdits = 0, researched = false
  for (let i=active+1; i<messages.length; i++) {
    const m = messages[i]
    if (m.role==='tool' && m.tool_name==='edit_document' && m.content==='Edit applied') {
      appliedEdits++
      rounds=0
    }
    if (m.role!=='assistant') continue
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
    if (usedWeb) {rounds++; researched=true}
  }
  if (!researched) return
  const evidence:string[] = []
  for (const source of Array.from(sources.values()).reverse()) {
    if (bytes([...evidence,source])<=2500) evidence.push(source)
  }
  return {evidence,writingDue:rounds>=4,appliedEdits}
}

export const maxViewBytes = 128_000

export function contextView(messages:Message[], doc:DocumentSource, note='', capacity?:number):ContextView {
  const known=capacity!==undefined && Number.isSafeInteger(capacity) && capacity>0
  const budget=known ? Math.max(1024, Math.min(60000, Math.floor(capacity/2))) : sourceBudget
  const active = messages.findLastIndex(m=>m.role==='user')
  const source=documentContext(doc,messages[active]?.content || '',budget)
  const historyLimit = known ? budget : historyBudget
  const request = active < 0 ? [] : [excerpt(messages[active],active,Math.min(12000,Math.floor(historyLimit/3)))]
  const research = researchContext(messages,active)
  let remaining = historyLimit - bytes(request) - (research ? bytes(research) : 0)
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
      const m = excerpt(messages[j],j,Math.max(1024, Math.min(16000, Math.floor(historyLimit/2))))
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
  const historyAvailable = incomplete && !repeated && (!research || priorContextMissing)
  if (!historyAvailable && research) {
    for (const m of visible) {
      if (m.role==='tool' && m.tool_name?.startsWith('web_')) m.content=m.content?.replace(/ \[Full message \d+ via read_history\]$/, ' [Excerpt]')
    }
  }
  return {source,count:messages.length,historyAvailable,research,note,messages:visible}
}
