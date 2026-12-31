import pg from 'pg'
import {randomUUID,createHmac,timingSafeEqual} from 'node:crypto'
import {validateOrder} from './orders.mjs'
import writeExcelFile from 'write-excel-file/node'
export function signed(req,key,now=Date.now()){
 if(!key)return false
 const id=new URL(req.url,'https://localhost').searchParams.get('data.id')?.toLowerCase()
 const parts=Object.fromEntries((req.headers['x-signature']||'').split(',').map(x=>x.trim().split('=')))
 const rid=req.headers['x-request-id'],ts=parts.ts
 if(!id||!rid||!/^\d{10}(\d{3})?$/.test(ts)||Math.abs(now-Number(ts)*(ts.length===10?1000:1))>300000||!/^[a-f0-9]{64}$/.test(parts.v1))return false
 const mac=createHmac('sha256',key).update('id:'+id+';request-id:'+rid+';ts:'+ts+';').digest()
 return timingSafeEqual(mac,Buffer.from(parts.v1,'hex'))
}
export function validFamily(b){
 return [b.student,b.guardian].every(x=>typeof x==='string'&&/^[\p{L}\p{M} .'-]{2,100}$/u.test(x.trim()))&&typeof b.email==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)&&b.email.length<=150
}
export async function database(mp){
 const pool=new pg.Pool({host:'billing',database:'davinci',user:'davinci',password:process.env.POSTGRES_PASSWORD,max:5})
 const query=async(sql,args)=>(await pool.query(sql,args)).rows
 await query(`CREATE TABLE IF NOT EXISTS products(id text primary key, name text not null,price numeric(7,2) not null check(price>0));
 CREATE TABLE IF NOT EXISTS students(id uuid primary key,student text not null,guardian text not null,email text not null);
 CREATE TABLE IF NOT EXISTS orders(ref text primary key,product text not null references products, family uuid not null references students,mode text not null,state text not null default 'ready',id text unique,created timestamptz default now());
 CREATE TABLE IF NOT EXISTS payments(payment text primary key,ref text unique not null references orders,state text not null,updated timestamptz default now()); ALTER TABLE payments ADD COLUMN IF NOT EXISTS detail text;`)
 const view=`select o.ref,o.id,o.mode,o.state,o.product,o.created,p.name as program,p.price,s.student,s.guardian,s.email,t.payment,t.detail from orders o join products p on p.id=o.product join students s on s.id=o.family left join payments t on t.ref=o.ref`
 const find=async ref=>(await query(view+' where o.ref=$1',[ref]))[0]
 async function open(item,b){
 const ref='DV-'+randomUUID()
 await query(`with prod as (insert into products values($1,$2,$3) on conflict do nothing),
 family as (insert into students values($4,$5,$6,$7) returning id)
 insert into orders(ref,product,family,mode) select $8,$1,id,$9 from family`,[item.id,item.name,item.price,randomUUID(),b.student.trim(),b.guardian.trim(),b.email.trim(),ref,b.mode])
 return find(ref)
 }
 async function reconcile(id){
 if(!/^ORDTST[A-Z0-9]{10,60}$/.test(id))return
 const data=await mp('/v1/orders/'+id)
 const ref=data.external_reference,row=await find(ref)
 if(!row)return
 const state=validateOrder(data,ref,id,row.price)
 await query(`with changed as (update orders set state=$1,id=$2 where ref=$3 and (id=$2 or id is null) and state in ('pending','checking') returning ref)
 insert into payments(payment,ref,state,detail) select $4,ref,$1,$5 from changed on conflict(ref) do update set state=excluded.state,detail=excluded.detail,updated=now()`,[state,id,ref,data.transactions.payments[0].id,data.transactions.payments[0].status_detail])
 return find(ref)
 }
 async function pay(ref,token){
 const claim=await query("update orders set state='checking' where ref=$1 and state='ready' and created>now()-interval '30 minutes' returning ref",[ref])
 const row=await find(ref)
 if(!claim.length)return row
 const order=await mp('/v1/orders',{type:'online',processing_mode:'automatic',external_reference:ref,total_amount:row.price,payer:{email:'test_payer@example.com'},config:{location:{state_id:'PE-LIM'}},transactions:{payments:[{amount:row.price,payment_method:{id:'master',type:'credit_card',installments:1,token}}]}})
 if(!/^ORDTST[A-Z0-9]+$/.test(order.id))throw Error('Invalid ID')
 await query("update orders set id=$1,state='pending' where ref=$2 and state='checking'",[order.id,ref])
 await reconcile(order.id)
 return find(ref)
 }
 const history=()=>query(view+" where o.state!='ready' order by o.created desc")
 return {open,find,pay,reconcile,history,close:()=>pool.end()}
}
export async function excel(rows){
 const fields=['created','student','guardian','email','program','mode','price','state','ref','id','payment']
 const header=['Fecha Lima','Alumno','Apoderado','Correo','Producto','Modalidad','Soles','Estado','Referencia','Orden','Pago']
 return writeExcelFile([header.map(value=>({value,fontWeight:'bold'})),...rows.map(row=>fields.map(k=>k==='price'?{value:Number(row.price),type:Number}:{value:k==='created'?new Date(row.created).toLocaleString('es-PE',{timeZone:'America/Lima'}):String(row[k]??''),type:String}))]).toBuffer()
}
