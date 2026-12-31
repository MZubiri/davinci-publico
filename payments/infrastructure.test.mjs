import test from 'node:test'
import assert from 'node:assert/strict'
import {database,signed,validFamily,excel} from './database.mjs'
import {createHmac} from 'node:crypto'
import {seller} from './orders.mjs'
const family={student:'Alumno Prueba',guardian:'Adulto Prueba',email:'prueba@example.com',mode:'Virtual'}
test('familia y excel',async()=>{
 assert.ok(validFamily(family));assert.ok(!validFamily({...family,email:'bad'}))
 const bytes=await excel([{...family,created:new Date(),price:'85.50'}])
 assert.equal(bytes.subarray(0,2).toString(),'PK')
})
test('firma, alteracion y caducidad',()=>{
 const ts=Math.floor(Date.now()/1000)
 const v=createHmac('sha256','demo').update('id:ordtst1;request-id:abc;ts:'+ts+';').digest('hex')
 const r={url:'/?data.id=ORDTST1',headers:{'x-request-id':'abc','x-signature':'ts='+ts+',v1='+v}}
 assert.ok(signed(r,'demo'));assert.ok(!signed(r,'bad'));assert.ok(!signed(r,'demo',Date.now()+350000))
})
test('Postgres: cobro y conciliación',{skip:process.env.PGOPTIONS!=='-c search_path=checkout_test'},async()=>{
 let count=0,ref,price=1
 const db=await database(async(path,payload)=>{
 if(payload){count++;ref=payload.external_reference;return {id:'pref1',init_point:'https://www.mercadopago.com.pe/checkout/'}}
 if(path.includes('search'))return {results:[{id:123}]}
 return {id:123,external_reference:ref,live_mode:true,collector_id:3909211542,currency_id:'PEN',transaction_amount:price,status:'approved',status_detail:'accredited'}
 })
 try{
 const item={name:'Curso',id:'abc',price:'85.50'}
 await Promise.all(Array.from({length:20},()=>db.pay(item,family,'attempt')))
 assert.equal(count,1);assert.equal(await db.status(ref,'wrong'),null)
 assert.equal((await db.status(ref,'attempt')).state,'pending')
 price=85.50;await Promise.all([db.syncPending(),db.syncPending()]);assert.equal((await db.find(ref)).state,"approved")
 assert.equal((await db.status(ref,'attempt')).state,'approved');assert.equal((await db.history()).length,1)
 }finally{await db.close()}
})
