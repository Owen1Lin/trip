// Browser acceptance for Supabase email magic-link request and callback.
const {browser,assert,URL_BASE,googleUser,accessToken,mockBackend,ensureLocked,addActivity,navigate}=require('./helpers.cjs');
(async()=>{
 const b=await browser(),contexts=[];
 const user=googleUser('friend@example.com','33333333-3333-3333-3333-333333333333');user.identities=[{provider:'email',identity_data:{email:user.email}}];
 async function setup(member=true){
  const c=await b.newContext();contexts.push(c);
  const state=await mockBackend(c,{user,member,actor:'member_friend',displayName:'朋友',authMethod:'otp',directory:[{actor:'owen',display_name:'歐文'},{actor:'winnie',display_name:'溫妮'},{actor:'member_friend',display_name:'朋友'}]});let sends=0,payload;
  await c.route('https://testing.supabase.co/auth/v1/otp',r=>{sends++;payload=r.request().postDataJSON();r.fulfill({status:200,contentType:'application/json',body:'{}'});});
  const p=await c.newPage();p.on('dialog',d=>d.accept());await p.goto(URL_BASE);return {c,state,p,sends:()=>sends,payload:()=>payload};
 }
 try{
  const first=await setup();await ensureLocked(first.p);await first.p.locator('#auth-email').fill(user.email);await first.p.getByRole('button',{name:'寄送登入連結'}).click();await first.p.waitForFunction(()=>document.querySelector('#auth-code-help')?.textContent.includes('登入連結已寄出'));
  assert.equal(first.sends(),1);assert.equal(first.payload().email,user.email);assert.equal(first.payload().create_user,true);assert.equal(first.payload().options.emailRedirectTo,URL_BASE+'/');
  await first.p.goto(URL_BASE+'/'+`#access_token=${encodeURIComponent(accessToken(user,'otp'))}&refresh_token=otp-refresh&expires_in=3600`);await first.p.waitForFunction(()=>!document.querySelector('#private-app').hidden);assert.match(await first.p.locator('#account-email').textContent(),/朋友/);
  await addActivity(first.p,'朋友的活動','09:00','10:00');await navigate(first.p,'sync');await first.p.locator('#cloud-save').click();await first.p.waitForFunction(()=>document.querySelector('#sync-status').textContent.includes('已儲存'));
  const outsider=await setup(false);await outsider.p.locator('#auth-email').fill(user.email);await outsider.p.getByRole('button',{name:'寄送登入連結'}).click();await outsider.p.goto(URL_BASE+'/'+`#access_token=${encodeURIComponent(accessToken(user,'otp'))}&refresh_token=otp-refresh&expires_in=3600`);await outsider.p.waitForFunction(()=>document.querySelector('.auth-status')?.textContent.includes('受邀'));await ensureLocked(outsider.p);assert.equal(outsider.state.requests.some(r=>r.path==='/rest/v1/shared_trip_snapshots'),false);
  console.log('PASS (mock email link): sends Supabase OTP link with redirect, valid callback, member attribution, shared save, and uninvited denial.');
 }finally{for(const c of contexts)await c.close();await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
