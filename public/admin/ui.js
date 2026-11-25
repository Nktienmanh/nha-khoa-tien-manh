// Tiện ích giao diện dùng chung cho app phòng khám và trang quản trị

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

export const money = (n) => (Number(n) || 0).toLocaleString("vi-VN") + " đ";

export function toDate(v) {
  if (!v) return null;
  if (v.toDate) return v.toDate();
  return v instanceof Date ? v : new Date(v);
}
export function fmtDate(v) {
  const d = toDate(v);
  return d ? d.toLocaleDateString("vi-VN") : "";
}
export function fmtDateTime(v) {
  const d = toDate(v);
  return d ? d.toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }) : "";
}
export function isoDay(d = new Date()) {
  const z = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
export function daysLeft(expiresAt) {
  const d = toDate(expiresAt);
  if (!d) return -1;
  return Math.ceil((d.getTime() - Date.now()) / 86400000);
}

export function toast(msg, type = "ok") {
  let box = $("#toasts");
  if (!box) {
    box = document.createElement("div");
    box.id = "toasts";
    document.body.appendChild(box);
  }
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 3800);
}

export function errMsg(e) {
  const code = e?.code || "";
  const map = {
    "auth/invalid-credential": "Email hoặc mật khẩu không đúng.",
    "auth/wrong-password": "Email hoặc mật khẩu không đúng.",
    "auth/user-not-found": "Không tìm thấy tài khoản.",
    "auth/email-already-in-use": "Email này đã được đăng ký.",
    "auth/weak-password": "Mật khẩu cần ít nhất 6 ký tự.",
    "auth/invalid-email": "Email không hợp lệ.",
    "auth/too-many-requests": "Thử quá nhiều lần, vui lòng đợi một lát.",
    "permission-denied": "Không có quyền thực hiện (bản quyền hết hạn, bị khoá hoặc vượt hạn mức).",
    "unavailable": "Mất kết nối mạng, vui lòng thử lại.",
  };
  return map[code] || e?.message || String(e);
}

// Hộp thoại form. fields: [{name,label,type,options,value,required,step,full}]
export function openForm({ title, fields, submitText = "Lưu", onSubmit, extraHtml = "" }) {
  const wrap = document.createElement("div");
  wrap.className = "modal-back";
  wrap.innerHTML = `
    <form class="modal" novalidate>
      <div class="modal-head"><h3>${esc(title)}</h3><button type="button" class="icon-btn" data-close>✕</button></div>
      <div class="modal-body grid2">
        ${fields.map(fieldHtml).join("")}
        ${extraHtml}
      </div>
      <div class="modal-foot">
        <button type="button" class="btn ghost" data-close>Huỷ</button>
        <button type="submit" class="btn primary">${esc(submitText)}</button>
      </div>
    </form>`;
  document.body.appendChild(wrap);
  const form = $("form", wrap);
  const close = () => wrap.remove();
  $$("[data-close]", wrap).forEach((b) => (b.onclick = close));
  wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) close(); });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const data = {};
    for (const f of fields) {
      const el = form.elements[f.name];
      if (!el) continue;
      let v = f.type === "checkbox" ? el.checked : el.value.trim();
      if (f.type === "number" && v !== "") v = Number(v);
      if (f.required && (v === "" || v == null)) {
        toast(`Vui lòng nhập "${f.label}"`, "err");
        el.focus();
        return;
      }
      data[f.name] = v;
    }
    const btn = $("button[type=submit]", form);
    btn.disabled = true;
    try {
      const keep = await onSubmit(data, form);
      if (keep !== true) close();
    } catch (err) {
      console.error(err);
      toast(errMsg(err), "err");
    } finally {
      btn.disabled = false;
    }
  };
  setTimeout(() => form.querySelector("input,select,textarea")?.focus(), 30);
  return { form, close };
}

function fieldHtml(f) {
  const v = f.value ?? "";
  const cls = f.full ? "field full" : "field";
  const req = f.required ? " *" : "";
  if (f.type === "select") {
    return `<label class="${cls}"><span>${esc(f.label)}${req}</span>
      <select name="${f.name}">${f.options.map((o) => {
        const ov = typeof o === "object" ? o.value : o;
        const ol = typeof o === "object" ? o.label : o;
        return `<option value="${esc(ov)}" ${String(ov) === String(v) ? "selected" : ""}>${esc(ol)}</option>`;
      }).join("")}</select></label>`;
  }
  if (f.type === "textarea") {
    return `<label class="${cls}"><span>${esc(f.label)}${req}</span>
      <textarea name="${f.name}" rows="3">${esc(v)}</textarea></label>`;
  }
  return `<label class="${cls}"><span>${esc(f.label)}${req}</span>
    <input name="${f.name}" type="${f.type || "text"}" value="${esc(v)}" ${f.step ? `step="${f.step}"` : ""} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ""}></label>`;
}

export function confirmBox(message) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.className = "modal-back";
    wrap.innerHTML = `<div class="modal small">
      <div class="modal-body"><p>${esc(message)}</p></div>
      <div class="modal-foot"><button class="btn ghost" data-no>Không</button><button class="btn danger" data-yes>Đồng ý</button></div></div>`;
    document.body.appendChild(wrap);
    $("[data-no]", wrap).onclick = () => { wrap.remove(); resolve(false); };
    $("[data-yes]", wrap).onclick = () => { wrap.remove(); resolve(true); };
  });
}
