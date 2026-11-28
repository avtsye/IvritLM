(() => {
  "use strict";
  const OWNER = "avtsye", REPO = "IvritLM";
  const SOURCE_WORKFLOW = "train.yml", PRETRAIN_WORKFLOW = "pretrain.yml";
  const RUNS_API = "https://api.github.com/repos/" + OWNER + "/" + REPO + "/actions/runs?per_page=8";
  const $ = (id) => document.getElementById(id);
  $("corpus-approved").checked = false;
  $("chat-data-approved").checked = false;
  const form = $("train-form"), submit = $("submit-btn"), message = $("form-message"), runs = $("runs");
  const pretrainForm = $("pretrain-form"), pretrainButton = $("pretrain-btn"), pretrainMessage = $("pretrain-message");
  const modelPresets = {
    tiny: {context:64, width:32, layers:1, heads:2},
    small: {context:128, width:64, layers:2, heads:4},
    medium: {context:256, width:128, layers:4, heads:4}
  };
  $("model-preset").addEventListener("change", () => {
    const preset = modelPresets[$("model-preset").value];
    if (!preset) return;
    $("module-context").value = preset.context;
    $("module-width").value = preset.width;
    $("module-layers").value = preset.layers;
    $("module-heads").value = preset.heads;
  });

  function say(text, error = false) {
    message.textContent = text;
    message.classList.toggle("error", error);
  }
  function sayPretrain(text, error = false) {
    pretrainMessage.textContent = text;
    pretrainMessage.classList.toggle("error", error);
  }
  async function checkHealth() {
    const status = $("service-status");
    try {
      const response = await fetch("https://api.github.com/repos/" + OWNER + "/" + REPO, {
        cache: "no-store",
        headers: { "Accept": "application/vnd.github+json" }
      });
      if (!response.ok) throw new Error("GitHub API " + response.status);
      status.textContent = "מחובר ל־GitHub";
      status.className = "service-pill connected";
      $("stat-service").textContent = "זמין";
    } catch (error) {
      status.textContent = "אין חיבור ל־GitHub";
      status.className = "service-pill";
      $("stat-service").textContent = "לא זמין";
    }
  }
  function validateSource(raw, kind) {
    let u;
    try { u = new URL(raw); } catch { throw new Error("יש להזין כתובת URL תקינה."); }
    if (u.protocol !== "https:" || u.username || u.password) throw new Error("נדרשת כתובת HTTPS ציבורית ללא פרטי התחברות.");
    if (kind === "github" || (kind === "auto" && u.hostname === "github.com")) {
      if (u.hostname !== "github.com" || !/^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/.test(u.pathname)) {
        throw new Error("יש להזין כתובת מאגר GitHub בפורמט owner/repository.");
      }
      return {url:"https://github.com"+u.pathname.replace(/\/$/, ""),kind:"github"};
    }
    if (kind === "web" || kind === "auto") {
      if (u.hostname === "github.com") throw new Error("בחר בסוג מאגר GitHub עבור כתובת זו.");
      return {url:u.href,kind:"web"};
    }
    throw new Error("סוג מקור לא מוכר.");
  }
  async function loadWorkflowRuns() {
    const response = await fetch(RUNS_API, {
      cache: "no-store",
      headers: { "Accept": "application/vnd.github+json" }
    });
    if (!response.ok) throw new Error("לא ניתן לקרוא את היסטוריית הריצות מ־GitHub (" + response.status + ").");
    return response.json();
  }
  async function dispatchWorkflow(workflow, inputs) {
    const url = "https://github.com/" + OWNER + "/" + REPO + "/actions/workflows/" + workflow;
    const opened = window.open(url, "_blank", "noopener,noreferrer");
    if (!opened) throw new Error("הדפדפן חסם את פתיחת GitHub. אפשר לאפשר חלונות קופצים ולנסות שוב.");
    // A static raw.githack page cannot authenticate to GitHub or dispatch inputs.
    // The user must enter the selected settings in the GitHub Actions form.
    return { manual: true, workflow, inputNames: Object.keys(inputs || {}) };
  }
  function render(items) {
    runs.replaceChildren();
    $("stat-runs").textContent = String(items.length);
    $("stat-active").textContent = String(items.filter(item => ["queued","in_progress","requested","waiting"].includes(item.status)).length);
    const validated = items.some(item => item.name && /Incremental Pretraining and GGUF Export/i.test(item.name) && item.conclusion === "success");
    $("stat-model").textContent = validated ? "Smoke Test עבר" : "טרם עברה";
    $("model-validation-state").textContent = validated
      ? "נמצאה ריצת אימון וטעינת GGUF הסתיימה בהצלחה. יש לוודא שמדובר בגרסה העדכנית לפני שימוש." 
      : "לא נמצאה ריצת אימון וטעינת GGUF מוצלחת בהיסטוריה האחרונה. אין עדיין הוכחה עדכנית לטעינת מודל ולהרצת יצירת טקסט.";
    $("activity-summary").textContent = items.length ? "הוצגו " + items.length + " ריצות אחרונות." : "לא נמצאו ריצות במאגר.";
    if (!items.length) {
      const p = document.createElement("p");
      p.className = "empty";
      p.textContent = "לא נמצאו ריצות עדיין.";
      runs.append(p);
      return;
    }
    for (const item of items) {
      const row = document.createElement("div");
      row.className = "run";
      const left = document.createElement("div"), title = document.createElement("div"), a = document.createElement("a"), meta = document.createElement("div");
      title.className = "run-title";
      a.href = item.html_url;
      a.target = "_blank";
      a.rel = "noreferrer";
      a.textContent = item.display_title || item.name || "IvritLM workflow";
      title.append(a);
      meta.className = "run-meta";
      meta.textContent = "#"+item.run_number+" · "+new Date(item.created_at).toLocaleString("he-IL");
      left.append(title,meta);
      const state = document.createElement("span");
      state.className = "run-state "+(item.conclusion || item.status || "queued");
      state.textContent = item.conclusion || item.status || "unknown";
      row.append(left,state);
      runs.append(row);
    }
  }
  async function loadRuns() {
    runs.textContent = "טוען ריצות…";
    runs.className = "empty";
    try {
      const data = await loadWorkflowRuns();
      runs.className = "";
      render(data.workflow_runs || []);
    } catch (e) {
      runs.textContent = e.message;
      runs.className = "empty";
    }
  }

  $("refresh-runs").addEventListener("click", async () => { await checkHealth(); await loadRuns(); });
  const secondaryRefresh = $("refresh-runs-secondary");
  if (secondaryRefresh) secondaryRefresh.addEventListener("click", loadRuns);
  checkHealth();
  setInterval(() => {
    if (document.visibilityState === "visible") checkHealth();
    if (document.visibilityState === "visible") loadRuns();
  }, 20000);

  const textForm = $("text-form");
  const textArea = $("training-text");
  const textFile = $("text-file");
  const textButton = $("text-submit-btn");
  const textMessage = $("text-message");
  function sayText(value, error = false) {
    textMessage.textContent = value;
    textMessage.classList.toggle("error", error);
  }
  textFile.addEventListener("change", async () => {
    const file = textFile.files && textFile.files[0];
    if (!file) return;
    if (!/\.txt$/i.test(file.name) && file.type !== "text/plain") {
      sayText("יש לבחור קובץ TXT בלבד.", true); textFile.value = ""; return;
    }
    if (file.size > 5 * 1024 * 1024) {
      sayText("הקובץ גדול מ־5 MiB. יש לבחור קובץ קטן יותר.", true); textFile.value = ""; return;
    }
    try {
      const content = await file.text();
      if (content.length > 40000) {
        textArea.value = content.slice(0, 40000);
        sayText("הקובץ נטען חלקית: מגבלת ההזנה הישירה היא 40,000 תווים.", true);
      } else {
        textArea.value = content;
        sayText("הקובץ נטען. אפשר לבדוק את הטקסט ולשמור אותו במאגר.");
      }
    } catch {
      sayText("לא ניתן לקרוא את הקובץ. יש לוודא שהוא קובץ טקסט UTF-8.", true);
    }
  });
  textForm.addEventListener("submit", async event => {
    event.preventDefault();
    sayText("");
    const content = textArea.value.trim();
    if (content.length < 100) { sayText("יש להזין לפחות 100 תווים.", true); return; }
    if (content.length > 40000) { sayText("מגבלת ההזנה היא 40,000 תווים לריצה.", true); return; }
    if (!$("text-license-ack").checked) {
      sayText("יש לאשר שיש לך הרשאה להשתמש בטקסט לאימון.", true); return;
    }
    $("corpus-approved").checked = false;
    textButton.disabled = true;
    textButton.querySelector("span").textContent = "פותח GitHub Actions…";
    try {
      await dispatchWorkflow("ingest-text.yml", {text_content:content, license_ack:"yes"});
      sayText("נפתח מסך GitHub Actions. הטקסט נשאר כאן; העתק אותו והדבק בשדה המתאים במסך שנפתח, מלא את אישור הזכויות ולחץ Run workflow.");
      setTimeout(loadRuns, 2500);
    } catch (e) { sayText(e.message, true); }
    finally {
      textButton.disabled = false;
      textButton.querySelector("span").textContent = "שמירת הטקסט במאגר האימון";
    }
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    say("");
    let source;
    try { source = validateSource($("source-url").value.trim(), $("source-kind").value); }
    catch (e) { say(e.message, true); return; }
    if (!$("license-ack").checked || !$("public-ack").checked) {
      say("יש לאשר את שתי הצהרות המקור.", true);
      return;
    }
    $("corpus-approved").checked = false;
    submit.disabled = true;
    submit.querySelector("span").textContent = "פותח GitHub Actions…";
    try {
      await dispatchWorkflow(SOURCE_WORKFLOW, {source_url:source.url,source_kind:source.kind,license_ack:"yes"});
      say("נפתח מסך GitHub Actions. יש למלא שם את כתובת המקור, סוג המקור ואישור הזכויות ולהפעיל את התהליך.");
      setTimeout(loadRuns, 2500);
    } catch (e) { say(e.message, true); }
    finally {
      submit.disabled = false;
      submit.querySelector("span").textContent = "סריקה ושמירת קורפוס לבדיקה";
    }
  });


  const chatForm = $("chat-form");
  const chatButton = $("chat-submit-btn");
  const chatMessage = $("chat-message");
  function sayChat(value, error = false) {
    chatMessage.textContent = value;
    chatMessage.classList.toggle("error", error);
  }
  chatForm.addEventListener("submit", async event => {
    event.preventDefault();
    sayChat("");
    const raw = $("chat-jsonl").value.trim();
    if (!$("chat-data-approved").checked) { sayChat("יש לאשר שיש לך הרשאה להשתמש בדוגמאות השיחה לאימון.", true); return; }
    if (!raw || raw.length > 60000) { sayChat("יש להזין נתוני JSONL עד 60,000 תווים.", true); return; }
    const rows = raw.split(/\r?\n/).filter(line => line.trim());
    try {
      if (!rows.length) throw new Error("לא נמצאו שיחות.");
      for (let i = 0; i < rows.length; i++) {
        const item = JSON.parse(rows[i]);
        if (!item || !Array.isArray(item.messages) || item.messages.length < 2) throw new Error("שורה " + (i + 1) + ": נדרש messages עם לפחות שתי הודעות.");
        let last = "";
        for (const message of item.messages) {
          if (!message || !["system","user","assistant"].includes(message.role) || typeof message.content !== "string" || !message.content.trim()) throw new Error("שורה " + (i + 1) + ": הודעה לא תקינה.");
          if (last === message.role && message.role !== "system") throw new Error("שורה " + (i + 1) + ": יש להחליף בין user ל-assistant.");
          last = message.role;
        }
        if (last !== "assistant") throw new Error("שורה " + (i + 1) + ": כל שיחה חייבת להסתיים בתשובת assistant.");
      }
    } catch (e) { sayChat("בדיקת הנתונים נכשלה: " + e.message, true); return; }
    const steps = Number($("chat-steps").value), batch = Number($("chat-batch").value);
    if (!Number.isInteger(steps) || steps < 1 || steps > 1000 || !Number.isInteger(batch) || batch < 1 || batch > 16) {
      sayChat("צעדי האימון חייבים להיות 1–1,000 ו-Batch size חייב להיות 1–16.", true); return;
    }
    $("chat-data-approved").checked = false;
    chatButton.disabled = true;
    chatButton.querySelector("span").textContent = "פותח GitHub Actions…";
    try {
      const moduleId = $("chat-module-id").value.trim();
      const moduleName = $("chat-module-name").value.trim();
      if (!(moduleId === "default" || /^[a-z0-9][a-z0-9-]{1,39}$/.test(moduleId)) || !moduleName || moduleName.length > 80) {
        throw new Error("יש להזין מזהה מודול תקין ושם מודול באורך עד 80 תווים.");
      }
      await dispatchWorkflow("chat-tuning.yml", {chat_jsonl:raw,steps:String(steps),batch_size:String(batch),data_approved:"yes",module_id:moduleId,module_name:moduleName});
      sayChat("נפתח מסך GitHub Actions. יש למלא שם את נתוני JSONL, הגדרות האימון ואישור הזכויות ולהפעיל את התהליך.");
      setTimeout(loadRuns, 2500);
    } catch (e) { sayChat(e.message, true); }
    finally {
      chatButton.disabled = false;
      chatButton.querySelector("span").textContent = "אימון שיחות ויצירת GGUF";
    }
  });

  pretrainForm.addEventListener("submit", async event => {
    event.preventDefault();
    sayPretrain("");
    const corpusPath = $("corpus-path").value.trim();
    if (!$("corpus-approved").checked) {
      sayPretrain("יש לאשר שבדקת את זכויות המקור ואת תוכן הקורפוס.", true); return;
    }
    const steps = Number($("training-steps").value);
    const batchSize = Number($("batch-size").value);
    const accumulation = Number($("gradient-accumulation").value);
    const mixedPrecision = $("mixed-precision").value;
    if (corpusPath && (!/^[A-Za-z0-9._/-]+\.txt$/.test(corpusPath) || corpusPath.startsWith("/") || corpusPath.split("/").includes(".."))) {
      sayPretrain("אם מציינים נתיב, יש להזין נתיב יחסי לקובץ TXT ללא '..'. אפשר להשאיר ריק לשימוש בקורפוס האחרון ב-Drive.", true);
      return;
    }
    if (!Number.isInteger(steps) || steps < 1 || steps > 1000) {
      sayPretrain("מספר צעדי האימון חייב להיות בין 1 ל־1,000.", true);
      return;
    }
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 16) {
      sayPretrain("Batch size חייב להיות בין 1 ל־16.", true);
      return;
    }
    if (!Number.isInteger(accumulation) || accumulation < 1 || accumulation > 128) {
      sayPretrain("צבירת מנות חייבת להיות בין 1 ל־128.", true);
      return;
    }
    pretrainButton.disabled = true;
    pretrainButton.querySelector("span").textContent = "פותח GitHub Actions…";
    try {
      const moduleId = $("module-id").value.trim();
      const moduleName = $("module-name").value.trim();
      const contextLength = Number($("module-context").value);
      const modelWidth = Number($("module-width").value);
      const layers = Number($("module-layers").value);
      const heads = Number($("module-heads").value);
      if (!(moduleId === "default" || /^[a-z0-9][a-z0-9-]{1,39}$/.test(moduleId)) || !moduleName || moduleName.length > 80) {
        throw new Error("יש להזין מזהה מודול תקין ושם מודול באורך עד 80 תווים.");
      }
      if (!Number.isInteger(contextLength) || contextLength < 32 || contextLength > 512 ||
          !Number.isInteger(modelWidth) || modelWidth < 32 || modelWidth > 256 ||
          !Number.isInteger(layers) || layers < 1 || layers > 8 ||
          !Number.isInteger(heads) || heads < 1 || heads > 16 || modelWidth % heads !== 0) {
        throw new Error("הגדרות המודל אינן תקינות. ודא שהרוחב מתחלק במספר הראשים.");
      }
      await dispatchWorkflow(PRETRAIN_WORKFLOW, {
        corpus_path:corpusPath,
        data_approved:"yes",
        steps:String(steps),
        batch_size:String(batchSize),
        gradient_accumulation_steps:String(accumulation),
        mixed_precision:mixedPrecision,
        module_id:moduleId,
        module_name:moduleName,
        context_length:String(contextLength),
        d_model:String(modelWidth),
        layers:String(layers),
        heads:String(heads)
      });
      sayPretrain("נפתח מסך GitHub Actions. יש למלא שם את הגדרות האימון עבור המודול " + moduleName + " (" + moduleId + ") ולאשר הפעלה.");
      $("corpus-approved").checked = false;
      setTimeout(loadRuns, 3000);
    } catch (e) { sayPretrain(e.message, true); }
    finally {
      pretrainButton.disabled = false;
      pretrainButton.querySelector("span").textContent = "הפעלת אימון והפקת GGUF";
    }
  });
})();