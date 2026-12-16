// Browser acceptance with simulated Supabase OTP and RLS responses; live email is separate.
const {browser,assert,URL_BASE,googleUser,accessToken,mockBackend,configRoute,ensureLocked,addActivity,navigate}=require('./helpers.cjs');
(async()=>{
 const b=await browser(),contexts=[];
 const user=googleUser('friend@example.com','33333333-3333-3333-3333-333333333333');
 user.identities=[{provider:'email',identity_data:{email:user.email}}];
 async function setup(member=true){
  const c=await b.newContext();contexts.push(c);
  const state=await mockBackend(c,{user,member,actor:'member_friend',displayName:'朋友',authMethod:'otp',directory:[{actor:'owen',display_name:'歐文'},{actor:'winnie',display_name:'溫妮'},{actor:'member_friend',display_name:'朋友'}]});
  let sends=0;
  await c.route('https://testing.supabase.co/auth/v1/otp',r=>{sends++;assert.equal(r.request().postDataJSON().email,user.email);r.fulfill({status:200,contentType:'application/json',body:'{}'});});
  await c.route('https://testing.supabase.co/auth/v1/verify',r=>{
   const {token,email,type}=r.request().postDataJSON();assert.equal(email,user.email);assert.equal(type,'email');
   if(token!=='12345678')return r.fulfill({status:token==='00000000'?400:403,contentType:'application/json',body:JSON.stringify({error:token==='00000000'?'otp_invalid':'otp_expired'})});
   r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({access_token:accessToken(user,'otp'),refresh_token:'otp-refresh',expires_in:3600,user})});
  });
  const p=await c.newPage();p.on('dialog',d=>d.accept());await p.goto(URL_BASE);return {c,state,p,sends:()=>sends};
 }
 async function send(p){await p.locator('#auth-email').fill(user.email);await p.getByRole('button',{name:'寄送驗證碼'}).click();await p.getByRole('button',{name:'驗證並登入'}).waitFor({state:'visible'});}
 try{
  const blocked=await setup();await configRoute(blocked.c,{url:'https://testing.supabase.co',publishableKey:'sb_publishable_testing',emailCodeEnabled:false});await blocked.p.reload();assert.equal(await blocked.p.getByRole('button',{name:'寄送驗證碼'}).isDisabled(),true);assert.match(await blocked.p.locator('#auth-code-help').textContent(),/尚未啟用/);await ensureLocked(blocked.p);
  const first=await setup();await first.p.clock.install();await ensureLocked(first.p);await send(first.p);assert.equal(first.sends(),1);
  await first.p.locator('#auth-code').fill('00000000');await first.p.getByRole('button',{name:'驗證並登入'}).click();await first.p.waitForFunction(()=>document.querySelector('.auth-status')?.textContent.includes('錯誤或已過期'));await ensureLocked(first.p);
  await first.p.locator('#auth-code').fill('99999999');await first.p.getByRole('button',{name:'驗證並登入'}).click();await first.p.waitForFunction(()=>document.querySelector('.auth-status')?.textContent.includes('錯誤或已過期'));await ensureLocked(first.p);
  await first.p.clock.fastForward(60001);await first.p.getByRole('button',{name:'寄送驗證碼'}).click();await first.p.waitForFunction(()=>document.querySelector('.auth-status')?.textContent.includes('請輸入郵件'));assert.equal(first.sends(),2);
  await first.p.locator('#auth-code').fill('12345678');await first.p.getByRole('button',{name:'驗證並登入'}).click();await first.p.waitForFunction(()=>!document.querySelector('#private-app').hidden);assert.match(await first.p.locator('#account-email').textContent(),/朋友/);
  await addActivity(first.p,'朋友的活動','09:00','10:00');await navigate(first.p,'sync');await first.p.locator('#cloud-save').click();await first.p.waitForFunction(()=>document.querySelector('#sync-status').textContent.includes('已儲存'));
  const second=await setup();second.state.snapshot=first.state.snapshot;await send(second.p);await second.p.locator('#auth-code').fill('12345678');await second.p.getByRole('button',{name:'驗證並登入'}).click();await second.p.waitForFunction(()=>document.querySelector('#activity-list').textContent.includes('朋友的活動'));assert.match(await second.p.locator('.activity-card').first().textContent(),/朋友/);
  const outsider=await setup(false);await send(outsider.p);await outsider.p.locator('#auth-code').fill('12345678');await outsider.p.getByRole('button',{name:'驗證並登入'}).click();await outsider.p.waitForFunction(()=>document.querySelector('.auth-status')?.textContent.includes('受邀'));await ensureLocked(outsider.p);assert.equal(outsider.state.requests.some(r=>r.path==='/rest/v1/shared_trip_snapshots'),false);
  console.log('PASS (mock OTP): send, wrong and expired codes, resend, valid code, member attribution, cross-device snapshot, uninvited denial.');
 }finally{for(const c of contexts)await c.close();await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
