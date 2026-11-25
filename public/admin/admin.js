// Trang quản trị bản quyền — dành cho nhà cung cấp phần mềm
import {
  auth, db, BRAND, VENDOR_EMAIL, onAuthStateChanged, signInWithEmailAndPassword, signOut,
  createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail,
  doc, getDoc, getDocs, updateDoc, deleteDoc, collection, query, where, writeBatch, serverTimestamp, Timestamp,
} from "./fb.js";
import { $, $$, esc, fmtDate, daysLeft, toast, errMsg, openForm, confirmBox, toDate } from "./ui.js";

const root = $("#root");

// Các gói bản quyền — sửa tuỳ ý. maxUsers = số tài khoản đăng nhập tối đa (gồm cả chủ phòng khám)
const PLANS = {
  "Cơ bản": { maxUsers: 5 },
  "Chuyên nghiệp": { maxUsers: 15 },
  "Chuỗi phòng khám": { maxUsers: 50 },
};
const DURATIONS = [
  { value: "0.25", label: "7 ngày" }, { value: "1", label: "1 tháng" }, { value: "3", label: "3 tháng" },
  { value: "6", label: "6 tháng" }, { value: "12", label: "12 tháng" }, { value: "24", label: "24 tháng" },
  { value: "1200", label: "Vĩnh viễn (100 năm)" },
];
// Số ngày của mã kích hoạt tự do (phòng khám tự áp mã -> rules kiểm tra theo ngày)
const DAYS = { "0.25": 7, "1": 31, "3": 92, "6": 183, "12": 366, "24": 731, "1200": 36525 };
const durLabel = (days) => (DURATIONS.find((d) => DAYS[d.value] === days) || { label: days + " ngày" }).label;
// Các collection dữ liệu của app (giống firebase-adapter.js)
const DATA_COLS = ["patients", "exams", "treatmentPlans", "treatmentSessions", "prescriptions", "images", "labOrders", "appointments", "careTasks", "transactions", "staff", "users", "services", "serviceGroups", "toothConditions", "medicines", "materials", "stockMoves", "branches", "sources", "txCategories", "logs", "imageData"];

function genKey() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // bỏ ký tự dễ nhầm 0/O, 1/I
  const rnd = crypto.getRandomValues(new Uint8Array(16));
  const s = [...rnd].map((b) => chars[b % chars.length]).join("");
  return `NK-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}`;
}
function expiryFrom(base, months) {
  months = Number(months);
  if (months < 1) return new Date(Number(base) + 7 * 86400000);
  const d = new Date(base);
  d.setMonth(d.getMonth() + months);
  return d;
}

onAuthStateChanged(auth, async (user) => {
  if (!user) return renderLogin();
  try {
    const email = (user.email || "").toLowerCase();
    // Gmail chủ nhưng chưa xác minh email -> yêu cầu bấm link trong thư trước
    if (email === VENDOR_EMAIL && !user.emailVerified) return renderVerify(user);
    const isOwner = email === VENDOR_EMAIL && user.emailVerified;
    const a = isOwner ? null : await getDoc(doc(db, "admins", user.uid)).catch(() => null);
    if (!isOwner && !a?.exists()) {
      root.innerHTML = `<div class="auth-wrap"><div class="auth-card"><div class="banner err">Tài khoản ${esc(user.email || "")} không có quyền phát hành bản quyền.</div>
        <div class="muted">Chỉ Gmail <b>${esc(VENDOR_EMAIL)}</b> (hoặc tài khoản được cấp quyền phát hành) mới vào được trang này.<br><br>UID của tài khoản này: <code style="user-select:all">${esc(user.uid)}</code></div>
        <button class="btn ghost" id="out">Đăng xuất</button></div></div>`;
      $("#out").onclick = () => signOut(auth);
      return;
    }
    // Làm mới token để Firestore nhận trạng thái "email đã xác minh"
    await user.getIdToken(true);
    renderAdmin(user);
  } catch (e) { toast(errMsg(e), "err"); }
});

function renderLogin(mode = "login") {
  const reg = mode === "register";
  root.innerHTML = `<div class="auth-wrap"><div class="auth-card">
    <div class="logo">🔑 Quản trị bản quyền</div><div class="muted">${esc(BRAND)}</div>
    <div class="tabs"><button data-m="login" class="${reg ? "" : "on"}">Đăng nhập</button><button data-m="register" class="${reg ? "on" : ""}">Tạo tài khoản quản trị</button></div>
    <form id="f" style="display:flex;flex-direction:column;gap:12px">
      <label class="field"><span>Email</span><input name="email" type="email" required autocomplete="username" value="${reg ? esc(VENDOR_EMAIL) : ""}"></label>
      <label class="field"><span>Mật khẩu${reg ? " (tối thiểu 6 ký tự)" : ""}</span><input name="password" type="password" required minlength="6" autocomplete="${reg ? "new-password" : "current-password"}"></label>
      ${reg ? `<label class="field"><span>Nhập lại mật khẩu</span><input name="password2" type="password" required minlength="6" autocomplete="new-password"></label>` : ""}
      <button class="btn primary">${reg ? "Tạo tài khoản & gửi thư xác minh" : "Đăng nhập"}</button>
      ${reg ? "" : `<a href="#" id="forgot" class="muted" style="text-align:center;font-size:13px">Quên mật khẩu?</a>`}
    </form>
    <div class="muted" style="font-size:12.5px">${reg
      ? `Chỉ dùng cho Gmail phát hành bản quyền. Sau khi tạo, mở Gmail và bấm link xác minh.`
      : `Lần đầu dùng? Chọn "Tạo tài khoản quản trị". Nếu Gmail này đã có tài khoản trong phần mềm cũ, đăng nhập bằng mật khẩu cũ hoặc bấm "Quên mật khẩu".`}</div>
  </div></div>`;
  $$(".tabs button").forEach((b) => (b.onclick = () => renderLogin(b.dataset.m)));
  $("#forgot")?.addEventListener("click", async (e) => {
    e.preventDefault();
    const em = $("#f").email.value.trim();
    if (!em) return toast("Nhập email trước", "err");
    try { await sendPasswordResetEmail(auth, em); toast("Đã gửi thư đặt lại mật khẩu tới " + em); }
    catch (err) { toast(errMsg(err), "err"); }
  });
  $("#f").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, btn = $("button", f), em = f.email.value.trim();
    btn.disabled = true;
    try {
      if (reg) {
        if (f.password.value !== f.password2.value) throw new Error("Mật khẩu nhập lại không khớp");
        try {
          const cred = await createUserWithEmailAndPassword(auth, em, f.password.value);
          await sendEmailVerification(cred.user);
          toast("Đã gửi thư xác minh tới " + em);
        } catch (err) {
          if (String(err.code).includes("email-already-in-use")) {
            toast("Email này đã có tài khoản. Hãy đăng nhập (hoặc bấm Quên mật khẩu).", "err");
            return renderLogin("login");
          }
          throw err;
        }
      } else {
        await signInWithEmailAndPassword(auth, em, f.password.value);
      }
    } catch (err) { toast(errMsg(err), "err"); }
    finally { btn.disabled = false; }
  };
}

function renderVerify(user) {
  root.innerHTML = `<div class="auth-wrap"><div class="auth-card">
    <div class="logo">📧 Xác minh email</div>
    <p style="margin:0">Mở hộp thư <b>${esc(user.email)}</b> và bấm link xác minh do Firebase gửi (kiểm tra cả mục <i>Spam / Quảng cáo</i>). Sau đó bấm nút bên dưới.</p>
    <button class="btn primary" id="done">Tôi đã xác minh</button>
    <button class="btn ghost" id="resend">Gửi lại thư xác minh</button>
    <button class="btn ghost" id="out">Đăng xuất</button></div></div>`;
  $("#out").onclick = () => signOut(auth);
  $("#resend").onclick = async () => {
    try { await sendEmailVerification(user); toast("Đã gửi lại thư xác minh"); }
    catch (err) { toast(errMsg(err), "err"); }
  };
  $("#done").onclick = async () => {
    await user.reload();
    if (!auth.currentUser.emailVerified) return toast("Email chưa được xác minh. Hãy bấm link trong thư trước.", "err");
    await auth.currentUser.getIdToken(true);
    toast("Đã xác minh email");
    renderAdmin(auth.currentUser);
  };
}

let ALL = [];

async function renderAdmin(user) {
  root.innerHTML = `<div class="main" style="max-width:1200px;margin:0 auto">
    <div class="page-head"><h2>🔑 Quản trị bản quyền — ${esc(BRAND)}</h2>
      <div class="toolbar"><span class="muted">${esc(user.email)}</span><button class="btn ghost" id="out">Đăng xuất</button></div></div>
    <div id="legacy"></div>
    <div class="stats" id="stats"></div>
    <div class="card">
      <div class="page-head" style="margin-bottom:10px">
        <div class="toolbar"><input id="q" placeholder="Tìm phòng khám, SĐT…"><select id="filter">
          <option value="">Tất cả</option><option value="active">Đang hoạt động</option><option value="soon">Sắp hết hạn (≤15 ngày)</option>
          <option value="trial">Dùng thử</option><option value="expired">Hết hạn</option><option value="suspended">Tạm khoá</option><option value="pending">Chưa kích hoạt</option></select></div>
        <button class="btn primary" id="new">+ Cấp bản quyền mới</button></div>
      <div id="tbl"></div></div>
    <div class="card" style="margin-top:16px">
      <div class="page-head" style="margin-bottom:10px"><h3 style="margin:0">Mã kích hoạt đã phát hành</h3>
        <div class="toolbar"><select id="lfilter"><option value="unused">Chưa dùng</option><option value="used">Đã dùng</option><option value="">Tất cả</option></select></div></div>
      <div id="ltbl"></div></div></div>`;
  $("#out").onclick = () => signOut(auth);
  $("#new").onclick = newLicense;
  $("#q").oninput = draw;
  $("#filter").onchange = draw;
  $("#lfilter").onchange = drawLic;
  await load();
  checkLegacy();
}

let LICS = [];
async function load() {
  const [snap, ls] = await Promise.all([getDocs(collection(db, "tenants")), getDocs(collection(db, "licenses"))]);
  LICS = ls.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => toDate(b.createdAt) - toDate(a.createdAt));
  ALL = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => toDate(b.createdAt) - toDate(a.createdAt));
  const c = { active: 0, soon: 0, expired: 0, suspended: 0, pending: 0 };
  ALL.forEach((t) => c[stateOf(t)]++);
  $("#stats").innerHTML = `
    <div class="stat"><div class="k">Tổng phòng khám</div><div class="v">${ALL.length}</div></div>
    <div class="stat"><div class="k">Đang hoạt động</div><div class="v">${c.active + c.soon}</div></div>
    <div class="stat"><div class="k">Sắp hết hạn</div><div class="v">${c.soon}</div></div>
    <div class="stat"><div class="k">Hết hạn / khoá</div><div class="v">${c.expired + c.suspended}</div></div>
    <div class="stat"><div class="k">Đang dùng thử</div><div class="v">${ALL.filter((t) => t.trial && daysLeft(t.expiresAt) > 0).length}</div></div>
    <div class="stat"><div class="k">Mã chưa dùng</div><div class="v">${LICS.filter((l) => !l.activatedBy).length}</div></div>`;
  draw();
  drawLic();
}

function stateOf(t) {
  if (t.status === "suspended") return "suspended";
  const left = daysLeft(t.expiresAt);
  if (left <= 0) return "expired";
  if (!t.ownerUid) return "pending";
  if (t.trial) return "trial";
  return left <= 15 ? "soon" : "active";
}
const STATE_LABEL = {
  active: ["Hoạt động", "ok"], soon: ["Sắp hết hạn", "warn"], expired: ["Hết hạn", "err"],
  suspended: ["Tạm khoá", "err"], pending: ["Chưa kích hoạt", "info"], trial: ["Dùng thử", "info"],
};

function draw() {
  const q = $("#q").value.trim().toLowerCase(), f = $("#filter").value;
  const rows = ALL.filter((t) => {
    const s = stateOf(t);
    if (f === "active" && !(s === "active" || s === "soon")) return false;
    if (f && f !== "active" && s !== f) return false;
    return !q || [t.name, t.contactName, t.contactPhone, t.ownerEmail, t.id].some((v) => (v || "").toLowerCase().includes(q));
  });
  $("#tbl").innerHTML = rows.length ? `<div class="table-wrap"><table><thead><tr>
    <th>Phòng khám</th><th>Liên hệ</th><th>Gói</th><th>Tài khoản</th><th>Hết hạn</th><th>Trạng thái</th><th></th></tr></thead><tbody>
    ${rows.map((t) => {
      const [l, c] = STATE_LABEL[stateOf(t)], left = daysLeft(t.expiresAt);
      return `<tr><td><b>${esc(t.name)}</b><div class="muted" style="font-size:12px">${esc(t.id)}</div></td>
        <td>${esc(t.contactName || t.ownerEmail)}<div class="muted">${esc(t.contactPhone)}</div></td>
        <td>${esc(t.plan)}</td><td>${t.userCount || 0}/${t.maxUsers || 0}</td>
        <td>${fmtDate(t.expiresAt)}<div class="muted">${left > 0 ? `còn ${left} ngày` : ""}</div></td>
        <td><span class="pill ${c}">${l}</span></td>
        <td class="right"><button class="btn sm primary" data-renew="${t.id}">Gia hạn</button>
          <button class="btn sm ghost" data-more="${t.id}">Chi tiết</button></td></tr>`;
    }).join("")}</tbody></table></div>` : `<div class="empty">Chưa có phòng khám nào</div>`;
  $$("[data-renew]").forEach((b) => (b.onclick = () => renew(ALL.find((t) => t.id === b.dataset.renew))));
  $$("[data-more]").forEach((b) => (b.onclick = () => details(ALL.find((t) => t.id === b.dataset.more))));
}

// ---------- Cấp mã kích hoạt mới ----------
// Mã "tự do": khách dùng để tạo phòng khám mới (tự đặt tên) hoặc gia hạn phòng khám đang dùng thử / hết hạn
function newLicense() {
  openForm({
    title: "Cấp mã kích hoạt",
    fields: [
      { name: "forName", label: "Cấp cho (tên khách / phòng khám — để ghi nhớ)", full: true },
      { name: "contactPhone", label: "SĐT khách" },
      { name: "plan", label: "Gói", type: "select", options: Object.keys(PLANS) },
      { name: "maxUsers", label: "Số tài khoản tối đa (trống = theo gói)", type: "number" },
      { name: "months", label: "Thời hạn", type: "select", value: "12", options: DURATIONS },
      { name: "count", label: "Số lượng mã", type: "number", value: 1 },
      { name: "note", label: "Ghi chú nội bộ", type: "textarea", full: true },
    ],
    submitText: "Tạo mã",
    onSubmit: async (d) => {
      const n = Math.min(50, Math.max(1, Number(d.count) || 1));
      const maxUsers = d.maxUsers === "" || d.maxUsers == null ? PLANS[d.plan].maxUsers : Number(d.maxUsers);
      const days = DAYS[d.months];
      const keys = Array.from({ length: n }, genKey);
      const b = writeBatch(db);
      keys.forEach((k) => b.set(doc(db, "licenses", k), {
        plan: d.plan, maxUsers, days, tenantId: null, activatedBy: null, activatedAt: null,
        forName: d.forName || "", contactPhone: d.contactPhone || "", note: d.note || "", createdAt: serverTimestamp(),
      }));
      await b.commit();
      await load();
      showKeys(keys, { plan: d.plan, maxUsers, days, forName: d.forName });
    },
  });
}

function showKeys(keys, { plan, maxUsers, days, forName }) {
  const wrap = document.createElement("div");
  wrap.className = "modal-back";
  const msg = `Mã kích hoạt phần mềm ${BRAND}${forName ? " cho " + forName : ""}:\n${keys.join("\n")}\nGói ${plan} (tối đa ${maxUsers} tài khoản) — thời hạn ${durLabel(days)} tính từ ngày kích hoạt.\n\nCách dùng:\n• Chưa có tài khoản: mở ${location.origin}/ → bấm "Tôi có mã kích hoạt" → nhập mã, tên phòng khám, email, mật khẩu.\n• Đang dùng thử / đã hết hạn: đăng nhập → bấm "Nhập mã kích hoạt" trên thanh thông báo (dữ liệu giữ nguyên).`;
  wrap.innerHTML = `<div class="modal small"><div class="modal-head"><h3>Đã tạo ${keys.length} mã</h3></div>
    <div class="modal-body"><p>Gói <b>${esc(plan)}</b> · ${maxUsers} tài khoản · ${esc(durLabel(days))}. Mỗi mã dùng được <b>1 lần</b>.</p>
    ${keys.map((k) => `<div class="key">${esc(k)}</div>`).join("")}</div>
    <div class="modal-foot"><button class="btn ghost" data-copy>Sao chép tin nhắn</button><button class="btn primary" data-close>Xong</button></div></div>`;
  document.body.appendChild(wrap);
  $("[data-close]", wrap).onclick = () => wrap.remove();
  $("[data-copy]", wrap).onclick = async () => { await navigator.clipboard.writeText(msg); toast("Đã sao chép"); };
}

function drawLic() {
  const f = $("#lfilter").value;
  const nameOf = (tid) => ALL.find((t) => t.id === tid)?.name || "";
  const rows = LICS.filter((l) => !f || (f === "used" ? l.activatedBy : !l.activatedBy));
  $("#ltbl").innerHTML = rows.length ? `<div class="table-wrap"><table><thead><tr><th>Mã</th><th>Gói</th><th>Thời hạn</th><th>Cấp cho</th><th>Trạng thái</th><th></th></tr></thead><tbody>
    ${rows.map((l) => `<tr><td><code style="user-select:all">${esc(l.id)}</code><div class="muted" style="font-size:12px">${fmtDate(l.createdAt)}</div></td>
      <td>${esc(l.plan || "(gắn sẵn phòng khám)")}${l.maxUsers ? ` · ${l.maxUsers} TK` : ""}</td>
      <td>${l.days ? esc(durLabel(l.days)) : ""}</td>
      <td>${esc(l.forName)}<div class="muted">${esc(l.contactPhone)}</div></td>
      <td>${l.activatedBy ? `<span class="pill ok">Đã dùng ${fmtDate(l.activatedAt)}</span><div class="muted">${esc(nameOf(l.tenantId))}</div>` : `<span class="pill info">Chưa dùng</span>`}</td>
      <td class="right">${l.activatedBy ? "" : `<button class="btn sm danger" data-del="${esc(l.id)}">Huỷ mã</button>`}</td></tr>`).join("")}
    </tbody></table></div>` : `<div class="empty">Không có mã nào</div>`;
  $$("[data-del]").forEach((btn) => (btn.onclick = async () => {
    if (!(await confirmBox(`Huỷ mã ${btn.dataset.del}? Mã này sẽ không dùng được nữa.`))) return;
    try { await deleteDoc(doc(db, "licenses", btn.dataset.del)); toast("Đã huỷ mã"); load(); } catch (e) { toast(errMsg(e), "err"); }
  }));
}

// ---------- Gia hạn ----------
function renew(t) {
  const base = Math.max(Date.now(), toDate(t.expiresAt)?.getTime() || 0);
  openForm({
    title: `Gia hạn — ${t.name}`,
    fields: [
      { name: "months", label: `Cộng thêm (tính từ ${fmtDate(new Date(base))})`, type: "select", value: "12", options: DURATIONS.slice(1) },
      { name: "plan", label: "Gói", type: "select", value: t.plan, options: Object.keys(PLANS) },
      { name: "maxUsers", label: `Số tài khoản tối đa (đang dùng ${t.userCount || 0})`, type: "number", value: t.maxUsers },
    ],
    submitText: "Gia hạn",
    onSubmit: async (d) => {
      const exp = expiryFrom(base, d.months);
      await updateDoc(doc(db, "tenants", t.id), {
        expiresAt: Timestamp.fromDate(exp), plan: d.plan, maxUsers: Number(d.maxUsers), status: "active", renewedAt: serverTimestamp(),
      });
      toast(`Đã gia hạn đến ${fmtDate(exp)}`);
      load();
    },
  });
}

// ---------- Chi tiết / khoá / cấp lại mã ----------
async function details(t) {
  const [lic, mem] = await Promise.all([
    getDocs(query(collection(db, "licenses"), where("tenantId", "==", t.id))),
    getDocs(query(collection(db, "members"), where("tenantId", "==", t.id))),
  ]);
  const wrap = document.createElement("div");
  wrap.className = "modal-back";
  wrap.innerHTML = `<div class="modal"><div class="modal-head"><h3>${esc(t.name)}</h3><button class="icon-btn" data-close>✕</button></div>
    <div class="modal-body">
      <div class="grid2" style="margin-bottom:14px">
        <div><span class="muted">Mã tenant:</span> <code>${esc(t.id)}</code></div>
        <div><span class="muted">Gói:</span> ${esc(t.plan)} · ${t.userCount || 0}/${t.maxUsers} tài khoản</div>
        <div><span class="muted">Hết hạn:</span> ${fmtDate(t.expiresAt)}</div>
        <div><span class="muted">Tạo ngày:</span> ${fmtDate(t.createdAt)}</div>
        ${t.note ? `<div class="full"><span class="muted">Ghi chú:</span> ${esc(t.note)}</div>` : ""}
      </div>
      <h3 style="font-size:14px;margin-bottom:6px">Mã bản quyền</h3>
      <table><tbody>${lic.docs.map((l) => `<tr><td><code>${esc(l.id)}</code></td>
        <td>${l.data().activatedBy ? `<span class="pill ok">Đã kích hoạt ${fmtDate(l.data().activatedAt)}</span>` : `<span class="pill info">Chưa dùng</span>`}</td></tr>`).join("") || `<tr><td class="muted">Không có</td></tr>`}</tbody></table>
      <h3 style="font-size:14px;margin:14px 0 6px">Tài khoản đăng nhập</h3>
      <table><tbody>${mem.docs.map((m) => `<tr><td>${esc(m.data().email)}</td><td>${m.data().role === "admin" ? "Quản trị" : "Nhân viên"}</td><td>${m.data().active === false ? '<span class="pill err">Khoá</span>' : ""}</td></tr>`).join("") || `<tr><td class="muted">Chưa có ai</td></tr>`}</tbody></table>
    </div>
    <div class="modal-foot" style="flex-wrap:wrap">
      <button class="btn ghost" data-reissue>Cấp lại mã (đổi chủ)</button>
      ${t.status === "suspended" ? `<button class="btn primary" data-unlock>Mở khoá</button>` : `<button class="btn danger" data-lock>Tạm khoá</button>`}
    </div></div>`;
  document.body.appendChild(wrap);
  const close = () => wrap.remove();
  $("[data-close]", wrap).onclick = close;

  $("[data-lock]", wrap)?.addEventListener("click", async () => {
    if (!(await confirmBox(`Tạm khoá ${t.name}? Phòng khám sẽ không xem hay sửa được dữ liệu cho đến khi mở khoá.`))) return;
    await updateDoc(doc(db, "tenants", t.id), { status: "suspended" }); close(); toast("Đã khoá"); load();
  });
  $("[data-unlock]", wrap)?.addEventListener("click", async () => {
    await updateDoc(doc(db, "tenants", t.id), { status: "active" }); close(); toast("Đã mở khoá"); load();
  });
  $("[data-reissue]", wrap).onclick = async () => {
    if (!(await confirmBox("Huỷ mã cũ, gỡ quyền tài khoản chủ hiện tại và cấp mã mới? Dữ liệu phòng khám và các tài khoản nhân viên được giữ nguyên."))) return;
    try {
      const key = genKey();
      const owners = mem.docs.filter((m) => m.id === t.ownerUid);
      const b = writeBatch(db);
      lic.docs.forEach((l) => b.delete(l.ref));
      owners.forEach((m) => b.delete(m.ref));
      b.update(doc(db, "tenants", t.id), { ownerUid: null, userCount: Math.max(0, (t.userCount || 0) - owners.length) });
      b.set(doc(db, "licenses", key), { tenantId: t.id, activatedBy: null, activatedAt: null, createdAt: serverTimestamp() });
      await b.commit();
      close(); await load();
      showKeys([key], { plan: t.plan, maxUsers: t.maxUsers, days: Math.max(1, daysLeft(t.expiresAt)), forName: t.name });
    } catch (e) { toast(errMsg(e), "err"); }
  };
}

// =====================================================================
//  CHUYỂN DỮ LIỆU CŨ (bản 1 phòng khám) SANG PHÒNG KHÁM ĐẦU TIÊN
// =====================================================================
async function checkLegacy() {
  if (ALL.some((t) => t.migratedFromLegacy)) return;
  let users;
  try { users = await getDocs(collection(db, "users")); } catch (e) { console.warn(e); return; }
  if (users.empty) return;
  const settings = (await getDoc(doc(db, "meta", "settings"))).data() || {};
  const box = $("#legacy");
  box.innerHTML = `<div class="banner warn" style="display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap">
    <span>Phát hiện dữ liệu của bản cũ (1 phòng khám): <b>${esc(settings.clinicName || "Phòng khám")}</b>, ${users.size} tài khoản.
    Cần chuyển sang dạng nhiều phòng khám thì phòng khám này mới đăng nhập lại được.</span>
    <button class="btn primary" id="mig">Chuyển dữ liệu ngay</button></div>`;
  $("#mig").onclick = () => migrateForm(settings, users.docs);
}

function migrateForm(settings, userDocs) {
  const owner = userDocs.find((u) => u.data().role === "admin" && u.data().active !== false) || userDocs[0];
  openForm({
    title: "Chuyển dữ liệu cũ thành phòng khám đầu tiên",
    fields: [
      { name: "name", label: "Tên phòng khám", required: true, full: true, value: settings.clinicName || "" },
      { name: "contactName", label: "Người liên hệ", value: owner.data().name || "" },
      { name: "contactPhone", label: "SĐT liên hệ", value: settings.phone || "" },
      { name: "plan", label: "Gói", type: "select", value: "Chuyên nghiệp", options: Object.keys(PLANS) },
      { name: "months", label: "Thời hạn", type: "select", value: "1200", options: DURATIONS },
    ],
    extraHtml: `<div class="full muted" style="font-size:13px">Toàn bộ khách hàng, hồ sơ, lịch hẹn, thu chi, ảnh… được <b>sao chép</b> sang phòng khám mới; dữ liệu gốc vẫn giữ nguyên để đối chiếu.
      ${userDocs.length} tài khoản hiện có vẫn đăng nhập bằng email/mật khẩu cũ. Chủ phòng khám: <b>${esc(owner.data().username)}</b>.</div>
      <div class="full" id="migProgress"></div>`,
    submitText: "Bắt đầu chuyển",
    onSubmit: async (d, form) => {
      const prog = $("#migProgress", form);
      const say = (t) => (prog.innerHTML = `<div class="banner warn">${esc(t)}</div>`);
      const tRef = doc(collection(db, "tenants"));
      const tid = tRef.id;
      const PL = PLANS[d.plan];
      const b0 = writeBatch(db);
      b0.set(tRef, {
        name: d.name, contactName: d.contactName, contactPhone: d.contactPhone, note: "Chuyển từ bản 1 phòng khám",
        plan: d.plan, maxUsers: Math.max(PL.maxUsers, userDocs.length), userCount: userDocs.length,
        status: "active", ownerUid: owner.id, migratedFromLegacy: true,
        expiresAt: Timestamp.fromDate(expiryFrom(Date.now(), d.months)), createdAt: serverTimestamp(),
      });
      b0.set(doc(db, "licenses", genKey()), { tenantId: tid, activatedBy: owner.id, activatedAt: serverTimestamp(), migrated: true, createdAt: serverTimestamp() });
      for (const u of userDocs) {
        const x = u.data();
        b0.set(doc(db, "members", u.id), {
          tenantId: tid, role: x.role === "admin" ? "admin" : "staff", active: x.active !== false,
          email: String(x.username || "").toLowerCase(), createdAt: serverTimestamp(),
        });
      }
      await b0.commit();

      // Ghi theo lô, giới hạn ~400 thao tác và ~6MB mỗi lô (ảnh lưu trong Firestore khá nặng)
      let batch = writeBatch(db), ops = 0, bytes = 0, total = 0;
      const flush = async () => { if (ops) await batch.commit(); batch = writeBatch(db); ops = 0; bytes = 0; };
      const put = async (path, data) => {
        const size = JSON.stringify(data).length;
        if (ops >= 400 || bytes + size > 6_000_000) await flush();
        batch.set(doc(db, ...path), data); ops++; bytes += size; total++;
      };
      for (const c of DATA_COLS) {
        say(`Đang chuyển ${c}…`);
        const snap = await getDocs(collection(db, c));
        for (const x of snap.docs) await put(["tenants", tid, c, x.id], x.data());
      }
      for (const m of ["settings", "counters", "setup"]) {
        const s = await getDoc(doc(db, "meta", m));
        if (s.exists()) await put(["tenants", tid, "meta", m], s.data());
      }
      await flush();
      say(`Hoàn tất: đã chuyển ${total} bản ghi.`);
      toast(`Đã chuyển ${total} bản ghi sang phòng khám "${d.name}"`);
      $("#legacy").innerHTML = "";
      await load();
    },
  });
}
