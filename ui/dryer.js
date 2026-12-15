// ---------------------------------------------------------------------------
// Viewport fix for phones.
//
// ESPHome's web_server v2 index shell has no <meta name="viewport">: the
// stock ESPHome dashboard injects that tag from its own JavaScript, and this
// custom dashboard replaces it. Without the tag iOS Safari falls back to a
// 980 px wide layout viewport and scales the whole page down, so the
// dashboard renders tiny inside a narrow column on a phone.
//
// Two steps: inject the tag for browsers that honour it, and when the
// browser still uses the wide fallback viewport, zoom the page back to the
// real screen width so the layout matches a native mobile viewport.
// ---------------------------------------------------------------------------
(() => {
  const meta = document.createElement("meta");
  meta.name = "viewport";
  meta.content = "width=device-width, initial-scale=1";
  document.head.appendChild(meta);

  let lastK = 0;
  const fit = () => {
    const layout = window.innerWidth;                       // 980 px when the meta tag is ignored
    const screen = window.visualViewport ? window.visualViewport.width : layout;
    const k = layout >= 900 && screen > 0 ? layout / screen : 1;
    if (Math.abs(k - lastK) < 0.02) return;                  // ignore pinch-zoom jitter
    lastK = k;
    const root = document.documentElement;
    root.classList.toggle("zoomed", k > 1.15);
    if (k > 1.15) root.style.setProperty("--k", k.toFixed(4));
    else root.style.removeProperty("--k");
  };
  fit();
  setTimeout(fit, 150);                                      // re-check once the meta tag took effect
  addEventListener("resize", () => setTimeout(fit, 80));
})();

const $ = (id) => document.getElementById(id);

const S = {
  temp: null, hum: null, ntc: null, bme: null, duty: null, left: null,
  target: null, hours: null, rh: null, fan: null, fanset: null, manual: null,
  mode: "Timer", fault: "", status: "IDLE", uptime: null, wifi: null,
};

document.body.insertAdjacentHTML("afterbegin", `
<header>
  <svg class="mark" viewBox="0 0 76 65" aria-hidden="true">
    <defs><linearGradient id="vg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0070f3"/><stop offset=".5" stop-color="#7928ca"/><stop offset="1" stop-color="#ff0080"/>
    </linearGradient></defs>
    <path d="M37.5 0 75 65H0Z" fill="url(#vg)"/>
  </svg>
  <div class="brand">Air Dryer <span>/ spacepi</span></div>
  <div class="status"><i class="dot" id="dot"></i><span id="conn">connecting</span></div>
</header>
<main>
  <p class="eyebrow">Creality SpacePi &middot; CYD 2.8 &middot; ESPHome</p>
  <h1><em>Filament dryer</em></h1>
  <div class="faultbar" id="faultbar"></div>
  <section class="grid hero">
    <div class="card">
      <div class="label"><span>Chamber</span><span id="ntcchip"></span></div>
      <div class="pm"><b id="temp">--</b><i>&deg;C</i></div>
      <div class="band" id="band">idle</div>
    </div>
    <div class="card hero-right">
      <div class="label"><span>Heater</span><span id="modechip"></span></div>
      <div class="pm"><b id="duty">--</b><i>%</i></div>
      <div class="bar"><i id="dutybar"></i></div>
      <div class="meta"><span id="left">--</span><span id="fanmeta">fan --</span></div>
    </div>
  </section>
  <section class="grid stats">
    <div class="card stat"><div class="label">Humidity</div><b><span id="hum">--</span><small>%</small></b></div>
    <div class="card stat"><div class="label">BME280</div><b><span id="bmecard">--</span><small>&deg;C</small></b></div>
    <div class="card stat"><div class="label">Fan</div><b><span id="fan">--</span><small>%</small></b></div>
    <div class="card stat"><div class="label">Time left</div><b><span id="leftcard">--</span><small>min</small></b></div>
  </section>
  <section class="card modes">
    <div class="label"><span>Mode</span><span id="modestate">--</span></div>
    <div class="seg" id="modes">
      <button type="button" data-mode="Timer">Timer</button>
      <button type="button" data-mode="Humidity">Humidity</button>
      <button type="button" data-mode="Manual">Manual</button>
    </div>
  </section>
  <section class="grid rows">
    <div class="card">
      <div class="row"><div><span>Target temp</span><code>35 - 55 &deg;C</code></div>
        <div class="stepper"><button id="t-">-</button><output id="to">--</output><button id="t+">+</button></div></div>
      <div class="row"><div><span>Duration</span><code>timer mode</code></div>
        <div class="stepper"><button id="h-">-</button><output id="ho">--</output><button id="h+">+</button></div></div>
      <div class="row"><div><span>Target RH</span><code>humidity mode</code></div>
        <div class="stepper"><button id="r-">-</button><output id="ro">--</output><button id="r+">+</button></div></div>
    </div>
    <div class="card">
      <div class="label"><span>Fan</span><span id="fanlabel"></span></div>
      <div class="sliderrow"><input type="range" id="fanslider" min="0" max="100" step="5" value="50"><output id="fanout">--</output></div>
      <div class="actions">
        <button class="btn primary" id="start">Start</button>
        <button class="btn danger" id="stop">Stop</button>
      </div>
      <details class="manual">
        <summary>Manual heat</summary>
        <div class="sliderrow"><input type="range" id="manual" min="0" max="25" step="1" value="0"><output id="manualout">0%</output></div>
        <p class="warnline">Capped at 25 %. Auto-off after 10 min. Still cuts at 58 &deg;C.</p>
      </details>
    </div>
  </section>
  <section class="card system">
    <div class="label"><span>System</span><span id="swifi"></span></div>
    <div class="row"><div><span>Status</span></div><b id="sysstate">--</b></div>
    <div class="row"><div><span>Uptime</span></div><b id="uptime">--</b></div>
    <div class="row"><div><span>Wi-Fi signal</span></div><b id="wifi">--</b></div>
    <div class="row"><div><span>Fault</span></div><b id="fault">--</b></div>
  </section>
</main>
<footer><span>SpacePi ESPHome</span><span>web_server v2</span></footer>
<div class="toast" id="toast"></div>
`);

const el = {};
for (const id of ["dot","conn","temp","band","duty","dutybar","ntcchip","modechip","left","fanmeta",
  "hum","bmecard","fan","leftcard","modestate","to","ho","ro","fanslider","fanout","fanlabel",
  "manual","manualout","start","stop","sysstate","uptime","wifi","fault","swifi","faultbar","toast"]) el[id] = $(id);
el.modes = $("modes");

const enc = (p) => p.replace(/ /g, "%20");

let toastTimer = 0;
function toast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove("show"), 1800);
}

async function post(path, note) {
  try {
    const r = await fetch(path, { method: "POST", body: "", cache: "no-store" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    if (note) toast(note);
    return true;
  } catch (e) {
    toast("failed: " + e.message);
    return false;
  }
}

const numSet = (name, v) => post("/number/" + enc(name) + "/set?value=" + encodeURIComponent(v));
const selSet = (v) => post("/select/Mode/set?option=" + encodeURIComponent(v));

function setConn(up) {
  el.dot.className = "dot" + (up === true ? " up" : up === false ? " down" : "");
  el.conn.textContent = up === true ? "online" : up === false ? "offline" : "connecting";
}

function fmtUptime(sec) {
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  if (d) return d + "d " + h + "h";
  if (h) return h + "h " + m + "m";
  return m + "m";
}

function paint() {
  el.temp.textContent = S.temp === null ? "--" : S.temp.toFixed(1);
  el.hum.textContent = S.hum === null ? "--" : Math.round(S.hum);
  el.bmecard.textContent = S.bme === null ? "--" : S.bme.toFixed(1);
  el.duty.textContent = S.duty === null ? "--" : Math.round(S.duty);
  el.dutybar.style.width = (S.duty || 0) + "%";
  el.fan.textContent = S.fan === null ? "--" : Math.round(S.fan);
  el.fanmeta.textContent = "fan " + (S.fan === null ? "--" : Math.round(S.fan)) + "%";
  el.left.textContent = S.status === "DRYING" && S.left !== null ? Math.round(S.left) + " min left" : S.status;
  el.leftcard.textContent = S.left === null ? "--" : Math.round(S.left);
  const ntcBad = S.ntc === null || S.ntc > 120 || S.ntc < -20;
  el.ntcchip.textContent = ntcBad ? "bme only" : "ntc " + S.ntc.toFixed(1) + "C";
  el.ntcchip.className = ntcBad ? "warn" : "";
  el.modechip.textContent = S.mode;
  el.modestate.textContent = S.mode;
  for (const b of el.modes.children) b.classList.toggle("on", b.dataset.mode === S.mode);
  el.band.textContent = S.status.toLowerCase();
  el.band.className = "band " + (/FAULT|OVERHEAT/.test(S.status) ? "bad" : S.status === "DRYING" || S.status === "MANUAL" ? "" : "warn");
  el.to.textContent = S.target === null ? "--" : Math.round(S.target) + " C";
  el.ho.textContent = S.hours === null ? "--" : S.hours + " h";
  el.ro.textContent = S.rh === null ? "--" : Math.round(S.rh) + " %";
  el.fanout.textContent = Math.round(el.fanslider.value) + "%";
  el.fanlabel.textContent = Math.round(el.fanslider.value) + "%";
  el.manualout.textContent = el.manual.value + "%";
  el.fanout.textContent = el.fanslider.value + "%";
  el.fault.textContent = S.fault || "--";
  el.faultbar.textContent = S.fault ? "FAULT: " + S.fault : "";
  el.faultbar.classList.toggle("show", !!S.fault);
  el.start.dataset.on = S.status === "DRYING" || S.status === "MANUAL" ? "true" : "false";
  el.uptime.textContent = S.uptime === null ? "--" : fmtUptime(S.uptime);
  el.wifi.textContent = S.wifi === null ? "--" : Math.round(S.wifi) + " dBm";
  el.swifi.textContent = S.wifi === null ? "" : Math.round(S.wifi) + " dBm";
  el.sysstate.textContent = S.status;
  paintFill(el.fanslider);
  paintFill(el.manual);
}

function paintFill(input) {
  const min = +input.min, max = +input.max, v = +input.value;
  input.style.setProperty("--fill", ((v - min) / (max - min)) * 100 + "%");
}

function apply(d) {
  const v = d.value;
  switch (d.id) {
    case "sensor/Temperature": S.bme = num(v); break;
    case "sensor/Humidity": S.hum = num(v); break;
    case "sensor/Chamber Temp": S.temp = num(v); break;
    case "sensor/Chamber NTC": S.ntc = num(v); break;
    case "sensor/Heater Duty": S.duty = num(v); break;
    case "sensor/Time Left": S.left = num(v); break;
    case "sensor/WiFi Signal": S.wifi = num(v); break;
    case "sensor/Uptime": S.uptime = num(v); break;
    case "number/Target Temp": S.target = num(v); break;
    case "number/Target Hours": S.hours = num(v); break;
    case "number/Target Humidity": S.rh = num(v); break;
    case "sensor/Fan Output": S.fan = num(v); break;
    case "number/Fan Speed":
      S.fanset = num(v);
      if (S.fanset !== null) el.fanslider.value = S.fanset;
      break;
    case "number/Manual Duty":
      S.manual = num(v);
      if (S.manual !== null) el.manual.value = S.manual;
      break;
    case "select/Mode": if (v) S.mode = v; break;
    case "text_sensor/Fault": S.fault = v || ""; break;
    case "text_sensor/Status": if (v) S.status = v; break;
    default: return;
  }
  paint();
}

const num = (v) => (isFinite(parseFloat(v)) ? parseFloat(v) : null);

const POLL = [
  "sensor/Temperature", "sensor/Humidity", "sensor/Chamber%20Temp", "sensor/Chamber%20NTC", "sensor/Heater%20Duty",
  "sensor/Fan%20Output",
  "sensor/Time%20Left", "sensor/WiFi%20Signal", "sensor/Uptime",
  "number/Target%20Temp", "number/Target%20Hours", "number/Target%20Humidity",
  "number/Fan%20Speed", "number/Manual%20Duty",
  "select/Mode", "text_sensor/Fault", "text_sensor/Status",
];

async function refreshAll() {
  for (const name of POLL) {
    try {
      const r = await fetch("/" + name, { cache: "no-store" });
      if (r.ok) apply(await r.json());
    } catch (_) { return; }
  }
}

let es = null, lastEvent = 0;

function connect() {
  if (es) es.close();
  es = new EventSource("/events");
  es.onopen = () => { lastEvent = Date.now(); setConn(true); };
  es.onerror = () => {
    if (es.readyState === 2) { setConn(false); setTimeout(connect, 30000); }
  };
  es.addEventListener("ping", (e) => {
    lastEvent = Date.now();
    setConn(true);
    try {
      const d = JSON.parse(e.data);
      if (d.title) document.title = d.title;
      if (d.uptime !== undefined) S.uptime = d.uptime;
    } catch (_) {}
  });
  es.addEventListener("state", (e) => {
    lastEvent = Date.now();
    try { apply(JSON.parse(e.data)); } catch (_) {}
  });
}

document.getElementById("t-").addEventListener("click", () => adjust("target", "Target Temp", -1, 35, 55));
document.getElementById("t+").addEventListener("click", () => adjust("target", "Target Temp", 1, 35, 55));
document.getElementById("h-").addEventListener("click", () => adjust("hours", "Target Hours", -0.5, 0.5, 24));
document.getElementById("h+").addEventListener("click", () => adjust("hours", "Target Hours", 0.5, 0.5, 24));
document.getElementById("r-").addEventListener("click", () => adjust("rh", "Target Humidity", -1, 5, 80));
document.getElementById("r+").addEventListener("click", () => adjust("rh", "Target Humidity", 1, 5, 80));

function adjust(key, name, dir, min, max) {
  let v = S[key];
  if (v === null || v === undefined) v = (min + max) / 2;
  v = Math.min(max, Math.max(min, v + dir));
  S[key] = v;
  paint();
  numSet(name, v);
}

for (const b of el.modes.children) {
  b.addEventListener("click", () => {
    S.mode = b.dataset.mode;
    paint();
    selSet(S.mode).then(() => toast("mode: " + S.mode.toLowerCase()));
  });
}

el.fanslider.addEventListener("input", () => { paintFill(el.fanslider); el.fanout.textContent = el.fanslider.value + "%"; });
el.fanslider.addEventListener("change", () => numSet("Fan Speed", +el.fanslider.value));
el.manual.addEventListener("input", () => { paintFill(el.manual); el.manualout.textContent = el.manual.value + "%"; });
el.manual.addEventListener("change", () => numSet("Manual Duty", +el.manual.value));

el.start.addEventListener("click", () => post("/button/Start/press", "start"));
el.stop.addEventListener("click", () => post("/button/Stop/press", "stop"));

setInterval(() => {
  if (lastEvent && Date.now() - lastEvent > 30000) setConn(false);
}, 10000);

paint();
connect();
refreshAll();
setInterval(refreshAll, 5000);