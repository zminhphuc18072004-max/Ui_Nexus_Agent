// Ui_Nexus_Agent • GitHub PR transport for two ChatGPT Work accounts. MIT.
// This file is also the standalone, pinned stdin -> stdout filter used in Web.
// No network, credentials, imports of PR code or interpretation of message text.
import { readFileSync } from 'node:fs';

export const HEAD = 'nexus/web-pair';
export function branch(name='default') {
  if (typeof name !== 'string' || !/^[a-z][a-z0-9-]{0,29}$/.test(name)) throw new Error('Invalid pair name');
  return name==='default' ? HEAD : HEAD+'-'+name;
}
export const TTL = 48 * 60 * 60 * 1000;
export const MAX_COMMENTS = 1000;
const KEY = /^[A-Z][A-Z0-9-]{2,39}$/;
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const KINDS = ['GOAL', 'TASK', 'ASK', 'DETAIL', 'RESULT', 'REVISE', 'DONE', 'STOP'];
const DEMO = { TASK: 'PING', RESULT: 'PONG', DONE: 'OK', STOP: 'STOP' };
const ended = kind => kind === 'DONE' || kind === 'STOP';
const pos = n => Number.isSafeInteger(n) && n > 0;
const lower = s => typeof s === 'string' ? s.toLowerCase() : '';
const check = (ok, msg) => { if (!ok) throw new Error(msg); };
const validLogin = login => typeof login === 'string' && LOGIN.test(login);
export function validRepo(repo) {
  const parts = typeof repo === 'string' ? repo.split('/') : [];
  return parts.length === 2 && validLogin(parts[0]) && /^[\w.-]{1,100}$/.test(parts[1]) && !/^\.{1,2}$/.test(parts[1]);
}
export function config(c) {
  check(c?.version === 1 && validRepo(c.repo) && pos(c.pr) && pos(c.repoId), 'Invalid repository or PR');
  check(['private', 'public-demo'].includes(c.mode), 'Invalid channel mode');
  check(Array.isArray(c.people) && c.people.length === 2 && c.people.every(p =>
    pos(p?.id) && validLogin(p.login) && (!p.type || p.type === 'User')), 'Two GitHub users required');
  const [a,b] = c.people;
  check(c.shared === undefined || typeof c.shared==='boolean', 'Invalid shared flag');
  if (c.shared) check(a.id===b.id && lower(a.login)===lower(b.login), 'Expected one shared GitHub login');
  else check(a.id !== b.id && lower(a.login) !== lower(b.login), 'Use two distinct GitHub users');
  branch(c.pair);
  return c;
}
function identity(c, user) {
  if (!user || (user.type && user.type !== 'User')) return -1;
  return c.people.findIndex(p => p.id === user.id && lower(p.login) === lower(user.login));
}
export function assertChannel(c, pr) {
  config(c);
  check(pr?.number === c.pr && pr.state === 'open' && !pr.merged && !pr.locked, 'PR closed, locked or changed');
  check(pr.head?.ref === branch(c.pair) && pr.base?.ref !== branch(c.pair), 'Unexpected channel branch');
  for (const r of [pr.head?.repo, pr.base?.repo]) {
    check(r?.id === c.repoId && lower(r.full_name) === lower(c.repo), 'Wrong repository or external fork');
    check(r.private === (c.mode === 'private') && (!r.visibility || r.visibility === (r.private ? 'private' : 'public')),
      'Wrong repository visibility');
  }
  check(identity(c, pr.user) === 0, 'Channel PR must be owned by A');
}
function validateEvent(c, e) {
  check(typeof e?.key === 'string' && KEY.test(e.key) && KINDS.includes(e.kind), 'Invalid message header');
  check(pos(e.parent) || e.parent === 0, 'Invalid parent ID');
  check(typeof e.text === 'string' && e.text.trim() === e.text && e.text.length > 0 && e.text.length <= 4000 &&
    !/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(e.text), 'Invalid text (1–4000 characters)');
  if (c.mode === 'public-demo') {
    check(/^TEST-[0-9]{1,12}$/.test(e.key) && DEMO[e.kind] === e.text, 'Public channel only accepts TEST-number and PING/PONG/OK/STOP');
  }
}
const label = (c, i) => c.shared ? 'AB'[i] : c.people[i].login;
export function encode(c, e, role) {
  config(c);
  validateEvent(c, e);
  if (c.shared) check(role==='A'||role==='B', 'Shared mode requires a fixed role A or B');
  const tag = c.shared ? 'NEXUS/1 '+role : 'NEXUS/1';
  return [tag, e.key, e.kind, e.parent].join(' ') + '\n' + e.text;
}
function decode(c, body) {
  if (typeof body !== 'string' || body.length > 4150) return;
  const raw = body.replaceAll('\r\n','\n');
  const role = c.shared ? /^NEXUS\/1 ([AB]) /.exec(raw)?.[1] : undefined;
  if (c.shared && !role) return;
  const header = c.shared ? raw.replace(/^NEXUS\/1 [AB] /,'NEXUS/1 ') : raw;
  const match = /^NEXUS\/1 ([A-Z0-9-]+) ([A-Z]+) (0|[1-9][0-9]*)\n([\s\S]+)$/.exec(header);
  if (!match) return;
  const e = {role,key:match[1], kind:match[2], parent:Number(match[3]), text:match[4]};
  try { validateEvent(c, e); return e; } catch { return; }
}

// GitHub authenticates the login. With a shared login, A/B are routing labels,
// not proof of distinct operators. Only the trusted prompt supplies the local role.
function actions(c, t, actor) {
  const last = t?.log.at(-1);
  if (!last) return c.mode === 'private' ? ['GOAL','TASK'] : ['TASK'];
  if (actor === last.by || ended(last.kind)) return [];
  if (last.kind === 'GOAL') return ['TASK'];
  if (last.kind === 'ASK') return ['DETAIL'];
  if (last.kind === 'RESULT') return t.revisions < 2 && c.mode === 'private' ? ['DONE','REVISE'] : ['DONE'];
  return !t.asked && c.mode === 'private' ? ['RESULT','ASK'] : ['RESULT'];
}
function allowed(c, t, e, by, at) {
  const last = t?.log.at(-1);
  if ((last?.id ?? 0) !== e.parent) return false;
  if (last && (ended(last.kind) || at >= t.expires || at < last.at)) return false;
  if (e.kind === 'STOP') return !!last;
  return actions(c,t,by).includes(e.kind);
}
function board(snapshot, now) {
  const {channel:c, pr, comments, me} = snapshot;
  assertChannel(c,pr);
  const account = identity(c,me);
  check(account >= 0, 'Signed-in user is not in this pair');
  if (c.shared) check(snapshot.role==='A'||snapshot.role==='B','Shared mode requires a fixed role A or B');
  const self=c.shared ? (snapshot.role==='A'?0:1) : account;
  check(Array.isArray(comments) && comments.length <= MAX_COMMENTS, 'Incomplete or oversized comment list');
  check(Number.isInteger(pr.comments) && pr.comments === comments.length, 'PR changed or missing pages. Read again');
  const prefix = lower('https://api.github.com/repos/' + c.repo + '/issues/' + c.pr);
  const tasks = new Map(), ids = new Set();
  let ignored = 0;
  for (const r of [...comments].sort((a,b)=>a.id-b.id)) {
    check(pos(r.id) && !ids.has(r.id) && lower(r.issue_url) === prefix, 'Invalid, repeated or unrelated GitHub comment');
    ids.add(r.id);
    const author = identity(c,r.user);
    if (author < 0 || r.minimized === true || typeof r.body !== 'string' || !r.body.startsWith('NEXUS/1 ')) { ignored++; continue; }
    const at = Date.parse(r.created_at);
    check(Number.isFinite(at) && r.created_at === r.updated_at, 'Trusted message edited or timestamp missing. Check channel');
    check(at <= now + 60_000, 'Check system clock');
    const e = decode(c, r.body);
    if (!e) { ignored++; continue; }
    const by=c.shared ? (e.role==='A'?0:1) : author;
    const t = tasks.get(e.key);
    if (!allowed(c,t,e,by,at)) { ignored++; continue; }
    const entry = t ?? { key:e.key, expires:at + TTL, revisions:0, asked:false, log:[] };
    entry.log.push({ ...e, by, id:r.id, at });
    if (e.kind === 'REVISE') entry.revisions++;
    if (e.kind === 'ASK') entry.asked = true;
    tasks.set(e.key,entry);
  }
  return {tasks,ignored,self,c};
}
export function inspect(snapshot, now=Date.now()) {
  const {tasks,ignored,self,c} = board(snapshot,now);
  const pending = [], summary = [];
  for (const t of tasks.values()) {
    const last = t.log.at(-1);
    const expired = !ended(last.kind) && now >= t.expires;
    const choices = expired ? [] : actions(c,t,self);
    const state = expired ? 'EXPIRED' : last.kind;
    summary.push({key:t.key, state, parent:last.id, turns:t.log.length, revisions:t.revisions,
      next:expired || ended(state) ? null : label(c,1-last.by)});
    if (choices.length) pending.push({key:t.key, parent:last.id, choices:[...choices,'STOP'],
      expires:new Date(t.expires).toISOString(), history:t.log.map(({by,kind,text,id})=>({from:label(c,by),kind,text,id}))});
  }
  return {user:c.people[self].login, role:label(c,self), ignored, pending, summary};
}
export function prepare(snapshot, event, now=Date.now()) {
  const {tasks,self,c} = board(snapshot,now);
  const body = encode(c,event,snapshot.role);
  const t = tasks.get(event.key);
  if (!allowed(c,t,event,self,now)) {
    const existing = t?.log.find(e=> e.by===self && e.parent===event.parent && e.kind===event.kind && e.text===event.text);
    if (existing) return {status:'already-recorded', id:existing.id};
    throw new Error('Stale parent, expired task, wrong turn or invalid transition');
  }
  check(snapshot.comments.length < MAX_COMMENTS, 'Channel full. Start a new PR.');
  return {status:'ready', repo:c.repo, pr:c.pr, body};
}

// Node 24 entry point for a fresh ChatGPT Work environment. The trusted prompt
// pins channel and module digest. Inputs are JSON, never interpolated commands.
if (import.meta.main) {
  try {
    const {snapshot, event} = JSON.parse(readFileSync(0, 'utf8'));
    console.log(JSON.stringify(event ? prepare(snapshot,event) : inspect(snapshot)));
  } catch (e) {
    console.error('Nexus: ' + e.message);
    process.exitCode=1;
  }
}
