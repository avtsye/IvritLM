(() => {
  "use strict";
  const OWNER="avtsye",REPO="IvritLM",BRANCH="main";
  const API="https://api.github.com/repos/"+OWNER+"/"+REPO;
  const CLIENT_KEY="ivritlm.githubAppClientId";
  const ALLOWED_USERS=new Set(["avtsye"]);
  const $=id=>document.getElementById(id);
  let accessToken=null,githubUser=null,deviceCode=null,pollHandle=null,lastRuns=[];
  const presets={tiny:{context:64,width:32,layers:1,heads:2},small:{context:128,width:64,layers:2,heads:4},medium:{context:256,width:128,layers:4,heads:4}};
  const activeStates=new Set(["queued","in_progress","requested","waiting","pending"]);

  function message(id,text,error=false){const el=$(id);if(!el)return;el.textContent=text||"";el.classList.toggle("error",!!error);}
  function setBusy(button,busy,label){const el=$(button);if(!el)return;if(busy){el.dataset.label=el.textContent;el.disabled=true;el.textContent=label||"מבצע…";}else{el.disabled=false;el.textContent=el.dataset.label||label||"הפעלה";}}
  function clientId(){const value=$("client-id").value.trim()||localStorage.getItem(CLIENT_KEY)||"";if(!/^[A-Za-z0-9_]{8,100}$/.test(value))throw new Error("יש להזין GitHub App Client ID תקין.");localStorage.setItem(CLIENT_KEY,value);return value;}
  function authUI(){
    $("auth-user").textContent=githubUser?"מחובר כ־"+githubUser.login:"לא מחובר";
    $("login-button").hidden=!!githubUser;$("logout-button").hidden=!githubUser;
    $("login-button").disabled=!!deviceCode;
    $("connection-state").classList.toggle("online",!!githubUser);
    $("connection-state").lastElementChild.textContent=githubUser?"GitHub מאומת":"תצוגה ציבורית";
    $("metric-connection").textContent=githubUser?"מחובר":"ציבורי";
  }
  function stopPolling(){if(pollHandle)clearTimeout(pollHandle);pollHandle=null;deviceCode=null;authUI();}
  function logout(show=true){stopPolling();accessToken=null;githubUser=null;$("run-details").hidden=true;authUI();if(show)message("auth-message","ההתנתקות הושלמה. אסימון הגישה הוסר מזיכרון הדף.");loadRuns();}
  async function formPost(url,values){
    const response=await fetch(url,{method:"POST",headers:{"Accept":"application/json","Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(values).toString(),cache:"no-store"});
    const raw=await response.text();let data;try{data=JSON.parse(raw);}catch{data=Object.fromEntries(new URLSearchParams(raw));}
    if(!response.ok)throw new Error(data.error_description||data.error||"שגיאת התחברות ("+response.status+").");
    return data;
  }
  async function api(path,options={}){
    if(!accessToken)throw new Error("יש להתחבר תחילה לחשבון GitHub המורשה.");
    const response=await fetch("https://api.github.com"+path,{...options,headers:{"Accept":"application/vnd.github+json","Authorization":"Bearer "+accessToken,"X-GitHub-Api-Version":"2022-11-28",...(options.headers||{})},cache:"no-store"});
    const raw=await response.text();let data={};try{data=raw?JSON.parse(raw):{};}catch{data={message:raw.slice(0,250)};}
    if(!response.ok){if(response.status===401){logout(false);throw new Error("ההרשאה פגה. יש להתחבר מחדש.");}if(response.status===403)throw new Error("ל־GitHub App חסרה הרשאת Actions מתאימה.");if(response.status===404)throw new Error("האפליקציה אינה מותקנת במאגר או שאין לה הרשאה.");throw new Error(data.message||("GitHub API "+response.status));}
    return data;
  }
  async function beginLogin(){
    try{
      const id=clientId();message("auth-message","מבקש קוד התחברות מ־GitHub…");
      const data=await formPost("https://github.com/login/device/code",{client_id:id});
      if(!data.device_code||!data.user_code)throw new Error("לא התקבל קוד. ודא ש־Device Flow מופעל ב־GitHub App.");
      deviceCode=data.device_code;authUI();
      const box=document.createElement("div");box.className="device-box";
      const code=document.createElement("strong");code.textContent=data.user_code;
      const link=document.createElement("a");link.href=data.verification_uri||"https://github.com/login/device";link.target="_blank";link.rel="noreferrer";link.textContent="פתיחת GitHub להזנת הקוד ↗";
      box.append(code,link);$("auth-message").replaceChildren(box);
      pollToken(id,Number(data.interval)||5,Date.now()+(Number(data.expires_in)||900)*1000);
    }catch(e){message("auth-message",e.message,true);}
  }
  async function pollToken(id,interval,expires){
    if(!deviceCode)return;
    if(Date.now()>=expires){stopPolling();message("auth-message","קוד ההתחברות פג. נסה שוב.",true);return;}
    try{
      const data=await formPost("https://github.com/login/oauth/access_token",{client_id:id,device_code:deviceCode,grant_type:"urn:ietf:params:oauth:grant-type:device_code"});
      if(data.error==="authorization_pending"){pollHandle=setTimeout(()=>pollToken(id,interval,expires),interval*1000);return;}
      if(data.error==="slow_down"){interval=Math.max(interval+5,Number(data.interval)||0);pollHandle=setTimeout(()=>pollToken(id,interval,expires),interval*1000);return;}
      if(data.error)throw new Error(data.error_description||data.error);
      if(!data.access_token)throw new Error("GitHub לא החזיר אסימון גישה.");
      accessToken=data.access_token;stopPolling();
      const me=await api("/user");
      if(!ALLOWED_USERS.has(String(me.login||"").toLowerCase()))throw new Error("החשבון "+(me.login||"לא מזוהה")+" אינו מורשה לניהול המאגר.");
      githubUser=me;authUI();message("auth-message","התחברת בהצלחה. אפשר להפעיל ולנהל תהליכים.");await loadRuns();
    }catch(e){stopPolling();accessToken=null;githubUser=null;authUI();message("auth-message",e.message,true);}
  }
  async function dispatch(workflow,inputs={}){
    if(!githubUser)throw new Error("יש להתחבר לחשבון GitHub המורשה לפני הפעלת תהליך.");
    await api("/repos/"+OWNER+"/"+REPO+"/actions/workflows/"+encodeURIComponent(workflow)+"/dispatches",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ref:BRANCH,inputs})});
    message("activity-summary","הבקשה נשלחה. הריצה תופיע כאן לאחר ש־GitHub ייצור אותה.");
    setTimeout(loadRuns,1800);setTimeout(loadRuns,5000);
  }
  function stateLabel(run){return run.conclusion||run.status||"לא ידוע";}
  function stateClass(run){return run.conclusion||run.status||"";}
  function renderRuns(items){
    lastRuns=items;$("metric-runs").textContent=String(items.length);
    $("metric-active").textContent=String(items.filter(r=>activeStates.has(r.status)).length);
    const lastModel=items.find(r=>/pretraining|pretrain|chat fine-tuning|smoke test/i.test((r.name||"")+" "+(r.display_title||""))&&r.conclusion==="success");
    $("metric-model").textContent=lastModel?"עבר":"טרם אומת";
    $("activity-summary").textContent=(githubUser?"מחובר כ־"+githubUser.login:"תצוגה ציבורית — התחברות נדרשת להפעלת פעולות")+" · "+items.length+" ריצות אחרונות";
    const root=$("runs-list");root.replaceChildren();
    if(!items.length){const p=document.createElement("p");p.className="empty";p.textContent="לא נמצאו ריצות במאגר.";root.append(p);return;}
    for(const run of items){
      const row=document.createElement("div");row.className="run";
      const info=document.createElement("div");info.className="run-main";
      const title=document.createElement("div");title.className="run-title";title.textContent=run.display_title||run.name||"IvritLM";
      const meta=document.createElement("div");meta.className="run-meta";meta.textContent="#"+run.run_number+" · "+new Date(run.created_at).toLocaleString("he-IL");
      info.append(title,meta);
      const actions=document.createElement("div");actions.className="run-actions";
      const state=document.createElement("span");state.className="state "+stateClass(run);state.textContent=stateLabel(run);
      const detail=document.createElement("button");detail.type="button";detail.className="btn btn-outline";detail.textContent="פרטים ותוצרים";detail.addEventListener("click",()=>showRun(run));
      actions.append(state,detail);row.append(info,actions);root.append(row);
    }
  }
  async function loadRuns(){
    try{
      let data;
      if(accessToken)data=await api("/repos/"+OWNER+"/"+REPO+"/actions/runs?per_page=30");
      else{const response=await fetch(API+"/actions/runs?per_page=30",{cache:"no-store"});if(!response.ok)throw new Error("לא ניתן לטעון ריצות ציבוריות.");data=await response.json();}
      renderRuns(data.workflow_runs||[]);
    }catch(e){$("runs-list").replaceChildren();const p=document.createElement("p");p.className="empty";p.textContent=e.message;$("runs-list").append(p);}
  }
  async function download(path,name){
    if(!accessToken)throw new Error("התחבר כדי להוריד קבצים.");
    const response=await fetch("https://api.github.com"+path,{headers:{"Authorization":"Bearer "+accessToken,"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"}});
    if(!response.ok)throw new Error("הורדת הקובץ נכשלה ("+response.status+").");
    const blob=await response.blob(),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
  }
  function addLine(parent,label,buttonText,action){
    const row=document.createElement("div");row.className="job-row";const name=document.createElement("span");name.textContent=label;row.append(name);
    if(buttonText){const button=document.createElement("button");button.type="button";button.className="btn btn-outline";button.textContent=buttonText;button.addEventListener("click",action);row.append(button);}parent.append(row);
  }
  async function showRun(run){
    const panel=$("run-details");panel.hidden=false;panel.replaceChildren();
    const title=document.createElement("h3");title.textContent=run.display_title||run.name;
    const summary=document.createElement("p");summary.textContent="ריצה #"+run.run_number+" · "+run.status+" · "+(run.conclusion||"בתהליך");
    const close=document.createElement("button");close.type="button";close.className="btn btn-quiet";close.textContent="סגירה";close.addEventListener("click",()=>panel.hidden=true);
    panel.append(title,summary,close);
    if(!accessToken){const p=document.createElement("p");p.textContent="התחבר כדי לצפות בשלבי הביצוע, ביומנים ובתוצרים.";panel.append(p);return;}
    try{
      const jobs=(await api("/repos/"+OWNER+"/"+REPO+"/actions/runs/"+run.id+"/jobs?per_page=100")).jobs||[];
      const heading=document.createElement("h4");heading.textContent="שלבי ביצוע";panel.append(heading);
      if(!jobs.length){const p=document.createElement("p");p.textContent="אין עדיין נתוני jobs.";panel.append(p);}
      for(const job of jobs){
        addLine(panel,job.name+" · "+(job.conclusion||job.status),"הורדת יומן",async()=>{try{await download("/repos/"+OWNER+"/"+REPO+"/actions/jobs/"+job.id+"/logs","ivritlm-job-"+job.id+".log");}catch(e){message("activity-summary",e.message,true);}});
        for(const step of job.steps||[]){const s=document.createElement("div");s.className="step-row";s.textContent=step.name+" — "+(step.conclusion||step.status);panel.append(s);}
      }
      const artifactHeading=document.createElement("h4");artifactHeading.textContent="תוצרים להורדה";panel.append(artifactHeading);
      const artifacts=(await api("/repos/"+OWNER+"/"+REPO+"/actions/runs/"+run.id+"/artifacts")).artifacts||[];
      if(!artifacts.length){const p=document.createElement("p");p.textContent="אין תוצרים זמינים לריצה זו.";panel.append(p);}
      for(const artifact of artifacts)addLine(panel,artifact.name+" · "+Math.round((artifact.size_in_bytes||0)/1024)+" KB","הורדת ZIP",async()=>{try{await download("/repos/"+OWNER+"/"+REPO+"/actions/artifacts/"+artifact.id+"/zip",artifact.name+".zip");}catch(e){message("activity-summary",e.message,true);}});
      const controls=document.createElement("div");controls.className="detail-actions";
      if(activeStates.has(run.status)){const cancel=document.createElement("button");cancel.type="button";cancel.className="btn danger";cancel.textContent="ביטול ריצה";cancel.addEventListener("click",async()=>{if(!confirm("לבטל את ריצה #"+run.run_number+"?"))return;cancel.disabled=true;try{await api("/repos/"+OWNER+"/"+REPO+"/actions/runs/"+run.id+"/cancel",{method:"POST"});message("activity-summary","בקשת הביטול נשלחה.");setTimeout(loadRuns,1200);}catch(e){message("activity-summary",e.message,true);}finally{cancel.disabled=false;}});controls.append(cancel);}
      if(run.conclusion==="failure"||run.conclusion==="cancelled"){const retry=document.createElement("button");retry.type="button";retry.className="btn btn-outline";retry.textContent="הפעלה מחדש של כשלים";retry.addEventListener("click",async()=>{retry.disabled=true;try{await api("/repos/"+OWNER+"/"+REPO+"/actions/runs/"+run.id+"/rerun-failed-jobs",{method:"POST"});message("activity-summary","בקשת ההפעלה מחדש נשלחה.");setTimeout(loadRuns,1500);}catch(e){message("activity-summary",e.message,true);}finally{retry.disabled=false;}});controls.append(retry);}
      if(controls.childElementCount)panel.append(controls);
    }catch(e){const p=document.createElement("p");p.className="message error";p.textContent=e.message;panel.append(p);}
    panel.scrollIntoView({behavior:"smooth",block:"nearest"});
  }
  function validateSource(){
    let url;try{url=new URL($("source-url").value.trim());}catch{throw new Error("יש להזין כתובת תקינה.");}
    if(url.protocol!=="https:"||url.username||url.password)throw new Error("נדרשת כתובת HTTPS ציבורית ללא פרטי התחברות.");
    const kind=$("source-kind").value;
    if(kind==="github"){if(url.hostname!=="github.com"||!/^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/.test(url.pathname))throw new Error("יש להזין כתובת GitHub בפורמט owner/repository.");return {url:"https://github.com"+url.pathname.replace(/\/$/,""),kind};}
    if(url.hostname==="github.com")throw new Error("בחר בסוג מאגר GitHub.");return {url:url.href,kind:"web"};
  }
  function wireForms(){
    $("save-client-id").addEventListener("click",()=>{try{clientId();message("auth-message","מזהה האפליקציה נשמר בדפדפן.");}catch(e){message("auth-message",e.message,true);}});
    $("login-button").addEventListener("click",beginLogin);$("logout-button").addEventListener("click",()=>logout());
    $("refresh-button").addEventListener("click",loadRuns);$("activity-refresh").addEventListener("click",loadRuns);
    $("text-file").addEventListener("change",async()=>{const file=$("text-file").files?.[0];if(!file)return;if(file.size>5*1024*1024){message("text-message","הקובץ גדול מ־5 MiB.",true);$("text-file").value="";return;}try{$("training-text").value=(await file.text()).slice(0,40000);message("text-message","הקובץ נטען.");}catch{message("text-message","לא ניתן לקרוא את הקובץ.",true);}});
    $("source-form").addEventListener("submit",async e=>{e.preventDefault();try{if(!$("source-rights").checked)throw new Error("יש לאשר הרשאה לשימוש בתוכן.");const source=validateSource();const button=$("source-form").querySelector("button[type=submit]");button.disabled=true;try{await dispatch("train.yml",{source_url:source.url,source_kind:source.kind,license_ack:"yes"});message("source-message","הסריקה נשלחה בהצלחה.");$("source-rights").checked=false;}finally{button.disabled=false;}}catch(err){message("source-message",err.message,true);}});
    $("text-form").addEventListener("submit",async e=>{e.preventDefault();try{const text=$("training-text").value.trim();if(text.length<100||text.length>40000)throw new Error("יש להזין 100–40,000 תווים.");if(!$("text-rights").checked)throw new Error("יש לאשר הרשאה לשימוש בטקסט.");await dispatch("ingest-text.yml",{text_content:text,license_ack:"yes"});message("text-message","הטקסט נשלח לקליטה.");$("training-text").value="";$("text-rights").checked=false;$("text-file").value="";}catch(err){message("text-message",err.message,true);}});
    $("model-preset").addEventListener("change",()=>{const p=presets[$("model-preset").value];if(p){$("context-length").value=p.context;$("d-model").value=p.width;$("layers").value=p.layers;$("heads").value=p.heads;}});
    $("pretrain-form").addEventListener("submit",async e=>{e.preventDefault();try{
      if(!$("training-approved").checked)throw new Error("יש לאשר שבדקת את הקורפוס וזכויות השימוש.");
      const id=$("module-id").value.trim(),name=$("module-name").value.trim(),ctx=+$("context-length").value,width=+$("d-model").value,layers=+$("layers").value,heads=+$("heads").value,steps=+$("steps").value,batch=+$("batch-size").value,acc=+$("gradient-accumulation").value,path=$("corpus-path").value.trim();
      if(!(id==="default"||/^[a-z0-9][a-z0-9-]{1,39}$/.test(id))||!name||name.length>80)throw new Error("מזהה או שם מודל אינם תקינים.");
      if(!Number.isInteger(ctx)||ctx<32||ctx>512||!Number.isInteger(width)||width<32||width>256||!Number.isInteger(layers)||layers<1||layers>8||!Number.isInteger(heads)||heads<1||heads>16||width%heads)throw new Error("הגדרות הארכיטקטורה אינן תקינות; הרוחב חייב להתחלק במספר הראשים.");
      if(!Number.isInteger(steps)||steps<1||steps>1000||!Number.isInteger(batch)||batch<1||batch>16||!Number.isInteger(acc)||acc<1||acc>128)throw new Error("הגדרות האימון אינן בטווח המותר.");
      if(path&&(!/^[A-Za-z0-9._/-]+\.txt$/.test(path)||path.startsWith("/")||path.split("/").includes("..")))throw new Error("יש להזין נתיב יחסי לקובץ TXT.");
      await dispatch("pretrain.yml",{corpus_path:path,data_approved:"yes",steps:String(steps),batch_size:String(batch),gradient_accumulation_steps:String(acc),mixed_precision:$("mixed-precision").value,module_id:id,module_name:name,context_length:String(ctx),d_model:String(width),layers:String(layers),heads:String(heads)});
      message("pretrain-message","האימון נשלח. המעקב והתוצרים יופיעו באזור הריצות.");$("training-approved").checked=false;
    }catch(err){message("pretrain-message",err.message,true);}});
    $("chat-form").addEventListener("submit",async e=>{e.preventDefault();try{
      const raw=$("chat-jsonl").value.trim(),id=$("chat-module-id").value.trim(),name=$("chat-module-name").value.trim(),steps=+$("chat-steps").value,batch=+$("chat-batch").value;
      if(!$("chat-approved").checked)throw new Error("יש לאשר זכויות שימוש בדוגמאות.");
      if(!raw||raw.length>60000)throw new Error("יש להזין JSONL עד 60,000 תווים.");
      if(!(id==="default"||/^[a-z0-9][a-z0-9-]{1,39}$/.test(id))||!name||name.length>80)throw new Error("מזהה או שם מודל אינם תקינים.");
      const rows=raw.split(/\r?\n/).filter(Boolean);if(!rows.length)throw new Error("לא נמצאו שורות JSONL.");
      rows.forEach((line,i)=>{const obj=JSON.parse(line);if(!obj||!Array.isArray(obj.messages)||obj.messages.length<2)throw new Error("שורה "+(i+1)+": חסר מערך messages.");let previous="";for(const item of obj.messages){if(!item||!["system","user","assistant"].includes(item.role)||typeof item.content!=="string"||!item.content.trim())throw new Error("שורה "+(i+1)+": הודעה לא תקינה.");if(previous===item.role&&item.role!=="system")throw new Error("שורה "+(i+1)+": יש להחליף בין התפקידים.");previous=item.role;}if(previous!=="assistant")throw new Error("שורה "+(i+1)+": השיחה חייבת להסתיים ב־assistant.");});
      if(!Number.isInteger(steps)||steps<1||steps>1000||!Number.isInteger(batch)||batch<1||batch>16)throw new Error("הגדרות האימון אינן בטווח המותר.");
      await dispatch("chat-tuning.yml",{chat_jsonl:raw,steps:String(steps),batch_size:String(batch),data_approved:"yes",module_id:id,module_name:name});message("chat-message","התאמת השיחה נשלחה.");$("chat-approved").checked=false;
    }catch(err){message("chat-message",err.message,true);}});
    $("audit-button").addEventListener("click",async()=>{try{await dispatch("drive-audit.yml",{});message("activity-summary","סריקת Drive נשלחה.");}catch(e){message("activity-summary",e.message,true);}});
    $("evaluate-button").addEventListener("click",async()=>{try{await dispatch("evaluate.yml",{});message("evaluate-message","הערכת המודל נשלחה.");}catch(e){message("evaluate-message",e.message,true);}});
    $("experiments-form").addEventListener("submit",async e=>{e.preventDefault();try{if(!$("experiment-approved").checked)throw new Error("יש לאשר זכויות שימוש בקורפוס.");const steps=+$("experiment-steps").value;if(!Number.isInteger(steps)||steps<1||steps>100)throw new Error("מספר הצעדים חייב להיות 1–100.");await dispatch("experiments.yml",{data_approved:"yes",steps:String(steps),max_preset:$("experiment-preset").value});message("experiments-message","הניסוי נשלח.");$("experiment-approved").checked=false;}catch(err){message("experiments-message",err.message,true);}});
    document.querySelectorAll(".nav-link").forEach(link=>link.addEventListener("click",()=>{document.querySelectorAll(".nav-link").forEach(x=>x.classList.remove("active"));link.classList.add("active");}));
  }
  const saved=localStorage.getItem(CLIENT_KEY);if(saved)$("client-id").value=saved;
  wireForms();authUI();loadRuns();
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")loadRuns();});
  setInterval(()=>{if(document.visibilityState==="visible")loadRuns();},20000);
})();