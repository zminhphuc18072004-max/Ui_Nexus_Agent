import { HEAD } from '../web/relay.mjs';

// Synthetic GitHub accounts and repository. No access to the user's gh credentials.
export function fixture(demo=false) {
  const people=[{login:'alice',id:91,type:'User'},{login:'bob',id:62,type:'User'}];
  const repo={full_name:'alice/relay-lab',id:94,private:!demo,visibility:demo?'public':'private',
    owner:people[0],default_branch:'main',permissions:{push:true}};
  const channel={version:1,repo:repo.full_name,repoId:repo.id,pr:7,people,mode:demo?'public-demo':'private'};
  const pr={number:7,user:people[0],head:{ref:HEAD,repo},base:{ref:'main',repo},state:'open',comments:0};
  const root='/repos/'+channel.repo;
  const comments=[];
  const add=(user,body,overrides={})=>{
    const now=new Date(Date.now()-1500).toISOString();
    const row={id:1001+comments.length,user,body,created_at:now,updated_at:now,
      issue_url:'https://api.github.com'+root+'/issues/7',...overrides};
    comments.push(row);
    pr.comments=comments.length;
    return structuredClone(row);
  };
  const view=i=>structuredClone({channel,pr,me:people[i],comments});
  const apiFor=i=>async(path,method='GET',body)=>{
    const route=path.slice(root.length);
    if (path==='/user') return structuredClone(people[i]);
    if (path==='/users/bob') return structuredClone(people[1]);
    if (path.startsWith(root)) {
      if (method==='GET' && path===root) return structuredClone(repo);
      if (method==='GET' && route==='/collaborators/bob/permission') return {permission:'read',user:structuredClone(people[1])};
      if (method==='GET' && route==='/pulls/7') return structuredClone(pr);
      if (method==='GET' && route.startsWith('/pulls?state=open&')) return [{number:7}];
      if (method==='GET' && route.startsWith('/issues/7/comments?per_page=100&page=')) {
        const page=Number(route.split('=').at(-1));
        return structuredClone(comments.slice((page-1)*100,page*100));
      }
      if (method==='POST' && route==='/issues/7/comments') return add(people[i],body.body);
    }
    throw new Error('Unexpected request '+method+' '+path);
  };
  return {repo,channel,people,pr,comments,add,view,apiFor};
}
