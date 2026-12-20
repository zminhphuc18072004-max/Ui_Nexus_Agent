#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { config, inspect, branch } from './relay.mjs';
import { gh, setup, snapshot, publish, processInbox } from './github.mjs';
import { savePair } from './prompts.mjs';

const usage = [
  'node web/cli.mjs init OWNER/REPO PEER [--shared] [--public-demo] [--pr N]',
  'node web/cli.mjs prompts',
  'node web/cli.mjs inbox',
  'node web/cli.mjs send KEY KIND PARENT     (body on standard input)',
  'node web/cli.mjs ping TEST-123',
  'node web/cli.mjs demo-step               (only in public-demo mode)',
  'For a shared GitHub login use its name as PEER, then pass --role A or --role B when reading or sending.',
  'Add --pair NAME to any command for a separate PR and local settings.',
  'NEXUS_WEB_DIR defaults to data/web. NEXUS_SOURCE_REPO and NEXUS_SOURCE_REF select your trusted code.'
].join('\n');

async function main([cmd,...args]) {
  if (!cmd || cmd==='--help') return usage;
  const which=args.indexOf('--pair');
  if (which>=0 && !args[which+1]) throw new Error(usage);
  const pair=which<0 ? 'default':args.splice(which,2)[1];
  branch(pair);
  const at=args.indexOf('--role');
  if (at>=0 && !['A','B'].includes(args[at+1])) throw new Error(usage);
  const role=at<0 ? undefined:args.splice(at,2)[1];
  const dir=join(process.env.NEXUS_WEB_DIR || 'data/web',pair);

  let c;
  if (cmd==='init') {
    const [repo,peer,...flags]=args;
    const options={pair};
    while (flags.length) {
      const flag=flags.shift();
      if (flag==='--public-demo') options.demo=true;
      else if (flag==='--shared') options.shared=true;
      else if (flag==='--pr') options.prNumber=Number(flags.shift());
      else throw new Error(usage);
    }
    const oldFile=join(dir,'channel.json');
    if (existsSync(oldFile)) {
      const old=config(JSON.parse(readFileSync(oldFile,'utf8')));
      if (old.repo.toLowerCase()!==repo?.toLowerCase() || old.people[1].login.toLowerCase()!==peer?.toLowerCase() ||
        !!old.shared!==!!options.shared || (old.mode==='public-demo')!==!!options.demo || (options.prNumber!==undefined && options.prNumber!==old.pr))
        throw new Error('Profile already used. Choose a different --pair name.');
      options.prNumber=old.pr;
    }
    c=await setup(gh,repo,peer,options);
    if (existsSync(oldFile)) {
      const old=JSON.parse(readFileSync(oldFile,'utf8'));
      if (old.repoId!==c.repoId || old.people.some((p,i)=>p.id!==c.people[i].id)) throw new Error('Pinned GitHub identity changed');
    }
  } else c=config(JSON.parse(readFileSync(join(dir,'channel.json'),'utf8')));
  if ((c.pair ?? 'default')!==pair) throw new Error('Wrong channel profile');
  if (cmd==='init' || cmd==='prompts') {
    savePair(dir,c,process.env.NEXUS_SOURCE_REPO || c.people[0].login+'/Ui_Nexus_Agent',process.env.NEXUS_SOURCE_REF);
    return {channel:'https://github.com/'+c.repo+'/pull/'+c.pr, mode:c.mode, prompts:[join(dir,'A.txt'),join(dir,'B.txt')]};
  }
  if (c.shared && !role) throw new Error('Add --role A or --role B');
  const who=c.shared ? {...c.people[0],role}:undefined;
  if (cmd==='inbox') return inspect(await snapshot(gh,c,who));
  if (cmd==='send' && args.length===3 && /^(0|[1-9][0-9]*)$/.test(args[2])) {
    const text=readFileSync(0,'utf8').replaceAll('\r\n','\n').trim();
    return publish(gh,c,{key:args[0],kind:args[1],parent:Number(args[2]),text},who);
  }
  if (cmd==='ping' && args.length===1) return publish(gh,c,{key:args[0],kind:'TASK',parent:0,text:'PING'},who);
  if (cmd==='demo-step' && c.mode==='public-demo') {
    const me=who ?? await gh('/user');
    return processInbox(gh,c,me,({choices})=>choices.includes('RESULT')?{kind:'RESULT',text:'PONG'}:{kind:'DONE',text:'OK'});
  }
  throw new Error(usage);
}

try {
  const value=await main(process.argv.slice(2));
  console.log(typeof value==='string' ? value : JSON.stringify(value,null,2));
} catch(e) {
  console.error('Nexus Web · '+e.message);
  process.exitCode=1;
}
