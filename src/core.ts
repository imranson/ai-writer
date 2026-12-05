export type DocumentSource = {html:string, css:string}
export type Patch = {field:'html'|'css', before:string, after:string}
export function edit(doc:DocumentSource, base:DocumentSource, patch:Patch):DocumentSource {
  const {field,before,after}=patch
  if (!['html','css'].includes(field) || typeof before!=='string' || typeof after!=='string') throw Error('Invalid edit')
  const current=doc[field]
  for(const source of [base[field],current]){
    if(before==='' ? source!=='' : !source.includes(before) || source.indexOf(before)!==source.lastIndexOf(before))
      throw Error('Passage changed or ambiguous. Read the document and retry.')
  }
  return {...doc,[field]:current.replace(before,()=>after)}
}
export function preview(doc:DocumentSource){
  return '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:"><style>'+doc.css.replace(/<\/style/gi,'<\\/style')+'</style>'+doc.html
}
export type Revision={doc:DocumentSource,label:string}
export function record(history:Revision[],doc:DocumentSource,label:string){
  return [...history,{doc:{...doc},label}].slice(-80)
}
