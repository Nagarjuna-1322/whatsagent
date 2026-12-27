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

test('only a verified Google subject linked by the owner can return without a password',()=>{
  const password='fake-test-password'
  const owner=auth.registerUser({name:'Owner',email:'owner@whatsagent.invalid',password})
  const google={sub:'test-id',email_verified:true}
  assert.equal(auth.googleUser({...google,email_verified:false},password),null)
  assert.equal(auth.googleUser(google),null)
  assert.equal(auth.googleUser(google,'wrong'),null)
  assert.equal(auth.googleUser(google,password).id,owner.id)
  assert.equal(auth.googleUser(google).id,owner.id)
  assert.equal(auth.googleUser({...google,sub:'other'},password),null)
})
