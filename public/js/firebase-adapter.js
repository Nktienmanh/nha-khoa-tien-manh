/*
 * Lưu trữ trên Firebase — chế độ NHIỀU PHÒNG KHÁM (multi-tenant) có bản quyền.
 *
 *   members/{uid}              tài khoản thuộc phòng khám nào, quyền gì (nguồn phân quyền cho Firestore Rules)
 *   tenants/{tid}              phòng khám + thông tin bản quyền (gói, hạn dùng, số tài khoản)
 *   licenses/{key}             mã bản quyền do nhà cung cấp phát hành
 *   tenants/{tid}/<collection> toàn bộ dữ liệu nghiệp vụ của phòng khám đó
 *
 * Lớp này thay thế App.api của máy chủ Node bằng các lệnh tương đương trên Firestore nên toàn bộ các trang giữ nguyên.
 */
(function () {
  const cfg = window.FIREBASE_CONFIG;
  if (!cfg || !cfg.apiKey) return;

  const SDK = '10.14.1';
  const COLLECTIONS = ['patients', 'exams', 'treatmentPlans', 'treatmentSessions', 'prescriptions', 'images', 'labOrders', 'appointments', 'careTasks', 'transactions', 'staff', 'users', 'services', 'serviceGroups', 'toothConditions', 'medicines', 'materials', 'stockMoves', 'branches', 'sources', 'txCategories'];
  const PATIENT_CHILDREN = ['exams', 'treatmentPlans', 'treatmentSessions', 'prescriptions', 'images', 'labOrders', 'appointments', 'careTasks'];
  const ADMIN_ONLY_WRITE = new Set(['users', 'branches']);
  const CODE_PREFIX = { patients: 'KH', appointments: 'LH', prescriptions: 'DT', labOrders: 'XL' };
  const MAX_IMAGE_CHARS = 1000000; // Firestore giới hạn 1MB / tài liệu

  let fs, auth, profile = null, initP = null, readyP = null, unsubs = [], loaded = false;
  let tenantId = null, member = null;

  App.mode = 'firebase';
  App.fb = {};
  App.license = null;

  const loadScript = src => new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src; s.onload = res;
    s.onerror = () => rej(new Error('Không tải được thư viện Firebase (kiểm tra kết nối mạng)'));
    document.head.appendChild(s);
  });
  const init = () => initP || (initP = (async () => {
    for (const m of ['app', 'auth', 'firestore']) await loadScript(`https://www.gstatic.com/firebasejs/${SDK}/firebase-${m}-compat.js`);
    firebase.initializeApp(cfg);
    auth = firebase.auth(); fs = firebase.firestore();
    // Bộ nhớ đệm offline: mở lại app không phải tải lại toàn bộ dữ liệu từ máy chủ -> tiết kiệm hạn mức đọc miễn phí
    await fs.enablePersistence({ synchronizeTabs: true }).catch(e => console.warn('Không bật được bộ nhớ đệm offline', e.code));
    await auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);
  })());

  const nowIso = () => new Date().toISOString();
  const newId = () => fs.collection('_').doc().id;
  const clean = o => JSON.parse(JSON.stringify(o)); // Firestore không nhận giá trị undefined
  const fail = (msg, status = 400, code) => Object.assign(new Error(msg), { status, code });
  const isAdmin = () => profile?.role === 'admin';
  const serverTs = () => firebase.firestore.FieldValue.serverTimestamp();
  const inc = n => firebase.firestore.FieldValue.increment(n);

  /* Đường dẫn dữ liệu của phòng khám hiện tại */
  const T = () => { if (!tenantId) throw fail('Chưa xác định phòng khám', 401); return fs.collection('tenants').doc(tenantId); };
  const C = name => T().collection(name);

  function viMsg(e) {
    const c = e.code || '';
    if (c === 'not-activated' || c === 'license') return e.message;
    if (/invalid-credential|wrong-password|user-not-found|invalid-email|invalid-login/.test(c)) return 'Sai email hoặc mật khẩu';
    if (c.includes('too-many-requests')) return 'Đăng nhập sai quá nhiều lần, vui lòng thử lại sau ít phút';
    if (c.includes('email-already-in-use')) return 'Email này đã có tài khoản';
    if (c.includes('weak-password')) return 'Mật khẩu quá yếu (tối thiểu 6 ký tự)';
    if (c.includes('requires-recent-login')) return 'Vui lòng đăng nhập lại rồi thử lại';
    if (c.includes('permission-denied')) return App.license?.readonly ? readonlyMsg() : 'Không có quyền thực hiện thao tác này';
    if (c.includes('unavailable')) return 'Mất kết nối tới Firebase, vui lòng kiểm tra mạng';
    if (c.includes('network-request-failed')) return 'Lỗi mạng, vui lòng kiểm tra kết nối Internet';
    return e.message || 'Lỗi không xác định';
  }

  /* ---------- Bản quyền ---------- */
  const toDate = v => v?.toDate ? v.toDate() : (v ? new Date(v) : null);
  function setLicense(t) {
    const exp = toDate(t.expiresAt);
    const daysLeft = exp ? Math.ceil((exp.getTime() - Date.now()) / 86400000) : -1;
    App.license = {
      tenantId, name: t.name, plan: t.plan || '', status: t.status, expiresAt: exp, daysLeft,
      maxUsers: t.maxUsers || 0, userCount: t.userCount || 0, trial: t.trial === true,
      suspended: t.status === 'suspended', expired: daysLeft <= 0,
      readonly: t.status !== 'active' || daysLeft <= 0
    };
    App.renderLicenseBanner?.();
    return App.license;
  }
  function readonlyMsg() {
    const L = App.license;
    if (!L) return 'Bản quyền không hợp lệ';
    if (L.suspended) return 'Phòng khám đang bị tạm khoá bản quyền. Vui lòng liên hệ nhà cung cấp phần mềm.';
    return `${L.trial ? 'Thời gian dùng thử' : 'Bản quyền'} đã hết hạn ngày ${L.expiresAt ? L.expiresAt.toLocaleDateString('vi-VN') : ''} — chỉ được xem dữ liệu. Nhập mã kích hoạt để tiếp tục sử dụng.`;
  }
  const assertWritable = () => { if (App.license?.readonly) throw fail(readonlyMsg(), 403, 'license'); };

  /* Ghi theo lô (Firestore tối đa 500 thao tác / lô) */
  async function batchOps(ops) {
    for (let i = 0; i < ops.length; i += 400) {
      const b = fs.batch();
      for (const op of ops.slice(i, i + 400)) op.type === 'delete' ? b.delete(op.ref) : b.set(op.ref, op.data);
      await b.commit();
    }
  }

  async function seedClinic(clinicName) {
    const s = window.NKTM_SEED.buildSeed(newId, nowIso);
    if (clinicName) s.settings.clinicName = clinicName;
    const ops = [{ ref: C('meta').doc('settings'), data: s.settings }];
    for (const [col, list] of Object.entries(s)) if (Array.isArray(list)) for (const it of list) ops.push({ ref: C(col).doc(it.id), data: clean(it) });
    await batchOps(ops);
  }

  /* Xác định phòng khám + hồ sơ người dùng sau khi đăng nhập */
  async function ensureProfile(user) {
    const m = await fs.collection('members').doc(user.uid).get();
    if (!m.exists) throw fail('Tài khoản chưa thuộc phòng khám nào. Chủ phòng khám hãy bấm "Kích hoạt bản quyền" ở màn hình đăng nhập.', 403, 'not-activated');
    member = m.data();
    if (member.active === false) throw fail('Tài khoản đã bị khóa', 403);
    tenantId = member.tenantId;

    const t = await T().get();
    if (!t.exists) throw fail('Phòng khám không tồn tại hoặc đã bị xoá', 403, 'license');
    setLicense(t.data());
    if (App.license.suspended) throw fail(readonlyMsg(), 403, 'license');

    const ref = C('users').doc(user.uid);
    const snap = await ref.get();
    if (snap.exists) {
      const p = { ...snap.data(), id: snap.id, role: member.role };
      if (p.active === false) throw fail('Tài khoản đã bị khóa', 403);
      return p;
    }
    // Chủ phòng khám vừa kích hoạt: tạo hồ sơ quản trị viên + danh mục mẫu
    if (member.role !== 'admin') throw fail('Tài khoản chưa được cấp quyền. Liên hệ quản trị viên phòng khám.', 403);
    assertWritable();
    const p = { username: user.email, name: user.displayName || 'Quản trị viên', role: 'admin', active: true, createdAt: nowIso() };
    await ref.set(p);
    const setup = await C('meta').doc('setup').get();
    if (!setup.exists) {
      await C('meta').doc('setup').set({ at: nowIso(), by: user.uid });
      await seedClinic(App.license.name);
    }
    return { ...p, id: user.uid };
  }

  const TRIAL_DAYS = 7, TRIAL_PLAN = 'Cơ bản', TRIAL_MAX_USERS = 5;
  const DAY = 86400000, TS = d => firebase.firestore.Timestamp.fromDate(d);
  const normKey = k => String(k || '').trim().toUpperCase();

  /* Tạo hoặc đăng nhập tài khoản email; trả về user chưa thuộc phòng khám nào */
  async function freshAccount(email, password, name) {
    let cred;
    try { cred = await auth.createUserWithEmailAndPassword(email, password); }
    catch (e) {
      if (!String(e.code).includes('email-already-in-use')) throw e;
      try { cred = await auth.signInWithEmailAndPassword(email, password); }
      catch { throw fail('Email này đã có tài khoản. Hãy nhập đúng mật khẩu của email này (hoặc đăng nhập bình thường).'); }
    }
    if (name) await cred.user.updateProfile({ displayName: name }).catch(() => { });
    if ((await fs.collection('members').doc(cred.user.uid).get()).exists) {
      await auth.signOut();
      throw fail('Email này đã thuộc một phòng khám. Hãy đăng nhập bình thường.');
    }
    return cred.user;
  }

  /* Ghi một lô: tạo phòng khám mới do chính người dùng lập (dùng thử hoặc mã tự do) */
  async function createOwnClinic(user, email, tenantData, extra) {
    const tRef = fs.collection('tenants').doc();
    const b = fs.batch();
    b.set(tRef, { ...tenantData, userCount: 1, status: 'active', ownerUid: user.uid, ownerEmail: email, createdAt: serverTs() });
    b.set(fs.collection('members').doc(user.uid), { tenantId: tRef.id, role: 'admin', active: true, email, createdAt: serverTs() });
    extra(b, tRef.id);
    await b.commit();
  }

  async function finishSignup(user, name) {
    profile = await ensureProfile(user);
    if (name && profile.name !== name) { await C('users').doc(user.uid).update({ name }); profile.name = name; }
    return { token: 'firebase', user: profile };
  }

  /* Đăng ký dùng thử miễn phí 7 ngày — gói Cơ bản, mỗi email 1 lần */
  async function startTrial({ clinic, name, email, password }) {
    email = String(email || '').trim().toLowerCase();
    clinic = String(clinic || '').trim();
    if (!clinic) throw fail('Vui lòng nhập tên phòng khám');
    const user = await freshAccount(email, password, name);
    try {
      if ((await fs.collection('trials').doc(email).get()).exists)
        throw fail('Email này đã dùng thử trước đây. Vui lòng nhập mã kích hoạt để sử dụng.', 403, 'license');
      await createOwnClinic(user, email, {
        name: clinic, plan: TRIAL_PLAN, maxUsers: TRIAL_MAX_USERS, trial: true, licenseKey: null,
        expiresAt: TS(new Date(Date.now() + TRIAL_DAYS * DAY))
      }, (b, tid) => b.set(fs.collection('trials').doc(email), { uid: user.uid, tenantId: tid, createdAt: serverTs() }));
      return await finishSignup(user, name);
    } catch (e) {
      await auth.signOut();
      if (String(e.code).includes('permission-denied')) throw fail('Không đăng ký dùng thử được: email này đã dùng thử hoặc đã có phòng khám.');
      throw e;
    }
  }

  /* Kích hoạt bằng mã: mã gắn sẵn phòng khám (bản cũ) hoặc mã tự do (tự đặt tên phòng khám) */
  async function activate({ clinic, name, email, password, key }) {
    key = normKey(key);
    email = String(email || '').trim().toLowerCase();
    clinic = String(clinic || '').trim();
    if (!key) throw fail('Vui lòng nhập mã kích hoạt');
    const user = await freshAccount(email, password, name);
    const uid = user.uid;
    try {
      const lic = await fs.collection('licenses').doc(key).get();
      if (!lic.exists) throw fail('Mã kích hoạt không tồn tại');
      const L = lic.data();
      if (L.activatedBy) throw fail('Mã kích hoạt này đã được sử dụng');
      if (!L.tenantId && !clinic) throw fail('Vui lòng nhập tên phòng khám');
      try {
        if (L.tenantId) {
          const b = fs.batch();
          b.set(fs.collection('members').doc(uid), { tenantId: L.tenantId, role: 'admin', active: true, email, licenseKey: key, createdAt: serverTs() });
          b.update(lic.ref, { activatedBy: uid, activatedAt: serverTs() });
          b.update(fs.collection('tenants').doc(L.tenantId), { ownerUid: uid, userCount: inc(1) });
          await b.commit();
        } else {
          await createOwnClinic(user, email, {
            name: clinic, plan: L.plan, maxUsers: L.maxUsers, trial: false, licenseKey: key,
            expiresAt: TS(new Date(Date.now() + L.days * DAY))
          }, (b, tid) => b.update(lic.ref, { activatedBy: uid, activatedAt: serverTs(), tenantId: tid }));
        }
      } catch (e) { if (String(e.code).includes('permission-denied')) throw fail('Không kích hoạt được: mã không hợp lệ hoặc đã được dùng.'); throw e; }
      const r = await finishSignup(user, name);
      if (L.tenantId && clinic) await renameClinic(clinic).catch(() => { });
      return r;
    } catch (e) { await auth.signOut(); throw e; }
  }

  /* Phòng khám đang dùng (dùng thử / sắp hoặc đã hết hạn) nhập mã — cộng dồn từ ngày hết hạn hiện tại */
  async function redeem({ key }) {
    if (!isAdmin()) throw fail('Chỉ quản trị viên phòng khám được nhập mã kích hoạt', 403);
    key = normKey(key);
    if (!key) throw fail('Vui lòng nhập mã kích hoạt');
    const lic = await fs.collection('licenses').doc(key).get();
    if (!lic.exists) throw fail('Mã kích hoạt không tồn tại');
    const L = lic.data();
    if (L.activatedBy) throw fail('Mã kích hoạt này đã được sử dụng');
    if (L.tenantId || !L.days) throw fail('Mã này dành riêng cho một phòng khám khác, không dùng để gia hạn được');
    const t = (await T().get()).data();
    const base = Math.max(Date.now(), toDate(t.expiresAt)?.getTime() || 0);
    const exp = new Date(base + L.days * DAY);
    const b = fs.batch();
    b.update(T(), { plan: L.plan, maxUsers: L.maxUsers, expiresAt: TS(exp), trial: false, licenseKey: key, renewedAt: serverTs() });
    b.update(lic.ref, { activatedBy: auth.currentUser.uid, activatedAt: serverTs(), tenantId });
    try { await b.commit(); }
    catch (e) { if (String(e.code).includes('permission-denied')) throw fail('Không áp dụng được mã này. Vui lòng liên hệ nhà cung cấp.'); throw e; }
    setLicense((await T().get()).data());
    addLog('update', 'license', null, `Nhập mã kích hoạt gói ${L.plan}, hạn đến ${exp.toLocaleDateString('vi-VN')}`);
    return App.license;
  }

  /* Đổi tên phòng khám (tên nhà cung cấp nhìn thấy + tên trong Cài đặt) */
  async function renameClinic(name) {
    name = String(name || '').trim();
    if (!name || !tenantId || name === App.license?.name) return;
    await T().update({ name });
    if (App.license) App.license.name = name;
  }

  function addLog(action, collection, item, summary) {
    if (!tenantId) return;
    C('logs').add(clean({
      at: nowIso(), userId: profile?.id, userName: profile?.name || profile?.username, action, collection,
      refId: item?.id || null, patientId: collection === 'patients' ? item?.id : (item?.patientId || null), summary: summary || ''
    })).catch(e => console.warn('Ghi nhật ký lỗi', e));
  }
  const label = x => x?.name || x?.code || x?.serviceName || x?.content || '';

  async function nextCode(prefix) {
    const ref = C('meta').doc('counters');
    const n = await fs.runTransaction(async tx => {
      const d = await tx.get(ref);
      const v = ((d.exists && d.data()[prefix]) || 0) + 1;
      tx.set(ref, { [prefix]: v }, { merge: true });
      return v;
    });
    return prefix + String(n).padStart(5, '0');
  }

  /* ---------- Tải dữ liệu + đồng bộ realtime ---------- */
  let renderTimer = null;
  function remoteChanged() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(() => {
      const typing = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
      if (!document.querySelector('.modal-backdrop') && !typing) App.render();
    }, 500);
  }
  function stopSync() { unsubs.forEach(u => u()); unsubs = []; loaded = false; }

  App.loadAll = async function () {
    await init();
    if (loaded) return App.S;
    stopSync();
    App.S = { settings: {} };
    COLLECTIONS.forEach(c => App.S[c] = []);
    const firsts = [];
    const listen = (q, onData) => firsts.push(new Promise((res, rej) => {
      let first = true;
      unsubs.push(q.onSnapshot(snap => {
        onData(snap);
        if (first) { first = false; res(); } else if (!snap.metadata.hasPendingWrites) remoteChanged();
      }, e => { if (first) { first = false; rej(e); } else console.error(e); }));
    }));
    for (const c of COLLECTIONS) listen(C(c), snap => { App.S[c] = snap.docs.map(d => ({ ...d.data(), id: d.id })); });
    listen(C('meta').doc('settings'), d => { App.S.settings = d.data() || {}; });
    // Theo dõi bản quyền trực tiếp: gia hạn / khoá có hiệu lực ngay không cần tải lại
    unsubs.push(T().onSnapshot(d => { if (d.exists) setLicense(d.data()); }, e => console.warn(e)));
    try { await Promise.all(firsts); } catch (e) { stopSync(); throw new Error(viMsg(e)); }
    loaded = true;
    return App.S;
  };

  /* ---------- Ảnh: lưu dạng nén trong Firestore (không cần gói trả phí Storage) ---------- */
  const imgCache = new Map();
  App.uploadUrl = url => (url && !String(url).startsWith('fsimg:')) ? url : '';
  App.hydrateImages = root => root.querySelectorAll('img[data-img^="fsimg:"]').forEach(async img => {
    const id = img.dataset.img.slice(6);
    try {
      if (!imgCache.has(id)) { const s = await C('imageData').doc(id).get(); imgCache.set(id, s.data()?.data || ''); }
      img.src = imgCache.get(id);
    } catch (e) { console.warn(e); }
  });
  const compress = App.compressImage;
  App.compressImage = file => compress(file, 1400);

  /* ---------- Sao lưu ---------- */
  App.downloadBackup = async function () {
    App.toast('Đang tổng hợp dữ liệu sao lưu...');
    const out = { settings: App.S.settings, exportedAt: nowIso(), source: 'firebase', tenantId };
    for (const c of COLLECTIONS) out[c] = App.S[c];
    const counters = await C('meta').doc('counters').get();
    out.counters = counters.data() || {};
    const logs = await C('logs').orderBy('at', 'desc').limit(5000).get();
    out.logs = logs.docs.map(d => ({ ...d.data(), id: d.id }));
    const imgs = await C('imageData').get();
    out.imageData = imgs.docs.map(d => ({ id: d.id, data: d.data().data }));
    const blob = new Blob([JSON.stringify(out)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `nhakhoa-${App.today()}.json`; a.click();
  };

  async function restore(data) {
    if (!isAdmin()) throw fail('Chỉ quản trị viên', 403);
    if (!data || !Array.isArray(data.patients)) throw fail('File sao lưu không hợp lệ');
    const ops = [];
    // Giữ nguyên tài khoản đăng nhập hiện tại (tài khoản gắn với Firebase Authentication + bản quyền)
    for (const c of COLLECTIONS.filter(c => c !== 'users')) {
      const cur = await C(c).get();
      cur.docs.forEach(d => ops.push({ type: 'delete', ref: d.ref }));
      for (const it of data[c] || []) { const { id, ...rest } = it; ops.push({ ref: C(c).doc(id || newId()), data: clean(rest) }); }
    }
    if (Array.isArray(data.imageData)) for (const im of data.imageData) ops.push({ ref: C('imageData').doc(im.id), data: { data: im.data } });
    ops.push({ ref: C('meta').doc('settings'), data: clean(data.settings || {}) });
    ops.push({ ref: C('meta').doc('counters'), data: clean(data.counters || {}) });
    await batchOps(ops);
    addLog('restore', 'db', null, 'Khôi phục dữ liệu từ file sao lưu');
  }

  /* Tạo tài khoản Firebase Auth cho nhân viên mà không đăng xuất quản trị viên (dùng app phụ) */
  async function createAuthUser(email, password) {
    const sec = firebase.apps.find(a => a.name === 'secondary') || firebase.initializeApp(cfg, 'secondary');
    const c = await sec.auth().createUserWithEmailAndPassword(email, password);
    await sec.auth().signOut();
    return c.user.uid;
  }

  /* ---------- Thay thế App.api ---------- */
  async function handle(method, parts, qs, body) {
    const col = parts[0];
    if (col === 'login' && method === 'POST') {
      const cred = await auth.signInWithEmailAndPassword(String(body.username || '').trim(), body.password || '');
      try { profile = await ensureProfile(cred.user); } catch (e) { await auth.signOut(); throw e; }
      addLog('login', 'users', profile, 'Đăng nhập');
      return { token: 'firebase', user: profile };
    }
    if (col === 'activate' && method === 'POST') return activate(body);
    if (col === 'trial' && method === 'POST') return startTrial(body);
    if (!auth.currentUser) throw fail('Phiên đăng nhập đã hết hạn', 401);
    if (col === 'logout') { stopSync(); profile = null; tenantId = null; await auth.signOut(); return { ok: true }; }
    if (col === 'me') { profile = await ensureProfile(auth.currentUser); return profile; }
    if (col === 'change-password') {
      const u = auth.currentUser;
      if (!body.newPassword || body.newPassword.length < 6) throw fail('Mật khẩu mới tối thiểu 6 ký tự');
      await u.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(u.email, body.oldPassword || ''));
      await u.updatePassword(body.newPassword);
      if (profile.mustChangePassword) await C('users').doc(u.uid).update({ mustChangePassword: false });
      return { ok: true };
    }
    if (col === 'db') return App.loadAll();
    if (col === 'redeem' && method === 'POST') return redeem(body);
    if (col === 'logs') {
      const pid = qs.get('patientId'); const limit = Math.min(Number(qs.get('limit')) || 300, 2000);
      const snap = pid ? await C('logs').where('patientId', '==', pid).get() : await C('logs').orderBy('at', 'desc').limit(limit).get();
      return App.sortBy(snap.docs.map(d => ({ ...d.data(), id: d.id })), l => l.at, true).slice(0, limit);
    }

    // Mọi thao tác ghi bên dưới đều cần bản quyền còn hiệu lực
    if (method !== 'GET' && !(col === 'backup' && method === 'GET')) assertWritable();

    if (col === 'settings' && method === 'PUT') {
      if (!isAdmin()) throw fail('Chỉ quản trị viên được sửa cài đặt', 403);
      await C('meta').doc('settings').set(clean(body), { merge: true });
      if (body.clinicName) await renameClinic(body.clinicName).catch(e => console.warn('Không đổi được tên phòng khám', e));
      addLog('update', 'settings', null, 'Cập nhật cài đặt phòng khám');
      return { ...App.S.settings, ...body };
    }
    if (col === 'upload') {
      const m = /^data:([\w/+.-]+);base64,/.exec(body.dataUrl || '');
      if (!m || !m[1].startsWith('image/')) throw fail('Chế độ Firebase chỉ hỗ trợ tải lên file ảnh');
      if (body.dataUrl.length > MAX_IMAGE_CHARS) throw fail('Ảnh quá lớn sau khi nén, hãy chọn ảnh nhỏ hơn');
      const id = newId();
      await C('imageData').doc(id).set({ data: body.dataUrl, createdAt: nowIso() });
      imgCache.set(id, body.dataUrl);
      return { url: 'fsimg:' + id, name: body.name };
    }
    if (col === 'backup') {
      if (parts[1] === 'restore') { await restore(body); return { ok: true }; }
      return [];
    }

    if (!COLLECTIONS.includes(col)) throw fail('Không tìm thấy chức năng', 404);
    if (method !== 'GET' && ADMIN_ONLY_WRITE.has(col) && !isAdmin()) throw fail('Chỉ quản trị viên được thực hiện', 403);
    const id = parts[1];
    const ref = C(col);

    if (method === 'GET') {
      if (id) { const d = await ref.doc(id).get(); if (!d.exists) throw fail('Không tìm thấy', 404); return { ...d.data(), id }; }
      return App.S[col];
    }

    if (method === 'POST') {
      const created = [];
      for (const raw of Array.isArray(body) ? body : [body]) {
        const item = { ...raw, createdAt: nowIso(), createdBy: profile.id };
        let docId = newId();
        if (col === 'users') { created.push(await createUser(item)); continue; }
        if (CODE_PREFIX[col] && !item.code) item.code = await nextCode(CODE_PREFIX[col]);
        if (col === 'transactions' && !item.code) item.code = await nextCode(item.type === 'chi' ? 'PC' : 'PT');
        if (col === 'stockMoves' && !item.code) item.code = await nextCode(item.type === 'out' ? 'PX' : 'PN');
        const data = clean(item);
        await ref.doc(docId).set(data);
        const saved = { ...data, id: docId };
        addLog('create', col, saved, label(saved));
        created.push(saved);
      }
      return Array.isArray(body) ? created : created[0];
    }

    if (method === 'PUT' && id) {
      const existing = App.S[col].find(x => x.id === id) || {};
      const patch = { ...body };
      delete patch.id; delete patch.createdAt;
      if (col === 'users') {
        if (patch.password) {
          await auth.sendPasswordResetEmail(existing.username || patch.username);
          App.toast('Firebase không cho đặt mật khẩu hộ. Đã gửi email đặt lại mật khẩu tới ' + (existing.username || patch.username), 'success');
        }
        delete patch.password; delete patch.username; // email đăng nhập gắn với Firebase Auth, không đổi tại đây
        // Quyền & trạng thái khoá được Firestore Rules đọc từ members/{uid}
        const mPatch = {};
        if (patch.role && patch.role !== existing.role) mPatch.role = patch.role;
        if (patch.active !== undefined && patch.active !== (existing.active !== false)) mPatch.active = patch.active !== false;
        if (Object.keys(mPatch).length) {
          if (id === profile.id) throw fail('Không thể tự đổi quyền hoặc tự khoá tài khoản đang đăng nhập');
          await fs.collection('members').doc(id).update(mPatch);
        }
      }
      Object.assign(patch, { updatedAt: nowIso(), updatedBy: profile.id });
      await ref.doc(id).set(clean(patch), { merge: true });
      const saved = { ...existing, ...patch, id };
      addLog('update', col, saved, label(saved));
      return saved;
    }

    if (method === 'DELETE' && id) {
      if (col === 'users') return deleteUser(id);
      const removed = App.S[col].find(x => x.id === id) || { id };
      const ops = [{ type: 'delete', ref: ref.doc(id) }];
      const dropImage = im => { if (String(im.url || '').startsWith('fsimg:')) ops.push({ type: 'delete', ref: C('imageData').doc(im.url.slice(6)) }); };
      if (col === 'patients') for (const c of PATIENT_CHILDREN) for (const x of App.S[c].filter(x => x.patientId === id)) { ops.push({ type: 'delete', ref: C(c).doc(x.id) }); if (c === 'images') dropImage(x); }
      if (col === 'treatmentPlans') for (const s of App.S.treatmentSessions.filter(s => s.planId === id)) ops.push({ type: 'delete', ref: C('treatmentSessions').doc(s.id) });
      if (col === 'images') dropImage(removed);
      await batchOps(ops);
      addLog('delete', col, removed, label(removed));
      return { ok: true };
    }
    throw fail('Thao tác không hỗ trợ', 405);
  }

  /* Thêm tài khoản nhân viên — giới hạn theo gói bản quyền */
  async function createUser(item) {
    const email = String(item.username || '').trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) throw fail('Chế độ Firebase: tên đăng nhập phải là địa chỉ email');
    if (!item.password) throw fail('Cần nhập mật khẩu');
    const t = await T().get(); setLicense(t.data());
    if (App.license.userCount >= App.license.maxUsers) throw fail(`Gói bản quyền "${App.license.plan}" cho tối đa ${App.license.maxUsers} tài khoản. Liên hệ nhà cung cấp để nâng cấp gói.`, 403, 'license');
    const uid = await createAuthUser(email, item.password);
    const role = item.role === 'admin' ? 'admin' : 'staff', active = item.active !== false;
    const data = clean({ ...item, username: email, role, active, password: undefined });
    const b = fs.batch();
    b.set(fs.collection('members').doc(uid), { tenantId, role, active, email, addedBy: profile.id, createdAt: serverTs() });
    b.set(C('users').doc(uid), data);
    b.update(T(), { userCount: inc(1), lastChanged: uid });
    await b.commit();
    const saved = { ...data, id: uid };
    addLog('create', 'users', saved, label(saved));
    return saved;
  }

  async function deleteUser(id) {
    if (id === profile.id) throw fail('Không thể xóa tài khoản đang đăng nhập');
    const removed = App.S.users.find(x => x.id === id) || { id };
    const b = fs.batch();
    b.delete(C('users').doc(id));
    const m = await fs.collection('members').doc(id).get();
    if (m.exists) {
      b.delete(m.ref);
      b.update(T(), { userCount: inc(-1), lastChanged: id });
    }
    await b.commit();
    addLog('delete', 'users', removed, label(removed));
    return { ok: true };
  }

  App.api = async function (method, url, body) {
    await init();
    const [path, query] = url.split('?');
    const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
    try { return await handle(method, parts, new URLSearchParams(query || ''), body); }
    catch (e) {
      if (e.status === 401 && parts[0] !== 'login' && parts[0] !== 'me') App.logout(true);
      throw new Error(viMsg(e));
    }
  };

  /* Chờ Firebase khôi phục phiên đăng nhập cũ (nếu có) */
  App.fb.ready = () => readyP || (readyP = (async () => {
    await init();
    const user = await new Promise(res => { const un = auth.onAuthStateChanged(u => { un(); res(u); }); });
    if (!user) return false;
    try { profile = await ensureProfile(user); return true; }
    catch (e) { await auth.signOut(); App.toast(viMsg(e), 'error'); return false; }
  })());
  App.fb.signOut = async () => { stopSync(); profile = null; tenantId = null; App.license = null; readyP = null; if (auth) await auth.signOut(); };
})();
