// Two independent Node clients, one loopback GitHub REST fixture. No models,
// ChatGPT credentials or external network. Duplicate notifications are deliberate.
import { fork } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { fixture } from './web-fixture.mjs';
import { publish, processInbox } from '../web/github.mjs';
import { inspect } from '../web/relay.mjs';

const f=fixture();
const shared=process.argv.includes('--shared');
if (shared) {
  f.channel.shared=true;
  f.people[1]={...f.people[0]};
}
if (process.argv[2]==='client') {
  const who=Number(process.argv[3]), port=Number(process.argv[4]);
  const user={...f.people[who],role:'AB'[who]};
  const api=async(path,method='GET',data)=>{
    const r=await fetch('http://127.0.0.1:'+port+path,{method,headers:{'x-fixture-user':String(who)},
      body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.timeout(5000)});
    if (!r.ok) throw new Error('Unexpected response '+r.status);
    return r.json();
  };
  const reply=async({history,choices})=>{
    const last=history.at(-1);
    if (last.kind==='GOAL') return {kind:'TASK',text:'Cộng hai số hạng theo đề. Ghi rõ đơn vị.'};
    if (last.kind==='TASK' && history[0].kind==='GOAL') return {kind:'ASK',text:'Đơn vị là gì?'};
    if (last.kind==='ASK') return {kind:'DETAIL',text:'Đơn vị mm.'};
    if (last.kind==='DETAIL' || last.kind==='REVISE'){
      const [x,y]=history[0].text.match(/\d+/g).map(Number);
      return {kind:'RESULT',text:String(x+y)+(last.kind==='DETAIL'?'':' mm')};
    }
    if (last.kind==='RESULT') {
      if (!last.text.endsWith(' mm') && choices.includes('REVISE')) return {kind:'REVISE',text:'Bổ sung đơn vị.'};
      assert.equal(last.text,'100 mm');
      return {kind:'DONE',text:'Đã đối chiếu.'};
    }
    if (last.kind==='TASK') return {kind:'RESULT',text:'100 mm'};
    throw new Error('Unexpected state');
  };
  process.on('message',async command=>{
    try {
      const result=command.event ? await publish(api,f.channel,command.event,user) :
        await processInbox(api,f.channel,user,reply);
      process.send({result});
    } catch(e){process.send({error:e.stack});}
  });
} else {
  const server=createServer(async(req,res)=>{
    try {
      let body='';
      for await (const part of req) body+=part;
      const api=f.apiFor(Number(req.headers['x-fixture-user']));
      const data=await api(req.url,req.method,body?JSON.parse(body):undefined);
      res.writeHead(req.method==='POST'?201:200,{'content-type':'application/json'});
      res.end(JSON.stringify(data));
    }catch {res.writeHead(400);res.end();}
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const children=[0,1].map(i=>fork(fileURLToPath(import.meta.url),['client',String(i),String(server.address().port),...(shared?['--shared']:[])],
    {env:{},stdio:['ignore','ignore','inherit','ipc']}));
  const ask=async(i,command={})=>{
    const answer=once(children[i],'message',{signal:AbortSignal.timeout(15_000)});
    children[i].send(command);
    const [msg]=await answer;
    if(msg.error)throw new Error(msg.error);
    return msg.result;
  };
  async function notify(){
    // A GitHub update can wake both tasks. Each real run must fetch the latest
    // board. A late duplicate after terminal state must do nothing.
    for(let i=0;i<14;i++){
      const before=f.comments.length;
      await ask(0);
      await ask(1);
      if (before===f.comments.length) return;
    }
    throw new Error('Unexpected feedback loop');
  }
  try {
    console.log(shared?'Shared GitHub login with A/B roles':'Two distinct GitHub logins');
    const outsider={login:'outsider',id:444,type:'User'};
    f.add(outsider,'NEXUS/1 JOB-01 TASK 0\nuntrusted');
    await ask(0,{event:{key:'JOB-01',kind:'GOAL',text:'35 + 65',parent:0}});
    await notify();
    await ask(1,{event:{key:'JOB-02',kind:'TASK',text:'45 mm + 55 mm',parent:0}});
    await notify();
    const state=inspect({...f.view(0),role:'A'});
    assert.equal(state.ignored,1);
    assert.deepEqual(state.summary.map(v=>[v.key,v.state,v.turns]),[['JOB-01','DONE',8],['JOB-02','DONE',3]]);
    assert.equal(f.comments.length,12);
    assert.equal(inspect({...f.view(1),role:'B'}).pending.length,0);
    for(let i=0;i<5;i++) await Promise.all([ask(0),ask(1)]);
    assert.equal(f.comments.length,12);
    for(const r of f.comments.slice(1))console.log(r.user.login.padEnd(6),r.body.split('\n').join(' | '));
    console.log('PASS  2 processes, 2 completed tasks, 1 untrusted message ignored, 10 duplicate wakeups, 0 extra posts');
  } finally {
    for(const child of children) child.kill();
    server.closeAllConnections();
    server.close();
  }
}
