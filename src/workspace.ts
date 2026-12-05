import { DatabaseSync } from 'node:sqlite'
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { dirname } from 'node:path'
import { mkdirSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'

const derive = promisify(scrypt)
const ttl = 30 * 86400
const hash = (value:string) => createHash('sha256').update(value).digest('hex')
export class HttpError extends Error {
  status:number
  constructor(status:number, message:string){ super(message); this.status=status }
}
export function workspace(filename:string){
  if(filename !== ':memory:') mkdirSync(dirname(filename), {recursive:true})
  const db = new DatabaseSync(filename)
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, digest TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, owner INTEGER NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY, owner INTEGER NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1);
    CREATE INDEX IF NOT EXISTS documents_owner ON documents(owner);`)
  const attempts = new Map<string,{count:number,end:number}>()
  function token(req:IncomingMessage){
    return hash(req.headers.cookie?.match(/(?:^|;\s*)margin_session=([a-f0-9]{64})(?:;|$)/)?.[1] || '')
  }
  function cookie(req:IncomingMessage,res:ServerResponse,value:string,age:number){
    const secure = process.env.NODE_ENV === 'production' || req.headers['x-forwarded-proto'] === 'https'
    res.setHeader('Set-Cookie', 'margin_session='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+age+(secure?'; Secure':''))
  }
  return {
    close:()=>db.close(),
    user(req:IncomingMessage){
      return db.prepare('SELECT users.id, name FROM users JOIN sessions ON owner=users.id WHERE token=? AND expires>?').get(token(req),Date.now()) as {id:number,name:string}|undefined
    },
    async authenticate(req:IncomingMessage,res:ServerResponse,register:boolean,data:any){
      const addr=req.socket.remoteAddress || ''
      const now=Date.now()
      for(const [ip,entry] of attempts) if(entry.end<=now) attempts.delete(ip)
      const attempt=attempts.get(addr) ?? {count:0,end:now+600000}
      if(attempt.count>=40) throw new HttpError(429,'Too many attempts. Try again in ten minutes.')
      attempt.count++; attempts.set(addr,attempt)
      const name=typeof data.name==='string'?data.name.trim().toLowerCase():''
      if(!/^[a-z0-9._-]{3,40}$/.test(name) || typeof data.password!=='string' || data.password.length<10 || data.password.length>256)
        throw new HttpError(400,'Use a 3–40 character username (letters, digits, periods, underscores or hyphens) and a 10–256 character password.')
      if(register && process.env.STUDIO_PASSWORD && data.invite!==process.env.STUDIO_PASSWORD) throw new HttpError(403,'Incorrect registration code.')
      const row=db.prepare('SELECT id,salt,digest FROM users WHERE name=?').get(name)
      const salt=register || !row ? randomBytes(16).toString('hex') : String(row.salt)
      const digest=await derive(data.password,salt,64) as Buffer
      let owner
      if(register){
        const inserted=db.prepare('INSERT OR IGNORE INTO users(name,salt,digest) VALUES(?,?,?)').run(name,salt,digest.toString('hex'))
        if(!inserted.changes) throw new HttpError(409,'Username already in use.')
        owner=inserted.lastInsertRowid
      }else{
        if(!row || !timingSafeEqual(digest,Buffer.from(String(row.digest),'hex'))) throw new HttpError(401,'Incorrect username or password.')
        owner=row.id
      }
      const value=randomBytes(32).toString('hex')
      db.prepare('DELETE FROM sessions WHERE expires<=? OR token=?').run(now,token(req))
      db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(value),owner,now+ttl*1000)
      cookie(req,res,value,ttl)
    },
    logout(req:IncomingMessage,res:ServerResponse){
      db.prepare('DELETE FROM sessions WHERE token=?').run(token(req)); cookie(req,res,'',0)
    },
    list(owner:number){
      return db.prepare('SELECT id,title FROM documents WHERE owner=? ORDER BY rowid').all(owner)
    },
    get(owner:number,id:string){
      const row=db.prepare('SELECT title,content,version FROM documents WHERE owner=? AND id=?').get(owner,id)
      if(!row) throw new HttpError(404,'Document not found.')
      return {id,title:row.title,version:row.version,...JSON.parse(String(row.content))}
    },
    save(owner:number,id:string|undefined,data:any){
      const valid=(d:any)=>typeof d?.html==='string' && typeof d.css==='string'
      if(typeof data.title!=='string'||!data.title.trim()||data.title.trim().length>120||!valid(data.doc)||!Array.isArray(data.history)||data.history.length>80||!data.history.every((r:any)=>typeof r?.label==='string' && valid(r.doc)))
        throw new HttpError(400,'Invalid document or revision history.')
      const title=data.title.trim(), content=JSON.stringify({doc:data.doc,history:data.history})
      if(!id){
        id=randomUUID()
        db.prepare('INSERT INTO documents(id,owner,title,content) VALUES(?,?,?,?)').run(id,owner,title,content)
        return {id,title,version:1}
      }
      if(!Number.isSafeInteger(data.version)) throw new HttpError(400,'Missing document version.')
      const result=db.prepare('UPDATE documents SET title=?,content=?,version=version+1 WHERE owner=? AND id=? AND version=?').run(title,content,owner,id,data.version)
      if(!result.changes){
        if(!db.prepare('SELECT id FROM documents WHERE owner=? AND id=?').get(owner,id)) throw new HttpError(404,'Document not found.')
        throw new HttpError(409,'Another tab saved changes. Save your edits as a new document.')
      }
      return {id,title,version:data.version+1}
    }
  }
}
