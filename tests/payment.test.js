// Chay: node tests/payment.test.js  (khong ket noi Firebase / du lieu that; chi nap code vao vm voi doi tuong gia)
const vm = require('vm'), fs = require('fs'), path = require('path'), assert = require('assert');
const PUB = path.join(__dirname, '..', 'public', 'js');
let pass = 0, fail = 0; const results = [];
function t(name, fn) { return Promise.resolve().then(fn).then(() => { pass++; results.push('PASS ' + name); }, e => { fail++; results.push('FAIL ' + name + ' -> ' + e.message); }); }

function makeEnv() {
  const doc = { activeElement: null, getElementById: () => null, createElement: () => ({ addEventListener() {}, style: {}, querySelectorAll: () => [] }) };
  const ctx = { console, document: doc, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, fetch: () => { throw new Error('NO NETWORK IN TEST'); }, setTimeout, Number, String, Math, Array, Object, JSON, Date, Map, Set, Intl };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(PUB, 'core.js'), 'utf8'), ctx, { filename: 'core.js' });
  return ctx;
}
const fmt = n => Number(n).toLocaleString('vi-VN');

// ---- input gia ----
function fakeInput(ctx, value = '') {
  const L = {}; const el = { value, selectionStart: value.length, selectionEnd: value.length,
    addEventListener(ev, fn) { (L[ev] = L[ev] || []).push(fn); },
    setSelectionRange(a, b) { el.selectionStart = a; el.selectionEnd = b; },
    fire(ev, e = {}) { (L[ev] || []).forEach(f => f(e)); } };
  const root = { querySelectorAll: () => ({ forEach: f => f(el) }) };
  ctx.App.bindMoney(root); ctx.document.activeElement = el; return el;
}
// go chu/so tai vi tri caret
function typeAt(el, ch) { const v = el.value, p = el.selectionStart; el.value = v.slice(0, p) + ch + v.slice(el.selectionEnd); el.selectionStart = el.selectionEnd = p + ch.length; el.fire('input'); }
function key(el, k) {
  el.fire('keydown', { key: k });
  const v = el.value, a = el.selectionStart, b = el.selectionEnd;
  if (a !== b) el.value = v.slice(0, a) + v.slice(b), el.selectionStart = el.selectionEnd = a;
  else if (k === 'Backspace' && a > 0) { el.value = v.slice(0, a - 1) + v.slice(a); el.selectionStart = el.selectionEnd = a - 1; }
  else if (k === 'Delete' && a < v.length) { el.value = v.slice(0, a) + v.slice(a + 1); el.selectionStart = el.selectionEnd = a; }
  else return;
  el.fire('input');
}

const tests = [];
// ================= AC-1 =================
tests.push(t('AC-1a tu them dau cham hang nghin khi go lien tuc', () => {
  const c = makeEnv(), el = fakeInput(c); for (const d of '1234567') typeAt(el, d);
  assert.strictEqual(el.value, '1.234.567'); assert.strictEqual(el.selectionStart, el.value.length);
}));
tests.push(t('AC-1b chen chu so o giua: con tro giu dung cho', () => {
  const c = makeEnv(), el = fakeInput(c, '1.234.567'); el.selectionStart = el.selectionEnd = 3; // sau '1.2'
  typeAt(el, '9'); assert.strictEqual(el.value, '12.934.567'); assert.strictEqual(el.selectionStart, 4); // ngay sau chu so '9'
  typeAt(el, '8'); assert.strictEqual(el.value, '129.834.567'); assert.strictEqual(el.selectionStart, 5); // sau '8'
  typeAt(el, '7'); assert.strictEqual(el.value, '1.298.734.567'); assert.strictEqual(el.selectionStart, 7); // sau '7' (dau cham moi chen them truoc con tro)
}));
tests.push(t('AC-1c Backspace ngay sau dau cham xoa chu so ben canh', () => {
  const c = makeEnv(), el = fakeInput(c, '1.234.567'); el.selectionStart = el.selectionEnd = 2; // "1." | 234
  key(el, 'Backspace'); assert.strictEqual(el.value, '234.567');
}));
tests.push(t('AC-1d Delete ngay truoc dau cham xoa chu so ben canh', () => {
  const c = makeEnv(), el = fakeInput(c, '1.234.567'); el.selectionStart = el.selectionEnd = 1; // "1" | ".234"
  key(el, 'Delete'); assert.strictEqual(el.value, '134.567');
}));
tests.push(t('AC-1e Backspace/Delete thuong (khong canh dau cham) van dung', () => {
  const c = makeEnv(), el = fakeInput(c, '1.234.567'); el.selectionStart = el.selectionEnd = 9; // cuoi
  key(el, 'Backspace'); assert.strictEqual(el.value, '123.456');
  el.selectionStart = el.selectionEnd = 0; key(el, 'Delete'); assert.strictEqual(el.value, '23.456');
}));
tests.push(t('AC-1f xoa vung chon (selection) khong bi can thiep', () => {
  const c = makeEnv(), el = fakeInput(c, '1.234.567'); el.selectionStart = 1; el.selectionEnd = 5; // chon ".234"
  key(el, 'Backspace'); assert.strictEqual(el.value, '1.567');
}));
tests.push(t('AC-1g bo so 0 o dau', () => {
  const c = makeEnv(), el = fakeInput(c); typeAt(el, '0'); assert.strictEqual(el.value, '0');
  typeAt(el, '0'); assert.strictEqual(el.value, '0'); typeAt(el, '5'); assert.strictEqual(el.value, '5');
  const e2 = fakeInput(c, '1.000'); e2.selectionStart = e2.selectionEnd = 0; typeAt(e2, '0'); assert.strictEqual(e2.value, '1.000');
  const e3 = fakeInput(c); e3.value = '000123'; e3.selectionStart = e3.selectionEnd = 6; e3.fire('input'); assert.strictEqual(e3.value, '123');
}));
tests.push(t('AC-1h chu cai bi loai, xoa het thi rong, chan >15 chu so', () => {
  const c = makeEnv(), el = fakeInput(c); typeAt(el, 'a'); assert.strictEqual(el.value, '');
  const e2 = fakeInput(c); e2.value = '1234567890123456789'; e2.selectionStart = e2.selectionEnd = 19; e2.fire('input');
  assert.strictEqual(e2.value.replace(/\D/g, '').length, 15);
}));
tests.push(t('AC-1i readForm doc ra so nguyen', () => {
  const c = makeEnv(); const mk = v => ({ querySelector: () => ({ value: v }) });
  for (const [s, n] of [['29.000.000', 29000000], ['', 0], ['0', 0], ['15.000', 15000], ['1.234.567', 1234567]])
    assert.strictEqual(c.App.readForm(mk(s), [{ name: 'a', type: 'money' }]).a, n, s);
}));

// ================= AC-2 / AC-3 =================
function finEnv(S) { const c = makeEnv(); c.App.S = Object.assign({ treatmentPlans: [], treatmentSessions: [], transactions: [], patients: [] }, S); return c; }
tests.push(t('AC-2a debt = treated + charged - paid; chi giam paid; truong cu giu nghia', () => {
  const c = finEnv({ treatmentPlans: [{ patientId: 'p', qty: 1, price: 50000000 }],
    treatmentSessions: [{ patientId: 'p', amount: 10000000 }],
    transactions: [{ patientId: 'p', type: 'thu', amount: 15000000, charge: 29000000 }, { patientId: 'p', type: 'thu', amount: 1000000, charge: 0 },
      { patientId: 'p', type: 'chi', amount: 2000000, charge: 99999999 /* chi: phai bi bo qua */ }, { patientId: 'q', type: 'thu', amount: 7, charge: 7 }] });
  const f = c.App.patientFinance('p');
  assert.deepStrictEqual({ ...f }, { planTotal: 50000000, treated: 10000000, charged: 29000000, totalCost: 39000000, paid: 14000000, debt: 25000000, remainingPlan: 40000000 });
}));
tests.push(t('AC-3a du lieu cu khong co charge: ket qua nhu cu, khong NaN/undefined', () => {
  const c = finEnv({ treatmentSessions: [{ patientId: 'p', amount: 10000000 }], transactions: [{ patientId: 'p', type: 'thu', amount: 4000000 }, { patientId: 'p', type: 'chi', amount: 500000 }] });
  const f = c.App.patientFinance('p');
  assert.strictEqual(f.charged, 0); assert.strictEqual(f.totalCost, 10000000); assert.strictEqual(f.paid, 3500000);
  assert.strictEqual(f.debt, 10000000 - 3500000); // cong thuc cu: treated - paid
  for (const k of Object.keys(f)) assert.ok(Number.isFinite(f[k]), k);
}));
tests.push(t('AC-3b charge null/rong/chuoi rac/amount thieu van khong NaN', () => {
  const c = finEnv({ treatmentSessions: [{ patientId: 'p', amount: 100 }], transactions: [{ patientId: 'p', type: 'thu', amount: 10, charge: null }, { patientId: 'p', type: 'thu', amount: 10, charge: '' }, { patientId: 'p', type: 'thu', amount: 10, charge: 'abc' }, { patientId: 'p', type: 'thu', charge: '5' }] });
  const f = c.App.patientFinance('p'); for (const k of Object.keys(f)) assert.ok(Number.isFinite(f[k]), k);
  assert.strictEqual(f.charged, 5); assert.strictEqual(f.debt, 100 + 5 - 30);
}));
tests.push(t('AC-3c khach khong co du lieu', () => {
  const f = finEnv({}).App.patientFinance('zz'); assert.deepStrictEqual({ ...f }, { planTotal: 0, treated: 0, charged: 0, totalCost: 0, paid: 0, debt: 0, remainingPlan: 0 });
}));

// ================= AC-4 =================
function loadPD(c) {
  c.App.routes = {}; c.App.PAGES = {}; c.App.page = () => {};
  const cap = {}; c.App.formModal = o => { Object.assign(cap, o); return {}; };
  c.App.toast = (m, ty) => { cap.toast = [m, ty]; };
  c.App.confirm = async () => false; c.App.render = () => {}; c.App.refresh = () => {}; c.App.renderRoute = () => {};
  vm.runInContext(fs.readFileSync(path.join(PUB, 'pages', 'patient-detail.js'), 'utf8'), c, { filename: 'patient-detail.js' });
  return cap;
}
function fakeForm(vals) {
  const els = {}; const get = n => els[n] || (els[n] = { value: vals[n] ?? '', textContent: '', className: '', previousElementSibling: { textContent: '' }, firstChild: { textContent: '' } });
  return { els, addEventListener() {}, querySelector(sel) {
    let m; if ((m = sel.match(/^\[name="(\w+)"\]$/))) return get(m[1]);
    if ((m = sel.match(/^#([\w-]+)$/))) return get(m[1]);
    if (sel === '[data-field="amount"] label') return get('__label'); throw new Error('sel ' + sel); } };
}
function openForm(S, pid, x) {
  const c = makeEnv(); c.App.S = Object.assign({ treatmentPlans: [], treatmentSessions: [], transactions: [], patients: [{ id: 'p', name: 'A', code: 'KH1' }], txCategories: [{ id: 'cat-thu', type: 'thu', name: 'Thu điều trị' }, { id: 'cat-chi', type: 'chi', name: 'Chi hoàn' }], staff: [], branches: [] }, S);
  const cap = loadPD(c); c.App.save = async (col, id, d) => { cap.saved = { col, id, d }; return { id: id || 'new', ...d }; };
  c.App.paymentForm(pid, x); return { c, cap };
}
const summary = (cap, vals, prevForm) => { const f = fakeForm(vals); cap.onRender(f); return { f, txt: id => f.els[id].textContent }; };
tests.push(t('AC-4a vi du: no cu 0, chi phi 29tr, tra 15tr => con no 14tr', () => {
  const { cap } = openForm({}, 'p'); const s = summary(cap, { type: 'thu', charge: '29.000.000', amount: '15.000.000' });
  assert.strictEqual(s.txt('ps-prev'), '0'); assert.strictEqual(s.txt('ps-charge'), fmt(29000000)); assert.strictEqual(s.txt('ps-total'), fmt(29000000));
  assert.strictEqual(s.txt('ps-paid'), fmt(15000000)); assert.strictEqual(s.txt('ps-after'), fmt(14000000));
}));
tests.push(t('AC-4b form moi: no cu = debt hien tai; mac dinh amount = debt, charge = 0', () => {
  const { cap } = openForm({ treatmentSessions: [{ patientId: 'p', amount: 5000000 }] }, 'p');
  assert.strictEqual(cap.data.amount, 5000000); assert.strictEqual(cap.data.charge, 0);
  const s = summary(cap, { type: 'thu', charge: '', amount: '5.000.000' }); assert.strictEqual(s.txt('ps-prev'), fmt(5000000)); assert.strictEqual(s.txt('ps-after'), '0');
}));
tests.push(t('AC-4c SUA phieu thu cu (khong co charge): No cu loai tru phieu do', () => {
  const old = { id: 't1', patientId: 'p', type: 'thu', amount: 4000000, code: 'PT1' };
  const S = { treatmentSessions: [{ patientId: 'p', amount: 10000000 }], transactions: [old, { id: 't2', patientId: 'p', type: 'thu', amount: 1000000 }] };
  const { cap } = openForm(S, 'p', old); // debt = 10tr - 5tr = 5tr ; bo phieu t1 => no cu 9tr
  const s = summary(cap, { type: 'thu', charge: '', amount: '4.000.000' }); assert.strictEqual(s.txt('ps-prev'), fmt(9000000)); assert.strictEqual(s.txt('ps-after'), fmt(5000000));
  assert.strictEqual(cap.data.amount, 4000000);
}));
tests.push(t('AC-4d SUA phieu thu co charge: loai tru ca charge va amount', () => {
  const old = { id: 't1', patientId: 'p', type: 'thu', amount: 15000000, charge: 29000000 };
  const { cap } = openForm({ transactions: [old] }, 'p', old); // debt 14tr ; effect = 14tr => prev 0
  const s = summary(cap, { type: 'thu', charge: '29.000.000', amount: '15.000.000' }); assert.strictEqual(s.txt('ps-prev'), '0'); assert.strictEqual(s.txt('ps-after'), fmt(14000000));
}));
tests.push(t('AC-4e SUA phieu chi: no cu loai tru phieu chi', () => {
  const old = { id: 't1', patientId: 'p', type: 'chi', amount: 2000000 };
  const S = { treatmentSessions: [{ patientId: 'p', amount: 10000000 }], transactions: [{ id: 't0', patientId: 'p', type: 'thu', amount: 10000000 }, old] }; // paid 8tr debt 2tr
  const { cap } = openForm(S, 'p', old); const s = summary(cap, { type: 'chi', charge: '', amount: '2.000.000' });
  assert.strictEqual(s.txt('ps-prev'), '0'); assert.strictEqual(s.txt('ps-after'), fmt(2000000));
}));
tests.push(t('AC-4f loai chi: onRender bo qua chi phi; submit luu charge = 0', async () => {
  const { cap, c } = openForm({}, 'p'); const s = summary(cap, { type: 'chi', charge: '5.000.000', amount: '1.000.000' });
  assert.strictEqual(s.txt('ps-charge'), '0');
  const fld = cap.fields.find(f => f.name === 'charge'); assert.strictEqual(fld.show({ type: 'chi' }), false); assert.strictEqual(fld.show({ type: 'thu' }), true);
  await cap.onSubmit({ type: 'chi', charge: 5000000, amount: 1000000, date: '2026-01-01' }); assert.strictEqual(cap.saved.d.charge, 0);
}));
tests.push(t('AC-4g chan so am', async () => {
  const { cap } = openForm({}, 'p');
  assert.strictEqual(await cap.onSubmit({ type: 'thu', charge: 0, amount: -5 }), false); assert.strictEqual(cap.toast[1], 'error'); assert.strictEqual(cap.saved, undefined);
  assert.strictEqual(await cap.onSubmit({ type: 'thu', charge: -5, amount: 100 }), false); assert.strictEqual(cap.saved, undefined);
}));
tests.push(t('AC-4h chan ca amount va charge = 0; cho phep chi 1 trong 2 > 0', async () => {
  const { cap } = openForm({}, 'p');
  assert.strictEqual(await cap.onSubmit({ type: 'thu', charge: 0, amount: 0 }), false); assert.strictEqual(cap.saved, undefined);
  assert.strictEqual(await cap.onSubmit({ type: 'chi', charge: 0, amount: 0 }), false); assert.strictEqual(cap.saved, undefined);
  assert.notStrictEqual(await cap.onSubmit({ type: 'thu', charge: 1000, amount: 0, date: 'd' }), false); assert.strictEqual(cap.saved.d.charge, 1000);
  cap.saved = undefined; assert.notStrictEqual(await cap.onSubmit({ type: 'thu', charge: 0, amount: 1000, date: 'd' }), false); assert.strictEqual(cap.saved.d.amount, 1000);
}));
tests.push(t('AC-5a form sua gui du truong: ...v + patientId/categoryId/person/group; data goc ...x', async () => {
  const old = { id: 't1', patientId: 'p', type: 'thu', amount: 4000000, code: 'PT1', categoryId: 'oldcat', createdAt: 'x', note: 'giu' };
  const { cap } = openForm({ transactions: [old] }, 'p', old);
  assert.strictEqual(cap.data.code, 'PT1'); assert.strictEqual(cap.data.note, 'giu'); assert.strictEqual(cap.data.charge, 0);
  await cap.onSubmit({ type: 'thu', date: 'd', charge: 0, amount: 4000000, method: 'Tiền mặt', staffId: '', branchId: '', content: 'c' });
  assert.strictEqual(cap.saved.id, 't1'); assert.strictEqual(cap.saved.d.categoryId, 'oldcat'); assert.strictEqual(cap.saved.d.patientId, 'p'); assert.strictEqual(cap.saved.d.group, 'Khách hàng');
}));
// ================= AC-6 =================
tests.push(t('AC-6 printReceipt khong loi voi phieu cu va phieu moi', () => {
  const old = { id: 't1', patientId: 'p', type: 'thu', amount: 4000000, code: 'PT1' }, nw = { id: 't2', patientId: 'p', type: 'thu', amount: 1, charge: 2000, code: 'PT2' };
  const { c } = openForm({ transactions: [old, nw] }, 'p'); let html = []; c.App.print = h => html.push(h);
  c.App.printReceipt(old); c.App.printReceipt(nw);
  for (const h of html) { assert.ok(!/NaN|undefined/.test(h), h); assert.ok(h.includes('Tổng chi phí')); }
  assert.ok(!html[0].includes('Chi phí phát sinh')); assert.ok(html[1].includes('Chi phí phát sinh'));
}));
tests.push(t('AC-6 dashboard totalDebt / reports map khong NaN voi du lieu cu + moi', () => {
  const c = makeEnv(); c.App.S = { patients: [{ id: 'a' }, { id: 'b' }], treatmentPlans: [], treatmentSessions: [{ patientId: 'a', amount: 100 }], transactions: [{ patientId: 'a', type: 'thu', amount: 30 }, { patientId: 'b', type: 'thu', amount: 0, charge: 50 }] };
  const total = c.App.S.patients.reduce((s, p) => { const d = c.App.patientFinance(p.id).debt; return s + (d > 0 ? d : 0); }, 0);
  assert.strictEqual(total, 70 + 50);
  const rows = c.App.S.patients.map(p => ({ p, ...c.App.patientFinance(p.id) })).filter(x => x.debt > 0); assert.strictEqual(rows.length, 2);
}));

Promise.all(tests).then(() => { console.log(results.join('\n')); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); });
