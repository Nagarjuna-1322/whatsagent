const {test, after} = require('node:test')
const assert = require('node:assert/strict')
const {once} = require('node:events')
const fs = require('node:fs')
const path = require('node:path')
const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'hosted-wa-'))
after(()=>fs.rmSync(dir,{recursive:true,force:true}))
process.env.WA_DATA_DIR=dir
process.env.WA_BACKEND_ORIGIN='https://192.0.2.1'
const stable=process.env.WA_FRONTEND_ORIGIN='https://preview.example.org'
const origin=process.env.WA_DEPLOYMENT_ORIGIN='https://version--app.amplify.app'
const {AgentManager, WhatsAppAgent}=require('../src/whatsapp-agent')
const {createServer}=require('../src/server')
const auth=require('../src/auth')

test('hosted login, browser origin checks, credentialed socket and sign out',async t=>{
  const server=createServer(new AgentManager(),0)
  await once(server,'listening')
  t.after(()=>server.close())
  const base='http://127.0.0.1:'+server.address().port
  const user={name:'Example',email:'test@example.org',password:'test-only-password'}
  auth.registerUser(user)
  const headers={host:'192.0.2.1',origin,'x-forwarded-proto':'https','content-type':'application/json'}
  const request=(route,method='POST',extra={})=>new Promise((resolve,reject)=>{
    const req=require('node:http').request(base+'/api/auth/'+route,{method,headers:{...headers,...extra}},res=>{
      res.resume()
      resolve(res)
    })
    req.on('error',reject)
    req.end(method==='POST'?JSON.stringify(user):undefined)
  })
  assert.equal((await request('register')).statusCode,403)
  assert.equal((await request('login','POST',{origin:'https://evil.example'})).statusCode,403)
  assert.equal((await request('login','POST',{'x-forwarded-proto':'http'})).statusCode,403)
  assert.equal((await request('login','OPTIONS')).statusCode,204)
  assert.equal((await request('login','OPTIONS',{origin:stable})).headers['access-control-allow-origin'],stable)
  assert.equal((await request('login','OPTIONS',{origin:'https://other--app.amplify.app'})).statusCode,403)
  const login=await request('login')
  assert.equal(login.headers['access-control-allow-origin'],origin)
  const session=login.headers['set-cookie'][0]
  assert.match(session,/^__Host-wa_session=.*HttpOnly; Path=\/; Secure; SameSite=None; Partitioned/)
  headers.cookie=session.split(';')[0]
  assert.equal((await request('me','GET')).statusCode,200)
  const ws=new (require('ws'))(base.replace('http','ws'),{headers})
  t.after(()=>ws.terminate())
  assert.equal(JSON.parse((await once(ws,'message'))[0]).payload.status,'idle')
  const closed=once(ws,'close')
  await request('logout')
  assert.equal((await closed)[0],4001)
})
test('only linked profiles restore, shutdown never unlinks',async()=>{
  const manager=new AgentManager()
  const id='u_0123456789abcdef'
  const profile=path.join(dir,'profiles','session-'+id+'_v0')
  fs.mkdirSync(profile,{recursive:true})
  const started=[]
  manager.getOrStartAgent=user=>started.push(user)
  manager.restore()
  assert.deepEqual(started,[])
  fs.writeFileSync(path.join(profile,'linked'),'')
  manager.restore()
  assert.deepEqual(started,[id])
  let closed=false
  manager.agents.set(id,{client:{pupBrowser:{},destroy(){closed=true}}})
  await manager.shutdown()
  assert(closed && fs.existsSync(path.join(profile,'linked')))
})

test('hosted browser uses the virtual display without disabling its sandbox',()=>{
  process.env.WA_VIRTUAL_DISPLAY='1'
  try {
    const options=new WhatsAppAgent('test').client.options.puppeteer
    assert.equal(options.headless,false)
    assert(!options.args.includes('--no-sandbox'))
  } finally { delete process.env.WA_VIRTUAL_DISPLAY }
})

test('verified Google users get separate persistent inboxes without inheriting the owner',()=>{
  const owner=auth.registerUser({name:'Owner',email:'owner@whatsagent.invalid',password:'fake-test-password'})
  const google={sub:'test-id',email_verified:true,email:owner.email}
  assert.equal(auth.googleUser({...google,email_verified:false}),null)
  assert.equal(auth.googleUser({...google,sub:''}),null)
  const first=auth.googleUser(google)
  const second=auth.googleUser({...google,sub:'other'})
  assert.notEqual(first.id,owner.id)
  assert.notEqual(first.id,second.id)
  assert.equal(auth.googleUser({...google,email:'changed@example.org'}).id,first.id)
  const store=require('../src/store')
  store.addMessage(first.id,{id:'one',text:'private',category:'personal'})
  assert.equal(store.getStore(second.id).messages.length,0)
  assert.equal(store.getStore(owner.id).messages.length,0)
  assert.equal(store.getStore(first.id).messages.length,1)
})

test('Google endpoint creates a session directly and rejects a bad token',async t=>{
  const {OAuth2Client}=require('google-auth-library')
  process.env.WA_PRODUCTION_ORIGIN=origin
  process.env.WA_GOOGLE_CLIENT_ID='test-client'
  t.after(()=>{
    delete process.env.WA_PRODUCTION_ORIGIN
    delete process.env.WA_GOOGLE_CLIENT_ID
  })
  t.mock.method(OAuth2Client.prototype,'verifyIdToken',async ({idToken,audience})=>{
    if(idToken!=='valid'||audience!=='test-client')throw Error('invalid')
    return {getPayload:()=>({sub:'endpoint-test',email:'person@example.org',email_verified:true})}
  })
  const server=createServer(new AgentManager(),0)
  await once(server,'listening')
  t.after(()=>server.close())
  const login=credential=>new Promise((resolve,reject)=>{
    const req=require('node:http').request({
      hostname:'127.0.0.1',port:server.address().port,path:'/api/auth/google',method:'POST',
      headers:{host:'192.0.2.1',origin,'x-forwarded-proto':'https','content-type':'application/json'}
    },res=>{
      let body=''
      res.on('data',chunk=>body+=chunk)
      res.on('end',()=>resolve({status:res.statusCode,cookie:res.headers['set-cookie'],body:JSON.parse(body)}))
    })
    req.on('error',reject)
    req.end(JSON.stringify({credential}))
  })
  assert.equal((await login('invalid')).status,401)
  const first=await login('valid')
  assert.equal(first.status,200)
  assert.match(first.cookie[0],/^__Host-wa_session=/)
  assert.equal(first.body.user.email,'person@example.org')
  assert.equal((await login('valid')).body.user.id,first.body.user.id)
})
