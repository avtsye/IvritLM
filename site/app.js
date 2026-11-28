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
    $("activity-refresh").addEventListener("click", loadRuns);
    loadRuns();
    window.setInterval(loadRuns, 60000);
  });
})();