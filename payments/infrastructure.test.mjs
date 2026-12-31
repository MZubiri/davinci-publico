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
test('Postgres: 20 solicitudes, pago unico e historial',{skip:process.env.PGOPTIONS!=='-c search_path=checkout_test'},async()=>{
 let count=0,ref
 const id='ORDTST0123456789'
 const db=await database(async(path,payload)=>{
 if(payload){count++;ref=payload.external_reference;return {id}}
 return {id,external_reference:ref,user_id:seller,currency:'PEN',country_code:'PER',total_amount:'85.50',total_paid_amount:'85.50',status:'processed',status_detail:'accredited',transactions:{payments:[{id:'PAY1',amount:'85.50',paid_amount:'85.50',status:'processed',status_detail:'accredited'}]}}
 })
 try{
 const row=await db.open({name:'Test',id:'abc',price:'85.50'},family)
 await Promise.all(Array.from({length:20},()=>db.pay(row.ref,'dummy')))
 await db.reconcile(id)
 assert.equal(count,1);assert.equal((await db.find(row.ref)).state,'approved');assert.equal((await db.history()).length,1)
 }finally{await db.close()}
})
