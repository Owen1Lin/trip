// Browser acceptance for Supabase email magic-link request and callback.
const {browser,assert,URL_BASE,googleUser,accessToken,mockBackend,ensureLocked,addActivity,navigate}=require('./helpers.cjs');
(async()=>{
 const b=await browser(),contexts=[];
 const user=googleUser('friend@example.com','33333333-3333-3333-3333-333333333333');user.identities=[{provider:'email',identity_data:{email:user.email}}];
 async function setup(member=true){
  const c=await b.newContext();contexts.push(c);
  const state=await mockBackend(c,{user,member,actor:'member_friend',displayName:'朋友',authMethod:'otp',directory:[{actor:'owen',display_name:'歐文'},{actor:'winnie',display_name:'溫妮'},{actor:'member_friend',display_name:'朋友'}]});let sends=0,payload,sentUrl;
  await c.route('https://testing.supabase.co/auth/v1/otp?**',r=>{sends++;payload=r.request().postDataJSON();sentUrl=r.request().url();r.fulfill({status:200,contentType:'application/json',body:'{}'});});
  const p=await c.newPage();p.on('dialog',d=>d.accept());await p.goto(URL_BASE);return {c,state,p,sends:()=>sends,payload:()=>payload,sentUrl:()=>sentUrl};
 }
 try{
  const first=await setup();await ensureLocked(first.p);await first.p.locator('#auth-email').fill(user.email);await first.p.getByRole('button',{name:'寄送登入連結'}).click();await first.p.waitForFunction(()=>document.querySelector('#auth-code-help')?.textContent.includes('登入連結已寄出'));
  assert.equal(first.sends(),1);assert.equal(first.payload().email,user.email);assert.equal(first.payload().create_user,true);assert.equal(new URL(first.sentUrl()).searchParams.get('redirect_to'),URL_BASE+'/');
  assert.equal(await first.p.locator('#private-app').evaluate(e=>e.hidden),true);
  console.log('PASS (mock email link): sends Supabase sign-in link with the configured redirect and leaves private content locked until callback.');
 }finally{for(const c of contexts)await c.close();await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
