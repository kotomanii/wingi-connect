export type ScriptableWidgetTheme = 'dark' | 'light' | 'auto';

export function buildScriptableWidgetCode(
  baseUrl: string,
  token: string,
  theme: ScriptableWidgetTheme = 'dark'
): string {
  const cleanUrl = (baseUrl || '').trim().replace(/\/+$/, '');
  const safeToken = (token || 'PASTE_YOUR_WIDGET_API_TOKEN_HERE').trim();
  const safeTheme: ScriptableWidgetTheme = theme === 'light' || theme === 'auto' ? theme : 'dark';

  return `// Wingi Connect — iPhone Home Screen Widget (Scriptable)
// Shows: Dashboard KPIs, Alerts/Notifications, Daily Tasks & Recent Chats
// Works in Small, Medium, and Large Home Screen widget sizes.

const BASE_URL = ${JSON.stringify(cleanUrl)};
const WIDGET_TOKEN = ${JSON.stringify(safeToken)};
const WIDGET_THEME = ${JSON.stringify(safeTheme)};

const API_URL = BASE_URL + "/api/widget-summary";

function pickColor(darkHex, lightHex, alpha) {
  const d = alpha !== undefined ? new Color(darkHex, alpha) : new Color(darkHex);
  const l = alpha !== undefined ? new Color(lightHex, alpha) : new Color(lightHex);
  if (WIDGET_THEME === "light") return l;
  if (WIDGET_THEME === "auto") return Color.dynamic(l, d);
  return d;
}

function toText(val, fallback) {
  if (val === null || val === undefined) return fallback || "";
  if (typeof val === "string") return val;
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  if (typeof val === "object") {
    if (typeof val.message === "string" && val.message.trim()) return val.message.trim();
    if (typeof val.error === "string" && val.error.trim()) return val.error.trim();
    try {
      return JSON.stringify(val).slice(0, 140);
    } catch (e) {
      return fallback || "Unexpected error";
    }
  }
  return fallback || "";
}

async function fetchSummary() {
  const req = new Request(API_URL);
  req.method = "GET";
  req.timeoutInterval = 12;
  req.headers = {
    "Authorization": "Bearer " + WIDGET_TOKEN,
    "Accept": "application/json"
  };
  const raw = await req.loadString();
  const status = (req.response && req.response.statusCode) || 0;
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    if (status === 401 || status === 403 || /<!doctype html|<html/i.test(raw || "")) {
      return { error: "Could not reach JSON feed. Make sure BASE_URL is https://wingico.com and your latest version is published there." };
    }
    return { error: "Server returned HTTP " + status + " (non-JSON response)." };
  }
  if (status >= 400) {
    return { error: toText(parsed && (parsed.error || parsed.message || parsed), "Request failed (HTTP " + status + ").") };
  }
  return parsed;
}

function fmtAed(val) {
  const n = Number(val) || 0;
  if (n >= 100000) return (n / 1000).toFixed(0) + "k";
  if (n >= 10000) return (n / 1000).toFixed(1) + "k";
  return Math.round(n).toLocaleString();
}

function addStatTile(row, label, value, colorHex) {
  const box = row.addStack();
  box.layoutVertically();
  box.backgroundColor = pickColor("#1e293b", "#e2e8f0", 0.72);
  box.cornerRadius = 10;
  box.setPadding(6, 8, 6, 8);
  box.size = new Size(0, 42);

  const valText = box.addText(toText(value, "0"));
  valText.font = Font.boldSystemFont(13);
  valText.textColor = new Color(colorHex || (WIDGET_THEME === "light" ? "#0f172a" : "#f8fafc"));
  valText.minimumScaleFactor = 0.7;
  valText.lineLimit = 1;

  const lblText = box.addText(toText(label, ""));
  lblText.font = Font.mediumSystemFont(9);
  lblText.textColor = pickColor("#94a3b8", "#475569");
  lblText.lineLimit = 1;
  return box;
}

function priorityColor(priority, overdue) {
  if (overdue || priority === "urgent") return "#fb7185";
  if (priority === "high") return "#fbbf24";
  return "#2dd4bf";
}

function buildErrorWidget(message) {
  const w = new ListWidget();
  w.backgroundColor = new Color("#0f172a");
  w.setPadding(14, 14, 14, 14);
  const t = w.addText("Wingi Connect");
  t.font = Font.boldSystemFont(13);
  t.textColor = new Color("#2dd4bf");
  w.addSpacer(6);
  const m = w.addText(toText(message, "Could not load widget data."));
  m.font = Font.regularSystemFont(11);
  m.textColor = new Color("#e2e8f0");
  m.minimumScaleFactor = 0.75;
  w.url = BASE_URL;
  return w;
}

async function createWidget() {
  let data;
  try {
    data = await fetchSummary();
  } catch (err) {
    return buildErrorWidget("Could not refresh Wingi Connect. Check connection and URL.");
  }

  if (!data || data.error || !data.tasks || !data.dashboard || !data.alerts || !data.chats) {
    return buildErrorWidget(toText(data && data.error, "Unauthorized or unavailable."));
  }

  const family = config.widgetFamily || "medium";
  const w = new ListWidget();
  w.url = BASE_URL;
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);

  const bg = new LinearGradient();
  bg.locations = [0, 1];
  bg.colors = WIDGET_THEME === "light"
    ? [new Color("#f8fafc"), new Color("#eef2f6")]
    : WIDGET_THEME === "auto"
      ? [pickColor("#0b1220", "#f8fafc"), pickColor("#111b2e", "#eef2f6")]
      : [new Color("#0b1220"), new Color("#111b2e")];
  w.backgroundGradient = bg;
  w.setPadding(12, 14, 12, 14);

  // Header
  const header = w.addStack();
  header.layoutHorizontally();
  header.centerAlignContent();

  const brand = header.addText("WINGI CONNECT");
  brand.font = Font.heavySystemFont(11);
  brand.textColor = new Color("#2dd4bf");

  header.addSpacer();

  const alertTotal = Number(data.alerts.total) || 0;
  if (alertTotal > 0) {
    const badge = header.addStack();
    badge.backgroundColor = new Color("#e11d48");
    badge.cornerRadius = 8;
    badge.setPadding(2, 6, 2, 6);
    const bt = badge.addText(alertTotal + " alerts");
    bt.font = Font.boldSystemFont(9);
    bt.textColor = Color.white();
  }

  w.addSpacer(8);

  if (family === "small") {
    // Compact KPI view
    const row1 = w.addStack();
    row1.spacing = 6;
    addStatTile(row1, "Tasks", data.tasks.pendingCount, data.tasks.overdueCount > 0 ? "#fb7185" : "#2dd4bf");
    addStatTile(row1, "Visits", data.dashboard.visitsThisMonth, "#38bdf8");
    w.addSpacer(6);
    const row2 = w.addStack();
    row2.spacing = 6;
    addStatTile(row2, "Clients", data.dashboard.activeClients, "#f8fafc");
    addStatTile(row2, "AED In", fmtAed(data.dashboard.monthCollectedAed), "#34d399");
    w.addSpacer(6);
    const firstChat = data.chats.recent && data.chats.recent[0];
    const foot = w.addText(firstChat ? (toText(firstChat.sender, "Team") + ": " + toText(firstChat.text, "")) : "All clear");
    foot.font = Font.regularSystemFont(9);
    foot.textColor = new Color("#cbd5e1");
    foot.lineLimit = 1;
    return w;
  }

  // Dashboard Row (Medium & Large)
  const kpiRow = w.addStack();
  kpiRow.spacing = 6;
  addStatTile(kpiRow, "Clients", data.dashboard.activeClients, "#f8fafc");
  addStatTile(kpiRow, "Visits", data.dashboard.visitsThisMonth, "#38bdf8");
  addStatTile(kpiRow, "Collected", "AED " + fmtAed(data.dashboard.monthCollectedAed), "#34d399");
  addStatTile(kpiRow, "Due", "AED " + fmtAed(data.dashboard.monthOutstandingAed), "#fbbf24");

  w.addSpacer(8);

  if (family === "medium") {
    const cols = w.addStack();
    cols.layoutHorizontally();
    cols.spacing = 10;

    // Left: Daily Tasks
    const taskCol = cols.addStack();
    taskCol.layoutVertically();
    taskCol.spacing = 3;
    const th = taskCol.addText("TASKS (" + (Number(data.tasks.pendingCount) || 0) + ")");
    th.font = Font.boldSystemFont(9);
    th.textColor = new Color("#94a3b8");

    const tasks = (Array.isArray(data.tasks.topTasks) ? data.tasks.topTasks : []).slice(0, 2);
    if (tasks.length === 0) {
      const none = taskCol.addText("All tasks done");
      none.font = Font.regularSystemFont(10);
      none.textColor = new Color("#34d399");
    } else {
      for (const task of tasks) {
        const line = taskCol.addStack();
        line.centerAlignContent();
        line.spacing = 4;
        const dot = line.addText("●");
        dot.font = Font.systemFont(8);
        dot.textColor = new Color(priorityColor(task.priority, task.overdue));
        const tt = line.addText(toText(task.title, "Task"));
        tt.font = Font.mediumSystemFont(10);
        tt.textColor = new Color("#f1f5f9");
        tt.lineLimit = 1;
      }
    }

    cols.addSpacer();

    // Right: Latest Chats
    const chatCol = cols.addStack();
    chatCol.layoutVertically();
    chatCol.spacing = 3;
    const ch = chatCol.addText("CHATS");
    ch.font = Font.boldSystemFont(9);
    ch.textColor = new Color("#94a3b8");

    const chats = (Array.isArray(data.chats.recent) ? data.chats.recent : []).slice(0, 2);
    if (chats.length === 0) {
      const none = chatCol.addText("No messages");
      none.font = Font.regularSystemFont(10);
      none.textColor = new Color("#64748b");
    } else {
      for (const c of chats) {
        const ct = chatCol.addText(toText(c.sender, "Team") + ": " + toText(c.text, ""));
        ct.font = Font.regularSystemFont(10);
        ct.textColor = new Color("#cbd5e1");
        ct.lineLimit = 1;
      }
    }

    return w;
  }

  // Large Widget: Alerts + Tasks + Chats
  const topAlertHeadline = toText(data.alerts.topAlert, "");
  const alertLine = w.addText(
    (topAlertHeadline ? topAlertHeadline + " · " : "") +
    (Number(data.alerts.pendingRequests) || 0) + " req · " +
    (Number(data.alerts.openIncidents) || 0) + " inc · " +
    (Number(data.alerts.overdueInvoices) || 0) + " due"
  );
  alertLine.font = Font.mediumSystemFont(10);
  alertLine.textColor = pickColor("#cbd5e1", "#334155");
  alertLine.lineLimit = 1;

  w.addSpacer(8);

  const th = w.addText(
    "DAILY TASKS (" +
    (Number(data.tasks.todayDone) || 0) + "/" +
    (Number(data.tasks.todayTotal) || 0) + " today · " +
    (Number(data.tasks.overdueCount) || 0) + " overdue)"
  );
  th.font = Font.boldSystemFont(9);
  th.textColor = new Color("#94a3b8");
  w.addSpacer(4);

  const tasks = (Array.isArray(data.tasks.topTasks) ? data.tasks.topTasks : []).slice(0, 4);
  if (tasks.length === 0) {
    const none = w.addText("All tasks completed");
    none.font = Font.regularSystemFont(11);
    none.textColor = new Color("#34d399");
  } else {
    for (const task of tasks) {
      const row = w.addStack();
      row.centerAlignContent();
      row.spacing = 6;
      const dot = row.addText("●");
      dot.font = Font.systemFont(9);
      dot.textColor = new Color(priorityColor(task.priority, task.overdue));
      const tt = row.addText(toText(task.title, "Task"));
      tt.font = Font.mediumSystemFont(11);
      tt.textColor = new Color("#f8fafc");
      tt.lineLimit = 1;
      row.addSpacer();
      const dueLabel = toText(task.dueTime, "") || toText(task.dueDate, "").slice(5);
      const dt = row.addText(dueLabel);
      dt.font = Font.regularSystemFont(9);
      dt.textColor = new Color(task.overdue ? "#fb7185" : "#64748b");
    }
  }

  w.addSpacer(10);

  const ch = w.addText("RECENT CHATS");
  ch.font = Font.boldSystemFont(9);
  ch.textColor = new Color("#94a3b8");
  w.addSpacer(4);

  const chats = (Array.isArray(data.chats.recent) ? data.chats.recent : []).slice(0, 3);
  if (chats.length === 0) {
    const none = w.addText("No recent chats");
    none.font = Font.regularSystemFont(11);
    none.textColor = new Color("#64748b");
  } else {
    for (const c of chats) {
      const row = w.addStack();
      row.centerAlignContent();
      row.spacing = 4;
      const ct = row.addText(toText(c.sender, "Team") + ": " + toText(c.text, ""));
      ct.font = Font.regularSystemFont(11);
      ct.textColor = new Color("#e2e8f0");
      ct.lineLimit = 1;
      row.addSpacer();
      const timeStr = toText(c.time, "");
      if (timeStr) {
        const tm = row.addText(timeStr);
        tm.font = Font.regularSystemFont(9);
        tm.textColor = new Color("#64748b");
      }
    }
  }

  w.addSpacer();
  const updated = w.addText("Updated " + new Date(data.updatedAt || Date.now()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
  updated.font = Font.regularSystemFont(9);
  updated.textColor = new Color("#64748b");

  return w;
}

const widget = await createWidget();
if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  await widget.presentMedium();
}
Script.complete();
`;
}
