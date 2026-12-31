import test from 'node:test'
import assert from 'node:assert/strict'
import {ledger,validateOrder,seller} from './orders.mjs'
const id='ORDTST0123456789'
const good=ref=>({id,external_reference:ref,user_id:seller,currency:'PEN',country_code:'PER',total_amount:'120.00',total_paid_amount:'120.00',status:'processed',status_detail:'accredited',transactions:{payments:[{id:'PAY1',amount:'120.00',paid_amount:'120.00',status:'processed',status_detail:'accredited'}]}})
test('rechaza importes, referencias, vendedor y moneda incorrectos',()=>{
 for(const change of [{id:'ORD123'},{total_amount:'1'},{external_reference:'otra'},{currency:'USD'},{user_id:1},{transactions:{payments:[]}}])assert.throws(()=>validateOrder({...good('abc'),...change},'abc',id))
 assert.equal(validateOrder({...good('abc'),total_paid_amount:'0'},'abc',id),'pending')
 assert.equal(validateOrder({...good('abc'),status:'failed'},'abc',id),'rejected')
})
test('20 envíos concurrentes y reintento producen una orden',async()=>{
 let calls=0,ref
 const db=ledger(':memory:',async(path,payload)=>{if(payload){calls++;assert.equal(payload.total_amount,'120.00');ref=payload.external_reference;return {id}}return good(ref)})
 const row=db.open('Primaria','Virtual')
 await Promise.all(Array.from({length:20},()=>db.pay(row.ref,'dummy')))
 assert.equal((await db.pay(row.ref,'another')).state,'approved')
 assert.equal(calls,1);assert.equal(db.history().length,1);db.close()
})
test('recupera notificación tras interrupción y descarta duplicados',async()=>{
 let ref,calls=0
 const db=ledger(':memory:',async(path,payload)=>{calls++;if(payload)throw Error('Timeout');return good(ref)})
 ref=db.open('Pre','Virtual').ref
 await assert.rejects(db.pay(ref,'dummy'))
 assert.equal((await db.pay(ref,'dummy')).state,'checking')
 await db.reconcile(id);await db.reconcile(id)
 assert.equal(db.find(ref).state,'approved');assert.equal(calls,3);db.close()
})
test('pendiente a acreditado según API, no según navegador',async()=>{
 let ref,state='processing'
 const db=ledger(':memory:',async(path,payload)=>payload?{id}:{...good(ref),status:state})
 ref=db.open('Pre','Virtual').ref
 assert.equal((await db.pay(ref,'dummy')).state,'pending')
 state='processed';await db.reconcile(id);assert.equal(db.find(ref).state,'approved');db.close()
})
test('conserva el precio del producto y rechaza importes distintos',async()=>{
 let ref
 const db=ledger(':memory:',async(path,payload)=>{
 if(payload){ref=payload.external_reference;assert.equal(payload.total_amount,'85.50');assert.equal(payload.transactions.payments[0].amount,'85.50');return {id}}
 return JSON.parse(JSON.stringify(good(ref)).replaceAll('120.00','85.50'))
 })
 const row=db.open('Mensualidad','Virtual','85.50','catalog-id')
 assert.equal((await db.pay(row.ref,'dummy')).state,'approved')
 assert.throws(()=>validateOrder(good(row.ref),row.ref,id,row.price))
 db.close()
})

import {activeProducts} from './orders.mjs'
test('inactivo, eliminado o precio modificado invalida la seleccion',()=>{
 const p={Producto:'Curso',Precio:'85.50',Estado:'Activo'}
 const [item]=activeProducts([{},p])
 assert.equal(item.price,'85.50')
 for(const next of [[],[{...p,Estado:'Inactivo'}],[{...p,Precio:'12'}],[{...p,Precio:'-1'}]])assert.ok(!activeProducts([{},...next]).some(x=>x.id===item.id))
})
