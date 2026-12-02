/* Creator Management System — Web App */
const app = document.getElementById("app");
const state = { me: null, current: "", data: {} };

/* ---------------- utilities ---------------- */
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const e = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => "฿" + Number(n || 0).toLocaleString("th-TH", { maximumFractionDigits: 2 });
const fdate = (v) => {
  if (!v) return "—";
  const d = new Date(String(v).length <= 10 ? v + "T00:00:00" : v);
  if (isNaN(d)) return "—";
  return d.toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" });
};
const fdatetime = (v) => {
  if (!v) return "—";
  const d = new Date(v);
  if (isNaN(d)) return "—";
  return d.toLocaleString("th-TH", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};
const dateInput = (v) => (v ? String(v).slice(0, 10) : "");
const dtInput = (v) => (v ? String(v).slice(0, 16) : "");

const formatCommission = (c) => {
  const val = Number(c.commission_value || 0);
  const rate = Number(c.commission_rate || (c.commission_type === "commission" ? val : 5));
  if (c.commission_type === "commission") return `ค่าคอม ${rate}%`;
  if (c.commission_type === "mixed") return `เหมาจ่าย ${money(val)}/คลิป + คอม ${rate}%`;
  return `เหมาจ่าย ${money(val)}/คลิป`;
};

const PAYOUT_TYPE_LABEL = {
  flat: "เหมาจ่าย",
  commission: "ค่าคอมมิชชัน",
  mixed: "เหมาจ่าย + คอม",
  bonus: "โบนัสพิเศษ",
  adjustment: "ปรับปรุงยอด",
};

async function api(path, opts = {}) {
  const init = { method: opts.method || "GET", headers: {}, credentials: "same-origin" };
  if (opts.body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(opts.body);
  }
  const res = await fetch(path, init);
  let data = null;
  try { data = await res.json(); } catch { data = {}; }
  if (res.status === 401) {
    state.me = null;
    if (!location.hash.startsWith("#/login")) location.hash = "#/login";
    throw new Error(data.error || "กรุณาเข้าสู่ระบบ");
  }
  if (!res.ok) throw new Error(data.error || "เกิดข้อผิดพลาด");
  return data;
}

function uploadFile(file, kind, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/upload?kind=${encodeURIComponent(kind)}`);
    xhr.setRequestHeader("X-File-Name", encodeURIComponent(file.name));
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) onProgress(Math.round((ev.loaded / ev.total) * 100));
    };
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status >= 400) reject(new Error(data.error || "อัปโหลดไม่สำเร็จ"));
      else resolve(data);
    };
    xhr.onerror = () => reject(new Error("การเชื่อมต่อขัดข้องระหว่างอัปโหลด"));
    xhr.send(file);
  });
}

function showToast(msg, type = "ok") {
  const el = document.createElement("div");
  el.className = "toast " + (type === "err" ? "err" : type === "info" ? "" : "ok");
  el.textContent = msg;
  document.getElementById("toasts").appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

function openModal({ title, sub = "", body, foot = "", wide = false }) {
  closeModal();
  const ov = document.createElement("div");
  ov.className = "modal-overlay";
  ov.innerHTML = `<div class="modal ${wide ? "wide" : ""}" role="dialog">
    <div class="modal-head">
      <div><h3>${title}</h3>${sub ? `<div class="sub">${sub}</div>` : ""}</div>
      <button class="close-x" data-close aria-label="ปิด">&times;</button>
    </div>
    <div class="modal-body">${body}</div>
    ${foot ? `<div class="modal-foot">${foot}</div>` : ""}
  </div>`;
  ov.addEventListener("mousedown", (ev) => {
    if (ev.target === ov || ev.target.closest("[data-close]")) closeModal();
  });
  document.body.appendChild(ov);
  return $(".modal", ov);
}
function closeModal() {
  $$(".modal-overlay").forEach((el) => el.remove());
}

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  wallet: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/><circle cx="17" cy="14.5" r="1.2"/>',
  user: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20c1.2-3.5 4-5.2 7-5.2s5.8 1.7 7 5.2"/>',
  tag: '<path d="M3 11V4h7l10 10-7 7L3 11z"/><circle cx="7.5" cy="7.5" r="1.3"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  bell: '<path d="M18 8a6 6 0 1 0-12 0c0 6-2 7-2 7h16s-2-1-2-7"/><path d="M10.5 20a1.8 1.8 0 0 0 3 0"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  upload: '<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 20h16"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.8-9.8"/><path d="m17 6 3 3"/><path d="m14.5 8.5 2 2"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.05 1.51 1.09H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
};
const icon = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[n] || ""}</svg>`;

const STATUS = {
  pending: ["รอตรวจสอบ", "gray"],
  rejected: ["ไม่อนุมัติ", "red"],
  approved: ["อนุมัติแล้ว", "blue"],
  shipped: ["จัดส่งแล้ว", "purple"],
  received: ["รับสินค้าแล้ว", "purple"],
  clip_submitted: ["ส่งคลิปแล้ว", "cyan"],
  revision: ["ต้องแก้ไข", "orange"],
  posted: ["โพสต์แล้ว", "cyan"],
  verified: ["ตรวจผ่าน", "green"],
  paid: ["จ่ายเงินแล้ว", "green"],
  cancelled: ["ยกเลิก", "red"],
  submitted: ["รอตรวจ", "gray"],
};
const badge = (s) => {
  const [label, color] = STATUS[s] || [s, "gray"];
  return `<span class="badge ${color}">${e(label)}</span>`;
};
const ROLE_LABEL = { admin: "ผู้ดูแลระบบ", finance: "ฝ่ายการเงิน", creator: "ครีเอเตอร์", viewer: "ผู้บริหาร" };

/* ---------------- navigation ---------------- */
const staffNav = [
  { group: "งานประจำวัน", items: [
    { href: "#/dashboard", label: "แดชบอร์ด", icon: "home" },
    { href: "#/admin/requests", label: "คำขอสินค้า", icon: "list" },
    { href: "#/admin/review", label: "ตรวจงาน", icon: "check", roles: ["admin", "viewer"] },
    { href: "#/finance", label: "การเงิน", icon: "wallet" },
  ]},
  { group: "ข้อมูลและระบบ", items: [
    { href: "#/admin/creators", label: "ครีเอเตอร์", icon: "user" },
    { href: "#/admin/brands", label: "แบรนด์และแคมเปญ", short: "แบรนด์", icon: "tag", roles: ["admin", "viewer"] },
    { href: "#/reports", label: "รายงาน", icon: "chart" },
    { href: "#/admin/activity", label: "ประวัติการใช้งาน", short: "ประวัติ", icon: "clock", roles: ["admin", "finance"] },
    { href: "#/admin/settings", label: "ตั้งค่าและผู้ใช้", short: "ตั้งค่า", icon: "settings", roles: ["admin"] },
  ]},
];
const creatorNav = [
  { group: "งานของฉัน", items: [
    { href: "#/home", label: "ภาพรวม", icon: "home" },
    { href: "#/browse", label: "ขอสินค้า", short: "ขอสินค้า", icon: "tag" },
    { href: "#/requests", label: "งานของฉัน", short: "งาน", icon: "list" },
    { href: "#/payouts", label: "การเงินของฉัน", short: "การเงิน", icon: "wallet" },
  ]},
  { group: "บัญชี", items: [{ href: "#/profile", label: "โปรไฟล์และเอกสาร", short: "โปรไฟล์", icon: "user" }] },
];

function shellHTML(title, content) {
  const me = state.me;
  const role = me.user.role;
  const nav = role === "creator" ? creatorNav : staffNav;
  const path = (location.hash.slice(1) || "").split("?")[0];
  const navHTML = nav.map((g) => {
    const visible = g.items.filter((i) => !i.roles || i.roles.includes(role));
    if (!visible.length) return "";
    return `<div class="group">${g.group}</div>` +
      visible.map((i) => `<a href="${i.href}" class="${path === i.href.slice(1) ? "active" : ""}">${icon(i.icon)}<span class="lbl-full">${i.label}</span><span class="lbl-short">${i.short || i.label}</span></a>`).join("");
  }).join("");

  return `<div class="shell">
    <aside class="sidebar">
      <div class="logo"><span class="brand-dot">${icon("chart")}</span><span>CMS</span></div>
      <nav class="nav">${navHTML}</nav>
      <div class="side-foot">Creator Management System<br>เวอร์ชัน 1.0 (Production)</div>
    </aside>
    <div class="main">
      <header class="topbar">
        <div class="title">${title}</div>
        <div class="right">
          <button class="btn ghost icon bell" data-action="notifications" title="การแจ้งเตือน">${icon("bell")}${me.unread ? `<span class="dot">${me.unread}</span>` : ""}</button>
          <div class="who">
            <div class="avatar">${e((me.user.name || "U").slice(0, 1))}</div>
            <div><div class="name">${e(me.user.name)}</div><div class="role">${ROLE_LABEL[role] || role}${me.user.username ? ` · @${e(me.user.username)}` : ""}</div></div>
          </div>
          <button class="btn ghost icon" data-action="change-password" title="เปลี่ยนรหัสผ่าน" aria-label="เปลี่ยนรหัสผ่าน">${icon("key")}</button>
          <button class="btn ghost icon" data-action="logout" title="ออกจากระบบ">${icon("logout")}</button>
        </div>
      </header>
      <main class="content">${content}</main>
    </div>
  </div>`;
}

function setContent(title, html) {
  state.current = title;
  app.innerHTML = shellHTML(title, html);
}

/* ---------------- auth pages ---------------- */
function authHTML(kind) {
  const isLogin = kind === "login";
  return `<div class="auth">
    <div class="auth-side">
      <div class="brand-mark"><span class="brand-dot">${icon("chart")}</span> Creator Management System</div>
      <div>
        <h1>${isLogin ? "จัดการงานครีเอเตอร์<br>ได้ในที่เดียว" : "สมัครเป็นครีเอเตอร์"}</h1>
        <p>${isLogin
          ? "ติดตามคำขอสินค้า การส่งคลิป การโพสต์ และการจ่ายเงินของทุกแบรนด์ในระบบเดียว"
          : "กรอกข้อมูลพื้นฐาน แล้วเพิ่มช่องทางออนไลน์ ข้อมูลบัญชี และเอกสารยืนยันตัวตนได้ในขั้นถัดไป"}</p>
        <ul class="auth-points">
          <li><b>·</b><span>เห็นสถานะงานทุกขั้น ตั้งแต่ขอสินค้าจนจ่ายเงิน</span></li>
          <li><b>·</b><span>รองรับหลายแบรนด์ หลายช่องทาง หลายแพลตฟอร์ม</span></li>
          <li><b>·</b><span>อัปโหลด Book Bank และสำเนาบัตรประชาชนได้อย่างปลอดภัย</span></li>
        </ul>
      </div>
      <div style="font-size:12px;opacity:.7">© 2026 Creator Management System</div>
    </div>
    <div class="auth-main">
      <div class="auth-card">
        <h2>${isLogin ? "เข้าสู่ระบบ" : "สร้างบัญชีครีเอเตอร์"}</h2>
        <div class="sub">${isLogin ? "ใช้ Username ID หรือ อีเมล และรหัสผ่านเพื่อเข้าสู่ระบบ" : "ใช้เวลาประมาณ 1 นาที (แยก Username ID สำหรับล็อกอิน และ LINE ID สำหรับติดต่อ)"}</div>
        <form id="auth-form" autocomplete="on">
          ${isLogin ? `
          <div class="field"><label>Username ID หรือ อีเมล</label><input type="text" name="email" required autocomplete="username" placeholder="เช่น pim01 หรือ you@example.com"></div>
          <div class="field"><label>รหัสผ่าน</label><input type="password" name="password" required minlength="8" autocomplete="current-password" placeholder="รหัสผ่าน"></div>
          ` : `
          <div class="field"><label>ชื่อ-นามสกุล *</label><input type="text" name="name" required autocomplete="name" placeholder="เช่น พิมพ์ชนก ใจดี"></div>
          <div class="field"><label>ชื่อช่อง / ชื่อที่ใช้แสดง</label><input type="text" name="display_name" autocomplete="off" placeholder="เช่น beauty.pim"></div>
          <div class="field"><label>เบอร์โทรศัพท์ *</label><input type="text" name="phone" required autocomplete="tel" placeholder="08X-XXX-XXXX"></div>
          <div class="field"><label>Username ID (สำหรับเข้าสู่ระบบ) *</label><input type="text" name="username" required autocomplete="username" pattern="[A-Za-z0-9._\\-]{3,50}" title="ภาษาอังกฤษ ตัวเลข หรือ . _ - (3-50 ตัวอักษร)" placeholder="เช่น beauty.pim หรือ pim01"></div>
          <div class="field"><label>LINE ID (สำหรับติดต่อประสานงาน — ไม่ใช่ชื่อใช้เข้าสู่ระบบ) *</label><input type="text" name="line_id" required autocomplete="off" data-lpignore="true" placeholder="เช่น @pimbeauty (ใช้ติดต่อรับบรีฟเท่านั้น)"></div>
          <div class="field"><label>อีเมล *</label><input type="email" name="email" required autocomplete="email" placeholder="you@example.com"></div>
          <div class="field"><label>รหัสผ่าน *</label><input type="password" name="password" required minlength="8" autocomplete="new-password" placeholder="อย่างน้อย 8 ตัวอักษร"></div>`}
          <div id="auth-err" style="color:#b91c1c;font-size:12.5px;margin-bottom:8px"></div>
          <button class="btn block" type="submit">${isLogin ? "เข้าสู่ระบบ" : "สมัครสมาชิก"}</button>
        </form>
        ${isLogin ? `
        <div style="margin-top:16px;font-size:12.5px;color:var(--muted)">
          ยังไม่มีบัญชี? <a href="#/register">สมัครเป็นครีเอเตอร์</a>
        </div>` : `
        <div style="margin-top:16px;font-size:12.5px;color:var(--muted)">มีบัญชีแล้ว? <a href="#/login">เข้าสู่ระบบ</a></div>`}
      </div>
    </div>
  </div>`;
}

function renderAuth(kind) {
  app.innerHTML = authHTML(kind);
  $("#auth-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const btn = ev.target.querySelector("button[type=submit]");
    btn.disabled = true;
    const fd = new FormData(ev.target);
    try {
      if (kind === "login") {
        await api("/api/auth/login", { method: "POST", body: Object.fromEntries(fd) });
      } else {
        await api("/api/auth/register", { method: "POST", body: Object.fromEntries(fd) });
      }
      state.me = await api("/api/me");
      showToast(kind === "login" ? "เข้าสู่ระบบสำเร็จ" : "สมัครสมาชิกสำเร็จ");
      location.hash = state.me.user.role === "creator" ? "#/home" : "#/dashboard";
    } catch (err) {
      $("#auth-err").textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });
}

/* ---------------- creator pages ---------------- */
async function pageCreatorHome() {
  setContent("ภาพรวม", `<div class="empty">กำลังโหลด…</div>`);
  const d = await api("/api/creator/dashboard");
  const s = d.stats;
  const cStatus = state.me.creator ? state.me.creator.status : "active";
  const next = pickNextAction(d.requests);

  setContent("ภาพรวม", `
    <div class="page-head">
      <div><h1>สวัสดี ${e(state.me.user.name)}</h1><p>สรุปงานและรายได้ของคุณจากทุกแบรนด์</p></div>
      <a class="btn" href="#/browse">${icon("plus")} ขอสินค้าใหม่</a>
    </div>
    ${cStatus === "pending" ? `<div class="notice warn" style="margin-bottom:16px">
      <div class="strong">บัญชีของคุณอยู่ระหว่างรอแอดมินตรวจสอบ</div>
      <div class="small muted">ตรวจสอบว่ากรอกโปรไฟล์ ช่องทางออนไลน์ เลขบัญชีธนาคาร และเอกสารยืนยันตัวตนครบแล้ว <a href="#/profile">ไปที่โปรไฟล์</a></div>
    </div>` : ""}
    ${next ? `<div class="next-card" style="margin-bottom:16px">
      <div class="next-label">งานที่ต้องทำต่อ</div>
      <div class="next-title">${e(next.action)}</div>
      <div class="next-meta">${e(next.r.brand_name)} · ${e(next.r.product_name)}${next.r.clip_due_at ? ` · กำหนด ${fdate(next.r.clip_due_at)}` : ""}${next.r.overdue ? ' · <span class="next-late">เลยกำหนด</span>' : ""}</div>
      <button class="btn" data-action="open-request" data-id="${next.r.id}">เปิดงานนี้</button>
    </div>` : ""}
    <div class="grid keep-2" style="margin-bottom:16px">
      <div class="stat"><div class="label">รอรับเงิน</div><div class="value">${money(s.pendingPayout)}</div><div class="sub">หลังแอดมินตรวจผ่าน</div></div>
      <div class="stat good"><div class="label">ได้รับแล้ว</div><div class="value">${money(s.paidTotal)}</div><div class="sub">ยอดสะสมทั้งหมด</div></div>
    </div>
    <div class="card">
      <div class="card-head"><h3>งานล่าสุด</h3><a href="#/requests" class="small">ดูทั้งหมด</a></div>
      ${d.requests.length
        ? `<div class="job-list">${d.requests.map(jobCardHTML).join("")}</div>`
        : `<div class="empty"><b>ยังไม่มีงาน</b>เริ่มจากกด "ขอสินค้าใหม่" แล้วเลือกสินค้าที่สนใจ</div>`}
    </div>`);
}

/* Five steps every job goes through, shown as a progress bar on each job card */
const JOB_STEPS = ["ขอสินค้า", "รับสินค้า", "ส่งคลิป", "โพสต์", "รับเงิน"];
function jobStepIndex(r) {
  if (r.status === "paid") return 5;
  if (r.status === "verified") return 4;
  if (r.status === "posted") return 3;
  if (r.status === "clip_submitted") return r.can && r.can.submitPosted ? 3 : 2;
  if (["received", "revision"].includes(r.status)) return 2;
  if (["approved", "shipped"].includes(r.status)) return 1;
  return 0;
}
function jobNextText(r) {
  if (r.status === "revision") return "แก้ไขคลิปตามคำแนะนำ แล้วส่งใหม่";
  if (r.can && r.can.receive) return "ยืนยันว่าได้รับสินค้าแล้ว";
  if (r.can && r.can.submitPosted) return "โพสต์คลิป แล้วส่งลิงก์โพสต์";
  if (r.can && r.can.submitClip) return "ส่งคลิปให้แอดมินตรวจ";
  return null;
}
function jobWaitText(r) {
  return {
    pending: "รอแอดมินอนุมัติคำขอ",
    clip_submitted: "รอแอดมินตรวจคลิป",
    posted: "รอแอดมินตรวจลิงก์โพสต์",
    verified: "รอโอนเงิน",
    paid: "เสร็จสมบูรณ์",
    rejected: "คำขอไม่ได้รับอนุมัติ",
    cancelled: "งานถูกยกเลิก",
  }[r.status] || "";
}
function pickNextAction(list) {
  const todo = list.filter((r) => jobNextText(r));
  todo.sort((a, b) => (b.overdue - a.overdue) || String(a.clip_due_at || "9").localeCompare(String(b.clip_due_at || "9")));
  return todo.length ? { r: todo[0], action: jobNextText(todo[0]) } : null;
}
function jobStepsHTML(r) {
  const at = jobStepIndex(r);
  const stopped = ["rejected", "cancelled"].includes(r.status);
  return `<ol class="steps${stopped ? " stopped" : ""}">${JOB_STEPS.map((label, i) =>
    `<li class="${i < at ? "done" : i === at && !stopped ? "current" : ""}"><span></span><em>${label}</em></li>`).join("")}</ol>`;
}
function jobCardHTML(r) {
  const todo = jobNextText(r);
  const amount = Number(r.payout ? r.payout.amount : r.estimated_payout) || 0;
  return `<div class="job" data-action="open-request" data-id="${r.id}" role="button" tabindex="0">
    <div class="job-top">
      <div style="min-width:0"><div class="job-brand">${e(r.brand_name)}</div><div class="job-name">${e(r.product_name)}</div></div>
      ${amount > 0 ? `<div class="job-amt">${money(amount)}</div>` : ""}
    </div>
    ${jobStepsHTML(r)}
    <div class="job-foot">
      <span class="${todo ? "job-todo" : "muted"}">${e(todo || jobWaitText(r))}</span>
      <span class="muted">${r.overdue ? '<span class="next-late">เลยกำหนด</span> · ' : ""}${e(r.code)}</span>
    </div>
  </div>`;
}

async function pageBrowse() {
  setContent("ขอสินค้า", `<div class="empty">กำลังโหลด…</div>`);
  const [camps, platforms] = await Promise.all([api("/api/browse"), api("/api/platforms")]);
  const channels = state.me.channels || [];
  let brandFilter = "all";
  let qSearch = "";

  const brands = [...new Set(camps.map((c) => c.brand_name))];

  const draw = () => {
    const filtered = camps.filter((c) =>
      (brandFilter === "all" || c.brand_name === brandFilter) &&
      (!qSearch || `${c.brand_name} ${c.name} ${c.description || ""} ${c.products.map((p) => p.name).join(" ")}`.toLowerCase().includes(qSearch))
    );
    const cards = filtered.map((c) => {
      const quotaFull = c.max_creators > 0 && c.activeCount >= c.max_creators;
      const seatsLeft = c.max_creators > 0 ? Math.max(0, c.max_creators - (c.activeCount || 0)) : null;
      return `<div class="camp">
        <div class="top">
          <div class="brand">${e(c.brand_name)}</div>
          <div class="name">${e(c.name)}</div>
          ${c.description ? `<div class="desc">${e(c.description)}</div>` : ""}
          <div class="camp-facts">
            <div><span>ค่าตอบแทน</span><b>${formatCommission(c)}</b></div>
            <div><span>รับถึง</span><b>${c.end_date ? fdate(c.end_date) : "ไม่กำหนด"}</b></div>
            ${seatsLeft !== null ? `<div><span>ที่ว่าง</span><b${quotaFull ? ' class="next-late"' : ""}>${quotaFull ? "เต็มแล้ว" : `${seatsLeft} ที่`}</b></div>` : ""}
          </div>
        </div>
        <div class="products">
          ${c.products.map((p) => `
            <div class="prod">
              <div style="flex:1;min-width:0">
                <div class="nm">${e(p.name)}</div>
                <div class="sku">${p.stock > 0 ? `เหลือ ${p.stock} ชิ้น` : "หมดสต็อก"}${p.sample_url ? ` · <a href="${e(p.sample_url)}" target="_blank" rel="noopener">ดูสินค้า</a>` : ""}</div>
              </div>
              ${p.myStatus
                ? `<a class="prod-status" href="#/requests">ขอแล้ว · ${e((STATUS[p.myStatus] || [p.myStatus])[0])}</a>`
                : p.stock <= 0 || quotaFull
                  ? `<span class="prod-status muted">${p.stock <= 0 ? "หมดสต็อก" : "เต็มแล้ว"}</span>`
                  : `<button class="btn sm" data-action="request-product" data-product="${p.id}" data-campaign="${c.id}">ขอสินค้า</button>`}
            </div>`).join("") || `<div class="small muted">ยังไม่มีสินค้าในแคมเปญนี้</div>`}
        </div>
      </div>`;
    }).join("");

    $("#browse-grid").innerHTML = cards || `<div class="empty"><b>${camps.length ? "ไม่พบแคมเปญที่ตรงกับคำค้นหา" : "ยังไม่มีแคมเปญที่เปิดรับ"}</b>${camps.length ? "" : "เมื่อแบรนด์เปิดแคมเปญใหม่ จะแสดงที่นี่"}</div>`;
    $$("#brand-chips .chip").forEach((ch) => ch.classList.toggle("active", ch.dataset.brand === brandFilter));
    $$("[data-action=request-product]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const camp = camps.find((x) => String(x.id) === btn.dataset.campaign);
        const prod = (camp ? camp.products : []).find((x) => String(x.id) === btn.dataset.product);
        openRequestProductModal(prod, camp, channels, platforms);
      });
    });
  };

  setContent("ขอสินค้า", `
    <div class="page-head">
      <div><h1>ขอสินค้า</h1><p>เลือกสินค้าที่อยากรีวิว แล้วแจ้งคำขอให้แอดมินอนุมัติ</p></div>
    </div>
    <ol class="howto">
      <li><b>1</b><div><div class="strong">กดขอตัวอย่างในแพลตฟอร์ม</div><div class="small muted">เช่น TikTok Shop หรือ Shopee</div></div></li>
      <li><b>2</b><div><div class="strong">กด "ขอสินค้า" ที่นี่</div><div class="small muted">บอกช่องที่ใช้ และแนบภาพหน้าจอ</div></div></li>
      <li><b>3</b><div><div class="strong">รอแอดมินอนุมัติ</div><div class="small muted">แล้วทำคลิปส่งเพื่อรับค่าตอบแทน</div></div></li>
    </ol>
    <div class="toolbar">
      <div class="chips" id="brand-chips">
        ${brands.length > 1 ? `<button class="chip active" data-brand="all">ทุกแบรนด์</button>
        ${brands.map((b) => `<button class="chip" data-brand="${e(b)}">${e(b)}</button>`).join("")}` : ""}
      </div>
      <div class="search"><span>${icon("search")}</span><input id="browse-search" placeholder="ค้นหาแบรนด์หรือสินค้า"></div>
    </div>
    <div class="camp-grid" id="browse-grid" style="margin-top:14px"></div>`);

  $$("#brand-chips .chip").forEach((ch) => ch.addEventListener("click", () => { brandFilter = ch.dataset.brand; draw(); }));
  $("#browse-search").addEventListener("input", (ev) => { qSearch = ev.target.value.toLowerCase(); draw(); });
  draw();
}

function openRequestProductModal(prod, camp, channels, platforms = []) {
  if (!prod || !camp) return;
  const hasChannels = channels && channels.length > 0;
  const modal = openModal({
    title: "ขอสินค้า",
    sub: `${camp.brand_name} · ${camp.name}`,
    wide: true,
    body: `<form id="req-form">
      <div class="req-product">
        <div style="flex:1;min-width:0">
          <div class="strong">${e(prod.name)}</div>
          <div class="small muted">ค่าตอบแทน ${formatCommission(camp)} · เหลือ ${prod.stock} ชิ้น${prod.sku ? ` · <span class="mono">${e(prod.sku)}</span>` : ""}</div>
        </div>
        ${prod.sample_url ? `<a class="btn ghost sm" href="${e(prod.sample_url)}" target="_blank" rel="noopener">เปิดหน้าสินค้า</a>` : ""}
      </div>

      <div class="field">
        <label>รับสินค้าอย่างไร</label>
        <div class="choice-row">
          <label class="choice"><input type="radio" name="request_mode" value="platform_sample" checked>
            <span><b>ขอผ่านแพลตฟอร์ม</b><em>กดขอตัวอย่างฟรีใน TikTok Shop หรือ Shopee แล้ว</em></span></label>
          <label class="choice"><input type="radio" name="request_mode" value="direct_ship">
            <span><b>ให้แบรนด์ส่งให้</b><em>ส่งไปที่อยู่ในโปรไฟล์ของคุณ</em></span></label>
        </div>
      </div>

      <div class="form-grid only-platform">
        <div class="field">
          <label>แพลตฟอร์มที่กดขอ</label>
          <select name="sample_platform" id="rf-plat">
            <option value="TikTok Shop">TikTok Shop</option>
            <option value="Shopee">Shopee</option>
            <option value="Lazada">Lazada</option>
            <option value="TikTok">TikTok</option>
            <option value="Instagram">Instagram</option>
            <option value="Facebook">Facebook</option>
            <option value="YouTube">YouTube</option>
          </select>
        </div>
        <div class="field">
          <label>ชื่อแอคเคาท์ที่กดขอ หรือเลขคำขอ</label>
          <input name="platform_order_ref" value="${e(hasChannels ? channels[0].channel_name : (state.me.creator ? state.me.creator.display_name || "" : ""))}" placeholder="เช่น @beauty.pim">
          <div class="hint">ให้แอดมินค้นหาคำขอของคุณในแพลตฟอร์มได้</div>
        </div>
      </div>

      <div class="form-grid">
        <div class="field">
          <label>ช่องที่จะโพสต์รีวิว</label>
          <select name="channel_id" id="rf-channel" required>
            ${channels.map((c) => `<option value="${c.id}" ${c.is_primary ? "selected" : ""}>${e(c.channel_name)} · ${e(c.platform_name)}${c.is_primary ? " (ช่องหลัก)" : ""}</option>`).join("")}
            <option value="new" ${hasChannels ? "" : "selected"}>เพิ่มช่องใหม่</option>
          </select>
        </div>
        <div class="field">
          <label>จำนวนคลิป</label>
          <input type="number" name="clip_count" min="1" max="10" value="1" required>
        </div>
      </div>

      <div id="rf-new-channel-wrap" class="sub-panel" style="display:${hasChannels ? "none" : "block"}">
        <div class="small muted" style="margin-bottom:8px">ช่องนี้จะถูกบันทึกเข้าโปรไฟล์ของคุณด้วย</div>
        <div class="form-grid">
          <div class="field"><label>ชื่อช่อง</label><input name="new_channel_name" id="rf-new-ch-name" value="${e(state.me.creator ? state.me.creator.display_name || "" : "")}" placeholder="เช่น @beauty.pim"></div>
          <div class="field"><label>ลิงก์ช่อง (ถ้ามี)</label><input name="new_channel_url" placeholder="https://www.tiktok.com/@beauty.pim"></div>
        </div>
      </div>

      <div class="field only-platform">
        <label>ภาพหน้าจอตอนกดขอ (ถ้ามี)</label>
        <input type="file" id="rf-proof-file" accept=".jpg,.jpeg,.png,.webp,.pdf">
        <div class="progress" id="rf-proof-prog" style="display:none"><div></div></div>
      </div>

      <div class="field">
        <label>ไอเดียคอนเทนต์ หรือข้อความถึงแอดมิน (ถ้ามี)</label>
        <textarea name="note" placeholder="เช่น อยากรีวิวการใช้งานตอนเช้า"></textarea>
      </div>
    </form>`,
    foot: `<button class="btn ghost" data-close>ยกเลิก</button><button class="btn" id="req-submit">ส่งคำขอ</button>`,
  });

  let sampleProofId = null;
  const chSelect = $("#rf-channel", modal);
  const newChWrap = $("#rf-new-channel-wrap", modal);
  chSelect.addEventListener("change", () => {
    newChWrap.style.display = chSelect.value === "new" ? "block" : "none";
  });
  // Platform fields only matter when the sample is requested through a platform
  const modeOf = () => ($('input[name="request_mode"]:checked', modal) || {}).value;
  const syncMode = () => {
    const platform = modeOf() !== "direct_ship";
    $$(".only-platform", modal).forEach((el) => { el.style.display = platform ? "" : "none"; });
  };
  $$('input[name="request_mode"]', modal).forEach((r) => r.addEventListener("change", syncMode));
  syncMode();

  $("#rf-proof-file", modal).addEventListener("change", async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    const prog = $("#rf-proof-prog", modal);
    prog.style.display = "block";
    try {
      const up = await uploadFile(file, "sample_proof", (p) => { prog.firstElementChild.style.width = p + "%"; });
      sampleProofId = up.id;
      showToast("อัปโหลดภาพหลักฐานการกดขอตัวอย่างแล้ว");
    } catch (err) {
      showToast(err.message, "err");
    }
  });

  $("#req-submit", modal).addEventListener("click", async () => {
    const fd = Object.fromEntries(new FormData($("#req-form", modal)));
    if (fd.channel_id === "new" && !String(fd.new_channel_name || "").trim()) {
      return showToast("กรุณาระบุชื่อช่อง / แอคเคาท์ที่ใช้กดขอสินค้า", "err");
    }
    if (fd.request_mode !== "direct_ship" && !String(fd.platform_order_ref || "").trim()) {
      return showToast("กรุณาระบุชื่อแอคเคาท์ที่กดขอ หรือเลขคำขอในแพลตฟอร์ม", "err");
    }
    if (fd.request_mode === "direct_ship") delete fd.platform_order_ref;
    try {
      await api("/api/requests", {
        method: "POST",
        body: { ...fd, product_id: prod.id, sample_proof_id: sampleProofId },
      });
      closeModal();
      showToast("ส่งคำขอแล้ว รอแอดมินอนุมัติ");
      await refreshMe();
      render();
    } catch (err) { showToast(err.message, "err"); }
  });
}

async function pageMyRequests() {
  setContent("งานของฉัน", `<div class="empty">กำลังโหลด…</div>`);
  const list = await api("/api/requests");
  // Four plain groups instead of one tab per status
  const groupOf = (r) => {
    if (jobNextText(r)) return "todo";
    if (r.status === "paid") return "done";
    if (["rejected", "cancelled"].includes(r.status)) return "closed";
    return "waiting";
  };
  const tabs = [
    ["todo", "ต้องทำ"], ["waiting", "รอแอดมิน"], ["done", "เสร็จแล้ว"], ["all", "ทั้งหมด"],
  ];
  const count = (g) => g === "all" ? list.length : list.filter((r) => groupOf(r) === g).length;
  const emptyText = {
    todo: "ไม่มีงานที่ต้องทำตอนนี้",
    waiting: "ไม่มีงานที่รอแอดมิน",
    done: "ยังไม่มีงานที่ได้รับเงินแล้ว",
    all: "ยังไม่มีงาน",
  };
  let filter = count("todo") ? "todo" : "all";

  const draw = () => {
    const shown = list.filter((r) => filter === "all" || groupOf(r) === filter);
    if (filter === "todo") {
      shown.sort((a, b) => (b.overdue - a.overdue) || String(a.clip_due_at || "9").localeCompare(String(b.clip_due_at || "9")));
    }
    $("#req-list").innerHTML = shown.length
      ? `<div class="job-list">${shown.map(jobCardHTML).join("")}</div>`
      : `<div class="empty"><b>${emptyText[filter]}</b>${list.length ? "" : `เริ่มจากกด "ขอสินค้าใหม่" แล้วเลือกสินค้าที่สนใจ`}</div>`;
    $$("#req-tabs .seg-btn").forEach((c) => {
      const on = c.dataset.filter === filter;
      c.classList.toggle("active", on);
      c.setAttribute("aria-selected", on ? "true" : "false");
    });
  };

  setContent("งานของฉัน", `
    <div class="page-head"><div><h1>งานของฉัน</h1><p>กดที่งานเพื่อดูรายละเอียด ส่งคลิป หรือส่งลิงก์โพสต์</p></div><a class="btn" href="#/browse">${icon("plus")} ขอสินค้าใหม่</a></div>
    <div class="seg" id="req-tabs" role="tablist" style="margin-bottom:14px">
      ${tabs.map(([v, l]) => `<button class="seg-btn" role="tab" data-filter="${v}">${l}<span class="seg-count">${count(v)}</span></button>`).join("")}
    </div>
    <div class="card" id="req-list"></div>`);

  $$("#req-tabs .seg-btn").forEach((c) => c.addEventListener("click", () => { filter = c.dataset.filter; draw(); }));
  draw();
}

async function pageMyPayouts() {
  setContent("การเงินของฉัน", `<div class="empty">กำลังโหลด…</div>`);
  const [list, me] = await Promise.all([api("/api/payouts"), api("/api/me")]);
  state.me = me;
  const c = me.creator || {};
  const upcoming = list.filter((p) => ["pending", "approved"].includes(p.status));
  const history = list.filter((p) => !["pending", "approved"].includes(p.status));
  const paid = list.filter((p) => p.status === "paid").reduce((s, p) => s + Number(p.amount || 0), 0);
  const pending = upcoming.reduce((s, p) => s + Number(p.amount || 0), 0);

  // Show only the last 4 digits of the account number
  const acctDigits = String(c.bank_account_no || "").replace(/\D/g, "");
  const hasBank = !!(c.bank_name && acctDigits);
  const bankBox = hasBank
    ? `<div class="bank-box">
        <div><div class="bank-label">บัญชีรับเงิน</div>
          <div class="bank-name">${e(c.bank_name)} · ลงท้าย ${e(acctDigits.slice(-4))}</div>
          <div class="small muted">${e(c.bank_account_name || "")}</div></div>
        <a class="btn ghost sm" href="#/profile">แก้ไข</a>
      </div>`
    : `<div class="notice warn">
        <div class="strong">ยังไม่ได้กรอกบัญชีรับเงิน</div>
        <div class="small muted">แอดมินจะโอนเงินไม่ได้จนกว่าจะกรอกธนาคาร เลขบัญชี และชื่อบัญชี <a href="#/profile">ไปที่โปรไฟล์</a></div>
      </div>`;

  const statusText = (p) => ({
    pending: "รอโอน", approved: "อนุมัติแล้ว รอโอน", paid: "โอนแล้ว", cancelled: "ยกเลิก",
  }[p.status] || p.status);
  const row = (p) => {
    const when = p.status === "paid"
      ? `โอนเมื่อ ${fdate(p.paid_at)}`
      : p.status === "cancelled" ? "" : p.due_date ? `กำหนดโอน ${fdate(p.due_date)}` : "";
    const proof = p.slip_url
      ? `<a href="${p.slip_url}" target="_blank" rel="noopener">ดูสลิป</a>`
      : p.ref_no ? `<span class="mono">อ้างอิง ${e(p.ref_no)}</span>` : "";
    return `<div class="pay-row${p.status === "cancelled" ? " cancelled" : ""}">
      <div class="pay-main">
        <div class="pay-title">${e(p.brand_name || p.note || "รายการพิเศษ")}</div>
        <div class="pay-sub">${p.request_code ? `<span class="pay-code">${e(p.request_code)}</span> · ` : ""}${e(PAYOUT_TYPE_LABEL[p.type] || p.type)}</div>
      </div>
      <div class="pay-side">
        <div class="pay-amt">${money(p.amount)}</div>
        <div class="pay-status s-${e(p.status)}">${statusText(p)}</div>
      </div>
      <div class="pay-foot">
        <span>${when}${p.overdue ? ' · <span class="next-late">เลยกำหนด</span>' : ""}</span>
        <span>${proof}</span>
      </div>
    </div>`;
  };

  setContent("การเงินของฉัน", `
    <div class="page-head"><div><h1>การเงินของฉัน</h1><p>ยอดที่รอรับ ประวัติการโอน และสลิป</p></div></div>
    <div class="grid keep-2" style="margin-bottom:16px">
      <div class="stat"><div class="label">รอรับเงิน</div><div class="value">${money(pending)}</div><div class="sub">${upcoming.length} รายการ</div></div>
      <div class="stat good"><div class="label">ได้รับแล้ว</div><div class="value">${money(paid)}</div><div class="sub">ยอดสะสมทั้งหมด</div></div>
    </div>
    <div style="margin-bottom:16px">${bankBox}</div>
    <div class="card" style="margin-bottom:16px">
      <div class="card-head"><h3>รอรับเงิน</h3></div>
      ${upcoming.length ? `<div class="pay-list">${upcoming.map(row).join("")}</div>`
        : `<div class="empty"><b>ไม่มียอดที่รอรับ</b>เมื่อแอดมินตรวจงานผ่าน ยอดเงินจะแสดงที่นี่</div>`}
    </div>
    <div class="card">
      <div class="card-head"><h3>ประวัติการรับเงิน</h3></div>
      ${history.length ? `<div class="pay-list">${history.map(row).join("")}</div>`
        : `<div class="empty"><b>ยังไม่มีประวัติการรับเงิน</b></div>`}
    </div>`);
}

async function pageProfile() {
  setContent("โปรไฟล์และเอกสาร", `<div class="empty">กำลังโหลด…</div>`);
  const me = await api("/api/me");
  state.me = me;
  const c = me.creator || {};
  const platforms = await api("/api/platforms");

  const docsBlock = (kind, title, note, files) => `
    <div class="doc-card">
      <div class="doc-head">
        <div style="min-width:0"><div class="ttl">${title}</div><div class="small muted">${note}</div></div>
        <span class="doc-state ${files.length ? "ok" : ""}">${files.length ? "อัปโหลดแล้ว" : "ยังไม่มี"}</span>
      </div>
      ${files.length ? `<div class="doc-list">
        ${files.map((f) => `<div class="doc-item">${icon("file")}<span class="nm">${e(f.name)}</span>
          <a class="small" href="${f.url}" target="_blank" rel="noopener">เปิดดู</a></div>`).join("")}
      </div>` : ""}
      <div style="margin-top:10px">
        <input type="file" id="doc-${kind}" accept=".jpg,.jpeg,.png,.webp,.pdf" style="display:none">
        <button class="btn ${files.length ? "ghost" : "soft"} sm" data-upload-doc="${kind}">${icon("upload")} ${files.length ? "อัปโหลดไฟล์ใหม่" : "อัปโหลด"}</button>
        <div class="progress" id="prog-${kind}" style="display:none"><div></div></div>
      </div>
    </div>`;

  // What the admin needs before approving the account
  const checklist = [
    ["sec-personal", "ข้อมูลส่วนตัวและที่อยู่", !!(c.full_name && c.phone && c.line_id && c.address)],
    ["sec-channels", "ช่องทางออนไลน์อย่างน้อย 1 ช่อง", me.channels.length > 0],
    ["sec-bank", "บัญชีรับเงิน", !!(c.bank_name && c.bank_account_no && c.bank_account_name)],
    ["sec-docs", "หน้า Book Bank", (me.docs.book_bank || []).length > 0],
    ["sec-docs", "สำเนาบัตรประชาชน", (me.docs.id_card || []).length > 0],
  ];
  const doneCount = checklist.filter((x) => x[2]).length;
  const statusLine = c.status === "active"
    ? `<span class="acct-state ok">บัญชีอนุมัติแล้ว</span>`
    : c.status === "suspended"
      ? `<span class="acct-state bad">บัญชีถูกระงับ</span>`
      : `<span class="acct-state">รอแอดมินตรวจสอบ</span>`;
  const opt = `<span class="opt">(ถ้ามี)</span>`;

  setContent("โปรไฟล์", `
    <div class="page-head">
      <div><h1>โปรไฟล์และเอกสาร</h1><p>ใช้ติดต่อ ส่งสินค้า และโอนเงินให้คุณ</p></div>
    </div>

    <div class="card profile-check">
      <div class="card-head">
        <h3>ความครบถ้วนของข้อมูล</h3>
        ${statusLine}
      </div>
      <div class="check-bar"><div style="width:${(doneCount / checklist.length) * 100}%"></div></div>
      ${doneCount === checklist.length
        ? `<div class="small muted" style="margin-top:6px">ข้อมูลครบทั้ง ${checklist.length} รายการแล้ว</div>`
        : `<div class="small muted" style="margin:6px 0 10px">กรอกแล้ว ${doneCount} จาก ${checklist.length} รายการ · กดรายการที่ยังไม่ครบเพื่อไปกรอก</div>
      <ul class="check-list">
        ${checklist.map(([id, label, ok]) => `<li class="${ok ? "ok" : ""}"><a href="#${id}" data-jump="${id}"><span class="tick"></span>${label}</a></li>`).join("")}
      </ul>`}
    </div>

    <div class="grid side">
      <div>
        <div class="card" id="sec-personal">
          <div class="card-head"><h3>ข้อมูลส่วนตัว</h3></div>
          <form id="personal-form">
            <div class="form-grid">
              <div class="field"><label>ชื่อ-นามสกุลจริง</label><input name="full_name" required value="${e(c.full_name || "")}"></div>
              <div class="field"><label>ชื่อที่ใช้แสดง</label><input name="display_name" required value="${e(c.display_name || "")}"></div>
              <div class="field"><label>เบอร์โทรศัพท์</label><input type="tel" name="phone" required value="${e(c.phone || "")}"></div>
              <div class="field"><label>LINE ID</label><input name="line_id" required autocomplete="off" value="${e(c.line_id || "")}"></div>
              <div class="field"><label>อีเมล</label><input type="email" name="email" required value="${e(c.email || me.user.email)}"></div>
              <div class="field"><label>ชื่อผู้ใช้ (ใช้เข้าสู่ระบบ)</label><input name="username" required value="${e(me.user.username || "")}" placeholder="เช่น beauty.pim"></div>
              <div class="field full"><label>ที่อยู่สำหรับส่งสินค้า</label><textarea name="address" required>${e(c.address || "")}</textarea></div>
            </div>
            <button class="btn" type="submit">บันทึก</button>
          </form>
        </div>

        <div class="card" id="sec-channels">
          <div class="card-head"><h3>ช่องทางออนไลน์</h3><button class="btn soft sm" id="add-channel-toggle" type="button">${icon("plus")} เพิ่มช่อง</button></div>
          ${me.channels.length ? `<div class="ch-list">${me.channels.map((ch) => `<div class="ch-row">
            <div class="ch-main">
              <div class="ch-name">${e(ch.channel_name)}${ch.is_primary ? ' <span class="ch-primary">ช่องหลัก</span>' : ""}</div>
              <div class="small muted">${e(ch.platform_name)} · ผู้ติดตาม ${Number(ch.followers || 0).toLocaleString("th-TH")}${ch.avg_views ? ` · ยอดชมเฉลี่ย ${Number(ch.avg_views).toLocaleString("th-TH")}` : ""}${ch.category ? ` · ${e(ch.category)}` : ""}</div>
              ${ch.channel_url ? `<a class="small ch-url" href="${e(ch.channel_url)}" target="_blank" rel="noopener">${e(ch.channel_url)}</a>` : ""}
            </div>
            <div class="ch-actions">
              ${ch.is_primary ? "" : `<button class="btn ghost sm" data-primary-channel="${ch.id}">ตั้งเป็นช่องหลัก</button>`}
              <button class="btn ghost sm" data-del-channel="${ch.id}">ลบ</button>
            </div>
          </div>`).join("")}</div>` : `<div class="small muted">ยังไม่มีช่องทาง กด "เพิ่มช่อง" เพื่อเพิ่มช่อง TikTok, Instagram หรืออื่นๆ</div>`}
          <form id="channel-form" class="sub-panel" style="margin:14px 0 0;display:${me.channels.length ? "none" : "block"}">
            <div class="form-grid">
              <div class="field"><label>แพลตฟอร์ม</label><select name="platform_id">${platforms.map((p) => `<option value="${p.id}">${e(p.name)}</option>`).join("")}</select></div>
              <div class="field"><label>ชื่อช่อง</label><input name="channel_name" placeholder="@yourname" required></div>
              <div class="field full"><label>ลิงก์ช่อง</label><input name="channel_url" placeholder="https://www.tiktok.com/@yourname" required></div>
              <div class="field"><label>จำนวนผู้ติดตาม</label><input type="number" name="followers" min="0" value="0" required></div>
              <div class="field"><label>ยอดชมเฉลี่ยต่อคลิป ${opt}</label><input type="number" name="avg_views" min="0" value="0"></div>
              <div class="field full"><label>หมวดหมู่เนื้อหา ${opt}</label><input name="category" placeholder="เช่น ความงาม อาหาร ไลฟ์สไตล์"></div>
            </div>
            <div style="padding-bottom:14px"><button class="btn" type="submit">เพิ่มช่อง</button></div>
          </form>
        </div>
      </div>

      <div>
        <div class="card" id="sec-bank">
          <div class="card-head"><h3>บัญชีรับเงิน</h3></div>
          <form id="bank-form">
            <div class="field"><label>ธนาคาร</label><input name="bank_name" value="${e(c.bank_name || "")}" placeholder="เช่น ธนาคารกสิกรไทย" required></div>
            <div class="field"><label>เลขบัญชี</label><input name="bank_account_no" inputmode="numeric" value="${e(c.bank_account_no || "")}" required></div>
            <div class="field"><label>ชื่อบัญชี</label><input name="bank_account_name" value="${e(c.bank_account_name || "")}" required></div>
            <div class="field"><label>เลขบัตรประชาชน หรือเลขผู้เสียภาษี ${opt}</label><input name="id_card_no" inputmode="numeric" value="${e(c.id_card_no || "")}"></div>
            <button class="btn" type="submit">บันทึก</button>
          </form>
        </div>
        <div class="card" id="sec-docs">
          <div class="card-head"><h3>เอกสารยืนยันตัวตน</h3></div>
          <div style="display:grid;gap:10px">
            ${docsBlock("book_bank", "หน้า Book Bank", "หน้าสมุดบัญชี หรือภาพหน้าจอแอปธนาคารที่เห็นชื่อและเลขบัญชี", me.docs.book_bank || [])}
            ${docsBlock("id_card", "สำเนาบัตรประชาชน", "ด้านหน้าบัตร เปิดดูได้เฉพาะทีมงานที่เกี่ยวข้อง ตาม PDPA", me.docs.id_card || [])}
          </div>
        </div>
      </div>
    </div>`);

  $("#add-channel-toggle").addEventListener("click", () => {
    const f = $("#channel-form");
    const show = f.style.display === "none";
    f.style.display = show ? "block" : "none";
    if (show) f.querySelector('[name="channel_name"]').focus();
  });
  // Checklist links scroll to the section without changing the page route
  $$("[data-jump]").forEach((a) => a.addEventListener("click", (ev) => {
    ev.preventDefault();
    const target = document.getElementById(a.dataset.jump);
    if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
  }));

  const payload = (extra) => ({
    display_name: c.display_name, full_name: c.full_name, username: me.user.username || "", phone: c.phone, line_id: c.line_id,
    email: c.email || me.user.email, address: c.address, bank_name: c.bank_name,
    bank_account_no: c.bank_account_no, bank_account_name: c.bank_account_name,
    id_card_no: c.id_card_no, ...extra,
  });

  $("#personal-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    try {
      await api("/api/me", { method: "PUT", body: payload(Object.fromEntries(new FormData(ev.target))) });
      showToast("บันทึกข้อมูลส่วนตัวแล้ว");
      await refreshMe();
      render();
    } catch (err) { showToast(err.message, "err"); }
  });

  $("#bank-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    try {
      await api("/api/me", { method: "PUT", body: payload(Object.fromEntries(new FormData(ev.target))) });
      showToast("บันทึกข้อมูลบัญชีแล้ว");
      await refreshMe();
      render();
    } catch (err) { showToast(err.message, "err"); }
  });

  $("#channel-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    try {
      await api("/api/me/channels", { method: "POST", body: Object.fromEntries(new FormData(ev.target)) });
      showToast("เพิ่มช่องทางแล้ว");
      await refreshMe();
      render();
    } catch (err) { showToast(err.message, "err"); }
  });

  $$("[data-primary-channel]").forEach((btn) => btn.addEventListener("click", async () => {
    try {
      await api("/api/me/channels/" + btn.dataset.primaryChannel + "/primary", { method: "PUT" });
      showToast("ตั้งเป็นช่องทางหลักแล้ว");
      await refreshMe();
      render();
    } catch (err) { showToast(err.message, "err"); }
  }));

  $$("[data-del-channel]").forEach((btn) => btn.addEventListener("click", async () => {
    if (!confirm("ยืนยันการลบช่องทางนี้?")) return;
    try {
      await api("/api/me/channels/" + btn.dataset.delChannel, { method: "DELETE" });
      await refreshMe();
      render();
    } catch (err) { showToast(err.message, "err"); }
  }));

  $$("[data-upload-doc]").forEach((btn) => {
    const kind = btn.dataset.uploadDoc;
    const input = $("#doc-" + kind);
    btn.addEventListener("click", () => input.click());
    input.addEventListener("change", async () => {
      const file = input.files[0];
      if (!file) return;
      const prog = $("#prog-" + kind);
      prog.style.display = "block";
      try {
        const up = await uploadFile(file, kind, (p) => { prog.firstElementChild.style.width = p + "%"; });
        await api("/api/me/docs", { method: "POST", body: { kind, upload_id: up.id } });
        showToast("อัปโหลดเอกสารแล้ว");
        render();
      } catch (err) {
        showToast(err.message, "err");
        prog.style.display = "none";
      }
    });
  });
}

/* ---------------- staff pages ---------------- */
async function pageDashboard() {
  setContent("แดชบอร์ด", `<div class="empty">กำลังโหลด…</div>`);
  const d = await api("/api/dashboard");
  const s = d.stats;
  const row = (r) => `<tr class="clickable" data-action="open-request" data-id="${r.id}">
      <td class="mono">${e(r.code)}</td>
      <td>${e(r.creator_name)}</td>
      <td><div class="strong">${e(r.brand_name)}</div><div class="sub">${e(r.product_name)}</div></td>
      <td>${badge(r.status)}${r.overdue ? ' <span class="badge red">เลยกำหนด</span>' : ""}</td>
      <td>${fdate(r.clip_due_at)}</td>
    </tr>`;

  // Work queue: each line says what to do and opens the page where it is done
  const todo = [
    { n: s.pendingRequests, label: "คำขอรออนุมัติ", hint: "ตรวจและอนุมัติคำขอสินค้า", go: "#/admin/requests", group: "action" },
    { n: s.toShip || 0, label: "รอส่งสินค้า", hint: "คำขอที่อนุมัติแล้ว ยังไม่ได้ส่ง", go: "#/admin/requests", group: "progress" },
    { n: s.awaitingReview, label: "คลิปรอตรวจ", hint: "ตรวจคลิปก่อนครีเอเตอร์โพสต์", go: "#/admin/review" },
    { n: s.awaitingVerify, label: "ลิงก์โพสต์รอตรวจ", hint: "ยืนยันโพสต์จริงเพื่อสร้างยอดจ่าย", go: "#/admin/review" },
    { n: s.pendingPayoutCount || 0, label: "รายการรอโอนเงิน", hint: `ยอดรวม ${money(s.pendingPayouts)}`, go: "#/finance" },
    { n: s.pendingCreators, label: "ครีเอเตอร์ใหม่รอตรวจ", hint: "ตรวจโปรไฟล์และเอกสาร", go: "#/admin/creators" },
  ];
  const todoTotal = todo.reduce((m, t) => m + Number(t.n || 0), 0);

  setContent("แดชบอร์ด", `
    <div class="page-head"><div><h1>แดชบอร์ด</h1><p>${new Date().toLocaleDateString("th-TH", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p></div>
      <a class="btn ghost" href="#/admin/requests">ดูคำขอทั้งหมด</a></div>

    <div class="card" style="margin-bottom:16px">
      <div class="card-head"><h3>สิ่งที่ต้องจัดการ</h3><span class="small muted">${todoTotal ? `${todoTotal} รายการ` : "ไม่มีงานค้าง"}</span></div>
      <div class="todo-grid">
        ${todo.map((t, i) => `<button class="todo ${t.n ? "has" : ""}" data-todo="${i}">
          <span class="todo-n">${t.n}</span>
          <span class="todo-txt"><b>${t.label}</b><em>${t.hint}</em></span>
        </button>`).join("")}
      </div>
      ${s.overdue ? `<div class="notice err" style="margin-top:12px"><span class="strong">งานเลยกำหนดส่งคลิป ${s.overdue} งาน</span> <span class="small muted">ดูรายการด้านล่าง แล้วติดต่อครีเอเตอร์</span></div>` : ""}
    </div>

    <div class="grid cols-4" style="margin-bottom:16px">
      <div class="stat clickable" data-goto="#/finance"><div class="label">ยอดค้างจ่าย</div><div class="value">${money(s.pendingPayouts)}</div><div class="sub">รออนุมัติและรอโอน</div></div>
      <div class="stat good clickable" data-goto="#/finance"><div class="label">จ่ายเดือนนี้</div><div class="value">${money(s.paidThisMonth)}</div><div class="sub">โอนแล้วตั้งแต่ต้นเดือน</div></div>
      <div class="stat clickable" data-goto="#/admin/creators"><div class="label">ครีเอเตอร์</div><div class="value">${s.totalCreators}</div><div class="sub">${s.pendingCreators ? `รอตรวจ ${s.pendingCreators} คน` : "ทุกคนผ่านการตรวจ"}</div></div>
      <div class="stat clickable" data-goto="#/admin/brands"><div class="label">แคมเปญที่เปิด</div><div class="value">${s.activeCampaigns}</div><div class="sub">รับคำขออยู่</div></div>
    </div>
    <div class="grid side">
      <div class="card">
        <div class="card-head"><h3>คำขอล่าสุด</h3><a class="small" href="#/admin/requests">ทั้งหมด</a></div>
        <div class="table-wrap"><table class="data">
          <tr><th>เลขที่</th><th>ครีเอเตอร์</th><th>แบรนด์ / สินค้า</th><th>สถานะ</th><th>กำหนดส่ง</th></tr>
          ${d.recent.map(row).join("") || `<tr><td colspan="5"><div class="empty">ยังไม่มีคำขอ</div></td></tr>`}
        </table></div>
      </div>
      <div>
        <div class="card">
          <div class="card-head"><h3>งานตามแบรนด์</h3></div>
          ${d.byBrand.map((b) => {
            const total = d.byBrand.reduce((m, x) => Math.max(m, x.total), 1);
            return `<div class="bar-row"><div class="top"><span>${e(b.name)}</span><span>${b.total} งาน · ผ่าน ${b.done}</span></div>
              <div class="bar"><span style="width:${(b.total / total) * 100}%"></span></div></div>`;
          }).join("") || `<div class="small muted">ยังไม่มีข้อมูล</div>`}
        </div>
        <div class="card">
          <div class="card-head"><h3>งานเลยกำหนด (${d.overdue.length})</h3></div>
          ${d.overdue.map((r) => `<div class="doc-item" style="margin-bottom:6px">
            <div style="flex:1;min-width:0"><div class="strong small">${e(r.code)} · ${e(r.creator_name)}</div>
            <div class="small muted">${e(r.brand_name)} · กำหนด ${fdate(r.clip_due_at)}</div></div>
            <button class="btn sm ghost" data-action="open-request" data-id="${r.id}">เปิด</button>
          </div>`).join("") || `<div class="small muted">ไม่มีงานเลยกำหนด</div>`}
        </div>
      </div>
    </div>`);
  $$("[data-goto]").forEach((el) => el.addEventListener("click", () => (location.hash = el.dataset.goto)));
  $$("[data-todo]").forEach((el) => el.addEventListener("click", () => {
    const t = todo[Number(el.dataset.todo)];
    if (t.group) state.adminReqFilter = t.group;
    location.hash = t.go;
  }));
}

async function pageRequestsAdmin() {
  setContent("คำขอสินค้า", `<div class="empty">กำลังโหลด…</div>`);
  const list = await api("/api/requests");
  const isAdmin = state.me.user.role === "admin";
  let search = "", statusPick = "";

  // Five work groups instead of one tab per status; the dropdown narrows to a single status
  const GROUPS = {
    action: ["pending", "clip_submitted", "posted"],
    progress: ["approved", "shipped", "received", "clip_submitted", "revision"],
    finished: ["verified", "paid"],
    closed: ["rejected", "cancelled"],
  };
  const tabs = [["action", "ต้องจัดการ"], ["progress", "กำลังทำ"], ["finished", "เสร็จแล้ว"], ["closed", "ปิดแล้ว"], ["all", "ทั้งหมด"]];
  // A sent clip only needs the admin while it is still waiting for review; after approval the creator must post
  const clipWaiting = (r) => (r.clips || []).some((c) => c.status === "submitted");
  const inGroup = (r, g) => {
    if (g === "all") return true;
    if (r.status === "clip_submitted") return g === (clipWaiting(r) ? "action" : "progress");
    return (GROUPS[g] || []).includes(r.status);
  };
  const count = (g) => list.filter((r) => inGroup(r, g)).length;
  let filter = state.adminReqFilter || (count("action") ? "action" : "all");
  state.adminReqFilter = null;

  const draw = () => {
    const shown = list
      .filter((r) => inGroup(r, filter))
      .filter((r) => !statusPick || r.status === statusPick)
      .filter((r) => !search || `${r.code} ${r.creator_name} ${r.brand_name} ${r.product_name} ${r.sample_platform || ""} ${r.platform_order_ref || ""}`.toLowerCase().includes(search));
    const rows = shown.map((r) => `<tr class="clickable" data-action="open-request" data-id="${r.id}">
        <td class="mono nowrap">${e(r.code)}</td>
        <td><div class="strong">${e(r.creator_name)}</div><div class="sub">${e(r.channel_name || r.platform_order_ref || "")}${r.sample_platform ? ` · ${e(r.sample_platform)}` : r.channel_platform ? " · " + e(r.channel_platform) : ""}</div></td>
        <td><div>${e(r.brand_name)}</div><div class="sub">${e(r.product_name)}</div></td>
        <td class="nowrap">${badge(r.status)}${r.overdue ? '<div class="sub next-late">เลยกำหนด</div>' : ""}</td>
        <td class="nowrap">${fdate(r.clip_due_at)}</td>
        <td class="right nowrap">${money(r.payout ? r.payout.amount : r.estimated_payout)}</td>
      </tr>`).join("");
    $("#req-rows").innerHTML = rows || `<tr><td colspan="6"><div class="empty">ไม่พบรายการ</div></td></tr>`;
    $("#req-count").textContent = `${shown.length} รายการ`;
    $$("#req-tabs .seg-btn").forEach((c) => c.classList.toggle("active", c.dataset.filter === filter));
    // Status dropdown lists only statuses inside the current group
    const opts = Object.keys(STATUS).filter((st) => st !== "submitted" && (filter === "all" || (GROUPS[filter] || []).includes(st)));
    $("#req-status").innerHTML = `<option value="">ทุกสถานะ</option>` +
      opts.map((st) => `<option value="${st}" ${st === statusPick ? "selected" : ""}>${e(STATUS[st][0])}</option>`).join("");
  };

  setContent("คำขอสินค้า", `
    <div class="page-head">
      <div><h1>คำขอสินค้า</h1><p>อนุมัติคำขอ ติดตามงาน และดูสถานะทุกคำขอ</p></div>
      ${isAdmin ? `<button class="btn" id="btn-admin-create-req">${icon("plus")} สร้างคำขอแทนครีเอเตอร์</button>` : ""}
    </div>
    <div class="seg" id="req-tabs" style="margin-bottom:14px">
      ${tabs.map(([v, l]) => `<button class="seg-btn" data-filter="${v}">${l}<span class="seg-count">${count(v)}</span></button>`).join("")}
    </div>
    <div class="card">
      <div class="toolbar">
        <div style="display:flex;gap:8px;flex-wrap:wrap;flex:1">
          <div class="search"><span>${icon("search")}</span><input id="req-search" placeholder="ค้นหาเลขที่ ครีเอเตอร์ หรือแบรนด์"></div>
          <select id="req-status" style="width:auto;min-width:150px"></select>
        </div>
        <span class="small muted" id="req-count"></span>
      </div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>เลขที่</th><th>ครีเอเตอร์</th><th>แบรนด์ / สินค้า</th><th>สถานะ</th><th>กำหนดส่งคลิป</th><th class="right">ค่าตอบแทน</th></tr></thead>
        <tbody id="req-rows"></tbody>
      </table></div>
    </div>`);

  $("#req-search").addEventListener("input", (ev) => { search = ev.target.value.toLowerCase(); draw(); });
  $("#req-status").addEventListener("change", (ev) => { statusPick = ev.target.value; draw(); });
  $$("#req-tabs .seg-btn").forEach((c) => c.addEventListener("click", () => { filter = c.dataset.filter; statusPick = ""; draw(); }));
  if (isAdmin) {
    $("#btn-admin-create-req").addEventListener("click", openAdminCreateRequestModal);
  }
  draw();
}

async function openAdminCreateRequestModal() {
  const [creators, campaigns] = await Promise.all([api("/api/creators"), api("/api/campaigns")]);
  const openCamps = campaigns.filter((c) => c.status === "open");
  const allProducts = openCamps.flatMap((c) => (c.products || []).filter((p) => p.is_active && p.stock > 0).map((p) => ({
    ...p,
    label: `${c.brand_name} — ${c.name} — ${p.name} (คงเหลือ ${p.stock})`,
  })));

  const modal = openModal({
    title: "สร้างคำขอสินค้าแทนครีเอเตอร์",
    sub: "แอดมินสร้างคำขอเข้าระบบให้ครีเอเตอร์",
    body: `<form id="adm-req-f">
      <div class="field"><label>ครีเอเตอร์ *</label>
        <select name="creator_id" required>
          ${creators.map((c) => `<option value="${c.id}">${e(c.display_name)} (${e(c.full_name || c.email)})</option>`).join("")}
        </select>
      </div>
      <div class="field"><label>สินค้า *</label>
        <select name="product_id" required>
          ${allProducts.map((p) => `<option value="${p.id}">${e(p.label)}</option>`).join("")}
        </select>
      </div>
      <div class="field"><label>จำนวนคลิป</label><input type="number" name="clip_count" min="1" value="1" required></div>
      <div class="field"><label>หมายเหตุ</label><textarea name="note" placeholder="ระบุรายละเอียดบรีฟหรือหมายเหตุ"></textarea></div>
    </form>`,
    foot: `<button class="btn ghost" data-close>ยกเลิก</button><button class="btn" id="adm-req-save">สร้างคำขอ</button>`,
  });
  $("#adm-req-save", modal).addEventListener("click", async () => {
    const body = Object.fromEntries(new FormData($("#adm-req-f", modal)));
    try {
      await api("/api/requests", { method: "POST", body });
      showToast("สร้างคำขอสินค้าเรียบร้อยแล้ว");
      closeModal();
      render();
    } catch (err) { showToast(err.message, "err"); }
  });
}

async function pageReview() {
  setContent("ตรวจงาน", `<div class="empty">กำลังโหลด…</div>`);
  const [clipReqs, postedReqs] = await Promise.all([
    api("/api/requests?status=clip_submitted"),
    api("/api/requests?status=posted"),
  ]);
  const clipList = clipReqs.filter((r) => r.clips.some((c) => c.status === "submitted"));
  const isAdmin = state.me.user.role === "admin";

  const waitHours = (iso) => {
    if (!iso) return 0;
    return Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 3600000));
  };

  setContent("ตรวจงาน", `
    <div class="page-head"><div><h1>ตรวจงาน</h1><p>ตรวจคลิปและลิงก์โพสต์ภายใน 48 ชั่วโมงหลังครีเอเตอร์ส่ง</p></div></div>
    <div class="grid side">
      <div class="card">
        <div class="card-head"><h3>คลิปรอตรวจ (${clipList.length})</h3></div>
        ${clipList.map((r) => {
          const clip = r.clips.find((c) => c.status === "submitted");
          const hrs = waitHours(clip.created_at);
          const slaWarn = hrs >= 48;
          return `<div class="rv-row${slaWarn ? " late" : ""}">
            <div style="flex:1">
              <div class="strong">${e(r.code)} · ${e(r.creator_name)} <span class="rv-wait">${slaWarn ? `เกินกำหนดตรวจ · รอ ${hrs} ชม.` : `รอ ${hrs} ชม.`}</span></div>
              <div class="small muted">${e(r.brand_name)} · ${e(r.product_name)} · เวอร์ชัน ${clip.version}</div>
              ${clip.caption ? `<div class="small muted">${e(clip.caption)}</div>` : ""}
              ${clip.video_url ? `<a class="small" href="${e(clip.video_url)}" target="_blank">เปิดลิงก์คลิป</a>` : clip.video_file_name ? `<a class="small" href="/api/files/${clip.video_file_id}" target="_blank">ไฟล์: ${e(clip.video_file_name)}</a>` : ""}
            </div>
            ${isAdmin ? `<button class="btn sm" data-action="review-clip" data-clip="${clip.id}" data-req="${r.id}">ตรวจคลิป</button>` : ""}
          </div>`;
        }).join("") || `<div class="empty">ไม่มีคลิปรอตรวจ</div>`}
      </div>
      <div class="card">
        <div class="card-head"><h3>ลิงก์โพสต์รอตรวจ (${postedReqs.length})</h3></div>
        ${postedReqs.map((r) => {
          const clip = r.clips.find((c) => c.posted_url) || {};
          const hrs = waitHours(clip.posted_at || r.updated_at);
          const slaWarn = hrs >= 48;
          return `<div class="rv-row${slaWarn ? " late" : ""}">
            <div style="flex:1">
              <div class="strong">${e(r.code)} · ${e(r.creator_name)} <span class="rv-wait">${slaWarn ? `เกินกำหนดตรวจ · รอ ${hrs} ชม.` : `รอ ${hrs} ชม.`}</span></div>
              <div class="small muted">${e(r.brand_name)} · โพสต์เมื่อ ${fdate(clip.posted_at)} ${r.sales_amount ? `· ยอดขายแจ้ง ${money(r.sales_amount)}` : ""}</div>
              <div class="small">
                ${clip.posted_url ? `<a href="${e(clip.posted_url)}" target="_blank">เปิดลิงก์โพสต์จริง</a>` : ""}
                ${clip.screenshot_id ? ` · <a href="/api/files/${clip.screenshot_id}" target="_blank">ดูภาพแคปหน้าจอ</a>` : ""}
              </div>
            </div>
            ${isAdmin ? `<button class="btn sm" data-action="verify-request" data-id="${r.id}">ตรวจลิงก์</button>` : ""}
          </div>`;
        }).join("") || `<div class="empty">ไม่มีลิงก์รอตรวจ</div>`}
      </div>
    </div>`);

  $$("[data-action=review-clip]").forEach((btn) => btn.addEventListener("click", () => {
    const req = [...clipReqs].find((r) => String(r.id) === btn.dataset.req);
    openReviewClipModal(req, Number(btn.dataset.clip));
  }));
  $$("[data-action=verify-request]").forEach((btn) => btn.addEventListener("click", () => {
    const req = [...postedReqs].find((r) => String(r.id) === btn.dataset.id);
    openVerifyModal(req || { id: Number(btn.dataset.id) });
  }));
}

async function pageFinance() {
  setContent("การเงิน", `<div class="empty">กำลังโหลด…</div>`);
  const [list, dash] = await Promise.all([api("/api/payouts"), api("/api/dashboard")]);
  const s = dash.stats;
  const canPay = ["admin", "finance"].includes(state.me.user.role);
  const overdueCount = list.filter((p) => p.overdue).length;
  // Tabs by what finance needs to do, with counts
  const FIN_TABS = [
    ["todo", "รอจ่าย", (p) => ["pending", "approved"].includes(p.status)],
    ["overdue", "เลยกำหนด", (p) => p.overdue],
    ["paid", "จ่ายแล้ว", (p) => p.status === "paid"],
    ["cancelled", "ยกเลิก", (p) => p.status === "cancelled"],
    ["all", "ทั้งหมด", () => true],
  ];
  const tabTest = (k) => (FIN_TABS.find((t) => t[0] === k) || FIN_TABS[4])[2];
  let filter = list.some(tabTest("todo")) ? "todo" : "all";

  const draw = () => {
    const filtered = list.filter(tabTest(filter));
    $("#fin-rows").innerHTML = filtered.map((p) => `<tr>
      <td class="mono">${e(p.code)}</td>
      <td><div class="strong">${e(p.creator_name)}</div><div class="sub">${p.bank_name ? `${e(p.bank_name)} ${e(p.bank_account_no || "")}` : '<span class="next-late">ยังไม่มีบัญชีธนาคาร</span>'}</div></td>
      <td style="min-width:150px"><div>${e(p.brand_name || p.note || "รายการพิเศษ")}</div><div class="sub">${p.request_code ? `<span class="mono">${e(p.request_code)}</span> · ` : ""}${e(PAYOUT_TYPE_LABEL[p.type] || p.type)}</div></td>
      <td class="right strong nowrap">${money(p.amount)}</td>
      <td style="min-width:130px">${p.status === "paid" ? '<span class="badge green">จ่ายแล้ว</span>' : p.status === "approved" ? '<span class="badge blue">อนุมัติแล้ว รอโอน</span>' : p.status === "cancelled" ? '<span class="badge red">ยกเลิก</span>' : '<span class="badge amber">รออนุมัติ</span>'}
        <div class="sub${p.overdue ? " next-late" : ""}">${p.status === "paid" ? `โอน ${fdate(p.paid_at)}` : p.status !== "cancelled" && p.due_date ? `กำหนด ${fdate(p.due_date)}${p.overdue ? " · เลยกำหนด" : ""}` : ""}</div></td>
      <td class="right nowrap">
        ${canPay && ["pending", "approved"].includes(p.status) ? `<div class="act-stack">
          ${p.status === "pending" ? `<button class="btn soft sm" data-action="approve-pay" data-id="${p.id}">อนุมัติ</button>` : ""}
          <button class="btn sm" data-action="pay" data-id="${p.id}">บันทึกจ่าย</button>
          <button class="link-btn" data-action="cancel-pay" data-id="${p.id}">ยกเลิกรายการ</button>
        </div>` : p.slip_url ? `<a class="small" href="${p.slip_url}" target="_blank">ดูสลิป</a>` : p.ref_no ? `<span class="small mono">${e(p.ref_no)}</span>` : "—"}
      </td>
    </tr>`).join("") || `<tr><td colspan="6"><div class="empty">ไม่พบรายการจ่ายเงิน</div></td></tr>`;

    $$("#fin-tabs .seg-btn").forEach((c) => c.classList.toggle("active", c.dataset.filter === filter));
    $$("[data-action=pay]").forEach((btn) => btn.addEventListener("click", () => {
      const p = list.find((x) => String(x.id) === btn.dataset.id);
      openPayModal(p);
    }));
    $$("[data-action=approve-pay]").forEach((btn) => btn.addEventListener("click", async () => {
      try {
        await api(`/api/payouts/${btn.dataset.id}/actions`, { method: "POST", body: { action: "approve" } });
        showToast("อนุมัติรายการจ่ายแล้ว");
        render();
      } catch (err) { showToast(err.message, "err"); }
    }));
    $$("[data-action=cancel-pay]").forEach((btn) => btn.addEventListener("click", async () => {
      const reason = prompt("ระบุเหตุผลในการยกเลิกรายการจ่าย:");
      if (!reason) return;
      try {
        await api(`/api/payouts/${btn.dataset.id}/actions`, { method: "POST", body: { action: "cancel", reason } });
        showToast("ยกเลิกรายการจ่ายแล้ว");
        render();
      } catch (err) { showToast(err.message, "err"); }
    }));
  };

  setContent("การเงิน", `
    <div class="page-head">
      <div><h1>การเงิน</h1><p>ตรวจสอบ อนุมัติ และบันทึกการโอนเงินให้ครีเอเตอร์</p></div>
      <div class="row">
        <button class="btn ghost" id="btn-export-payouts">ส่งออก CSV</button>
        ${canPay ? `<button class="btn" id="btn-add-payout">${icon("plus")} เพิ่มโบนัส / ปรับยอด</button>` : ""}
      </div>
    </div>
    <div class="grid cols-3" style="margin-bottom:16px">
      <div class="stat"><div class="label">ยอดค้างจ่าย</div><div class="value">${money(s.pendingPayouts)}</div><div class="sub">${s.pendingPayoutCount || 0} รายการ</div></div>
      <div class="stat good"><div class="label">จ่ายแล้วเดือนนี้</div><div class="value">${money(s.paidThisMonth)}</div><div class="sub">ตั้งแต่ต้นเดือน</div></div>
      <div class="stat ${overdueCount ? "danger" : ""}"><div class="label">เลยกำหนดจ่าย</div><div class="value">${overdueCount}</div><div class="sub">${overdueCount ? "ควรโอนโดยเร็ว" : "ไม่มีรายการค้าง"}</div></div>
    </div>
    <div class="seg" id="fin-tabs" style="margin-bottom:14px">
      ${FIN_TABS.map(([k, l, t]) => `<button class="seg-btn" data-filter="${k}">${l}<span class="seg-count">${list.filter(t).length}</span></button>`).join("")}
    </div>
    <div class="card"><div class="table-wrap"><table class="data">
      <thead><tr><th>เลขที่</th><th>ครีเอเตอร์ / บัญชี</th><th>งาน</th><th class="right">ยอด</th><th>สถานะ</th><th class="right">จัดการ</th></tr></thead>
      <tbody id="fin-rows"></tbody>
    </table></div></div>`);

  $$("#fin-tabs .seg-btn").forEach((c) => c.addEventListener("click", () => { filter = c.dataset.filter; draw(); }));
  $("#btn-export-payouts").addEventListener("click", () => {
    const rows = [
      ["เลขที่จ่าย", "ครีเอเตอร์", "ธนาคาร", "เลขบัญชี", "ชื่อบัญชี", "รหัสงาน", "แบรนด์", "ประเภท", "จำนวนเงิน", "กำหนดจ่าย", "วันที่จ่ายจริง", "สถานะ", "เลขอ้างอิง"],
      ...list.map((p) => [
        p.code, p.creator_name, p.bank_name || "", p.bank_account_no || "", p.bank_account_name || "",
        p.request_code || "", p.brand_name || "", PAYOUT_TYPE_LABEL[p.type] || p.type,
        p.amount, p.due_date || "", p.paid_at || "", p.status, p.ref_no || "",
      ]),
    ];
    downloadCsv("cms-payouts.csv", rows);
  });
  if (canPay) {
    $("#btn-add-payout").addEventListener("click", openAddPayoutModal);
  }
  draw();
}

async function openAddPayoutModal() {
  const creators = await api("/api/creators");
  const modal = openModal({
    title: "เพิ่มรายการโบนัส / ปรับปรุงยอด",
    sub: "สร้างรายการจ่ายพิเศษนอกเหนือจากที่คำนวณอัตโนมัติ",
    body: `<form id="add-pay-f">
      <div class="field"><label>ครีเอเตอร์ *</label>
        <select name="creator_id" required>
          ${creators.map((c) => `<option value="${c.id}">${e(c.display_name)} (${e(c.full_name || c.email)})</option>`).join("")}
        </select>
      </div>
      <div class="form-grid">
        <div class="field"><label>ประเภทรายการ</label>
          <select name="type">
            <option value="bonus">โบนัสพิเศษ (Bonus)</option>
            <option value="adjustment">ปรับปรุงยอด (Adjustment)</option>
          </select>
        </div>
        <div class="field"><label>จำนวนเงิน (บาท) *</label><input type="number" name="amount" step="0.01" required placeholder="เช่น 500"></div>
        <div class="field"><label>กำหนดจ่าย</label><input type="date" name="due_date" value="${new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)}"></div>
      </div>
      <div class="field"><label>เหตุผล / หมายเหตุ *</label><textarea name="note" required placeholder="เช่น โบนัสคลิปยอดวิวทะลุ 100k"></textarea></div>
    </form>`,
    foot: `<button class="btn ghost" data-close>ยกเลิก</button><button class="btn" id="add-pay-save">บันทึกรายการ</button>`,
  });
  $("#add-pay-save", modal).addEventListener("click", async () => {
    const body = Object.fromEntries(new FormData($("#add-pay-f", modal)));
    if (!body.amount || !body.note) return showToast("กรุณากรอกจำนวนเงินและเหตุผล", "err");
    try {
      await api("/api/payouts", { method: "POST", body });
      showToast("สร้างรายการจ่ายพิเศษแล้ว");
      closeModal();
      render();
    } catch (err) { showToast(err.message, "err"); }
  });
}

async function pageCreators() {
  setContent("ครีเอเตอร์", `<div class="empty">กำลังโหลด…</div>`);
  let list = await api("/api/creators");
  let search = "";

  const draw = () => {
    const rows = list.filter((c) => !search || `${c.display_name} ${c.full_name} ${c.username || ""} ${c.email} ${c.phone} ${c.line_id}`.toLowerCase().includes(search))
      .map((c) => `<tr class="clickable" data-creator="${c.id}">
        <td><div class="strong">${e(c.display_name)}</div><div class="sub">${e(c.full_name || "")}</div></td>
        <td><div class="mono strong">${e(c.username || "—")}</div><div class="sub">${e(c.email)}</div></td>
        <td>${e(c.phone || "—")}<div class="sub">LINE: ${e(c.line_id || "—")}</div></td>
        <td>${c.channels} ช่องทาง<div class="sub">${c.requests} งาน</div></td>
        <td>${c.status === "active" ? '<span class="badge green">ใช้งาน</span>' : c.status === "suspended" ? '<span class="badge red">ระงับ</span>' : '<span class="badge amber">รอตรวจสอบ</span>'}</td>
      </tr>`).join("");
    $("#creator-rows").innerHTML = rows || `<tr><td colspan="5"><div class="empty">ไม่พบครีเอเตอร์</div></td></tr>`;
    $$("[data-creator]").forEach((tr) => tr.addEventListener("click", () => openCreatorModal(Number(tr.dataset.creator))));
  };

  setContent("ครีเอเตอร์", `
    <div class="page-head"><div><h1>ครีเอเตอร์</h1><p>ข้อมูลติดต่อ ช่องทาง และเอกสารยืนยันตัวตน (คลิกที่รายชื่อเพื่อดูรายละเอียด/อนุมัติ)</p></div></div>
    <div class="card">
      <div class="toolbar">
        <div class="search"><span>${icon("search")}</span><input id="c-search" placeholder="ค้นหาชื่อ / Username ID / อีเมล / เบอร์โทร / LINE"></div>
        <span class="small muted">ทั้งหมด ${list.length} คน</span>
      </div>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>ชื่อ</th><th>Username ID / อีเมล</th><th>ติดต่อ (โทร / LINE)</th><th>ช่องทาง</th><th>สถานะ</th></tr></thead>
        <tbody id="creator-rows"></tbody>
      </table></div>
    </div>`);
  $("#c-search").addEventListener("input", (ev) => { search = ev.target.value.toLowerCase(); draw(); });
  draw();
}

async function pageBrands() {
  setContent("แบรนด์และแคมเปญ", `<div class="empty">กำลังโหลด…</div>`);
  const [brands, campaigns, platforms] = await Promise.all([
    api("/api/brands?includeInactive=1"),
    api("/api/campaigns"),
    api("/api/platforms?includeInactive=1"),
  ]);
  const isAdmin = state.me.user.role === "admin";

  setContent("แบรนด์และแคมเปญ", `
    <div class="page-head">
      <div><h1>แบรนด์ แคมเปญ และแพลตฟอร์ม (Master Data)</h1><p>เพิ่มหรือแก้ไขแบรนด์ แคมเปญ สินค้า และแพลตฟอร์มได้ทันทีโดยไม่ต้องแก้โค้ด</p></div>
      ${isAdmin ? `<div class="row">
        <button class="btn ghost" data-action="add-platform">${icon("plus")} เพิ่มแพลตฟอร์ม</button>
        <button class="btn" data-action="add-brand">${icon("plus")} เพิ่มแบรนด์</button>
      </div>` : ""}
    </div>
    <div style="display:grid;gap:14px">
      ${brands.map((b) => {
        const mine = campaigns.filter((c) => c.brand_id === b.id);
        return `<div class="card">
          <div class="card-head">
            <div>
              <h3>${e(b.name)} ${b.is_active ? '<span class="badge green">เปิดใช้งาน</span>' : '<span class="badge gray">ปิดใช้งาน</span>'}</h3>
              <div class="small muted">${e(b.category || "ไม่ระบุหมวด")} · ${e(b.contact_person || "")} ${b.contact_info ? "· " + e(b.contact_info) : ""}</div>
            </div>
            ${isAdmin ? `<div class="row">
              <button class="btn soft sm" data-action="add-campaign" data-brand="${b.id}">${icon("plus")} แคมเปญ</button>
              <button class="btn ghost sm" data-action="edit-brand" data-id="${b.id}">แก้ไขแบรนด์</button>
              <button class="btn ghost sm" data-action="toggle-brand" data-id="${b.id}" data-active="${b.is_active}">${b.is_active ? "ปิดใช้งาน" : "เปิดใช้งาน"}</button>
            </div>` : ""}
          </div>
          ${mine.map((c) => `<details open style="border:1px solid var(--line);border-radius:9px;padding:9px 12px;margin-bottom:7px">
            <summary style="cursor:pointer;font-size:13.5px">
              <b>${e(c.name)}</b> ${c.status === "open" ? '<span class="badge blue">เปิดรับ</span>' : '<span class="badge gray">ปิดรับ</span>'}
              <span class="small muted"> · ${c.start_date || ""} ถึง ${c.end_date || ""} · ${formatCommission(c)} · ${c.requestCount}${c.max_creators ? "/" + c.max_creators : ""} คำขอ</span>
            </summary>
            <div style="margin-top:9px">
              <div class="row" style="justify-content:space-between;margin-bottom:7px">
                <div class="small muted">${e(c.description || "ไม่มีรายละเอียดบรีฟ")}</div>
                ${isAdmin ? `<button class="btn ghost sm" data-action="edit-campaign" data-id="${c.id}">แก้ไขแคมเปญ</button>` : ""}
              </div>
              <table class="data"><tr><th>สินค้า</th><th>SKU</th><th class="right">ราคา</th><th class="right">สต็อก</th><th class="right">สถานะ</th>${isAdmin ? '<th class="right">จัดการ</th>' : ""}</tr>
                ${c.products.map((p) => `<tr>
                  <td>${e(p.name)}</td><td class="mono">${e(p.sku || "-")}</td>
                  <td class="right">${money(p.price)}</td><td class="right ${p.stock <= 5 ? "strong" : ""}" style="${p.stock <= 5 ? "color:#b91c1c" : ""}">${p.stock}</td>
                  <td class="right">${p.is_active ? '<span class="badge green">เปิด</span>' : '<span class="badge gray">ปิด</span>'}</td>
                  ${isAdmin ? `<td class="right"><button class="btn ghost sm" data-action="edit-product" data-campaign="${c.id}" data-id="${p.id}">แก้ไข</button></td>` : ""}
                </tr>`).join("")}
              </table>
              ${isAdmin ? `<div style="margin-top:8px"><button class="btn soft sm" data-action="add-product" data-campaign="${c.id}">${icon("plus")} เพิ่มสินค้า</button></div>` : ""}
            </div>
          </details>`).join("") || `<div class="small muted">ยังไม่มีแคมเปญ</div>`}
        </div>`;
      }).join("")}

      <div class="card">
        <div class="card-head">
          <div><h3>แพลตฟอร์มออนไลน์ (${platforms.length})</h3><div class="small muted">ใช้เป็นตัวเลือกช่องทางของครีเอเตอร์และตรวจรูปแบบลิงก์</div></div>
          ${isAdmin ? `<button class="btn soft sm" data-action="add-platform">${icon("plus")} เพิ่มแพลตฟอร์ม</button>` : ""}
        </div>
        <table class="data">
          <tr><th>ลำดับ</th><th>ชื่อแพลตฟอร์ม</th><th>รูปแบบโดเมนลิงก์ (URL Pattern)</th><th>สถานะ</th>${isAdmin ? '<th class="right">จัดการ</th>' : ""}</tr>
          ${platforms.map((pl) => `<tr>
            <td>${pl.sort_order}</td>
            <td class="strong">${e(pl.name)}</td>
            <td class="mono">${e(pl.url_pattern || "—")}</td>
            <td>${pl.is_active ? '<span class="badge green">เปิดใช้งาน</span>' : '<span class="badge gray">ปิด</span>'}</td>
            ${isAdmin ? `<td class="right"><button class="btn ghost sm" data-action="toggle-platform" data-id="${pl.id}" data-active="${pl.is_active}">${pl.is_active ? "ปิด" : "เปิด"}</button></td>` : ""}
          </tr>`).join("")}
        </table>
      </div>
    </div>`);

  if (!isAdmin) return;
  $$("[data-action=add-brand]").forEach((b) => b.addEventListener("click", () => openBrandModal()));
  $$("[data-action=edit-brand]").forEach((b) => b.addEventListener("click", () => {
    const br = brands.find((x) => String(x.id) === b.dataset.id);
    openBrandModal(br);
  }));
  $$("[data-action=add-campaign]").forEach((b) => b.addEventListener("click", () => openCampaignModal(Number(b.dataset.brand))));
  $$("[data-action=edit-campaign]").forEach((b) => b.addEventListener("click", () => {
    const cp = campaigns.find((x) => String(x.id) === b.dataset.id);
    openCampaignModal(cp.brand_id, cp);
  }));
  $$("[data-action=add-product]").forEach((b) => b.addEventListener("click", () => openProductModal(Number(b.dataset.campaign))));
  $$("[data-action=edit-product]").forEach((b) => b.addEventListener("click", () => {
    const cp = campaigns.find((x) => String(x.id) === b.dataset.campaign);
    const pr = (cp ? cp.products : []).find((x) => String(x.id) === b.dataset.id);
    openProductModal(Number(b.dataset.campaign), pr);
  }));
  $$("[data-action=toggle-brand]").forEach((b) => b.addEventListener("click", async () => {
    try {
      await api("/api/brands/" + b.dataset.id, { method: "PUT", body: { is_active: b.dataset.active !== "1" } });
      showToast("อัปเดตสถานะแบรนด์แล้ว");
      render();
    } catch (err) { showToast(err.message, "err"); }
  }));
  $$("[data-action=add-platform]").forEach((b) => b.addEventListener("click", openAddPlatformModal));
  $$("[data-action=toggle-platform]").forEach((b) => b.addEventListener("click", async () => {
    try {
      await api("/api/platforms/" + b.dataset.id, { method: "PUT", body: { is_active: b.dataset.active !== "1" } });
      showToast("อัปเดตสถานะแพลตฟอร์มแล้ว");
      render();
    } catch (err) { showToast(err.message, "err"); }
  }));
}

async function pageReports() {
  setContent("รายงาน", `<div class="empty">กำลังโหลด…</div>`);
  const r = await api("/api/reports");
  state.data.reports = r;

  setContent("รายงาน", `
    <div class="page-head"><div><h1>รายงาน</h1><p>สรุปผลงานและยอดจ่ายตามแบรนด์ ครีเอเตอร์ และเดือน</p></div></div>
    <div class="grid cols-4" style="margin-bottom:14px">
      <div class="stat"><div class="label">คำขอทั้งหมด</div><div class="value">${r.totals.requests}</div></div>
      <div class="stat good"><div class="label">ตรวจผ่าน / จ่ายแล้ว</div><div class="value">${r.totals.verified}</div></div>
      <div class="stat good"><div class="label">ยอดจ่ายสะสม</div><div class="value">${money(r.totals.paidTotal)}</div></div>
      <div class="stat danger"><div class="label">ยอดค้างจ่าย</div><div class="value">${money(r.totals.pendingTotal)}</div></div>
    </div>
    <div class="grid cols-2">
      <div class="card">
        <div class="card-head"><h3>ตามแบรนด์</h3><button class="btn ghost sm" data-csv="brand">ส่งออก CSV</button></div>
        <table class="data"><tr><th>แบรนด์</th><th class="right">คำขอ</th><th class="right">ผ่าน</th><th class="right">จ่ายแล้ว (บาท)</th></tr>
          ${r.byBrand.map((b) => `<tr><td>${e(b.brand)}</td><td class="right">${b.requests}</td><td class="right">${b.verified}</td><td class="right">${Number(b.paid).toLocaleString("th-TH")}</td></tr>`).join("")}
        </table>
      </div>
      <div class="card">
        <div class="card-head"><h3>ตามครีเอเตอร์</h3><button class="btn ghost sm" data-csv="creator">ส่งออก CSV</button></div>
        <table class="data"><tr><th>ครีเอเตอร์</th><th class="right">คำขอ</th><th class="right">ผ่าน</th><th class="right">จ่ายแล้ว (บาท)</th></tr>
          ${r.byCreator.map((c) => `<tr><td>${e(c.creator || "-")}</td><td class="right">${c.requests}</td><td class="right">${c.verified}</td><td class="right">${Number(c.paid).toLocaleString("th-TH")}</td></tr>`).join("")}
        </table>
      </div>
    </div>
    <div class="card">
      <div class="card-head"><h3>การจ่ายรายเดือน</h3><button class="btn ghost sm" data-csv="month">ส่งออก CSV</button></div>
      <table class="data"><tr><th>เดือน</th><th class="right">จำนวนรายการ</th><th class="right">ยอดรวม (บาท)</th></tr>
        ${r.byMonth.map((m) => `<tr><td>${e(m.month || "-")}</td><td class="right">${m.payments}</td><td class="right">${Number(m.total).toLocaleString("th-TH")}</td></tr>`).join("") || `<tr><td colspan="3"><div class="empty">ยังไม่มีข้อมูล</div></td></tr>`}
      </table>
    </div>`);

  $$("[data-csv]").forEach((btn) => btn.addEventListener("click", () => {
    const map = {
      brand: [["แบรนด์", "คำขอ", "ผ่าน", "จ่าย"], r.byBrand.map((b) => [b.brand, b.requests, b.verified, b.paid])],
      creator: [["ครีเอเตอร์", "คำขอ", "ผ่าน", "จ่าย"], r.byCreator.map((c) => [c.creator, c.requests, c.verified, c.paid])],
      month: [["เดือน", "รายการ", "ยอดรวม"], r.byMonth.map((m) => [m.month, m.payments, m.total])],
    }[btn.dataset.csv];
    downloadCsv(`cms-report-${btn.dataset.csv}.csv`, map);
  }));
}

async function pageActivity() {
  setContent("ประวัติการใช้งาน", `<div class="empty">กำลังโหลด…</div>`);
  const list = await api("/api/activity");
  // Plain Thai names for the system's action codes
  const ACTION_LABEL = {
    add_channel: "เพิ่มช่องทาง", approve_payout: "อนุมัติการจ่ายเงิน", approve_request: "อนุมัติคำขอ",
    backup_db: "สำรองฐานข้อมูล", cancel_payout: "ยกเลิกรายการจ่าย", cancel_request: "ยกเลิกคำขอ",
    change_bank_account: "เปลี่ยนบัญชีธนาคาร", change_password: "เปลี่ยนรหัสผ่าน", clear_demo_data: "ล้างข้อมูลตัวอย่าง",
    create_brand: "เพิ่มแบรนด์", create_campaign: "เพิ่มแคมเปญ", create_payout: "สร้างรายการจ่าย",
    create_platform: "เพิ่มแพลตฟอร์ม", create_product: "เพิ่มสินค้า", create_request: "ส่งคำขอสินค้า",
    create_user: "เพิ่มผู้ใช้", creator_notes: "บันทึกโน้ตครีเอเตอร์", creator_status: "เปลี่ยนสถานะครีเอเตอร์",
    extend_request: "ขยายกำหนดส่ง", pay_payout: "บันทึกการโอนเงิน", receive_request: "ยืนยันรับสินค้า",
    reject_posted_link: "ตีกลับลิงก์โพสต์", reject_request: "ไม่อนุมัติคำขอ", review_clip: "ตรวจคลิป",
    ship_request: "ส่งสินค้า", submit_clip: "ส่งคลิป", submit_posted: "ส่งลิงก์โพสต์",
    update_brand: "แก้ไขแบรนด์", update_campaign: "แก้ไขแคมเปญ", update_platform: "แก้ไขแพลตฟอร์ม",
    update_product: "แก้ไขสินค้า", update_profile: "แก้ไขโปรไฟล์", update_user: "แก้ไขผู้ใช้",
    upload_doc: "อัปโหลดเอกสาร", verify_request: "ยืนยันโพสต์ผ่าน", login: "เข้าสู่ระบบ", logout: "ออกจากระบบ",
  };
  const ENTITY_LABEL = { request: "คำขอ", clip: "คลิป", payout: "รายการจ่าย", creator: "ครีเอเตอร์", user: "ผู้ใช้", brand: "แบรนด์", campaign: "แคมเปญ", product: "สินค้า", platform: "แพลตฟอร์ม" };
  // Pull a readable summary out of the stored detail (often JSON) instead of showing it raw
  const detailText = (a) => {
    const raw = String(a.detail || "");
    let obj = null;
    try { obj = raw.trim().startsWith("{") ? JSON.parse(raw) : null; } catch { obj = null; }
    if (!obj) return raw.slice(0, 120);
    const bits = [];
    if (obj.request) bits.push(obj.request);
    if (obj.result) bits.push(obj.result === "approved" ? "ผ่าน" : obj.result === "revision" ? "ให้แก้ไข" : obj.result);
    if (obj.version) bits.push(`เวอร์ชัน ${obj.version}`);
    if (obj.tracking_no) bits.push(`เลขพัสดุ ${obj.tracking_no}`);
    if (obj.reason) bits.push(`เหตุผล: ${obj.reason}`);
    if (obj.feedback) bits.push(`ความเห็น: ${obj.feedback}`);
    if (obj.clipDue) bits.push(`ส่งคลิปภายใน ${fdate(obj.clipDue)}`);
    return bits.join(" · ");
  };
  setContent("ประวัติการใช้งาน", `
    <div class="page-head"><div><h1>ประวัติการใช้งาน</h1><p>ทุกการกระทำในระบบ สำหรับตรวจสอบย้อนหลัง</p></div></div>
    <div class="card"><div class="table-wrap"><table class="data">
      <thead><tr><th>เวลา</th><th>ผู้ใช้</th><th>การกระทำ</th><th>รายละเอียด</th></tr></thead>
      <tbody>${list.map((a) => `<tr>
        <td class="small nowrap">${fdatetime(a.created_at)}</td>
        <td class="nowrap">${e(a.user_name || "ระบบ")}</td>
        <td class="nowrap">${e(ACTION_LABEL[a.action] || a.action)}</td>
        <td class="small muted">${e(ENTITY_LABEL[a.entity] || a.entity || "")}${a.entity_id ? ` #${e(a.entity_id)}` : ""}${detailText(a) ? ` · ${e(detailText(a))}` : ""}</td>
      </tr>`).join("") || `<tr><td colspan="4"><div class="empty">ยังไม่มีประวัติ</div></td></tr>`}</tbody>
    </table></div></div>`);
}

async function pageSettings() {
  setContent("ตั้งค่าและผู้ใช้", `<div class="empty">กำลังโหลด…</div>`);
  const [users, backups, health] = await Promise.all([
    api("/api/users"),
    api("/api/backups"),
    api("/api/health").catch(() => ({ supabase: { enabled: false, healthy: false, lastError: "ตรวจสถานะไม่สำเร็จ" } })),
  ]);
  const myUser = users.find((u) => u.id === state.me.user.id) || state.me.user;
  const sb = (health && health.supabase) || {};
  const save = sb.save || {};
  const saveFailed = save.ok === false;
  const sbOk = sb.enabled && sb.healthy === true && !saveFailed;

  setContent("ตั้งค่าและผู้ใช้", `
    <div class="page-head">
      <div><h1>ตั้งค่าและจัดการผู้ใช้</h1><p>เปลี่ยน Username ID / รหัสผ่านผู้ดูแลระบบ จัดการบัญชีทีมงาน และเตรียมพร้อมเปิดใช้งานจริง</p></div>
      <div class="row">
        <button class="btn soft" id="btn-edit-self">เปลี่ยน Username / รหัสผ่านของฉัน</button>
        <button class="btn ghost" id="btn-backup-now">สำรองฐานข้อมูล</button>
        <button class="btn" id="btn-add-user">${icon("plus")} เพิ่มผู้ใช้งาน</button>
      </div>
    </div>
    <div class="card" style="margin-bottom:14px;${sbOk ? "border-color:#fed7aa;background:#fff7ed" : "border-color:#fca5a5;background:#fef2f2"}">
      <div class="row" style="justify-content:space-between;align-items:center">
        <div>
          <div class="strong" style="color:${sbOk ? "#c2410c" : "#b91c1c"}">${sbOk
            ? "เชื่อมต่อฐานข้อมูล Supabase ปกติ"
            : saveFailed
              ? "บันทึกข้อมูลลง Supabase ไม่สำเร็จ — ข้อมูลที่แก้ล่าสุดอาจหายเมื่อเซิร์ฟเวอร์รีสตาร์ต"
              : "เชื่อมต่อ Supabase ไม่ได้ (โปรเจกต์อาจถูก Pause หรือยังไม่พร้อม)"}</div>
          <div class="small muted" style="margin-top:2px">
            ${sbOk
              ? `ซิงค์ล่าสุด: ${fdatetime(sb.lastSyncedAt)} · ${e(sb.url || "")}`
              : saveFailed
                ? `สาเหตุ: ${e(save.lastError || "ไม่ทราบสาเหตุ")} · เมื่อ ${fdatetime(save.lastErrorAt)} · ชนิดคีย์: ${e(sb.keyKind || "—")}`
                : `สาเหตุ: ${e(sb.lastError || "ไม่สามารถติดต่อโฮสต์ Supabase ได้")} — หากใช้ Supabase Free Plan เกิน 7 วันที่ไม่มีการใช้งาน โปรเจกต์จะถูก Pause อัตโนมัติ กรุณากด Restore ในหน้า Supabase Dashboard`}
          </div>
        </div>
        <a class="btn ${sbOk ? "soft" : "danger"} sm" href="https://supabase.com/dashboard/project/iftiyqhdczusjcsazinp" target="_blank">เปิด Supabase Dashboard</a>
      </div>
    </div>
    <div class="grid side">
      <div class="card">
        <div class="card-head"><h3>บัญชีผู้ใช้งานในระบบ (${users.length})</h3></div>
        <div class="table-wrap"><table class="data">
          <tr><th>ชื่อ</th><th>Username ID</th><th>อีเมล</th><th>บทบาท</th><th>สถานะ</th><th>เข้าใช้ล่าสุด</th><th class="right">จัดการ</th></tr>
          ${users.map((u) => `<tr>
            <td class="strong">${e(u.name)}${u.id === state.me.user.id ? ' <span class="badge blue" style="font-size:10px;padding:1px 6px">ฉัน</span>' : ""}</td>
            <td class="mono">${e(u.username || "—")}</td>
            <td>${e(u.email)}</td>
            <td><span class="tag">${e(ROLE_LABEL[u.role] || u.role)}</span></td>
            <td>${u.status === "active" ? '<span class="badge green">ใช้งาน</span>' : '<span class="badge red">ระงับ</span>'}</td>
            <td class="small muted">${fdatetime(u.last_login_at)}</td>
            <td class="right"><button class="btn ghost sm" data-edit-user="${u.id}">แก้ไข / เปลี่ยนรหัส</button></td>
          </tr>`).join("")}
        </table></div>
      </div>
      <div>
        <div class="card" style="margin-bottom:14px;border-color:#fde68a;background:#fffbeb">
          <div class="card-head"><h3>เตรียมระบบเปิดใช้งานจริง</h3></div>
          <div class="small muted" style="margin-bottom:10px">ลบเฉพาะข้อมูลตัวอย่าง Demo (ครีเอเตอร์ <code>@demo.local</code> และแบรนด์ตัวอย่าง <code>ABC Coffee</code>, <code>Glow Skin</code>, <code>Freshy Home</code>) โดยยังคงบัญชี Admin / ทีมงาน / ข้อมูลจริงที่คุณเพิ่มไว้ทั้งหมด</div>
          <button class="btn danger sm" id="btn-clear-demo">ล้างข้อมูลตัวอย่าง Demo</button>
        </div>
        <div class="card">
          <div class="card-head"><h3>ไฟล์สำรองฐานข้อมูล (${backups.length})</h3></div>
          <div class="small muted" style="margin-bottom:8px">ข้อมูลหลักถูกซิงค์ลง Supabase Cloud อัตโนมัติทุกครั้งที่มีการแก้ไข</div>
          ${backups.map((b) => `<div class="doc-item" style="margin-bottom:6px">
            <div style="flex:1">
              <div class="mono small strong">${e(b.name)}</div>
              <div class="small muted">${fdatetime(b.created_at)} · ${(b.size / 1024).toFixed(1)} KB</div>
            </div>
          </div>`).join("") || `<div class="small muted">กดปุ่ม "สำรองฐานข้อมูล" ด้านบนเพื่อสร้างจุดสำรองชั่วคราว</div>`}
        </div>
      </div>
    </div>`);

  $("#btn-edit-self").addEventListener("click", () => openUserModal(myUser));
  $("#btn-backup-now").addEventListener("click", async () => {
    try {
      const b = await api("/api/backups", { method: "POST" });
      showToast(`สำรองข้อมูลสำเร็จ: ${b.name}`);
      render();
    } catch (err) { showToast(err.message, "err"); }
  });
  $("#btn-clear-demo").addEventListener("click", () => {
    const modal = openModal({
      title: "ยืนยันการล้างข้อมูลตัวอย่าง Demo",
      sub: "การกระทำนี้จะลบข้อมูลทดสอบออกทั้งหมดเพื่อให้ระบบพร้อมรับครีเอเตอร์และแบรนด์จริง",
      body: `<div class="small">
        <p style="margin-bottom:8px"><b>รายการที่จะถูกลบ:</b></p>
        <ul style="padding-left:18px;margin-bottom:10px">
          <li>ครีเอเตอร์ตัวอย่าง: <code>beauty.pim</code>, <code>abc.eats</code>, <code>daily.mook</code>, <code>fit.jane</code></li>
          <li>แบรนด์ตัวอย่าง: <code>ABC Coffee</code>, <code>Glow Skin</code>, <code>Freshy Home</code> และคำขอ/รายการจ่ายของตัวอย่างทั้งหมด</li>
        </ul>
        <p style="color:#c2410c"><b>รายการที่ยังคงเก็บไว้:</b> บัญชี Admin, Finance, Viewer, แพลตฟอร์มทั้ง 8 แพลตฟอร์ม และข้อมูลจริงที่คุณสร้างเองทั้งหมด</p>
      </div>`,
      foot: `<button class="btn ghost" data-close>ยกเลิก</button><button class="btn danger" id="confirm-clear-demo">ยืนยันล้างข้อมูล Demo</button>`,
    });
    $("#confirm-clear-demo", modal).addEventListener("click", async () => {
      try {
        await api("/api/admin/clear-demo", { method: "POST" });
        showToast("ล้างข้อมูลตัวอย่าง Demo เรียบร้อยแล้ว ระบบพร้อมใช้งานจริง!");
        closeModal();
        render();
      } catch (err) { showToast(err.message, "err"); }
    });
  });

  $("#btn-add-user").addEventListener("click", () => openUserModal());
  $$("[data-edit-user]").forEach((btn) => btn.addEventListener("click", () => {
    const u = users.find((x) => String(x.id) === btn.dataset.editUser);
    openUserModal(u);
  }));
}

function openUserModal(user = null) {
  const isSelf = user && user.id === state.me.user.id;
  const modal = openModal({
    title: isSelf ? "เปลี่ยน Username ID / รหัสผ่านของฉัน" : (user ? `แก้ไขผู้ใช้งาน: ${user.name}` : "เพิ่มผู้ใช้งานใหม่"),
    sub: isSelf ? "เปลี่ยนชื่อเข้าสู่ระบบ (Username ID), อีเมล หรือรหัสผ่านใหม่ได้ทันที" : "",
    body: `<form id="uf">
      <div class="field"><label>ชื่อที่แสดง *</label><input name="name" required value="${e(user ? user.name : "")}"></div>
      <div class="form-grid">
        <div class="field"><label>Username ID (สำหรับเข้าสู่ระบบ) *</label><input name="username" required value="${e(user ? user.username || "" : "")}" placeholder="เช่น staff01"></div>
        <div class="field"><label>อีเมล *</label><input type="email" name="email" required value="${e(user ? user.email || "" : "")}" placeholder="staff@cms.local"></div>
      </div>
      ${isSelf ? "" : `<div class="form-grid">
        <div class="field"><label>บทบาท (Role)</label>
          <select name="role">
            ${["admin", "finance", "viewer", "creator"].map((r) => `<option value="${r}" ${user && user.role === r ? "selected" : ""}>${ROLE_LABEL[r]} (${r})</option>`).join("")}
          </select>
        </div>
        ${user ? `<div class="field"><label>สถานะ</label>
          <select name="status">
            <option value="active" ${user.status === "active" ? "selected" : ""}>ใช้งาน (active)</option>
            <option value="suspended" ${user.status === "suspended" ? "selected" : ""}>ระงับ (suspended)</option>
          </select>
        </div>` : ""}
      </div>`}
      <div class="field"><label>${user ? "ตั้งรหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร — เว้นว่างหากไม่เปลี่ยน)" : "รหัสผ่าน (อย่างน้อย 8 ตัวอักษร) *"}</label>
        <input type="password" name="password" minlength="8" ${user ? "" : "required"} autocomplete="new-password" placeholder="••••••••">
      </div>
      ${isSelf ? `<div class="field"><label>รหัสผ่านปัจจุบัน (จำเป็นเมื่อตั้งรหัสผ่านใหม่)</label>
        <input type="password" name="current_password" autocomplete="current-password" placeholder="••••••••">
      </div>` : ""}
    </form>`,
    foot: `<button class="btn ghost" data-close>ยกเลิก</button><button class="btn" id="us">บันทึก</button>`,
  });
  $("#us", modal).addEventListener("click", async () => {
    const body = Object.fromEntries(new FormData($("#uf", modal)));
    if (user && !body.password) { delete body.password; delete body.current_password; }
    try {
      if (user) {
        await api("/api/users/" + user.id, { method: "PUT", body });
        showToast(isSelf ? "เปลี่ยนข้อมูลบัญชี / รหัสผ่านของคุณเรียบร้อยแล้ว" : "อัปเดตข้อมูลผู้ใช้แล้ว");
        if (isSelf) await refreshMe();
      } else {
        await api("/api/users", { method: "POST", body });
        showToast("เพิ่มผู้ใช้งานใหม่แล้ว");
      }
      closeModal();
      render();
    } catch (err) { showToast(err.message, "err"); }
  });
}

/* ---------------- shared modals ---------------- */
function openChangePasswordModal() {
  const modal = openModal({
    title: "เปลี่ยนรหัสผ่าน",
    sub: "เมื่อเปลี่ยนแล้ว อุปกรณ์อื่นที่ล็อกอินบัญชีนี้ไว้จะถูกออกจากระบบ",
    body: `<form id="pwf" autocomplete="on">
      <input type="text" name="username" autocomplete="username" value="${e(state.me.user.username || state.me.user.email)}" hidden>
      <div class="field"><label>รหัสผ่านปัจจุบัน *</label><input type="password" name="current_password" required autocomplete="current-password"></div>
      <div class="field"><label>รหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร) *</label><input type="password" name="new_password" required minlength="8" autocomplete="new-password"></div>
      <div class="field"><label>ยืนยันรหัสผ่านใหม่ *</label><input type="password" name="confirm_password" required minlength="8" autocomplete="new-password"></div>
      <div id="pw-err" style="color:#b91c1c;font-size:12.5px"></div>
    </form>`,
    foot: `<button class="btn ghost" data-close>ยกเลิก</button><button class="btn" id="pw-save">บันทึกรหัสผ่านใหม่</button>`,
  });
  $("#pw-save", modal).addEventListener("click", async () => {
    const form = $("#pwf", modal);
    const body = Object.fromEntries(new FormData(form));
    const err = $("#pw-err", modal);
    if (!body.current_password || !body.new_password) { err.textContent = "กรุณากรอกให้ครบทุกช่อง"; return; }
    if (body.new_password.length < 8) { err.textContent = "รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร"; return; }
    if (body.new_password !== body.confirm_password) { err.textContent = "รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน"; return; }
    try {
      await api("/api/me/password", { method: "PUT", body: { current_password: body.current_password, new_password: body.new_password } });
      closeModal();
      showToast("เปลี่ยนรหัสผ่านเรียบร้อยแล้ว");
    } catch (ex) { err.textContent = ex.message; }
  });
}

function openNotifications() {
  api("/api/notifications").then(async (d) => {
    openModal({
      title: "การแจ้งเตือน",
      body: d.items.length ? d.items.map((n) => `<div class="doc-item" style="margin-bottom:6px;${n.is_read ? "" : "background:#fff7ed"}">
          <div style="flex:1"><div class="strong small">${e(n.title)}</div><div class="small muted">${e(n.message || "")}</div>
          <div class="small" style="font-size:10.5px;color:#94a3b8">${fdatetime(n.created_at)}</div></div>
          ${n.link ? `<a class="small" href="${e(n.link)}" data-close>เปิด</a>` : ""}
        </div>`).join("") : `<div class="empty">ไม่มีการแจ้งเตือน</div>`,
      foot: `<button class="btn ghost" data-close>ปิด</button>`,
    });
    if (d.unread) {
      await api("/api/notifications/read", { method: "POST" });
      await refreshMe();
      const bell = $("[data-action=notifications] .dot");
      if (bell) bell.remove();
    }
  }).catch((err) => showToast(err.message, "err"));
}

async function openRequestModal(id) {
  try {
    const r = await api("/api/requests/" + id);
    const clipRows = r.clips.map((c) => `
      <div class="doc-item" style="margin-bottom:6px;align-items:flex-start">
        <div style="flex:1">
          <div class="strong small">เวอร์ชัน ${c.version} ${badge(c.status)}</div>
          <div class="small muted">${e(c.caption || "ไม่มีแคปชัน")}</div>
          <div class="small">
            ${c.video_url ? `<a href="${e(c.video_url)}" target="_blank">ลิงก์คลิป</a>` : ""}
            ${c.video_file_name ? `<a href="/api/files/${c.video_file_id}" target="_blank">ไฟล์: ${e(c.video_file_name)}</a>` : ""}
            ${c.posted_url ? ` · <a href="${e(c.posted_url)}" target="_blank">ลิงก์โพสต์จริง</a>` : ""}
            ${c.screenshot_name ? ` · <a href="/api/files/${c.screenshot_id}" target="_blank">ภาพแคปหน้าจอ</a>` : ""}
          </div>
          ${c.feedback ? `<div class="small" style="color:#b45309">ผลตรวจ: ${e(c.feedback)}</div>` : ""}
        </div>
      </div>`).join("");

    const actions = [];
    if (r.can.receive) actions.push(`<button class="btn" data-form="receive">ยืนยันรับสินค้าแล้ว</button>`);
    if (r.can.submitClip) actions.push(`<button class="btn" data-form="clip">ส่งคลิป</button>`);
    if (r.can.submitPosted) actions.push(`<button class="btn" data-form="posted">ส่งลิงก์โพสต์</button>`);
    if (r.can.approve) actions.push(`<button class="btn" data-form="approve">อนุมัติคำขอ</button>`);
    if (r.can.reject) actions.push(`<button class="btn danger" data-form="reject">ไม่อนุมัติ</button>`);
    if (r.can.ship) actions.push(`<button class="btn" data-form="ship">บันทึกการจัดส่ง</button>`);
    if (r.can.verify) actions.push(`<button class="btn" data-form="verify">ตรวจผ่านและสร้างรายการจ่าย</button>`);
    if (r.can.rejectPost) actions.push(`<button class="btn danger" data-form="reject_post">ตีกลับลิงก์โพสต์</button>`);
    if (r.can.extend) actions.push(`<button class="btn ghost" data-form="extend">เลื่อนกำหนด</button>`);
    if (r.can.cancel) actions.push(`<button class="btn ghost" data-form="cancel">ยกเลิกคำขอ</button>`);

    const modal = openModal({
      title: `${e(r.brand_name)} · ${e(r.product_name)}`,
      sub: `${r.code} · ${e(r.creator_name)}${r.channel_name ? " · " + e(r.channel_name) : ""}`,
      wide: true,
      body: `
        <div class="row" style="justify-content:space-between;margin-bottom:10px">
          <div class="pill-row">${badge(r.status)}${r.overdue ? '<span class="badge red">เลยกำหนด</span>' : ""}</div>
          <div class="strong">${r.payout ? `ยอดจ่าย: ${money(r.payout.amount)}` : `ค่าตอบแทนประเมิน: ${money(r.estimated_payout)}`}</div>
        </div>
        <div class="grid cols-2">
          <div class="small">
            <div class="muted">แคมเปญ / เรทค่าตอบแทน</div><div>${e(r.campaign_name)} (${formatCommission(r)})</div>
            <div class="muted" style="margin-top:7px">จำนวนคลิป</div><div>${r.clip_count} คลิป</div>
            <div class="muted" style="margin-top:7px">กำหนดส่งคลิป / โพสต์</div><div>${fdate(r.clip_due_at)} / ${fdate(r.post_due_at)}</div>
            ${r.note ? `<div class="muted" style="margin-top:7px">หมายเหตุ</div><div>${e(r.note)}</div>` : ""}
          </div>
          <div class="small">
            <div class="muted">รูปแบบการขอสินค้าตัวอย่าง</div>
            <div><b>${r.request_mode === "direct_ship" ? "แบรนด์จัดส่งตรงตามที่อยู่โปรไฟล์" : `กดขอตัวอย่างในแพลตฟอร์ม (${e(r.sample_platform || "TikTok Shop")})`}</b></div>
            ${r.platform_order_ref ? `<div class="muted" style="margin-top:7px">ชื่อแอคเคาท์ / เลขคำขอในแพลตฟอร์ม</div><div class="mono strong">${e(r.platform_order_ref)}</div>` : ""}
            ${r.sample_proof_id ? `<div style="margin-top:7px"><a class="btn soft sm" href="/api/files/${r.sample_proof_id}" target="_blank">ดูภาพแคปหน้าจอการกดขอตัวอย่าง</a></div>` : ""}
            <div class="muted" style="margin-top:7px">ช่องทางที่โพสต์</div><div>${e(r.channel_name || "—")} ${r.channel_platform ? "· " + e(r.channel_platform) : ""}</div>
            <div class="muted" style="margin-top:7px">ติดต่อครีเอเตอร์</div><div>${e(r.creator_phone || "—")} ${r.creator_line ? "· LINE " + e(r.creator_line) : ""}</div>
            ${r.tracking_no ? `<div class="muted" style="margin-top:7px">พัสดุจัดส่ง</div><div>${e(r.carrier || "")} ${e(r.tracking_no)}</div>` : ""}
            ${r.reject_reason ? `<div class="muted" style="margin-top:7px">เหตุผลที่ต้องแก้ไข/ไม่อนุมัติ</div><div style="color:#b91c1c;font-weight:600">${e(r.reject_reason)}</div>` : ""}
            ${r.sales_amount ? `<div class="muted" style="margin-top:7px">ยอดขายที่แจ้ง</div><div>${money(r.sales_amount)}</div>` : ""}
          </div>
        </div>
        <div class="divider"></div>
        <div class="card-head"><h3 style="font-size:14px">ประวัติคลิปและการโพสต์</h3></div>
        ${clipRows || `<div class="small muted">ยังไม่มีการส่งคลิป</div>`}
        <div class="divider"></div>
        <div class="row" id="req-actions">${actions.join("") || `<span class="small muted">ไม่มีรายการให้ดำเนินการในสถานะนี้</span>`}</div>
        <div id="req-form"></div>`,
      foot: `<button class="btn ghost" data-close>ปิด</button>`,
    });

    const submitAction = async (body, msg) => {
      try {
        await api(`/api/requests/${r.id}/actions`, { method: "POST", body });
        showToast(msg);
        closeModal();
        await refreshMe();
        render();
      } catch (err) { showToast(err.message, "err"); }
    };

    $$("[data-form]", modal).forEach((btn) => btn.addEventListener("click", () => {
      const kind = btn.dataset.form;
      const box = $("#req-form", modal);
      const today = new Date();
      const plus = (n) => new Date(today.getTime() + n * 86400000).toISOString().slice(0, 10);

      if (kind === "approve") {
        box.innerHTML = `<div class="card" style="margin-top:12px">
          <div class="small muted" style="margin-bottom:8px">เมื่ออนุมัติแล้ว ระบบจะตัดสต็อกสินค้า 1 ชิ้นอัตโนมัติ (คงเหลือปัจจุบัน: ${r.product_stock} ชิ้น)</div>
          <div class="form-grid">
            <div class="field"><label>กำหนดส่งคลิป</label><input type="date" id="f-clip" value="${dateInput(r.clip_due_at) || plus(7)}"></div>
            <div class="field"><label>กำหนดโพสต์</label><input type="date" id="f-post" value="${dateInput(r.post_due_at) || plus(10)}"></div>
          </div>
          <button class="btn" id="f-save">ยืนยันอนุมัติ</button></div>`;
        $("#f-save", modal).addEventListener("click", () => submitAction({ action: "approve", clip_due_at: $("#f-clip", modal).value, post_due_at: $("#f-post", modal).value }, "อนุมัติคำขอแล้ว"));
      } else if (kind === "reject") {
        box.innerHTML = `<div class="card" style="margin-top:12px">
          <div class="field"><label>เหตุผลที่ไม่อนุมัติ *</label><textarea id="f-reason" required></textarea></div>
          <button class="btn danger" id="f-save">ยืนยันไม่อนุมัติ</button></div>`;
        $("#f-save", modal).addEventListener("click", () => {
          const reason = $("#f-reason", modal).value.trim();
          if (!reason) return showToast("กรุณาระบุเหตุผล", "err");
          submitAction({ action: "reject", reason }, "บันทึกผลแล้ว");
        });
      } else if (kind === "ship") {
        box.innerHTML = `<div class="card" style="margin-top:12px">
          <div class="form-grid">
            <div class="field"><label>ขนส่ง</label><input id="f-carrier" placeholder="Kerry / Flash / J&T / ไปรษณีย์"></div>
            <div class="field"><label>เลขพัสดุ *</label><input id="f-track" placeholder="TH..."></div>
          </div>
          <button class="btn" id="f-save">บันทึกการจัดส่ง</button></div>`;
        $("#f-save", modal).addEventListener("click", () => {
          const tracking_no = $("#f-track", modal).value.trim();
          if (!tracking_no) return showToast("กรุณากรอกเลขพัสดุ", "err");
          submitAction({ action: "ship", tracking_no, carrier: $("#f-carrier", modal).value }, "บันทึกการจัดส่งแล้ว");
        });
      } else if (kind === "extend") {
        box.innerHTML = `<div class="card" style="margin-top:12px">
          <div class="form-grid">
            <div class="field"><label>กำหนดส่งคลิปใหม่</label><input type="date" id="f-clip" value="${dateInput(r.clip_due_at)}"></div>
            <div class="field"><label>กำหนดโพสต์ใหม่</label><input type="date" id="f-post" value="${dateInput(r.post_due_at)}"></div>
            <div class="field full"><label>เหตุผลการเลื่อนกำหนด</label><input id="f-reason" placeholder="เช่น ขนส่งล่าช้า"></div>
          </div>
          <button class="btn" id="f-save">บันทึกการเลื่อนกำหนด</button></div>`;
        $("#f-save", modal).addEventListener("click", () => submitAction({
          action: "extend", clip_due_at: $("#f-clip", modal).value, post_due_at: $("#f-post", modal).value, reason: $("#f-reason", modal).value,
        }, "เลื่อนกำหนดแล้ว"));
      } else if (kind === "cancel") {
        box.innerHTML = `<div class="card" style="margin-top:12px">
          <div class="field"><label>เหตุผลการยกเลิก *</label><input id="f-reason" placeholder="ระบุเหตุผลการยกเลิก"></div>
          <button class="btn danger" id="f-save">ยืนยันยกเลิก</button></div>`;
        $("#f-save", modal).addEventListener("click", () => submitAction({ action: "cancel", reason: $("#f-reason", modal).value }, "ยกเลิกคำขอแล้ว"));
      } else if (kind === "receive") {
        submitAction({ action: "receive" }, "ยืนยันรับสินค้าแล้ว");
      } else if (kind === "verify") {
        box.innerHTML = `<div class="card" style="margin-top:12px">
          <div class="small muted" style="margin-bottom:8px">ระบบจะสร้างรายการจ่ายอัตโนมัติจำนวน <b>${money(r.estimated_payout)}</b> (${formatCommission(r)})</div>
          <button class="btn" id="f-save">ยืนยันตรวจผ่านและสร้างรายการจ่าย</button></div>`;
        $("#f-save", modal).addEventListener("click", () => submitAction({ action: "verify" }, "ตรวจผ่านและสร้างรายการจ่ายแล้ว"));
      } else if (kind === "reject_post") {
        box.innerHTML = `<div class="card" style="margin-top:12px">
          <div class="field"><label>เหตุผลที่ตีกลับลิงก์โพสต์ *</label><textarea id="f-reason" placeholder="เช่น ลิงก์เปิดไม่ได้ หรือยังไม่ได้ติดแฮชแท็กตามบรีฟ" required></textarea></div>
          <button class="btn danger" id="f-save">ยืนยันตีกลับให้แก้ไข</button></div>`;
        $("#f-save", modal).addEventListener("click", () => {
          const reason = $("#f-reason", modal).value.trim();
          if (!reason) return showToast("กรุณาระบุเหตุผล", "err");
          submitAction({ action: "reject_post", reason }, "ตีกลับลิงก์โพสต์ให้ครีเอเตอร์แก้ไขแล้ว");
        });
      } else if (kind === "clip") {
        box.innerHTML = `<div class="card" style="margin-top:12px">
          <div class="field"><label>ลิงก์คลิป (Google Drive / TikTok / YouTube)</label><input id="f-url" placeholder="https://..."></div>
          <div class="field"><label>หรืออัปโหลดไฟล์วิดีโอ (mp4, mov, webm ≤ 300 MB)</label><input type="file" id="f-file" accept=".mp4,.mov,.webm">
            <div class="progress" id="f-prog" style="display:none"><div></div></div></div>
          <div class="field"><label>แคปชัน / สคริปต์ / สรุปเนื้อหา</label><textarea id="f-cap"></textarea></div>
          <button class="btn" id="f-save">ส่งให้ตรวจ</button></div>`;
        let fileId = null;
        $("#f-file", modal).addEventListener("change", async (ev) => {
          const file = ev.target.files[0];
          if (!file) return;
          const prog = $("#f-prog", modal);
          prog.style.display = "block";
          try {
            const up = await uploadFile(file, "video", (p) => { prog.firstElementChild.style.width = p + "%"; });
            fileId = up.id;
            showToast("อัปโหลดไฟล์วิดีโอแล้ว");
          } catch (err) { showToast(err.message, "err"); }
        });
        $("#f-save", modal).addEventListener("click", async () => {
          const video_url = $("#f-url", modal).value.trim();
          if (!video_url && !fileId) return showToast("กรุณาแนบไฟล์หรือวางลิงก์", "err");
          try {
            await api(`/api/requests/${r.id}/clips`, { method: "POST", body: { video_url, video_file_id: fileId, caption: $("#f-cap", modal).value } });
            showToast("ส่งคลิปให้ตรวจแล้ว");
            closeModal(); await refreshMe(); render();
          } catch (err) { showToast(err.message, "err"); }
        });
      } else if (kind === "posted") {
        const clip = r.clips.find((c) => c.status === "approved");
        box.innerHTML = `<div class="card" style="margin-top:12px">
          <div class="small muted" style="margin-bottom:8px">คลิปเวอร์ชัน ${clip ? clip.version : ""} ผ่านการตรวจแล้ว${r.platform_url_pattern ? ` (ลิงก์ต้องมีคำว่า ${r.platform_url_pattern})` : ""}</div>
          <div class="field"><label>ลิงก์โพสต์จริง *</label><input id="f-purl" value="${e(clip && clip.posted_url ? clip.posted_url : "")}" placeholder="https://www.tiktok.com/@you/video/..."></div>
          <div class="field"><label>วันที่และเวลาโพสต์</label><input type="datetime-local" id="f-pdate" value="${dtInput(new Date().toISOString())}"></div>
          <div class="field"><label>แนบภาพแคปหน้าจอโพสต์ (หลักฐาน)</label>
            <input type="file" id="f-shot" accept=".jpg,.jpeg,.png,.webp">
            <div class="progress" id="f-shot-prog" style="display:none"><div></div></div>
          </div>
          ${r.commission_type !== "flat" ? `<div class="field"><label>ยอดขายที่เกิดจากคลิปนี้ (บาท) สำหรับคิดค่าคอมมิชชัน</label><input type="number" id="f-sales" min="0" value="${Number(r.sales_amount || 0)}"></div>` : ""}
          <button class="btn" id="f-save">ส่งลิงก์โพสต์</button></div>`;
        let shotId = clip ? clip.screenshot_id : null;
        $("#f-shot", modal).addEventListener("change", async (ev) => {
          const file = ev.target.files[0];
          if (!file) return;
          const prog = $("#f-shot-prog", modal);
          prog.style.display = "block";
          try {
            const up = await uploadFile(file, "screenshot", (p) => { prog.firstElementChild.style.width = p + "%"; });
            shotId = up.id;
            showToast("อัปโหลดภาพแคปหน้าจอแล้ว");
          } catch (err) { showToast(err.message, "err"); }
        });
        $("#f-save", modal).addEventListener("click", async () => {
          const posted_url = $("#f-purl", modal).value.trim();
          if (!posted_url) return showToast("กรุณากรอกลิงก์โพสต์", "err");
          try {
            await api(`/api/clips/${clip.id}/posted`, { method: "POST", body: {
              posted_url, posted_at: $("#f-pdate", modal).value,
              screenshot_id: shotId,
              sales_amount: $("#f-sales", modal) ? Number($("#f-sales", modal).value) : 0,
            }});
            showToast("ส่งลิงก์โพสต์แล้ว รอแอดมินตรวจสอบ");
            closeModal(); await refreshMe(); render();
          } catch (err) { showToast(err.message, "err"); }
        });
      }
    }));
  } catch (err) { showToast(err.message, "err"); }
}

function openReviewClipModal(req, clipId) {
  const clip = req.clips.find((c) => c.id === clipId);
  const modal = openModal({
    title: `ตรวจคลิป · ${req.code}`,
    sub: `${req.creator_name} · ${req.brand_name} · เวอร์ชัน ${clip.version}`,
    wide: true,
    body: `
      ${clip.video_url ? `<div class="doc-item" style="margin-bottom:10px"><a href="${e(clip.video_url)}" target="_blank">เปิดลิงก์คลิป</a></div>` : ""}
      ${clip.video_file_id ? `<video src="/api/files/${clip.video_file_id}" controls style="width:100%;max-height:340px;border-radius:10px;background:#000;margin-bottom:10px"></video>` : ""}
      <div class="small muted" style="margin-bottom:10px">${e(clip.caption || "ไม่มีแคปชัน")}</div>
      <div class="field"><label>ผลการตรวจ</label>
        <select id="rv-result">
          <option value="approved">ผ่าน (อนุมัติให้โพสต์จริง)</option>
          <option value="revision">ต้องแก้ไข (ตีกลับให้ส่งเวอร์ชันใหม่)</option>
          <option value="rejected">ไม่ผ่าน</option>
        </select>
      </div>
      <div class="field"><label>ความคิดเห็น / เหตุผล (บังคับกรณีไม่ผ่านหรือตีกลับ)</label><textarea id="rv-fb" placeholder="ระบุสิ่งที่ต้องแก้ไข"></textarea></div>`,
    foot: `<button class="btn ghost" data-close>ยกเลิก</button><button class="btn" id="rv-save">บันทึกผลตรวจ</button>`,
  });
  $("#rv-save", modal).addEventListener("click", async () => {
    try {
      await api(`/api/clips/${clipId}/review`, { method: "POST", body: { result: $("#rv-result", modal).value, feedback: $("#rv-fb", modal).value } });
      showToast("บันทึกผลตรวจแล้ว");
      closeModal(); await refreshMe(); render();
    } catch (err) { showToast(err.message, "err"); }
  });
}

function openVerifyModal(reqOrObj) {
  const id = reqOrObj.id;
  const clip = (reqOrObj.clips || []).find((c) => c.posted_url) || {};
  const modal = openModal({
    title: `ตรวจลิงก์โพสต์ · ${reqOrObj.code || ""}`,
    sub: "ตรวจสอบว่าลิงก์โพสต์เปิดได้จริงและตรงตามบรีฟก่อนอนุมัติจ่ายเงิน",
    body: `
      ${clip.posted_url ? `<div class="doc-item" style="margin-bottom:10px">
        <div style="flex:1"><div class="small muted">ลิงก์โพสต์จริง</div><a href="${e(clip.posted_url)}" target="_blank" class="strong">${e(clip.posted_url)}</a></div>
        ${clip.screenshot_id ? `<a class="btn soft sm" href="/api/files/${clip.screenshot_id}" target="_blank">ดูภาพแคปหน้าจอ</a>` : ""}
      </div>` : ""}
      <div class="field"><label>ผลการตรวจลิงก์โพสต์</label>
        <select id="vf-action">
          <option value="verify">ตรวจผ่าน — สร้างรายการจ่ายเงินอัตโนมัติ (${money(reqOrObj.estimated_payout || 0)})</option>
          <option value="reject_post">ต้องแก้ไข — ตีกลับให้ครีเอเตอร์แก้ไขลิงก์โพสต์</option>
        </select>
      </div>
      <div class="field" id="vf-reason-wrap" style="display:none">
        <label>เหตุผลที่ตีกลับลิงก์โพสต์ *</label>
        <textarea id="vf-reason" placeholder="เช่น ลิงก์ตั้งค่าส่วนตัว หรือยังไม่ได้ติดแฮชแท็กแคมเปญ"></textarea>
      </div>`,
    foot: `<button class="btn ghost" data-close>ยกเลิก</button><button class="btn" id="vf">ยืนยันผลตรวจ</button>`,
  });
  $("#vf-action", modal).addEventListener("change", (ev) => {
    $("#vf-reason-wrap", modal).style.display = ev.target.value === "reject_post" ? "block" : "none";
  });
  $("#vf", modal).addEventListener("click", async () => {
    const action = $("#vf-action", modal).value;
    const reason = $("#vf-reason", modal).value.trim();
    if (action === "reject_post" && !reason) return showToast("กรุณาระบุเหตุผลที่ตีกลับ", "err");
    try {
      await api(`/api/requests/${id}/actions`, { method: "POST", body: { action, reason } });
      showToast(action === "verify" ? "ยืนยันแล้ว สร้างรายการจ่ายเรียบร้อย" : "ตีกลับลิงก์โพสต์ให้แก้ไขแล้ว");
      closeModal(); await refreshMe(); render();
    } catch (err) { showToast(err.message, "err"); }
  });
}

function openPayModal(p) {
  const modal = openModal({
    title: "บันทึกการจ่ายเงิน",
    sub: `${p.code} · ${p.creator_name}`,
    body: `<div class="doc-item" style="margin-bottom:12px">
        <div style="flex:1"><div class="small muted">บัญชีรับเงิน</div>
        <div class="strong">${e(p.bank_name || "—")} ${e(p.bank_account_no || "")}</div>
        <div class="small">${e(p.bank_account_name || "")}</div></div>
        <div class="strong">${money(p.amount)}</div>
      </div>
      <div class="form-grid">
        <div class="field"><label>วันที่จ่าย</label><input type="date" id="p-date" value="${new Date().toISOString().slice(0, 10)}"></div>
        <div class="field"><label>ช่องทาง</label><select id="p-method"><option>โอนธนาคาร</option><option>พร้อมเพย์</option><option>เงินสด</option></select></div>
        <div class="field full"><label>เลขที่อ้างอิงการโอน *</label><input id="p-ref" placeholder="เช่น KBNK-20261110-001"></div>
        <div class="field full"><label>แนบสลิปการโอน (ครีเอเตอร์สามารถดาวน์โหลดดูได้)</label><input type="file" id="p-slip" accept=".jpg,.jpeg,.png,.webp,.pdf">
          <div class="progress" id="p-prog" style="display:none"><div></div></div></div>
      </div>`,
    foot: `<button class="btn ghost" data-close>ยกเลิก</button><button class="btn" id="p-save">ยืนยันการจ่าย</button>`,
  });
  let slipId = null;
  $("#p-slip", modal).addEventListener("change", async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    const prog = $("#p-prog", modal);
    prog.style.display = "block";
    try {
      const up = await uploadFile(file, "slip", (x) => { prog.firstElementChild.style.width = x + "%"; });
      slipId = up.id;
      showToast("อัปโหลดสลิปแล้ว");
    } catch (err) { showToast(err.message, "err"); }
  });
  $("#p-save", modal).addEventListener("click", async () => {
    const ref = $("#p-ref", modal).value.trim();
    if (!ref) return showToast("กรุณากรอกเลขอ้างอิงการโอน", "err");
    try {
      await api(`/api/payouts/${p.id}/actions`, { method: "POST", body: {
        action: "pay", paid_at: $("#p-date", modal).value, payment_method: $("#p-method", modal).value,
        ref_no: ref, slip_file_id: slipId,
      }});
      showToast("บันทึกการจ่ายเงินแล้ว");
      closeModal(); await refreshMe(); render();
    } catch (err) { showToast(err.message, "err"); }
  });
}

function openCreatorModal(id) {
  api("/api/creators/" + id).then((d) => {
    const c = d.creator;
    const isAdmin = state.me.user.role === "admin";
    const canSeeDocs = ["admin", "finance"].includes(state.me.user.role);
    const docs = (k, label) => `
      <div class="doc-card">
        <div class="ttl">${label}</div>
        <div class="doc-list">
          ${(d.docs[k] || []).map((f) => `<div class="doc-item">${icon("file")}<span class="nm">${e(f.name)}</span><a class="small" href="${f.url}" target="_blank">เปิดดู</a></div>`).join("") || `<div class="small muted">${canSeeDocs ? "ยังไม่มีไฟล์" : "จำกัดสิทธิ์เฉพาะ Admin/Finance"}</div>`}
        </div>
      </div>`;

    const modal = openModal({
      title: c.display_name || c.full_name,
      sub: `Username: ${c.login_username || "—"} · ${c.login_email} · โทร ${c.phone || "—"} · LINE: ${c.line_id || "—"}`,
      wide: true,
      body: `
        <div class="row" style="justify-content:space-between;margin-bottom:10px">
          <div>${c.status === "active" ? '<span class="badge green">ใช้งานได้</span>' : c.status === "suspended" ? '<span class="badge red">ระงับบัญชี</span>' : '<span class="badge amber">รอตรวจสอบ</span>'}</div>
          ${isAdmin ? `<button class="btn ${c.status === "active" ? "danger" : ""} sm" id="cr-toggle">${c.status === "active" ? "ระงับบัญชี" : "อนุมัติ / เปิดใช้งานบัญชี"}</button>` : ""}
        </div>
        <div class="grid cols-2" style="margin-bottom:10px">
          <div class="small"><div class="muted">ชื่อ-นามสกุลจริง</div><div>${e(c.full_name || "—")}</div>
            <div class="muted" style="margin-top:6px">ที่อยู่จัดส่ง</div><div>${e(c.address || "—")}</div></div>
          <div class="small"><div class="muted">บัญชีรับเงิน</div><div>${e(c.bank_name || "—")}</div>
            <div class="mono">${e(c.bank_account_no || "")}</div><div>${e(c.bank_account_name || "")}</div>
            <div class="muted" style="margin-top:6px">เลขบัตรประชาชน</div><div class="mono">${e(c.id_card_no || "—")}</div></div>
        </div>
        ${isAdmin ? `<div class="field"><label>หมายเหตุภายในทีมงาน</label>
          <div class="row"><input id="cr-notes" value="${e(c.notes || "")}" style="flex:1" placeholder="บันทึกหมายเหตุเกี่ยวกับครีเอเตอร์คนนี้"><button class="btn soft sm" id="cr-save-notes">บันทึกหมายเหตุ</button></div>
        </div>` : c.notes ? `<div class="small muted" style="margin-bottom:10px">หมายเหตุ: ${e(c.notes)}</div>` : ""}
        <div class="card-head"><h3 style="font-size:14px">ช่องทางออนไลน์ (${d.channels.length})</h3></div>
        <div style="margin-bottom:12px">
          ${d.channels.map((ch) => `<div class="doc-item" style="margin-bottom:5px"><div style="flex:1">
            <div class="strong small">${e(ch.channel_name)} · ${e(ch.platform_name)} ${ch.is_primary ? '<span class="tag">ช่องหลัก</span>' : ""}</div>
            <div class="small muted">${ch.channel_url ? `<a href="${e(ch.channel_url)}" target="_blank">${e(ch.channel_url)}</a> · ` : ""}ผู้ติดตาม ${Number(ch.followers || 0).toLocaleString("th-TH")}</div>
          </div></div>`).join("") || `<div class="small muted">ยังไม่มีช่องทาง</div>`}
        </div>
        <div class="card-head"><h3 style="font-size:14px">เอกสารยืนยันตัวตน</h3></div>
        <div class="grid cols-2" style="margin-bottom:12px">
          ${docs("book_bank", "หน้า Book Bank")}
          ${docs("id_card", "สำเนาบัตรประชาชน")}
        </div>
        <div class="card-head"><h3 style="font-size:14px">งาน (${d.requests.length})</h3></div>
        <table class="data" style="margin-bottom:12px">
          <tr><th>เลขที่</th><th>แบรนด์</th><th>สถานะ</th><th class="right">ค่าตอบแทน</th></tr>
          ${d.requests.slice(0, 8).map((r) => `<tr><td class="mono">${e(r.code)}</td><td>${e(r.brand_name)}</td><td>${badge(r.status)}</td><td class="right">${r.payout ? money(r.payout.amount) : money(r.estimated_payout)}</td></tr>`).join("") || `<tr><td colspan="4"><div class="empty">ยังไม่มีงาน</div></td></tr>`}
        </table>
        <div class="card-head"><h3 style="font-size:14px">การจ่ายเงิน (${d.payouts.length})</h3></div>
        <table class="data">
          <tr><th>เลขที่</th><th>ยอด</th><th>สถานะ</th><th>วันที่จ่าย</th></tr>
          ${d.payouts.map((p) => `<tr><td class="mono">${e(p.code)}</td><td>${money(p.amount)}</td>
            <td>${p.status === "paid" ? '<span class="badge green">จ่ายแล้ว</span>' : '<span class="badge amber">รอจ่าย</span>'}</td>
            <td>${fdate(p.paid_at)}</td></tr>`).join("") || `<tr><td colspan="4"><div class="empty">ยังไม่มีรายการ</div></td></tr>`}
        </table>`,
      foot: `<button class="btn ghost" data-close>ปิด</button>`,
    });
    if (isAdmin) {
      $("#cr-toggle", modal).addEventListener("click", async () => {
        try {
          await api(`/api/creators/${c.id}/actions`, { method: "POST", body: { action: c.status === "active" ? "suspend" : "activate" } });
          showToast("อัปเดตสถานะบัญชีแล้ว");
          closeModal(); render();
        } catch (err) { showToast(err.message, "err"); }
      });
      $("#cr-save-notes", modal).addEventListener("click", async () => {
        try {
          await api(`/api/creators/${c.id}/actions`, { method: "POST", body: { action: "notes", notes: $("#cr-notes", modal).value } });
          showToast("บันทึกหมายเหตุแล้ว");
        } catch (err) { showToast(err.message, "err"); }
      });
    }
  }).catch((err) => showToast(err.message, "err"));
}

function openBrandModal(brand = null) {
  const modal = openModal({
    title: brand ? `แก้ไขแบรนด์: ${brand.name}` : "เพิ่มแบรนด์ใหม่",
    sub: "แบรนด์จะแสดงเป็นตัวเลือกให้ครีเอเตอร์ทันที",
    body: `<form id="bf">
      <div class="form-grid">
        <div class="field"><label>ชื่อแบรนด์ *</label><input name="name" required value="${e(brand ? brand.name : "")}"></div>
        <div class="field"><label>หมวดสินค้า</label><input name="category" placeholder="เช่น ความงาม" value="${e(brand ? brand.category || "" : "")}"></div>
        <div class="field"><label>ผู้ประสานงาน</label><input name="contact_person" value="${e(brand ? brand.contact_person || "" : "")}"></div>
        <div class="field"><label>ช่องทางติดต่อ</label><input name="contact_info" placeholder="LINE / โทร" value="${e(brand ? brand.contact_info || "" : "")}"></div>
        <div class="field full"><label>หมายเหตุ</label><textarea name="notes">${e(brand ? brand.notes || "" : "")}</textarea></div>
      </div></form>`,
    foot: `<button class="btn ghost" data-close>ยกเลิก</button><button class="btn" id="bs">บันทึกแบรนด์</button>`,
  });
  $("#bs", modal).addEventListener("click", async () => {
    const body = Object.fromEntries(new FormData($("#bf", modal)));
    if (!body.name) return showToast("กรุณากรอกชื่อแบรนด์", "err");
    try {
      if (brand) await api("/api/brands/" + brand.id, { method: "PUT", body });
      else await api("/api/brands", { method: "POST", body });
      showToast(brand ? "บันทึกการแก้ไขแบรนด์แล้ว" : "เพิ่มแบรนด์แล้ว");
      closeModal(); render();
    } catch (err) { showToast(err.message, "err"); }
  });
}

function openCampaignModal(brandId, camp = null) {
  const modal = openModal({
    title: camp ? `แก้ไขแคมเปญ: ${camp.name}` : "สร้างแคมเปญใหม่",
    sub: "กำหนดช่วงเวลาและอัตราค่าตอบแทน (เหมาจ่าย / ค่าคอมมิชชัน / ผสม)",
    body: `<form id="cf">
      <div class="field"><label>ชื่อแคมเปญ *</label><input name="name" required value="${e(camp ? camp.name : "")}"></div>
      <div class="field"><label>รายละเอียด / บรีฟ</label><textarea name="description">${e(camp ? camp.description || "" : "")}</textarea></div>
      <div class="form-grid">
        <div class="field"><label>วันเริ่ม</label><input type="date" name="start_date" value="${camp ? dateInput(camp.start_date) : new Date().toISOString().slice(0, 10)}"></div>
        <div class="field"><label>วันสิ้นสุด</label><input type="date" name="end_date" value="${camp ? dateInput(camp.end_date) : new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)}"></div>
        <div class="field"><label>รูปแบบค่าตอบแทน</label><select name="commission_type" id="cf-type">
          <option value="flat" ${camp && camp.commission_type === "flat" ? "selected" : ""}>เหมาจ่ายต่อคลิป (Flat)</option>
          <option value="commission" ${camp && camp.commission_type === "commission" ? "selected" : ""}>ค่าคอมมิชชันตามยอดขาย (%)</option>
          <option value="mixed" ${camp && camp.commission_type === "mixed" ? "selected" : ""}>ผสม (เหมาจ่าย + ค่าคอม %)</option>
        </select></div>
        <div class="field"><label>เรทเหมาจ่าย (บาท/คลิป)</label><input type="number" name="commission_value" min="0" value="${camp ? camp.commission_value : 500}"></div>
        <div class="field"><label>เรทค่าคอมมิชชัน (% จากยอดขาย)</label><input type="number" name="commission_rate" min="0" max="100" step="0.5" value="${camp ? (camp.commission_rate || 0) : 0}"></div>
        <div class="field"><label>จำนวนครีเอเตอร์สูงสุด (0 = ไม่จำกัด)</label><input type="number" name="max_creators" min="0" value="${camp ? camp.max_creators : 30}"></div>
        ${camp ? `<div class="field"><label>สถานะแคมเปญ</label><select name="status">
          <option value="open" ${camp.status === "open" ? "selected" : ""}>เปิดรับคำขอ (open)</option>
          <option value="closed" ${camp.status === "closed" ? "selected" : ""}>ปิดรับคำขอ (closed)</option>
        </select></div>` : ""}
      </div>
      ${camp ? "" : `<div class="divider"></div>
      <div class="small muted" style="margin-bottom:8px">เพิ่มสินค้าแรกของแคมเปญ (ไม่บังคับ)</div>
      <div class="form-grid">
        <div class="field"><label>ชื่อสินค้า</label><input name="product_name"></div>
        <div class="field"><label>SKU</label><input name="sku"></div>
        <div class="field"><label>ราคา</label><input type="number" name="price" min="0" value="0"></div>
        <div class="field"><label>สต็อก</label><input type="number" name="stock" min="0" value="50"></div>
      </div>`}</form>`,
    foot: `<button class="btn ghost" data-close>ยกเลิก</button><button class="btn" id="cs">${camp ? "บันทึกการแก้ไข" : "สร้างแคมเปญ"}</button>`,
  });
  $("#cs", modal).addEventListener("click", async () => {
    const body = Object.fromEntries(new FormData($("#cf", modal)));
    if (!body.name) return showToast("กรุณากรอกชื่อแคมเปญ", "err");
    try {
      if (camp) await api("/api/campaigns/" + camp.id, { method: "PUT", body });
      else await api("/api/campaigns", { method: "POST", body: { ...body, brand_id: brandId } });
      showToast(camp ? "อัปเดตแคมเปญแล้ว" : "สร้างแคมเปญแล้ว");
      closeModal(); render();
    } catch (err) { showToast(err.message, "err"); }
  });
}

function openProductModal(campaignId, prod = null) {
  const modal = openModal({
    title: prod ? `แก้ไขสินค้า: ${prod.name}` : "เพิ่มสินค้าในแคมเปญ",
    body: `<form id="pf">
      <div class="form-grid">
        <div class="field"><label>ชื่อสินค้า *</label><input name="name" required value="${e(prod ? prod.name : "")}"></div>
        <div class="field"><label>SKU</label><input name="sku" value="${e(prod ? prod.sku || "" : "")}"></div>
        <div class="field"><label>ราคา (บาท)</label><input type="number" name="price" min="0" value="${prod ? prod.price : 0}"></div>
        <div class="field"><label>สต็อกคงเหลือ (ชิ้น)</label><input type="number" name="stock" min="0" value="${prod ? prod.stock : 50}"></div>
        <div class="field full"><label>ลิงก์กดขอสินค้าตัวอย่างในแพลตฟอร์ม (เช่น TikTok Shop / Shopee)</label><input name="sample_url" placeholder="https://shop.tiktok.com/..." value="${e(prod ? prod.sample_url || "" : "")}"></div>
        ${prod ? `<div class="field full"><label>สถานะสินค้า</label><select name="is_active">
          <option value="1" ${prod.is_active ? "selected" : ""}>เปิดให้ขอรีวิว</option>
          <option value="0" ${!prod.is_active ? "selected" : ""}>ปิดชั่วคราว</option>
        </select></div>` : ""}
      </div></form>`,
    foot: `<button class="btn ghost" data-close>ยกเลิก</button><button class="btn" id="ps">${prod ? "บันทึกการแก้ไข" : "เพิ่มสินค้า"}</button>`,
  });
  $("#ps", modal).addEventListener("click", async () => {
    const body = Object.fromEntries(new FormData($("#pf", modal)));
    if (!body.name) return showToast("กรุณากรอกชื่อสินค้า", "err");
    if (body.is_active !== undefined) body.is_active = body.is_active === "1";
    try {
      if (prod) await api("/api/products/" + prod.id, { method: "PUT", body });
      else await api("/api/products", { method: "POST", body: { ...body, campaign_id: campaignId } });
      showToast(prod ? "อัปเดตข้อมูลสินค้าแล้ว" : "เพิ่มสินค้าแล้ว");
      closeModal(); render();
    } catch (err) { showToast(err.message, "err"); }
  });
}

function openAddPlatformModal() {
  const modal = openModal({
    title: "เพิ่มแพลตฟอร์มออนไลน์ใหม่",
    body: `<form id="plf">
      <div class="field"><label>ชื่อแพลตฟอร์ม *</label><input name="name" required placeholder="เช่น X (Twitter) หรือ Threads"></div>
      <div class="field"><label>รูปแบบโดเมนลิงก์ (URL Pattern)</label><input name="url_pattern" placeholder="เช่น x.com หรือ threads.net"></div>
      <div class="field"><label>ลำดับการแสดงผล</label><input type="number" name="sort_order" value="9"></div>
    </form>`,
    foot: `<button class="btn ghost" data-close>ยกเลิก</button><button class="btn" id="pls">เพิ่มแพลตฟอร์ม</button>`,
  });
  $("#pls", modal).addEventListener("click", async () => {
    const body = Object.fromEntries(new FormData($("#plf", modal)));
    if (!body.name) return showToast("กรุณากรอกชื่อแพลตฟอร์ม", "err");
    try {
      await api("/api/platforms", { method: "POST", body });
      showToast("เพิ่มแพลตฟอร์มแล้ว");
      closeModal(); render();
    } catch (err) { showToast(err.message, "err"); }
  });
}

/* ---------------- helpers ---------------- */
async function refreshMe() {
  try { state.me = await api("/api/me"); } catch {}
}

function downloadCsv(filename, rows) {
  const csv = rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ---------------- router ---------------- */
const pages = {
  "/home": pageCreatorHome,
  "/browse": pageBrowse,
  "/requests": pageMyRequests,
  "/payouts": pageMyPayouts,
  "/profile": pageProfile,
  "/dashboard": pageDashboard,
  "/admin/requests": pageRequestsAdmin,
  "/admin/review": pageReview,
  "/finance": pageFinance,
  "/admin/creators": pageCreators,
  "/admin/brands": pageBrands,
  "/reports": pageReports,
  "/admin/activity": pageActivity,
  "/admin/settings": pageSettings,
};

async function render() {
  const raw = location.hash.slice(1) || "/";
  const path = raw.split("?")[0];

  if (!state.me) {
    if (path === "/register") renderAuth("register");
    else renderAuth("login");
    return;
  }

  const role = state.me.user.role;
  let page = path === "/" || path === "" ? (role === "creator" ? "/home" : "/dashboard") : path;

  if (role === "creator" && !["/home", "/browse", "/requests", "/payouts", "/profile"].includes(page)) page = "/home";
  if (role !== "creator" && ["/home", "/browse", "/payouts", "/profile"].includes(page)) page = "/dashboard";
  if (role !== "creator" && page === "/requests") page = "/admin/requests";
  if (page !== path) { location.hash = "#" + page; return; }

  const fn = pages[page];
  if (!fn) { location.hash = "#" + (role === "creator" ? "/home" : "/dashboard"); return; }

  try {
    await fn();
  } catch (err) {
    setContent("เกิดข้อผิดพลาด", `<div class="card"><div class="empty"><b>${e(err.message || "เกิดข้อผิดพลาด")}</b>
      <button class="btn sm" style="margin-top:8px" onclick="location.reload()">โหลดใหม่</button></div></div>`);
  }
}

/* Job cards are divs with role="button": let Enter/Space open them like a click */
document.addEventListener("keydown", (ev) => {
  if ((ev.key === "Enter" || ev.key === " ") && ev.target.matches && ev.target.matches('[role="button"][data-action]')) {
    ev.preventDefault();
    ev.target.click();
  }
});

document.addEventListener("click", async (ev) => {
  const el = ev.target.closest("[data-action]");
  if (!el) return;
  const action = el.dataset.action;
  if (action === "logout") {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    state.me = null;
    location.hash = "#/login";
    render();
  } else if (action === "change-password") {
    openChangePasswordModal();
  } else if (action === "notifications") {
    openNotifications();
  } else if (action === "open-request") {
    openRequestModal(Number(el.dataset.id));
  }
});

// Going to another page closes any open window, so it doesn't sit on top of the new page
window.addEventListener("hashchange", () => { closeModal(); render(); });

(async function boot() {
  try { state.me = await api("/api/me"); } catch { state.me = null; }
  render();
})();
