// Run after enabling custom SMTP or a Supabase plan with email template edits.
// Uses the management API; never place SUPABASE_ACCESS_TOKEN in browser files.
const ref=process.env.SUPABASE_PROJECT_REF || 'lezobidxashxirzijveb';
const token=process.env.SUPABASE_ACCESS_TOKEN;
if(!/^[a-z0-9]{20}$/.test(ref) || !token)throw new Error('Set a valid project ref and Supabase management token.');
const template=heading=>`<h2>${heading}</h2><p>你的旅行手帳驗證碼：</p><p style="font-size:28px;font-weight:bold;letter-spacing:4px">{{ .Token }}</p><p>若非本人操作，請忽略此信。</p>`;
const changes={
  external_email_enabled:true,
  mailer_subjects_confirmation:'旅行手帳電子郵件驗證碼',
  mailer_templates_confirmation_content:template('驗證電子郵件'),
  mailer_subjects_magic_link:'旅行手帳登入驗證碼',
  mailer_templates_magic_link_content:template('登入旅行手帳')
};
const response=await fetch(`https://api.supabase.com/v1/projects/${ref}/config/auth`,{
  method:'PATCH',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},
  body:JSON.stringify(changes),signal:AbortSignal.timeout(20000)
});
if(!response.ok){
  const body=await response.json().catch(()=>null);
  throw new Error(`Supabase rejected email template configuration (HTTP ${response.status}, ${body?.error?.code || 'unknown'}). Check custom SMTP or plan entitlement.`);
}
const saved=await response.json();
if(!saved.external_email_enabled || !saved.mailer_templates_confirmation_content?.includes('{{ .Token }}') || !saved.mailer_templates_magic_link_content?.includes('{{ .Token }}'))throw new Error('Supabase did not confirm both numeric code templates.');
console.log('Confirmation and Magic Link code templates are configured; Google OAuth settings were untouched.');
