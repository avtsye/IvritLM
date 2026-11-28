(() => {
  "use strict";
  const OWNER="avtsye", REPO="IvritLM", BRANCH="main";
  const ALLOWED_USERS=new Set(["avtsye"]);
  const APP_ID_KEY="ivritlm.githubAppClientId";
  const API="https://api.github.com/repos/"+OWNER+"/"+REPO;
  const $=id=>document.getElementById(id);
  let token=null, user=null, deviceCode=null, pollTimer=null;
  const presets={tiny:{context:64,width:32,layers:1,heads:2},small:{context:128,width:64,layers:2,heads:4},medium:{context:256,width:128,layers:4,heads:4}};
  const say=(id,msg,error=false)=>{const n=$(id);if(n){n.textContent=msg;n.classList.toggle("error",error);}};
  const busy=(id,value,label)=>{const b=$(id);if(!b)return;b.disabled=value;const s=b.querySelector("span");if(s&&label)s.textContent=label;};
  function authUI(){
    $("auth-user").textContent=user?"מחובר כ־"+user.login:"לא מחובר";
    $("github-login").hidden=!!user;$("github-logout").hidden=!user;
    $("github-login").disabled=!!deviceCode;
    $("service-status").textContent=user?"GitHub מאומת":"נדרשת התחברות";
    $("service-status").className="service-pill "+(user?"connected":"");
    $("stat-service").textContent=user?"מחובר":"לא מחובר";
  }
  function stopPolling(){if(pollTimer)clearTimeout(pollTimer);pollTimer=null;deviceCode=null;}
  function logout(show=true){stopPolling();token=null;user=null;authUI();$("run-details").hidden=true;if(show)say("auth-message","נותקת. אסימון הגישה נמחק מזיכרון הדף.");loadRuns();}
  function clientId(){
    const value=$("github-app-client-id").value.trim()||localStorage.getItem(APP_ID_KEY)||"";
    if(!/^[A-Za-z0-9_]{8,100}$/.test(value))throw new Error("יש להזין GitHub App Client ID תקין.");
    localStorage.setItem(APP_ID_KEY,value);return value;
  }
  async function formPost(url,values){
    const response=await fetch(url,{method:"POST",headers:{"Accept":"application/json","Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(values).toString(),cache:"no-store"});
    const raw=await response.text();let data;
    try{data=JSON.parse(raw);}catch{data=Object.fromEntries(new URLSearchParams(raw));}
    if(!response.ok)throw new Error(data.error_description||data.error||("שגיאת התחברות ("+response.status+")."));
    return data;
  }
  async function api(path,options={}){
    if(!token)throw new Error("יש להתחבר תחילה לחשבון GitHub המורשה.");
    const response=await fetch("https://api.github.com"+path,{...options,headers:{"Accept":"application/vnd.github+json","Authorization":"Bearer "+token,"X-GitHub-Api-Version":"2022-11-28",...(options.headers||{})},cache:"no-store"});
    const raw=await response.text();let data={};try{data=raw?JSON.parse(raw):{};}catch{data={message:raw.slice(0,300)};}
    if(!response.ok){
      if(response.status===401){logout(false);throw new Error("ההרשאה פגה. התחבר מחדש.");}
      if(response.status===403)throw new Error("חסרה לאפליקציה הרשאת Actions מתאימה, או שהפעולה חסומה במדיניות המאגר.");
      if(response.status===404)throw new Error("האפליקציה אינה מותקנת במאגר IvritLM או שאין לה הרשאה לפעולה.");
      throw new Error(data.message||("GitHub API "+response.status));
    }
    return data;
  }
  async function beginLogin(){
    try{
      const id=clientId();say("auth-message","מבקש קוד התחברות מ־GitHub…");
      const data=await formPost("https://github.com/login/device/code",{client_id:id});
      if(!data.device_code||!data.user_code)throw new Error("לא התקבל קוד. ודא ש־Device Flow מופעל ב־GitHub App.");
      deviceCode=data.device_code;authUI();
      const box=document.createElement("div");box.className="device-code-box";
      const code=document.createElement("strong");code.textContent=data.user_code;
      const link=document.createElement("a");link.href=data.verification_uri||"https://github.com/login/device";link.target="_blank";link.rel="noreferrer";link.textContent="פתיחת GitHub לאישור";
      const note=document.createElement("p");note.textContent="הזן את הקוד ב־GitHub. הדף יזהה את האישור אוטומטית.";
      box.append(code,link,note);$("auth-message").replaceChildren(box);
      pollToken(id,Number(data.interval)||5,Date.now()+(Number(data.expires_in)||900)*1000);
    }catch(e){say("auth-message",e.message,true);}
  }
  async function pollToken(id,interval,expires){
    if(!deviceCode)return;
    if(Date.now()>=expires){stopPolling();authUI();say("auth-message","קוד ההתחברות פג. נסה שוב.",true);return;}
    try{
      const data=await formPost("https://github.com/login/oauth/access_token",{client_id:id,device_code:deviceCode,grant_type:"urn:ietf:params:oauth:grant-type:device_code"});
      if(data.error==="authorization_pending"){pollTimer=setTimeout(()=>pollToken(id,interval,expires),interval*1000);return;}
      if(data.error==="slow_down"){interval=Math.max(interval+5,Number(data.interval)||0);pollTimer=setTimeout(()=>pollToken(id,interval,expires),interval*1000);return;}
      if(data.error)throw new Error(data.error_description||data.error);
      if(!data.access_token)throw new Error("GitHub לא החזיר אסימון גישה.");
      stopPolling();token=data.access_token;
      const me=await api("/user");
      if(!ALLOWED_USERS.has(String(me.login||"").toLowerCase())){token=null;throw new Error("החשבון "+(me.login||"לא מזוהה")+" אינו מורשה לניהול המאגר.");}
      user=me;
      await api("/repos/"+OWNER+"/"+REPO+"/actions/runs?per_page=1");
      authUI();say("auth-message","התחברת בהצלחה. אפשר להפעיל ולנהל תהליכים מתוך הדף.");await loadRuns();
    }catch(e){stopPolling();token=null;user=null;authUI();say("auth-message",e.message,true);}
  }
  async function dispatch(workflow,inputs={}){
    if(!user)throw new Error("יש להתחבר לחשבון GitHub המורשה.");
    await api("/repos/"+OWNER+"/"+REPO+"/actions/workflows/"+encodeURIComponent(workflow)+"/dispatches",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ref:BRANCH,inputs})});
    say("activity-summary","הפעולה נשלחה בהצלחה. ממתין ליצירת ריצה…");
    setTimeout(loadRuns,1500);setTimeout(loadRuns,4500);
  }
  async function loadRuns(){
    try{
      let data;
      if(token)data=await api("/repos/"+OWNER+"/"+REPO+"/actions/runs?per_page=25");
      else{const r=await fetch(API+"/actions/runs?per_page=25",{cache:"no-store"});if(!r.ok)throw new Error("לא ניתן לטעון ריצות ציבוריות");data=await r.json();}
      renderRuns(data.workflow_runs||[]);
    }catch(e){$("runs").textContent=e.message;$("runs").className="empty";}
  }
  function renderModelRegistry(items){
    const root=$("model-registry-list");
    root.replaceChildren();
    const candidates=items.filter(run=>/incremental pretraining|chat fine-tuning|cpu training and gguf smoke test/i.test(run.name||"")).slice(0,8);
    if(!candidates.length){
      const p=document.createElement("p");p.className="empty";p.textContent="לא נמצאו ריצות אימון אחרונות.";root.append(p);return;
    }
    for(const run of candidates){
      const row=document.createElement("div");row.className="model-version-row";
      const info=document.createElement("div");
      const name=document.createElement("strong");name.textContent=run.display_title||run.name;
      const meta=document.createElement("small");meta.textContent="ריצה #"+run.run_number+" · "+new Date(run.created_at).toLocaleString("he-IL");
      info.append(name,meta);
      const state=document.createElement("span");state.className="run-state "+(run.conclusion||run.status);state.textContent=run.conclusion||run.status;
      const button=document.createElement("button");button.type="button";button.className="button button-outline button-small";button.textContent="גרסה ותוצרים";
      button.addEventListener("click",()=>showRun(run));
      row.append(info,state,button);root.append(row);
    }
  }
  function renderRuns(items){
    const root=$("runs");root.replaceChildren();root.className="";
    $("stat-runs").textContent=String(items.length);
    $("stat-active").textContent=String(items.filter(x=>["queued","in_progress","requested","waiting","pending"].includes(x.status)).length);
    const latest=items.find(x=>x.conclusion==="success"&&/pretraining|smoke|training/i.test(x.name||""));
    $("stat-model").textContent=latest?"אימון אחרון עבר":"טרם אומת";
    $("model-validation-state").textContent=latest?"נמצאה ריצת אימון מוצלחת. בדוק את שלבי טעינת GGUF ואת התוצרים לפני שימוש.":"לא נמצאה ריצת אימון מוצלחת ברשימת הריצות האחרונות.";
    $("activity-summary").textContent=(user?"מחובר כ־"+user.login:"תצוגה ציבורית בלבד") +" · "+items.length+" ריצות אחרונות";
    if(!items.length){const p=document.createElement("p");p.className="empty";p.textContent="לא נמצאו ריצות.";root.append(p);return;}
    for(const run of items){
      const row=document.createElement("div");row.className="run";
      const left=document.createElement("div"),title=document.createElement("div"),meta=document.createElement("div");
      title.className="run-title";title.textContent=run.display_title||run.name||"IvritLM";
      meta.className="run-meta";meta.textContent="#"+run.run_number+" · "+new Date(run.created_at).toLocaleString("he-IL");
      left.append(title,meta);
      const actions=document.createElement("div");actions.className="run-actions";
      const state=document.createElement("span");state.className="run-state "+(run.conclusion||run.status||"");state.textContent=run.conclusion||run.status;
      const details=document.createElement("button");details.type="button";details.className="button button-quiet button-small";details.textContent="פרטים";details.addEventListener("click",()=>showRun(run));
      actions.append(state,details);row.append(left,actions);root.append(row);
    }
    renderModelRegistry(items);
  }
  async function downloadApi(path,name){
    const response=await fetch("https://api.github.com"+path,{headers:{"Authorization":"Bearer "+token,"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"}});
    if(!response.ok)throw new Error("הורדת הקובץ נכשלה ("+response.status+").");
    const blob=await response.blob(),url=URL.createObjectURL(blob),a=document.createElement("a");
    a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function showRun(run){
    const panel=$("run-details");panel.hidden=false;panel.replaceChildren();
    const h=document.createElement("h3");h.textContent=run.display_title||run.name;
    const p=document.createElement("p");p.textContent="ריצה #"+run.run_number+" · "+run.status+" · "+(run.conclusion||"בתהליך");
    panel.append(h,p);
    const close=document.createElement("button");close.className="button button-quiet button-small";close.textContent="סגירה";close.onclick=()=>panel.hidden=true;panel.append(close);
    if(!token){const n=document.createElement("p");n.textContent="התחבר כדי לצפות בשלבים ובתוצרים.";panel.append(n);return;}
    try{
      const jobs=(await api("/repos/"+OWNER+"/"+REPO+"/actions/runs/"+run.id+"/jobs?per_page=100")).jobs||[];
      const jt=document.createElement("h4");jt.textContent="שלבי ביצוע";panel.append(jt);
      for(const job of jobs){
        const line=document.createElement("div");line.className="job-row";
        const name=document.createElement("span");name.textContent=job.name+" · "+(job.conclusion||job.status);line.append(name);
        const log=document.createElement("button");log.className="button button-quiet button-small";log.textContent="הורדת יומן";
        log.onclick=async()=>{try{await downloadApi("/repos/"+OWNER+"/"+REPO+"/actions/jobs/"+job.id+"/logs","job-"+job.id+".log");}catch(e){say("activity-summary",e.message,true);}};
        line.append(log);panel.append(line);
        for(const step of job.steps||[]){const s=document.createElement("div");s.className="step-row";s.textContent=step.name+" — "+(step.conclusion||step.status);panel.append(s);}
      }
      const artifacts=(await api("/repos/"+OWNER+"/"+REPO+"/actions/runs/"+run.id+"/artifacts")).artifacts||[];
      const at=document.createElement("h4");at.textContent="תוצרים";panel.append(at);
      if(!artifacts.length){const n=document.createElement("p");n.textContent="אין תוצרים זמינים עדיין.";panel.append(n);}
      for(const artifact of artifacts){
        const line=document.createElement("div");line.className="job-row";
        const name=document.createElement("span");name.textContent=artifact.name+" · "+Math.round((artifact.size_in_bytes||0)/1024)+" KB";
        const button=document.createElement("button");button.className="button button-outline button-small";button.textContent="הורדה";
        button.onclick=async()=>{button.disabled=true;try{await downloadApi("/repos/"+OWNER+"/"+REPO+"/actions/artifacts/"+artifact.id+"/zip",artifact.name+".zip");}catch(e){say("activity-summary",e.message,true);}finally{button.disabled=false;}};
        line.append(name,button);panel.append(line);
      }
      const controls=document.createElement("div");controls.className="run-controls";
      if(["queued","in_progress"].includes(run.status)){
        const cancel=document.createElement("button");cancel.className="button-danger";cancel.textContent="ביטול ריצה";
        cancel.onclick=async()=>{if(!confirm("לבטל את הריצה #"+run.run_number+"?"))return;cancel.disabled=true;try{await api("/repos/"+OWNER+"/"+REPO+"/actions/runs/"+run.id+"/cancel",{method:"POST"});say("activity-summary","בקשת הביטול נשלחה.");setTimeout(loadRuns,1200);}catch(e){say("activity-summary",e.message,true);}finally{cancel.disabled=false;}};
        controls.append(cancel);
      }
      if(["failure","cancelled"].includes(run.conclusion)){
        const retry=document.createElement("button");retry.className="button button-outline button-small";retry.textContent="הרצת שלבים שנכשלו מחדש";
        retry.onclick=async()=>{retry.disabled=true;try{await api("/repos/"+OWNER+"/"+REPO+"/actions/runs/"+run.id+"/rerun-failed-jobs",{method:"POST"});say("activity-summary","בקשת הרצה מחדש נשלחה.");setTimeout(loadRuns,1200);}catch(e){say("activity-summary",e.message,true);}finally{retry.disabled=false;}};
        controls.append(retry);
      }
      panel.append(controls);
    }catch(e){const n=document.createElement("p");n.className="form-message error";n.textContent=e.message;panel.append(n);}
  }
  function validateSource(raw,kind){
    let u;try{u=new URL(raw);}catch{throw new Error("יש להזין כתובת URL תקינה.");}
    if(u.protocol!=="https:"||u.username||u.password)throw new Error("נדרשת כתובת HTTPS ציבורית ללא פרטי התחברות.");
    if(kind==="github"||(kind==="auto"&&u.hostname==="github.com")){
      if(u.hostname!=="github.com"||!/^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/.test(u.pathname))throw new Error("יש להזין כתובת מאגר GitHub בפורמט owner/repository.");
      return {url:"https://github.com"+u.pathname.replace(/\/$/,""),kind:"github"};
    }
    if(kind==="web"||kind==="auto"){if(u.hostname==="github.com")throw new Error("בחר בסוג מאגר GitHub.");return {url:u.href,kind:"web"};}
    throw new Error("סוג מקור לא מוכר.");
  }
  function wireForms(){
    $("model-preset").addEventListener("change",()=>{const p=presets[$("model-preset").value];if(p){$("module-context").value=p.context;$("module-width").value=p.width;$("module-layers").value=p.layers;$("module-heads").value=p.heads;}});
    $("text-file").addEventListener("change",async()=>{const file=$("text-file").files&&$("text-file").files[0];if(!file)return;if(!/\.txt$/i.test(file.name)&&file.type!=="text/plain"){say("text-message","יש לבחור קובץ TXT בלבד.",true);return;}if(file.size>5*1024*1024){say("text-message","הקובץ גדול מ־5 MiB.",true);return;}try{const text=await file.text();$("training-text").value=text.slice(0,40000);say("text-message",text.length>40000?"הטקסט נחתך למגבלת 40,000 תווים.":"הקובץ נטען.");}catch(e){say("text-message","לא ניתן לקרוא את הקובץ.",true);}});
    $("train-form").addEventListener("submit",async e=>{e.preventDefault();try{const src=validateSource($("source-url").value.trim(),$("source-kind").value);if(!$("license-ack").checked||!$("public-ack").checked)throw new Error("יש לאשר הרשאה ושימוש במקור ציבורי.");busy("submit-btn",true,"שולח סריקה…");await dispatch("train.yml",{source_url:src.url,source_kind:src.kind,license_ack:"yes"});say("form-message","הסריקה הופעלה. המעקב והיומן זמינים באזור הפעילות.");$("license-ack").checked=false;$("public-ack").checked=false;}catch(e){say("form-message",e.message,true);}finally{busy("submit-btn",false,"סריקה ושמירת מועמד לקורפוס");}});
    $("text-form").addEventListener("submit",async e=>{e.preventDefault();try{const text=$("training-text").value.trim();if(text.length<100||text.length>40000)throw new Error("יש להזין 100–40,000 תווים.");if(!$("text-license-ack").checked)throw new Error("יש לאשר הרשאה לשימוש בטקסט.");busy("text-submit-btn",true,"שולח טקסט…");await dispatch("ingest-text.yml",{text_content:text,license_ack:"yes"});say("text-message","הטקסט נשלח לקליטה. המעקב זמין באזור הפעילות.");$("training-text").value="";$("text-license-ack").checked=false;$("text-file").value="";}catch(e){say("text-message",e.message,true);}finally{busy("text-submit-btn",false,"שמירת הטקסט במאגר");}});
    $("pretrain-form").addEventListener("submit",async e=>{e.preventDefault();try{
      if(!$("corpus-approved").checked)throw new Error("יש לאשר שבדקת את תוכן הקורפוס וזכויות השימוש.");
      const id=$("module-id").value.trim(),name=$("module-name").value.trim(),ctx=+$("module-context").value,w=+$("module-width").value,l=+$("module-layers").value,heads=+$("module-heads").value,steps=+$("training-steps").value,batch=+$("batch-size").value,acc=+$("gradient-accumulation").value,path=$("corpus-path").value.trim();
      if(!(id==="default"||/^[a-z0-9][a-z0-9-]{1,39}$/.test(id))||!name||name.length>80)throw new Error("מזהה או שם מודל לא תקינים.");
      if(!Number.isInteger(ctx)||ctx<32||ctx>512||!Number.isInteger(w)||w<32||w>256||!Number.isInteger(l)||l<1||l>8||!Number.isInteger(heads)||heads<1||heads>16||w%heads)throw new Error("הגדרות הארכיטקטורה אינן תקינות.");
      if(!Number.isInteger(steps)||steps<1||steps>1000||!Number.isInteger(batch)||batch<1||batch>16||!Number.isInteger(acc)||acc<1||acc>128)throw new Error("הגדרות האימון אינן תקינות.");
      if(path&&(!/^[A-Za-z0-9._/-]+\.txt$/.test(path)||path.startsWith("/")||path.split("/").includes("..")))throw new Error("נתיב הקורפוס חייב להיות יחסי לקובץ TXT.");
      busy("pretrain-btn",true,"מפעיל אימון…");
      await dispatch("pretrain.yml",{corpus_path:path,data_approved:"yes",steps:String(steps),batch_size:String(batch),gradient_accumulation_steps:String(acc),mixed_precision:$("mixed-precision").value,module_id:id,module_name:name,context_length:String(ctx),d_model:String(w),layers:String(l),heads:String(heads)});
      say("pretrain-message","האימון הופעל. אפשר לעקוב אחר השלבים, היומנים והתוצרים באזור הפעילות.");$("corpus-approved").checked=false;
    }catch(e){say("pretrain-message",e.message,true);}finally{busy("pretrain-btn",false,"הפעלת אימון");}});
    $("chat-form").addEventListener("submit",async e=>{e.preventDefault();try{
      const raw=$("chat-jsonl").value.trim(),id=$("chat-module-id").value.trim(),name=$("chat-module-name").value.trim(),steps=+$("chat-steps").value,batch=+$("chat-batch").value;
      if(!$("chat-data-approved").checked)throw new Error("יש לאשר זכויות שימוש בדוגמאות.");
      if(!raw||raw.length>60000)throw new Error("יש להזין JSONL עד 60,000 תווים.");
      if(!(id==="default"||/^[a-z0-9][a-z0-9-]{1,39}$/.test(id))||!name||name.length>80)throw new Error("מזהה או שם מודל לא תקינים.");
      const rows=raw.split(/\r?\n/).filter(x=>x.trim());rows.forEach((line,i)=>{const o=JSON.parse(line);if(!o||!Array.isArray(o.messages)||o.messages.length<2)throw new Error("שורה "+(i+1)+": חסר messages.");let prev="";for(const m of o.messages){if(!m||!["system","user","assistant"].includes(m.role)||typeof m.content!=="string"||!m.content.trim())throw new Error("שורה "+(i+1)+": הודעה לא תקינה.");if(prev===m.role&&m.role!=="system")throw new Error("שורה "+(i+1)+": יש להחליף בין התפקידים.");prev=m.role;}if(prev!=="assistant")throw new Error("שורה "+(i+1)+": השיחה חייבת להסתיים ב־assistant.");});
      if(!Number.isInteger(steps)||steps<1||steps>1000||!Number.isInteger(batch)||batch<1||batch>16)throw new Error("הגדרות האימון אינן תקינות.");
      busy("chat-submit-btn",true,"מפעיל התאמת שיחה…");await dispatch("chat-tuning.yml",{chat_jsonl:raw,steps:String(steps),batch_size:String(batch),data_approved:"yes",module_id:id,module_name:name});say("chat-message","אימון השיחה הופעל. המעקב והתוצרים זמינים באזור הפעילות.");$("chat-data-approved").checked=false;
    }catch(e){say("chat-message",e.message,true);}finally{busy("chat-submit-btn",false,"הפעלת אימון שיחה");}});
    $("experiments-form").addEventListener("submit",async e=>{e.preventDefault();try{if(!$("experiment-approved").checked)throw new Error("יש לאשר זכויות שימוש בקורפוס.");const steps=+$("experiment-steps").value;if(!Number.isInteger(steps)||steps<1||steps>100)throw new Error("מספר הצעדים חייב להיות 1–100.");busy("experiments-btn",true,"מפעיל ניסוי…");await dispatch("experiments.yml",{data_approved:"yes",steps:String(steps),max_preset:$("experiment-preset").value});say("experiments-message","הניסוי הופעל. דוח ההשוואה יופיע בתוצרים.");$("experiment-approved").checked=false;}catch(e){say("experiments-message",e.message,true);}finally{busy("experiments-btn",false,"הפעלת הניסוי");}});
    $("drive-audit-btn").addEventListener("click",async()=>{try{busy("drive-audit-btn",true,"סורק Drive…");await dispatch("drive-audit.yml",{});say("drive-audit-message","סריקת Drive הופעלה. דוח הקורפוס יופיע בתוצרים.");}catch(e){say("drive-audit-message",e.message,true);}finally{busy("drive-audit-btn",false,"סריקת Drive והפקת דוח");}});
    $("evaluate-btn").addEventListener("click",async()=>{try{busy("evaluate-btn",true,"מעריך מודל…");await dispatch("evaluate.yml",{});say("evaluate-message","הערכת המודל הופעלה. הדוח יופיע בתוצרים.");}catch(e){say("evaluate-message",e.message,true);}finally{busy("evaluate-btn",false,"הערכת המודל האחרון");}});
  }
  $("github-app-client-id").value=localStorage.getItem(APP_ID_KEY)||"";
  $("save-app-client-id").addEventListener("click",()=>{try{clientId();say("auth-message","מזהה האפליקציה נשמר מקומית.");}catch(e){say("auth-message",e.message,true);}});
  $("github-login").addEventListener("click",beginLogin);
  $("github-logout").addEventListener("click",()=>logout());
  $("refresh-runs").addEventListener("click",loadRuns);$("refresh-runs-secondary").addEventListener("click",loadRuns);
  wireForms();authUI();loadRuns();
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")loadRuns();});
  setInterval(()=>{if(document.visibilityState==="visible")loadRuns();},20000);
})();