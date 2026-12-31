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
 const pool=new pg.Pool({options:process.env.PGOPTIONS||'-c search_path=live',host:'billing',database:'davinci',user:'davinci',password:process.env.POSTGRES_PASSWORD,max:5})
 const query=async(sql,args)=>(await pool.query(sql,args)).rows
 await query(`CREATE TABLE IF NOT EXISTS products(id text primary key, name text not null,price numeric(7,2) not null check(price>0));
 CREATE TABLE IF NOT EXISTS students(id uuid primary key,student text not null,guardian text not null,email text not null);
 CREATE TABLE IF NOT EXISTS orders(ref text primary key,product text not null references products, family uuid not null references students,mode text not null,state text not null default 'ready',id text unique,created timestamptz default now());
 CREATE TABLE IF NOT EXISTS payments(payment text primary key,ref text unique not null references orders,state text not null,updated timestamptz default now()); ALTER TABLE payments ADD COLUMN IF NOT EXISTS detail text;`)
 await query("ALTER TABLE orders ADD COLUMN IF NOT EXISTS access text; ALTER TABLE orders ADD COLUMN IF NOT EXISTS checkout text; ALTER TABLE orders ADD COLUMN IF NOT EXISTS checked timestamptz; CREATE UNIQUE INDEX IF NOT EXISTS once_per_attempt ON orders(access)");
 const view=`select o.ref,o.id,o.mode,o.state,o.product,o.created,p.name as program,p.price,s.student,s.guardian,s.email,t.payment,t.detail from orders o join products p on p.id=o.product join students s on s.id=o.family left join payments t on t.ref=o.ref`
 const find=async ref=>(await query(view+' where o.ref=$1',[ref]))[0]
 async function open(item,b,access){
 const ref='DV-'+randomUUID()
 await query(`with prod as (insert into products values($1,$2,$3) on conflict do nothing),
 family as (insert into students values($4,$5,$6,$7) returning id)
 insert into orders(ref,product,family,mode,access) select $8,$1,id,$9,$10 from family`,[item.id,item.name,item.price,randomUUID(),b.student.trim(),b.guardian.trim(),b.email.trim(),ref,b.mode,access])
 return find(ref)
 }
 async function reconcile(id){
 if(!/^\d{1,24}$/.test(String(id)))return
 const data=await mp('/v1/payments/'+id)
 const ref=data.external_reference
 if(!/^DV-[a-f0-9-]{36}$/.test(ref))return
 const row=await find(ref)
 if(!row||String(data.id)!==String(id)||data.live_mode!==true||Number(data.collector_id)!==3909211542||data.currency_id!=='PEN'||Number(data.transaction_amount)!==Number(row.price))return
 const state=data.status==='approved'&&data.status_detail==='accredited'?'approved':
 ['refunded','charged_back'].includes(data.status)?'reversed':['cancelled','rejected'].includes(data.status)?'rejected':'pending'
 await query(`with changed as (update orders o set state=$1 where ref=$2 and (state not in ('approved','reversed') or ($1='reversed' and exists(select 1 from payments where ref=o.ref and payment=$3))) returning ref)
 insert into payments(payment,ref,state,detail) select $3,ref,$1,$4 from changed on conflict(ref) do update set payment=excluded.payment,state=excluded.state,detail=excluded.detail,updated=now()`,[state,ref,String(id),data.status_detail])
 }
 async function pay(item,b,access){
 const existing=(await query("select checkout,ref from orders where access=$1",[access]))[0]
 if(existing)return existing
 let row
 try{row=await open(item,b,access)}catch(e){
 if(e.code!=='23505')throw e
 return (await query('select checkout,ref from orders where access=$1',[access]))[0]
 }
 const url="https://grupodavinci.lat/pagar/?ref="+row.ref
 const pref=await mp('/checkout/preferences',{external_reference:row.ref,
 items:[{id:item.id,title:item.name.slice(0,120),quantity:1,currency_id:'PEN',unit_price:Number(item.price)}],
 payer:{email:b.email.trim()},back_urls:{success:url,pending:url,failure:url},auto_return:'approved',
 notification_url:'https://grupodavinci.lat/pagar/notify?source_news=webhooks&key='+process.env.MP_CALLBACK_KEY,
 expires:true,expiration_date_from:new Date().toISOString(),expiration_date_to:new Date(Date.now()+1800000).toISOString()})
 if(!pref.id||!/^https:\/\/www\.mercadopago\.com\.pe\//.test(pref.init_point))throw Error('Invalid checkout')
 await query("update orders set state='pending',id=$1,checkout=$2 where ref=$3 and state='ready'",[pref.id,pref.init_point,row.ref])
 return {checkout:pref.init_point,ref:row.ref}
 }
 async function refresh(ref){
 const data=await mp('/v1/payments/search?external_reference='+encodeURIComponent(ref)+'&sort=date_created&criteria=desc&limit=10')
 for(const p of data.results.slice(0,10))await reconcile(p.id)
 return data.results
 }
 async function syncPending(){
 const batch=await query(`with jobs as (
 select ref from orders where state in ('pending','rejected') and created>now()-interval '7 days'
 and (checked is null or checked<now()-case when created>now()-interval '1 hour' then interval '2 minutes' else interval '1 hour' end)
 order by checked nulls first,created limit 6 for update skip locked)
 update orders o set checked=now() from jobs where o.ref=jobs.ref returning o.ref`)
 return Promise.allSettled(batch.map(r=>refresh(r.ref)))
 }
 async function status(ref,access){
 if(!(await query("select 1 from orders where ref=$1 and access=$2",[ref,access])).length)return null
 const matches=await refresh(ref)
 const row=await find(ref)
 const approvedAt=matches.find(p=>String(p.id)===row.payment)?.date_approved
 return {state:row.state,price:row.price,program:row.program,ref,payment:row.payment,approvedAt,mode:row.mode}
 }
 const history=()=>query(view+" where o.state!='ready' order by o.created desc")
 return {syncPending,open,find,status,pay,reconcile,history,close:()=>pool.end()}
}
export async function excel(rows){
 const fields=['created','student','guardian','email','program','mode','price','state','ref','id','payment']
 const header=['Fecha Lima','Alumno','Apoderado','Correo','Producto','Modalidad','Soles','Estado','Referencia','Orden','Pago']
 return writeExcelFile([header.map(value=>({value,fontWeight:'bold'})),...rows.map(row=>fields.map(k=>k==='price'?{value:Number(row.price),type:Number}:{value:k==='created'?new Date(row.created).toLocaleString('es-PE',{timeZone:'America/Lima'}):String(row[k]??''),type:String}))]).toBuffer()
}
