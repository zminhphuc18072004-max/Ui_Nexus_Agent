// GitHub REST adapter. Authentication stays inside the user's gh installation.
// Only the local setup CLI uses gh. ChatGPT Work uses the connected GitHub app.
import { spawnSync } from 'node:child_process';
import { branch, MAX_COMMENTS, config, validRepo, assertChannel, inspect, prepare } from './relay.mjs';

export async function gh(path, method='GET', payload) {
  const args = ['api','--hostname','github.com','--method',method,path];
  if (payload !== undefined) args.push('--input','-');
  const res = spawnSync('gh', args, { encoding:'utf8', timeout:45_000, maxBuffer:24*1024*1024,
    windowsHide:true, input:payload === undefined ? undefined : JSON.stringify(payload) });
  if (res.error || res.status !== 0) throw new Error('gh ' + method + ' ' + path.split('?')[0] + ' failed. Check gh auth status and repository permissions.');
  return JSON.parse(res.stdout);
}

const markPath = '.nexus-web-channel.md';
const marker = Buffer.from('# Nexus Web\n\nDedicated PR for two ChatGPT Work accounts. Keep open. Do not merge.\n').toString('base64');
const person = ({login,id}) => ({login,id});
function matchUser(u, expected) {
  return u?.id === expected.id && typeof u.login === 'string' && u.login.toLowerCase() === expected.login.toLowerCase();
}

// Setup is explicit and resumable. Never force-push, merge, grant access,
// edit a pre-existing unrelated branch or add a collaborator.
export async function setup(api, repo, second, {demo=false, prNumber, pair='default', shared=false}={}) {
  if (!validRepo(repo) || !/^[a-zA-Z0-9-]{1,39}$/.test(second)) throw new Error('Expected owner/repo and a GitHub username');
  const head = branch(pair);
  const root = '/repos/' + repo;
  const [me, peer, info] = await Promise.all([api('/user'),api('/users/'+second),api(root)]);
  if (info.full_name?.toLowerCase() !== repo.toLowerCase() || info.private !== !demo ||
      info.archived || info.disabled || !info.permissions?.push || info.visibility !== (demo ? 'public':'private')) {
    throw new Error('Expected a writable private repository. For a public PING-only test use --public-demo.');
  }
  if (me.type !== 'User' || peer.type !== 'User' || peer.login.toLowerCase() !== second.toLowerCase()) throw new Error('User identity mismatch');
  const c = config({version:1, pair, shared, repo:info.full_name, repoId:info.id, pr:prNumber ?? 1,
    people:[person(me),person(peer)],mode:demo?'public-demo':'private'});
  if (!demo && !shared) {
    const access=await api(root+'/collaborators/'+peer.login+'/permission');
    if (!matchUser(access.user,peer) || !['read','triage','write','maintain','admin'].includes(access.permission))
      throw new Error('Peer lacks access to this private repository. No settings changed.');
  }
  if (!prNumber) {
    const base=info.default_branch;
    if (!base || base === head) throw new Error('Expected a repository with a default branch');
    const open = await api(root + '/pulls?state=open&head=' + encodeURIComponent(info.owner.login+':'+head));
    if (open.length > 1) throw new Error('Ambiguous PR. Select a number explicitly.');
    if (open.length) c.pr = open[0].number;
    else {
      const tip = await api(root+'/commits/'+encodeURIComponent(base));
      const existing = (await api(root+'/git/matching-refs/heads/'+head)).find(r=>r.ref==='refs/heads/'+head);
      if (!existing) await api(root+'/git/refs','POST',{ref:'refs/heads/'+head,sha:tip.sha});
      if (!existing || existing.object.sha===tip.sha) {
        await api(root+'/contents/'+markPath,'PUT',{message:'Create the Nexus Web channel marker',branch:head,content:marker});
      } else {
        const old = await api(root+'/contents/'+markPath+'?ref='+encodeURIComponent(head));
        if (old.content?.replace(/\s/g,'') !== marker) throw new Error('Branch in use. Nothing overwritten.');
        const past = await api(root + '/pulls?state=closed&head=' + encodeURIComponent(info.owner.login+':'+head));
        if (past.length) throw new Error('Previous channel closed. Reopen only after review.');
      }
      const opened = await api(root+'/pulls','POST',{title:'Nexus Web • '+pair+' [do not merge]',head,base,
        body:demo?'Public connectivity test. Only PING, PONG and OK. Do not post work here.':
          'Private task channel. Use top-level NEXUS/1 comments. Do not edit, delete or merge.'});
      c.pr = opened.number;
    }
  }
  const pr=await api(root+'/pulls/'+c.pr);
  assertChannel(c,pr);
  return c;
}

export async function snapshot(api, channel, expectedUser) {
  const c=config(channel);
  const root='/repos/'+c.repo;
  const me = await api('/user');
  if (!c.people.some(p=>matchUser(me,p)) || (expectedUser && !matchUser(me,expectedUser))) throw new Error('Wrong active GitHub account');
  const pr = await api(root+'/pulls/'+c.pr);
  assertChannel(c,pr);
  if (!Number.isSafeInteger(pr.comments) || pr.comments < 0 || pr.comments > MAX_COMMENTS)
    throw new Error('Invalid comment count. Rotate channel if full.');
  const comments=[];
  for (let page=1; page<=Math.ceil(pr.comments/100);page++) {
    const batch=await api(root+'/issues/'+c.pr+'/comments?per_page=100&page='+page);
    if (!Array.isArray(batch) || batch.length > 100) throw new Error('Invalid comment page');
    comments.push(...batch);
  }
  const input={channel:c,me,pr,comments,role:expectedUser?.role};
  inspect(input);
  return input;
}

// Re-read before posting. If delivery is uncertain, reconcile by reading,
// never blind-retry a write. GitHub does not provide exactly-once comments.
export async function publish(api, c, event, expectedUser) {
  const fresh=await snapshot(api,c,expectedUser);
  const draft=prepare(fresh,event);
  if (draft.status !== 'ready') return draft;
  if (fresh.comments.length >= MAX_COMMENTS) throw new Error('Channel full');
  let receipt;
  try {
    receipt = await api('/repos/'+draft.repo+'/issues/'+draft.pr+'/comments','POST',{body:draft.body});
  } catch { /* the server may have received the write */ }
  const after=await snapshot(api,c,{...fresh.me,role:fresh.role});
  const status=prepare(after,event);
  if (status.status !== 'already-recorded') throw new Error('Unconfirmed post. Inspect the PR before retrying.');
  return {...status,status:receipt?.id===status.id?'posted':'reconciled'};
}

// Process a batch of GitHub events. The callback only drafts a response.
// Mutating external systems inside a callback would not be idempotent.
export async function processInbox(api,c,who,draftReply) {
  const {pending}=inspect(await snapshot(api,c,who));
  const delivered=[];
  for (const item of pending) {
    const reply=await draftReply(structuredClone(item));
    if (!reply) continue;
    if (!item.choices.includes(reply.kind)) throw new Error('Reply not allowed for this turn');
    delivered.push(await publish(api,c,{key:item.key,parent:item.parent,kind:reply.kind,text:reply.text},who));
  }
  return delivered;
}
