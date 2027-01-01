import {crc32,deflateRawSync} from 'node:zlib'
import {createHash} from 'node:crypto'

export const sha=b=>createHash('sha256').update(b).digest('hex')
export function requireMatch(condition,code){
 if(!condition)throw Error(code)
}
export const limit=1<<20
const fixed=[['manifest.json',1<<16],['server/entry.mjs',limit]]
// Only the historical archive depends on the original compressor. Future archives use
// ZIP STORE with fixed metadata so the member bytes do not depend on zlib versions.
export function pack(manifest,entry,guard){
 const history=guard===undefined
 const members=history?fixed:[...fixed,['server/guard.mjs',1<<16]]
 const payload=[manifest,entry,guard],parts=[],index=[]
 let offset=0
 for(const [i,[name,max]] of members.entries()){
  const raw=payload[i]
  requireMatch(Buffer.isBuffer(raw)&&raw.length>0&&raw.length<=max,'size')
  const path=Buffer.from(name)
  const compressed=history?deflateRawSync(raw,{level:9}):raw
  const h=Buffer.alloc(30)
  h.writeUInt32LE(0x04034b50)
  h.writeUInt16LE(20,4)
  h.writeUInt16LE(history?2:0,6)
  h.writeUInt16LE(history?8:0,8)
  h.writeUInt32LE(history?0x5d9c122b:0x00210000,10)
  h.writeUInt32LE(crc32(raw),14)
  h.writeUInt32LE(compressed.length,18)
  h.writeUInt32LE(raw.length,22)
  h.writeUInt16LE(path.length,26)
  const row=Buffer.alloc(46)
  row.writeUInt32LE(0x02014b50)
  row.writeUInt16LE(0x031e,4)
  h.copy(row,6,4)
  row.writeUInt16LE(1,36)
  row.writeUInt16LE(0x81a4,40)
  row.writeUInt32LE(offset,42)
  parts.push(h,path,compressed)
  index.push(row,path)
  offset+=h.length+path.length+compressed.length
 }
 const directory=Buffer.concat(index)
 const end=Buffer.alloc(22)
 end.writeUInt32LE(0x06054b50)
 for(const n of [8,10])end.writeUInt16LE(members.length,n)
 end.writeUInt32LE(directory.length,12)
 end.writeUInt32LE(offset,16)
 return Buffer.concat([...parts,directory,end])
}
