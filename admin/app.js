'use strict'
const api='https://idfdstvhmbhqykslqels.supabase.co', apikey='sb_publishable_9khShaxgjsRGvEmvP08Msg_Br0ac2kG'
const $=id=>document.getElementById(id), modal=$('modal'), results=$('results')
let token=sessionStorage.token,data,historyView=false,busy=false,timer,refresh
const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const date=d=>new Date(d).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'})
function notify(msg){
 const el=$('notice')
 if(modal.open)modal.append(el);else document.body.append(el)
 el.hidden=false;el.textContent=msg;clearTimeout(timer);timer=setTimeout(()=>el.hidden=true,4500)
}
function signout(){
 clearTimeout(refresh);sessionStorage.removeItem('token');token=null;data=null
 modal.close();modal.replaceChildren();results.replaceChildren();$('login').hidden=false;$('panel').hidden=$('logout').hidden=true
}
async function request(path,body){
 const headers={apikey,'Content-Type':'application/json'}
 if(token)headers.Authorization='Bearer '+token
 const r=await fetch(api+path,{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(15000)})
 if(!r.ok){
  if(path.includes('token'))throw Error('Sign-in failed. Check your email and password.')
  if([401,403].includes(r.status)){signout();throw Error('Session expired. Sign in again.')}
  const err=await r.json()
  if(err.message==='Administrator access required'){signout();throw Error(err.message)}
  throw Error('Request failed. Refresh to check the latest status.')
 }
 return r.json()
}
function show(html){
 document.body.append($('notice'));$('notice').hidden=true
 modal.innerHTML=html+'<button id="close">Close</button>'
 $('close').onclick=()=>modal.close()
 if(!modal.open)modal.showModal()
}
modal.onclose=()=>{document.body.append($('notice'));modal.replaceChildren()}
async function sync(body={op:'list'}){
 if(busy||!token)return
 busy=true;clearTimeout(refresh)
 try{
 const response=await request('/rest/v1/rpc/zov_panel',body)
 if(!token)return
 const {key,...rest}=response;data=rest
 $('login').hidden=true;$('panel').hidden=$('logout').hidden=false
 if(key){
 show('<h2>License issued</h2><p>Save this key now. Only its last six characters will remain visible.</p><code>'+esc(key)+'</code><button class="primary" id="copy">Copy key</button>')
 $('copy').onclick=async()=>{try{await navigator.clipboard.writeText(key);$('copy').textContent='Copied'}catch{notify('Press and hold the key to copy it.')}}
 }else if(body.op!=='list')modal.close()
 render()
 }catch(e){notify(e.message);if(!data)signout()}
 finally{busy=false;if(token)refresh=setTimeout(()=>sync(),60000)}
}
$('signin').onsubmit=async e=>{
 e.preventDefault();const form=e.target, button=form.querySelector('button')
 button.disabled=true
 try{
 const auth=await request('/auth/v1/token?grant_type=password',Object.fromEntries(new FormData(form)))
 sessionStorage.token=token=auth.access_token;form.reset();await sync()
 }catch(e){notify(e.message)}finally{button.disabled=false}
}
$('logout').onclick=()=>{fetch(api+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey,Authorization:'Bearer '+token}}).catch(()=>{});signout()}
function term(l){
 if(!l.days)return 'Lifetime'
 if(!l.started)return l.days+' days from activation'
 if(l.status==='Frozen')return Math.ceil((Date.parse(l.expires)-Date.parse(l.frozen))/60000)+' min left'
 return (l.status==='Expired'?'Expired ':'Ends ')+date(l.expires)
}
function render(){
 $('heading').textContent=historyView?'Activity':'Licenses'
 $('add').hidden=$('controls').hidden=historyView
 $('logs').classList.toggle('selected',historyView);$('licenses').classList.toggle('selected',!historyView)
 const rows=data.licenses
 $('stats').innerHTML=['Total','Active','Frozen','Unused'].map(s=>'<div>'+s+'<strong>'+rows.filter(l=>s==='Total'||l.status===s).length+'</strong></div>').join('')
 const q=$('search').value.trim().toLowerCase()
 results.innerHTML=historyView?data.events.map(e=>'<article><div><b>'+esc(e.description)+'</b><p>'+esc(e.action)+'</p></div><time>'+date(e.at_time)+'</time></article>').join(''):
 rows.filter(l=>(!$('filter').selectedIndex||$('filter').value===l.status)&&(l.owner+' '+l.suffix).toLowerCase().includes(q)).map(l=>'<article><div><b>'+esc(l.owner)+'</b><p>•••• '+esc(l.suffix)+' · '+l.used+'/'+l.slots+' devices</p><p>'+term(l)+'</p></div><em class="'+l.status+'">'+l.status+'</em><button data-id="'+l.id+'">Manage</button></article>').join('')
 if(!results.innerHTML)results.innerHTML='<div class="empty">'+(historyView?'No activity yet':rows.length?'No matching licenses':'<h2>No licenses yet</h2><p>Create your first key with New license.</p>')+'</div>'
}
$('logs').onclick=()=>{historyView=true;render()}
$('licenses').onclick=()=>{historyView=false;render()}
$('filter').onchange=$('search').oninput=render
const days='<select id="days"><option value="1">1 day</option><option value="7">7 days</option><option selected value="30">30 days</option><option value="90">90 days</option>'
$('add').onclick=()=>{
 show('<h2>New license</h2><p>The countdown starts on first activation.</p><form id="issue"><label>Owner or nickname<input id="owner" required maxlength="60" placeholder="Name"></label><label>Duration'+days+'<option value="">Lifetime</option></select></label><label>Device limit<select id="slots"><option value="1">1 device</option><option value="2">2 devices</option></select></label><button class="primary">Generate key</button></form>')
 $('issue').onsubmit=e=>{e.preventDefault();if($('owner').value.trim())sync({op:'issue',label:$('owner').value.trim(),capacity:+$('slots').value,duration:+$('days').value||null})}
}
results.onclick=e=>{
 const l=data.licenses.find(l=>l.id===e.target.dataset.id);if(!l)return
 const btn=(op,title)=>'<button data-op="'+op+'">'+title+'</button>'
 show('<h2>'+esc(l.owner)+'</h2><p>'+term(l)+' · '+l.used+'/'+l.slots+' devices</p>'+
 (l.status==='Revoked'?btn('delete','Delete permanently'):
 (l.status==='Frozen'?btn('resume','Resume access'):l.status==='Expired'?'':btn('freeze','Freeze all devices'))+
 (l.days?'<label>Extend by'+days+'</select></label>'+btn('extend','Add time'):'')+btn('reset','Reset devices')+btn('revoke','Revoke permanently')))
 modal.querySelectorAll('[data-op]').forEach(b=>b.onclick=()=>{
 const op=b.dataset.op
 if(confirm(b.textContent+' for '+l.owner+'?'))sync({op,item:l.id,duration:op==='extend'?+$('days').value:null})
 })
}
if(token)sync()
