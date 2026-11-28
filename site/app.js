(() => {
  "use strict";
  const OWNER = "avtsye";
  const REPO = "IvritLM";
  const API = "https://api.github.com/repos/" + OWNER + "/" + REPO;
  const $ = id => document.getElementById(id);
  const stateText = {
    queued: "בתור", requested: "ממתינה", waiting: "ממתינה",
    in_progress: "פועלת", completed: "הסתיימה"
  };
  const conclusionText = {
    success: "הצלחה", failure: "נכשלה", cancelled: "בוטלה",
    skipped: "דולגה", timed_out: "תם הזמן", action_required: "נדרשת פעולה"
  };

  function safeDate(value) {
    if (!value) return "מועד לא ידוע";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "מועד לא ידוע" : date.toLocaleString("he-IL");
  }

  function make(tag, className, value) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = value;
    return node;
  }

  function runStatus(run) {
    if (run.status !== "completed") return stateText[run.status] || run.status || "לא ידוע";
    return conclusionText[run.conclusion] || run.conclusion || "הסתיימה";
  }

  function statusClass(run) {
    if (run.status !== "completed") return run.status || "";
    if (run.conclusion === "success") return "success";
    if (["failure", "timed_out", "action_required"].includes(run.conclusion)) return "failure";
    return "";
  }

  async function loadRuns() {
    const list = $("runs-list");
    if (!list) return;
    list.replaceChildren(make("p", "empty", "טוען ריצות אחרונות מ־GitHub…"));
    try {
      const response = await fetch(API + "/actions/runs?per_page=12", {
        headers: { Accept: "application/vnd.github+json" },
        cache: "no-store"
      });
      if (!response.ok) throw new Error(response.status === 403
        ? "GitHub הגביל זמנית את מספר הבקשות. אפשר לפתוח את כל הריצות בקישור למעלה."
        : "לא ניתן לטעון ריצות כרגע (" + response.status + ").");
      const data = await response.json();
      const runs = Array.isArray(data.workflow_runs) ? data.workflow_runs : [];
      const active = runs.filter(run => run.status !== "completed").length;
      $("metric-runs").textContent = String(runs.length);
      $("metric-active").textContent = String(active);
      if (runs.length) {
        $("metric-latest").textContent = runStatus(runs[0]);
        $("metric-latest-meta").textContent = safeDate(runs[0].updated_at || runs[0].created_at);
      } else {
        $("metric-latest").textContent = "אין ריצות";
        $("metric-latest-meta").textContent = "עדיין לא הופעלו תהליכים";
      }
      $("activity-summary").textContent = "מוצגות " + runs.length + " ריצות אחרונות מתוך GitHub Actions.";
      list.replaceChildren();
      if (!runs.length) {
        list.append(make("p", "empty", "עדיין לא נמצאו ריצות במאגר."));
        return;
      }
      for (const run of runs) {
        const row = make("article", "run");
        const main = make("div", "run-main");
        const title = make("div", "run-title", run.name || run.path || "GitHub Actions");
        const meta = make("div", "run-meta", "#" + run.run_number + " · " + safeDate(run.created_at) + " · " + (run.event || "event"));
        main.append(title, meta);
        const actions = make("div", "run-actions");
        actions.append(make("span", "state " + statusClass(run), runStatus(run)));
        const link = make("a", "btn btn-outline", "פתיחת ריצה ↗");
        link.href = run.html_url;
        link.target = "_blank";
        link.rel = "noreferrer";
        actions.append(link);
        row.append(main, actions);
        list.append(row);
      }
    } catch (error) {
      $("metric-runs").textContent = "—";
      $("metric-active").textContent = "—";
      $("metric-latest").textContent = "לא זמין";
      $("metric-latest-meta").textContent = "אפשר לעבור ל־GitHub";
      $("activity-summary").textContent = error.message;
      list.replaceChildren(make("p", "empty", error.message));
    }
  }

  function initNavigation() {
    const links = Array.from(document.querySelectorAll(".nav-link"));
    const update = () => {
      const current = location.hash || "#home";
      links.forEach(link => link.classList.toggle("active", link.getAttribute("href") === current));
    };
    window.addEventListener("hashchange", update);
    update();
  }

  document.addEventListener("DOMContentLoaded", () => {
    initNavigation();
    initDashboardRunner();
    $("activity-refresh").addEventListener("click", loadRuns);
    loadRuns();
    window.setInterval(loadRuns, 60000);
  });

  const workflowTitles = {
    "train.yml": "סריקת מקור מידע",
    "ingest-text.yml": "קליטת טקסט",
    "pretrain.yml": "אימון שפה בסיסי",
    "chat-tuning.yml": "התאמת שיחה",
    "evaluate.yml": "הערכת מודל",
    "experiments.yml": "השוואת תצורות",
    "drive-audit.yml": "בדיקת Google Drive"
  };

  function value(id) {
    return $(id).value.trim();
  }

  function checked(id) {
    return $(id).checked;
  }

  function setVisibleWorkflowFields(workflow) {
    document.querySelectorAll("[data-workflow-fields]").forEach(fieldset => {
      const visible = fieldset.dataset.workflowFields === workflow;
      fieldset.hidden = !visible;
      fieldset.disabled = !visible;
    });
  }

  function collectDashboardInputs(workflow) {
    switch (workflow) {
      case "train.yml":
        if (!checked("source-rights")) throw new Error("יש לאשר זכויות שימוש במקור.");
        return {
          source_url: value("source-url"),
          source_kind: value("source-kind"),
          license_ack: "yes"
        };
      case "ingest-text.yml":
        if (!value("ingest-text")) throw new Error("יש להדביק טקסט לפני שליחת הבקשה.");
        if (!checked("ingest-rights")) throw new Error("יש לאשר זכויות שימוש בטקסט.");
        return { text_content: value("ingest-text"), license_ack: "yes" };
      case "pretrain.yml":
        if (!checked("pre-approved")) throw new Error("יש לאשר את זכויות השימוש ואת תוכן הקורפוס.");
        return {
          corpus_path: value("pre-corpus"),
          data_approved: "yes",
          steps: value("pre-steps"),
          batch_size: value("pre-batch"),
          gradient_accumulation_steps: value("pre-grad"),
          mixed_precision: value("pre-precision"),
          module_id: value("pre-module-id"),
          module_name: value("pre-module-name"),
          context_length: value("pre-context"),
          d_model: value("pre-width"),
          layers: value("pre-layers"),
          heads: value("pre-heads")
        };
      case "chat-tuning.yml":
        if (!value("chat-jsonl")) throw new Error("יש להוסיף דוגמאות JSONL לפני שליחת הבקשה.");
        if (!checked("chat-approved")) throw new Error("יש לאשר זכויות שימוש בדוגמאות השיחה.");
        return {
          chat_jsonl: value("chat-jsonl"),
          steps: value("chat-steps"),
          batch_size: value("chat-batch"),
          module_id: value("chat-module-id"),
          module_name: value("chat-module-name"),
          data_approved: "yes"
        };
      case "experiments.yml":
        if (!checked("exp-approved")) throw new Error("יש לאשר את זכויות השימוש ואת הקורפוס.");
        return {
          data_approved: "yes",
          steps: value("exp-steps"),
          max_preset: value("exp-preset")
        };
      case "evaluate.yml":
      case "drive-audit.yml":
        return {};
      default:
        throw new Error("נבחר תהליך שאינו מוכר.");
    }
  }

  function encodeBase64Utf8(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  }

  function submitDashboardRequest(event) {
    event.preventDefault();
    const status = $("dashboard-form-status");
    const button = event.currentTarget.querySelector('button[type="submit"]');
    status.classList.remove("error");
    try {
      const workflow = value("dashboard-workflow");
      const inputs = collectDashboardInputs(workflow);
      const request = {
        version: 1,
        requested_by: "avtsye",
        workflow,
        inputs
      };
      const payload = encodeBase64Utf8(JSON.stringify(request));
      const title = "[IvritLM dashboard] " + workflowTitles[workflow];
      const body = [
        "בקשת הפעלה שנוצרה מתוך אתר הניהול של IvritLM.",
        "",
        "לאחר שליחת Issue זה, GitHub יבדוק שהמגיש הוא בעל המאגר ויפעיל את התהליך המתאים.",
        "",
        "<!-- IVRITLM_DASHBOARD_REQUEST:" + payload + " -->"
      ].join("\n");
      const params = new URLSearchParams({ title, body });
      const url = "https://github.com/avtsye/IvritLM/issues/new?" + params.toString();
      if (url.length > 7500) {
        throw new Error("הנתונים ארוכים מדי לקישור GitHub. קצר את הטקסט או פצל אותו למספר בקשות.");
      }
      const link = document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      document.body.append(link);
      link.click();
      link.remove();
      status.textContent = "נפתח טופס GitHub ממולא. אשר אותו בלחיצה על Submit new issue; לאחר מכן הריצה תתחיל אוטומטית.";
      button.disabled = false;
    } catch (error) {
      status.textContent = error.message;
      status.classList.add("error");
    }
  }

  function initDashboardRunner() {
    const selector = $("dashboard-workflow");
    const form = $("dashboard-request-form");
    if (!selector || !form) return;
    setVisibleWorkflowFields(selector.value);
    selector.addEventListener("change", () => setVisibleWorkflowFields(selector.value));
    form.addEventListener("submit", submitDashboardRequest);
  }


})();