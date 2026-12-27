const $ = id => document.getElementById(id)
const paths = {
 logo:'M3 20l1-5A9 9 0 1 1 9 21Q6 21 3 20 M8 12l3 3 5-6',
 inbox:'M3 13l3-9h12l3 9v7H3z M3 13h5l2 3h4l2-3h5',
 important:'M12 3l3 6 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1z',
 personal:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21v-2a8 5 0 0 1 16 0v2',
 advertising:'M3 9l13-5v15L3 14z M6 16l2 5h3l-2-5 M20 9q3 2 0 5',
 saved:'M6 3h12v18l-6-4-6 4z',
 done:'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9 M8 12l3 3 5-6',
 rules:'M4 7h5m4 0h7M4 17h10m4 0h2M9 5h4v4H9zM14 15h4v4h-4z',
 test:'M8 3h8m-6 0v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3M8 14h8',
 settings:'M4 8l4-5h8l5 6-2 8-7 4-7-4z M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
 menu:'M3 5h18M3 12h18M3 19h18',
 spark:'M10 3Q10 12 2 13Q10 14 10 22Q11 14 19 13Q11 12 10 3 M19 2v6m-3-3h6',
 arrow:'M4 12h16m-6-6 6 6-6 6', sort:'M7 20V4l-4 4m14-4v16l4-4',
 more:'M9 6l6 6-6 6', close:'M5 5l14 14M19 5L5 19'
}
const icon = k => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[k]}"/></svg>`
const esc = v => String(v ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const cats = {important:'Important',personal:'Personal',advertising:'Advertising'}
const folders = {inbox:'Inbox',saved:'Saved',done:'Done',...cats}
const sample = [
 ['Ananya Rao','The design review is confirmed for 3 PM today. Can you share the updated screens before the 2 PM deadline?',4],
 ['Vikram Shah','Hey, are we still on for dinner tonight? I found a new place near the lake.',12],
 ['Myntra','Flash sale! Get up to 50% off on your favourite brands. Shop now.',26],
 ['Dr. Meera','Appointment confirmed for tomorrow at 10 AM. Please arrive 15 minutes early.',36],
 ['Family','Send me the photos from our trip when you get a chance!',57],
 ['Campus Office','Your interview is scheduled for Monday. Please bring your ID.',83],
 ['Fresh Basket','Free shipping on orders above ₹499. Use coupon FRESH.',109],
 ['Ravi Kumar','Repu kaluddam ra time cheppu',136],
 ['Unknown sender','Urgent! Account blocked, click this link to verify your details.',160],
 ['Aisha Khan','Thank you for the lovely gift!',210],
 ['Book Corner','Buy one get one free this weekend. Shop now!',235],
 ['Dev Patel','Are you free this weekend?',288]
]
const backend = document.querySelector('meta[name="backend"]')?.content || location.origin
const hosted = location.protocol === 'https:' || backend !== location.origin
const demo = location.protocol === 'file:' || location.hash === '#demo'
const model = new OfflineClassifier()
let user, rules, messages = [], folder = 'inbox', selected, reverse=false, status={}, socket, timer
const lists = {vipContacts:'VIP names or numbers',adSenders:'Advertising senders',importantKeywords:'Important keywords',advertisingKeywords:'Advertising keywords'}
const actions = {starImportant:'Star important messages',notifyNoteToSelf:'Send important alerts to myself',archiveAdvertising:'Archive promotional chats',muteAdvertising:'Mute promotional chats for 30 days',forwardToCategoryGroups:'Send alerts to private category groups'}
const modal = $('modal')
function notice(text){
 clearTimeout(timer)
 const box=$('toast')
 ;(modal.open ? modal : document.body).append(box)
 box.hidden=false
 box.textContent=text
 timer=setTimeout(()=>box.hidden=true,4200)
}
function show(title,html,locked=false){
 document.querySelector('aside').classList.remove('open')
 document.body.append($('toast'))
 $('toast').hidden=true
 modal.innerHTML=(locked?'':`<button class="close" aria-label="Close">${icon('close')}</button>`)+`<h2>${title}</h2>`+html
 modal.oncancel=e=>{if(locked)e.preventDefault()}
 if(!locked) modal.querySelector('.close').onclick=()=>modal.close()
 if(!modal.open) modal.showModal()
 modal.scrollTop=0
}
async function api(path,method='GET',body){
 const res=await fetch(backend+'/api/'+path,{method,credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 const result=await res.json()
 if(!res.ok) throw Error(result.error || 'Request failed')
 return result
}
window.addEventListener('unhandledrejection',e=>notice(e.reason.message))
async function signedIn(user){
 if(hosted){
   try { await api('auth/me') }
   catch {
     show('Session unavailable','<p>Your browser could not keep the session. Sign in directly on your server.</p><a id="direct">Open WhatsAgent</a>')
     $('direct').href=backend
     return
   }
 }
 await start(user)
}
async function googleLogin({credential}){
 const result=await api('auth/google','POST',{credential})
 if(!result.linkRequired)return signedIn(result.user)
 show('Link Google account','<p>Enter the owner password once to link <strong>'+esc(result.email)+'</strong> to your private inbox.</p><form id="linkGoogle"><label>Owner password<input type="password" name="password" autocomplete="current-password" required></label><button class="primary">Link and sign in</button></form><button id="cancelLink">Back to sign in</button>',true)
 $('cancelLink').onclick=()=>location.reload()
 $('linkGoogle').onsubmit=async e=>{
   e.preventDefault()
   const password=new FormData(e.target).get('password')
   const data=await api('auth/google','POST',{credential,password})
   await signedIn(data.user)
 }
}
function auth(register=false){
 show('',`<div class="brand"><span class="logo">${icon('logo')}</span>WhatsAgent</div>
 <h2>${register?'Create a local account':'Welcome back'}</h2>
 <p>${hosted?'Sign in with your server account.':'Organize your WhatsApp messages on this computer.'}</p>
 <form id="auth">${register?'<label>Name<input name="name" required minlength="2" maxlength="80" autocomplete="name"></label>':''}
 <label>Email<input name="email" type="email" required autocomplete="username"></label>
 <label>Password<input name="password" type="password" required minlength="${register?8:6}" autocomplete="${register?'new':'current'}-password"></label>
 <button class="primary">${register?'Create account':'Sign in'}</button></form>
 <div id="googleLogin"></div>
 <button id="switch" ${hosted?'hidden':''}>${register?'Sign in instead':'Create local account'}</button>
 <button class="outline" id="demo">Explore sample inbox ${icon('arrow')}</button>`,true)
 const client=document.querySelector('meta[name="google-client"]')?.content
 if(client){
   const script=document.createElement('script')
   script.src='https://accounts.google.com/gsi/client'
   script.onload=()=>{
     google.accounts.id.initialize({client_id:client,callback:googleLogin})
     google.accounts.id.renderButton($('googleLogin'),{theme:'outline',size:'large',text:'signin_with'})
   }
   script.onerror=()=>notice('Google sign-in unavailable. Use your password.')
   document.head.append(script)
 }
 $('demo').onclick=()=>{location.hash='demo';location.reload()}
 $('switch').onclick=()=>auth(!register)
 $('auth').onsubmit=async e=>{
   e.preventDefault()
   const btn=e.submitter
   btn.disabled=true
   try {
     const data=await api('auth/'+(register?'register':'login'),'POST',Object.fromEntries(new FormData(e.target)))
     await signedIn(data.user)
   } finally {btn.disabled=false}
 }
}
const initials=name=>esc(name.split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase())
const avatar=m=>`<span class="avatar a${(demo && sample.findIndex(s=>s[0]===m.senderName)+1 || m.senderName.length)%6}">${initials(m.senderName)}</span>`
const date=m=>new Date(m.timestamp)
const today=m=>date(m).toDateString()===new Date().toDateString()
const time=m=>date(m).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})
const stamp=m=>today(m)?time(m):date(m).toLocaleDateString('en',{month:'short',day:'numeric'})
function matches(m,f){
 if(f==='saved')return m.saved
 if(f==='done')return m.done
 return !m.done && (f==='inbox'||m.category===f)
}
function go(f){
 folder=f
 selected=null
 $('q').value=''
 document.querySelector('aside').classList.remove('open')
 document.querySelector('.split').classList.remove('reading')
 $('list').scrollTop=0
 render()
}
function render(){
 const count=f=>messages.filter(m=>matches(m,f)).length
 $('nav').innerHTML=Object.entries(folders).map(([k,name])=>`${k==='important'?'<small>Categories</small>':''}<button data-folder="${k}" class="${folder===k?'active':''}">${icon(k)}${name}<span>${count(k)}</span></button>`).join('')
 $('day').innerHTML=icon('spark')+' Daily brief · '+new Date().toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})
 const n=count('important')
 $('summary').textContent=n?`${n} important message${n===1?'':'s'} to review`:'You’re all caught up on priorities'
 $('review').innerHTML=(n?'Review important':'View inbox')+icon('arrow')
 $('review').onclick=()=>go(n?'important':'inbox')
 const q=$('q').value.trim().toLowerCase()
 const filtered=messages.filter(m=>matches(m,folder)&&[m.senderName,m.senderId,m.chatName,m.text,m.reason].join(' ').toLowerCase().includes(q))
 if(reverse)filtered.reverse()
 $('sort').innerHTML=icon('sort')+(reverse?'Oldest first':'Newest first')
 $('title').textContent=q?'Search results':folder==='inbox'?'All messages':folders[folder]
 document.querySelector('h1').textContent=folders[folder]
 const current=filtered.find(m=>m.id===selected)||filtered[0]
 selected=current?.id
 $('list').innerHTML=filtered.map((m,i)=>`<button class="item ${m===current?'selected':''}" data-index="${i}">
 ${avatar(m)}<span class="content"><span class="row"><b>${esc(m.senderName)}</b><time>${stamp(m)}</time></span>
 <span class="clip">${esc(m.text)}</span><span class="row"><span class="badge ${m.category}">${cats[m.category]}</span>
 ${m.suspicious?'<strong class="warn">Caution</strong>':''}${m.saved?icon('saved'):''}${m.done?icon('done'):''}</span></span></button>`).join('')||`<p class="empty">${q?'No matches. Try a shorter search.':messages.length?'No messages in this view.':'Add a message or link WhatsApp to get started.'}</p>`
 $('list').onclick=e=>{
   const btn=e.target.closest('button')
   if(!btn)return
   selected=filtered[btn.dataset.index].id
   document.querySelector('.split').classList.add('reading')
   render()
   $('detail').scrollTop=0
   $('list').querySelector('.selected')?.focus({preventScroll:true})
 }
 detail(current)
}
function detail(m){
 if(!m){
   document.querySelector('.split').classList.remove('reading')
   $('detail').innerHTML='<p class="empty">Select a message to see details.</p>'
   return
 }
 $('detail').innerHTML=`<button class="back" id="back">‹ Back to list</button>
 <div class="row">${avatar(m)}<div><h2>${esc(m.senderName)}</h2><div class="sub">${esc(m.isGroup?m.chatName:'Direct message')}</div></div>
 <button id="save" class="end outline">${icon('saved')}${m.saved?'Unsave':'Save'}</button></div>
 <blockquote>${esc(m.text)}<div class="sub">${today(m)?'Today':date(m).toLocaleDateString()} · ${time(m)}</div></blockquote>
 ${m.suspicious?'<p class="warn">Possible scam. Verify the sender before acting.</p>':''}
 <div class="reason"><b class="row">${icon('spark')} Why this category?</b><p>${esc(m.reason)}</p>
 ${m.actionsTaken?.length?'<p>'+esc(m.actionsTaken.join(' · '))+'</p>':''}</div>
 <label>Category<select id="cat">${Object.entries(cats).map(([k,v])=>`<option value="${k}" ${m.category===k?'selected':''}>${v}</option>`).join('')}</select></label>
 <div class="actions"><button id="finish" class="primary">${icon('done')}${m.done?'Reopen':'Mark done'}</button><button class="outline" id="copy">Copy text</button></div>`
 $('back').onclick=()=>document.querySelector('.split').classList.remove('reading')
 $('finish').onclick=()=>patch(m,{done:!m.done})
 $('save').onclick=()=>patch(m,{saved:!m.saved})
 $('cat').onchange=e=>patch(m,{category:e.target.value})
 $('copy').onclick=async()=>{await navigator.clipboard.writeText(m.text);notice('Message copied')}
}
async function patch(m,change){
 try {
   const result=demo?{...m,...change,...(change.category?{reason:'Manually recategorized by user'}:{})}:await api('messages/'+encodeURIComponent(m.id),'PATCH',change)
   messages=messages.map(x=>x.id===m.id?result:x)
   notice(change.done?'Moved to Done':change.category?'Category updated':change.saved?'Saved':change.saved===false?'Removed from Saved':'Reopened')
 } finally {render()}
}
function editRules(){
 show('Automation rules',`<form id="edit"><p>Separate exact names, numbers and keywords with commas. Scam and security checks take priority.</p>
 ${Object.entries(lists).map(([k,v])=>`<label>${v}<input name="${k}" value="${esc(rules[k].join(', '))}"></label>`).join('')}
 <small>New messages only</small>
 ${Object.entries(actions).map(([k,v])=>`<label class="check"><input type="checkbox" name="${k}" ${rules.actions[k]?'checked':''}>${v}</label>`).join('')}
 <p class="sub">Alerts include the sender’s name. Group alerts require a group with only you in it, named [WhatsAgent] Important, Personal or Advertising.</p>
 <button class="primary">${demo?'Apply to demo':'Save rules'}</button></form>`)
 $('edit').onsubmit=async e=>{
   e.preventDefault()
   const form=new FormData(e.target)
   const data={actions:{muteDurationHours:720}}
   for(const k in lists)data[k]=form.get(k).split(',').map(x=>x.trim()).filter(Boolean)
   for(const k in actions)data.actions[k]=form.has(k)
   rules=demo?data:await api('rules','PUT',data)
   modal.close()
   notice(demo?'Applied for this demo. Try Test classifier.':'Rules saved for future messages')
 }
}
function addMessage(){
 show('Add message','<p>Paste a message to classify and save it in your inbox. This won’t trigger WhatsApp actions.</p><form id="manual"><label>Sender<input name="senderName" maxlength="100" placeholder="Name or number"></label><label>Message<textarea name="text" required maxlength="6000" rows="5"></textarea></label><button class="primary">Add to inbox</button></form>')
 $('manual').onsubmit=async e=>{
   e.preventDefault()
   const input=Object.fromEntries(new FormData(e.target))
   if(!input.text.trim())return notice('Enter a message')
   input.senderName=input.senderName.trim()||'Unknown'
   const entry=demo?{...input,id:crypto.randomUUID(),timestamp:Date.now(),...model.classify({...input,senderId:input.senderName},rules)}:await api('messages','POST',input)
   messages=[entry,...messages.filter(m=>m.id!==entry.id)].slice(0,500)
   modal.close()
   go('inbox')
   $('list').scrollTop=0
 }
}
$('add').onclick=addMessage
function test(){
 show('Test classifier',`<p>Try your rules locally. No message will be sent or stored.</p><form id="try">
 <label>Sender<input name="senderName" placeholder="Name or number"></label>
 <label>Sample message<textarea rows="4" required maxlength="6000" name="text" placeholder="Your appointment is confirmed…"></textarea></label>
 <label class="check"><input type="checkbox" name="isGroup"> Group chat</label><button class="primary">Classify message</button></form><p role="status" id="result"></p>`)
 $('try').onsubmit=e=>{
   e.preventDefault()
   const data=Object.fromEntries(new FormData(e.target))
   const r=model.classify({...data,senderId:data.senderName},rules)
   $('result').textContent=(r.suspicious?'Caution · ':'')+cats[r.category]+' · '+r.reason
 }
}
function settings(){
 show('Settings',`<p>${demo?'Sample messages only. Changes reset when you reload.':esc(user.email)+' · Messages are stored on the server. Signing out keeps the agent running.'}</p>
 <button id="link" class="outline">${demo?'About this demo':'WhatsApp connection'}</button>
 <button id="clear" class="danger">Clear inbox history</button>
 <button id="exit" class="primary">${demo?'Exit demo':'Sign out'}</button>`)
 $('link').onclick=connection
 $('exit').onclick=async()=>{
   if(demo)location.href=location.protocol==='file:'?'http://127.0.0.1:3847':location.pathname
   else {await api('auth/logout','POST');location.reload()}
 }
 $('clear').onclick=async()=>{
   if(!confirm('Delete all inbox messages, including Saved and Done? WhatsApp chats will remain unchanged.'))return
   if(!demo)await api('messages/clear','POST')
   messages=[]
   modal.close()
   go('inbox')
 }
}
function connection(){
 if(demo){
   show('Demo inbox','<p>These are fictional messages. Try sorting them, saving one or testing a rule. To link WhatsApp, sign in to the live app.</p><button id="open" class="primary">Open live app</button>')
   $('open').onclick=()=>location.href=location.protocol==='file:'?'http://127.0.0.1:3847':location.pathname
   return
 }
 if(status.status==='idle'||status.status==='offline'){
   show('Link WhatsApp','<p>Start the unofficial WhatsApp Web connector only if you accept the risk of account restrictions. Message history is stored as plain text on the server. Keep the server running.</p><button class="primary" id="begin">Start connection</button>')
   $('begin').onclick=async()=>{update(await api('whatsapp/connect','POST'));connection()}
   return
 }
 const ready=status.status==='ready'
 show('WhatsApp connection',`<div id="linkpanel"><p>${esc(status.status==='disconnected'?'Could not connect. Check your internet and Chrome, then retry. You can still add messages manually.':status.displayName||$('status').textContent)}</p>
 ${status.qrDataUrl?`<img alt="WhatsApp linking QR" src="${esc(status.qrDataUrl)}"><p>In WhatsApp, open Linked devices → Link a device and scan this private code.</p>`:''}
 <p class="sub">This unofficial connector may put your account at risk. The latest 500 messages are stored as plain text on the server.</p>
 ${ready?'<button id="sync" class="primary">Sync recent chats</button>':''}
 ${status.status==='initializing'||status.status==='authenticated'?'':'<button id="reset" class="outline">Reset session and get new QR</button>'}</div>`)
 if($('sync'))$('sync').onclick=async e=>{
   const b=e.target
   b.disabled=true
   b.textContent='Syncing…'
   try{
     const r=await api('sync-recent','POST')
     notice(`${r.processed} imported from ${r.scannedChats} chats · ${r.failed||0} unavailable`)
   }finally{b.disabled=false;b.textContent='Sync recent chats'}
 }
 if($('reset'))$('reset').onclick=async()=>{
   if(!confirm('Remove this WhatsApp session? Verify disconnection on your phone under Linked devices.'))return
   update(await api('whatsapp/reset','POST'))
 }
}
function update(s){
 status=s
 $('status').textContent=demo?'Demo inbox':({idle:'Link WhatsApp',ready:'Connected',qr:'Scan QR code',initializing:'Starting WhatsApp…',authenticated:'Loading chats…',disconnected:'Disconnected',offline:'Reconnecting…'}[s.status]||'Connecting…')
 $('status').classList.toggle('ready',s.status==='ready')
 if(modal.open&&$('linkpanel'))connection()
}
function connect(){
 socket=new WebSocket(backend.replace(/^http/, 'ws'))
 socket.onmessage=e=>{
   const {type,payload}=JSON.parse(e.data)
   if(type==='status')return update(payload)
   if(type==='message_classified'){
     messages=[payload,...messages.filter(m=>m.id!==payload.id)].sort((a,b)=>date(b)-date(a)).slice(0,500)
   }else if(type==='store_sync'||type==='cleared')messages=payload.messages
   render()
 }
 socket.onclose=e=>{
   if(e.code===4001)return location.reload()
   update({status:'offline'})
   setTimeout(connect,3000)
 }
}
async function start(account){
 user=account
 if(demo){
   rules={vipContacts:[],adSenders:[],importantKeywords:['urgent','deadline','interview'],advertisingKeywords:['coupon'],actions:{}}
   messages=sample.map(([senderName,text,min],i)=>({id:String(i),senderName,text,timestamp:Date.now()-min*60000,saved:i===3||i===5,done:i>9,...model.classify({text,senderName},rules)}))
 }else{
   rules=await api('rules')
   messages=(await api('messages')).messages
   connect()
 }
 modal.close()
 document.body.append($('toast'))
 $('toast').hidden=true
 modal.replaceChildren()
 $('app').hidden=false
 $('profile').innerHTML=avatar({senderName:user.name})+'<b>'+esc(user.name)+'</b>'+icon('more')
 update({})
 render()
}
document.querySelector('.logo').innerHTML=icon('logo')
document.querySelector('.search').insertAdjacentHTML('afterbegin',icon('search'))
for(const id of ['settings','test','rules','menu'])$(id).insertAdjacentHTML('afterbegin',icon(id))
$('menu').onclick=()=>document.querySelector('aside').classList.toggle('open')
document.querySelector('main').addEventListener('click',e=>{
 if(!e.target.closest('#menu'))document.querySelector('aside').classList.remove('open')
})
$('nav').onclick=e=>{const b=e.target.closest('button');if(b)go(b.dataset.folder)}
$('settings').onclick=$('profile').onclick=settings
$('rules').onclick=editRules
$('test').onclick=test
$('status').onclick=connection
$('q').oninput=()=>{document.querySelector('.split').classList.remove('reading');render()}
$('sort').onclick=()=>{reverse=!reverse;selected=null;render()}
const frontend=document.querySelector('meta[name="frontend"]')?.content
if(frontend && location.origin!==frontend) location.replace(frontend+'/'+location.hash)
else if(demo)start({name:'Alex Morgan'})
else api('auth/me').then(r=>start(r.user)).catch(err=>{
 if(hosted && err.message!=='Not signed in'){
   show('Server unavailable','<p>Check the backend connection and HTTPS certificate, then reload.</p><button id="retry">Retry</button>',true)
   $('retry').onclick=()=>location.reload()
 }else auth()
})


