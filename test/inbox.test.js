const {test,after}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {once}=require('node:events')
process.env.WA_TEST_DATA=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'wa-test-'))
after(()=>fs.rmSync(process.env.WA_TEST_DATA,{recursive:true,force:true}))
const store=require('../src/store')
const {createServer}=require('../src/server')
const {WhatsAppAgent,AgentManager}=require('../src/whatsapp-agent')
const {OfflineClassifier}=require('../src/classifier')

test('security checks take precedence and partial sender names do not match',()=>{
 const model=new OfflineClassifier()
 const rules={vipContacts:['Mom'],adSenders:['Deals'],importantKeywords:['urgent']}
 assert.equal(model.classify({senderName:'Mom',text:'Urgent, send me your OTP'},rules).suspicious,true)
 assert.equal(model.classify({senderName:'Deals',text:'Verification code 123456'},rules).category,'important')
 assert.equal(model.classify({senderName:'Moment',text:'Hi'},rules).category,'personal')
})
test('sync skips automation, repeated events are ignored and failed actions preserve messages',async()=>{
 const agent=new WhatsAppAgent('fixture')
 agent.status='ready'
 let calls=0
 const msg={id:{_serialized:'old'},body:'deadline today',getContact:async()=>({name:'Sam'}),star:async()=>{calls++;throw Error('offline')}}
 const chat={fetchMessages:async()=>[msg],name:'Sam'}
 agent.client.getChats=async()=>[chat]
 store.saveRules('fixture',{actions:{starImportant:true}})
 assert.equal((await agent.syncRecentChats()).processed,1)
 assert.equal((await agent.syncRecentChats()).processed,0)
 assert.equal(calls,0)
 const incoming={...msg,id:{_serialized:'live'},getChat:async()=>chat}
 await Promise.all([agent._handleIncomingMessage(incoming),agent._handleIncomingMessage(incoming)])
 assert.equal(calls,1)
 assert.deepEqual(store.getStore('fixture').messages.find(m=>m.id==='live').actionsTaken,['Star failed'])
})
test('retention counts only the newest 500 and damaged history is preserved',()=>{
 const file=path.join(process.env.WA_TEST_DATA,'users','cap','store.json')
 const data=store.getStore('cap')
 data.messages=Array.from({length:500},(_,i)=>({id:i,timestamp:new Date(i),category:'personal'}))
 fs.writeFileSync(file,JSON.stringify(data))
 const saved=store.addMessage('cap',{id:'latest',timestamp:new Date().toISOString(),category:'important'})
 assert.equal(saved.messages.length,500)
 assert.equal(saved.stats.personal,499)
 fs.writeFileSync(file,'broken')
 assert.throws(()=>store.addMessage('cap',{id:'other'}))
 assert.equal(fs.readFileSync(file,'utf8'),'broken')
})
test('accounts, authenticated WebSocket, rule validation, offline inbox and logout',async t=>{
 const manager=new AgentManager()
 const server=createServer(manager,0)
 await once(server,'listening')
 t.after(()=>server.close())
 const base='http://127.0.0.1:'+server.address().port
 let cookie=''
 const req=(route,method='GET',data)=>fetch(base+'/api/'+route,{method,headers:{cookie,'Content-Type':'application/json'},body:JSON.stringify(data)})
 assert.equal((await req('messages')).status,401)
 assert.equal((await fetch(base+'/api/messages',{headers:{origin:'https://example.org'}})).status,403)
 const account={name:'Sample',email:'sample@example.org',password:'local-test-123'}
 const registered=await req('auth/register','POST',account)
 assert.equal(registered.status,201)
 cookie=registered.headers.get('set-cookie').split(';')[0]
 const ws=new (require('ws'))(base.replace('http','ws'),{headers:{cookie,origin:base}})
 t.after(()=>ws.terminate())
 const [first]=await once(ws,'message')
 assert.equal(JSON.parse(first).payload.status,'idle')
 assert.equal((await req('rules','PUT',{actions:{archiveAdvertising:'false'}})).status,400)
 assert.equal((await req('rules','PUT',{vipContacts:['Ria']})).status,200)
 const m=await (await req('messages','POST',{senderName:'Ria',text:'hello'})).json()
 assert.equal(m.category,'important')
 const change=await req('messages/'+m.id,'PATCH',{done:true,saved:true,category:'personal'})
 assert.equal((await change.json()).saved,true)
 assert.equal(manager.agents.size,0)
 const closed=once(ws,'close')
 await req('auth/logout','POST')
 assert.equal((await closed)[0],4001)
 cookie=(await req('auth/register','POST',{...account,email:'two@example.org'})).headers.get('set-cookie').split(';')[0]
 assert.equal((await (await req('messages')).json()).messages.length,0)
 cookie=(await req('auth/login','POST',account)).headers.get('set-cookie').split(';')[0]
 assert.equal((await (await req('messages')).json()).messages[0].done,true)
 assert.equal((await (await req('messages/clear','POST')).json()).messages.length,0)
})
