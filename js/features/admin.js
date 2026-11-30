/* أَثَر — لوحة المطوّر: دخول Firebase وقواعد قاعدة البيانات هي الحماية الفعلية. */
let adminAttached = false;
let adminUnlocked = false;
let adminDeviceCache = { online: {}, devices: {} };
let adminBroadcastAttached = false;
let adminHeartbeatTimer = null;
let adminBroadcastCache = {};

async function ensureAtharUserSession() {
    if (!auth) return null;
    if (auth.currentUser) return auth.currentUser;
    try {
        const result = await auth.signInAnonymously();
        return result.user || auth.currentUser;
    } catch (error) {
        console.warn('Anonymous Firebase sign-in unavailable:', error && error.message);
        return null;
    }
}

function adminIsAllowed() {
    return !!(auth && auth.currentUser && ADMIN_UID && ADMIN_UID !== 'SET_ADMIN_UID_IN_FIREBASE_SETUP' && auth.currentUser.uid === ADMIN_UID);
}

async function loginDeveloper() {
    const email = $('adminEmail').value.trim();
    const password = $('adminPassword').value;
    const status = $('adminAuthStatus');
    if (!auth) { status.textContent = 'خدمة تسجيل الدخول غير متاحة. تحقق من اتصال Firebase.'; return; }
    if (!ADMIN_UID || ADMIN_UID === 'SET_ADMIN_UID_IN_FIREBASE_SETUP') {
        status.textContent = 'أكمل إعداد ADMIN_UID في js/config.js وانشر database.rules.json أولًا.';
        return;
    }
    if (!email || !password) { status.textContent = 'أدخل البريد الإلكتروني وكلمة المرور.'; return; }
    status.textContent = 'جارٍ التحقق من الحساب…';
    try {
        const previousUid = auth.currentUser && auth.currentUser.uid;
        if (previousUid && previousUid !== ADMIN_UID && database) {
            await database.ref('app_stats/online_users/' + previousUid).remove().catch(() => {});
        }
        const result = await auth.signInWithEmailAndPassword(email, password);
        if (!result.user || result.user.uid !== ADMIN_UID) {
            await auth.signOut();
            await ensureAtharUserSession();
            status.textContent = 'هذا الحساب ليس حساب المطوّر المصرّح له.';
            return;
        }
        adminUnlocked = true;
        $('adminLogin').hidden = true;
        $('adminDashboard').hidden = false;
        $('adminWelcome').textContent = 'تم تسجيل الدخول • ' + (result.user.email || 'المطوّر');
        $('adminHealth').textContent = 'تم التحقق من هوية المطوّر. جارٍ تحميل بيانات الأجهزة…';
        switchAdminTab('overview');
        adminAttached = false; adminBroadcastAttached = false;
        setupAdminTracking();
        attachAdminStats();
    } catch (error) {
        status.textContent = error && error.code === 'auth/invalid-credential'
            ? 'بيانات الدخول غير صحيحة.'
            : 'تعذّر تسجيل الدخول: ' + (error && error.message ? error.message : 'تحقق من إعداد Firebase Authentication.');
    }
}

async function logoutDeveloper() {
    adminUnlocked = false; adminAttached = false; adminBroadcastAttached = false;
    if (adminHeartbeatTimer) { clearInterval(adminHeartbeatTimer); adminHeartbeatTimer = null; }
    if (database) {
        ['app_stats/online_users','app_stats/unique_devices','app_stats/all_logs','admin_broadcasts'].forEach(path => {
            try { database.ref(path).off(); } catch (e) {}
        });
    }
    try {
        if (auth && auth.currentUser && database) {
            await database.ref('app_stats/online_users/' + auth.currentUser.uid).remove().catch(() => {});
        }
        if (auth) await auth.signOut();
    } catch (e) {}
    $('adminDashboard').hidden = true;
    $('adminLogin').hidden = false;
    $('adminPassword').value = '';
    $('adminAuthStatus').textContent = 'تم تسجيل الخروج من لوحة المطوّر.';
    await ensureAtharUserSession();
    setupAdminTracking();
}

function setupAdminTracking() {
    if (!database || !auth || !auth.currentUser) return;
    const uid = auth.currentUser.uid;
    const details = getDeviceDetails();
    const time = getDateTimeFull();
    const deviceName = `${details.manufacturer !== 'غير معروف' ? details.manufacturer + ' ' : ''}${details.model !== 'غير متاح من المتصفح' ? details.model : details.deviceType}`;
    const deviceRecord = {
        name: deviceName, deviceType: details.deviceType, manufacturer: details.manufacturer,
        model: details.model, os: details.os, osVersion: details.osVersion,
        browser: details.browser, browserVersion: details.browserVersion,
        appShell: details.appShell, lastSeen: Date.now(), lastSeenLabel: time
    };
    const onlineRef = database.ref('app_stats/online_users/' + uid);
    onlineRef.onDisconnect().remove().catch(() => {});
    onlineRef.set({ ...deviceRecord, time }).catch(error => console.warn('Online tracking blocked:', error.message));
    const uniqueRef = database.ref('app_stats/unique_devices/' + uid);
    uniqueRef.transaction(cur => {
        cur = cur || {};
        return { ...cur, ...deviceRecord, registeredAt: cur.registeredAt || time, tasbihTotal: Number(cur.tasbihTotal || 0) };
    }).catch(error => console.warn('Device registration blocked:', error.message));
    database.ref('app_stats/all_logs/' + uid).push({ ...deviceRecord, time, at: Date.now() })
        .catch(error => console.warn('Device log blocked:', error.message));

    // تحديث آخر ظهور كل دقيقة، والتوقف تلقائيًا عند تبديل هوية Firebase.
    if (adminHeartbeatTimer) clearInterval(adminHeartbeatTimer);
    adminHeartbeatTimer = setInterval(() => {
        if (!auth || !auth.currentUser || auth.currentUser.uid !== uid) {
            clearInterval(adminHeartbeatTimer); adminHeartbeatTimer = null; return;
        }
        const lastSeen = Date.now(), lastSeenLabel = getDateTimeFull();
        onlineRef.update({ lastSeen, lastSeenLabel, time: lastSeenLabel })
            .catch(error => console.warn('Online heartbeat blocked:', error.message));
        uniqueRef.update({ lastSeen, lastSeenLabel })
            .catch(error => console.warn('Device heartbeat blocked:', error.message));
    }, 60000);
}

function attachAdminStats() {
    if (adminAttached || !database || !adminIsAllowed() || !adminUnlocked) return;
    adminAttached = true;
    database.ref('app_stats/online_users').on('value', snapshot => {
        adminDeviceCache.online = snapshot.val() || {};
        $('online-users').textContent = Object.keys(adminDeviceCache.online).length.toLocaleString('ar-EG');
        adminSetLastSync();
        renderAdminDeviceLists();
        $('adminHealth').textContent = 'متصل بقاعدة البيانات • يتم تحديث الأجهزة مباشرة.';
    }, error => { $('adminHealth').textContent = 'رفضت قواعد Firebase قراءة بيانات الأجهزة: ' + error.message; });
    database.ref('app_stats/unique_devices').on('value', snapshot => {
        adminDeviceCache.devices = snapshot.val() || {};
        $('total-users').textContent = Object.keys(adminDeviceCache.devices).length;
        const totalTasbih = Object.values(adminDeviceCache.devices).reduce((sum, d) => sum + Math.max(0, Number(d && d.tasbihTotal || 0)), 0);
        $('global-tasbih').textContent = totalTasbih.toLocaleString('ar-EG');
        adminSetLastSync();
        renderAdminDeviceLists();
    }, error => { $('adminHealth').textContent = 'تعذّرت قراءة الأجهزة المسجّلة: ' + error.message; });
    if (!adminBroadcastAttached) {
        adminBroadcastAttached = true;
        database.ref('admin_broadcasts').limitToLast(12).on('value', renderAdminBroadcasts, error => {
            $('admin-broadcast-list').textContent = 'لا يمكن قراءة سجل الإشعارات: ' + error.message;
        });
    }
}

function adminDeviceCard(device, online) {
    const d = device || {};
    const title = esc(d.name || [d.manufacturer,d.model].filter(Boolean).join(' ') || 'جهاز غير معروف');
    const fields = [
        ['النوع', d.deviceType || 'غير معروف'], ['الشركة', d.manufacturer || 'غير معروف'],
        ['الطراز', d.model || 'غير متاح'], ['النظام', `${d.os || 'غير معروف'} ${d.osVersion || ''}`.trim()],
        ['المتصفح', `${d.browser || 'غير معروف'} ${d.browserVersion || ''}`.trim()],
        ['التشغيل', d.appShell || 'Web'], ['آخر ظهور', d.lastSeenLabel || d.time || d.registeredAt || 'غير معروف']
    ];
    return `<article class="admin-device-card"><div class="device-title">${title}</div><div class="device-meta">${fields.map(([k,v]) => `<span><b>${esc(k)}:</b> ${esc(v)}</span>`).join('')}</div>${online ? '<div class="device-status">● متصل الآن</div>' : ''}</article>`;
}

function renderAdminDeviceLists() {
    if (!adminUnlocked) return;
    const online = adminDeviceCache.online || {}, all = adminDeviceCache.devices || {};
    const query = (($('adminDeviceSearch') && $('adminDeviceSearch').value) || '').trim().toLowerCase();
    const match = d => !query || JSON.stringify(d || {}).toLowerCase().includes(query);
    const activeHtml = Object.entries(online).filter(([,d]) => match(d)).map(([,d]) => adminDeviceCard(d, true)).join('');
    const allHtml = Object.entries(all).filter(([,d]) => match(d)).sort((a,b) => Number((b[1]||{}).lastSeen||0)-Number((a[1]||{}).lastSeen||0)).map(([uid,d]) => adminDeviceCard(d, !!online[uid])).join('');
    $('active-device-list').innerHTML = activeHtml || '<div class="admin-privacy-note">لا توجد أجهزة متصلة حاليًا.</div>';
    $('unique-device-list').innerHTML = allHtml || '<div class="admin-privacy-note">لا توجد أجهزة مسجّلة أو لا توجد نتائج مطابقة.</div>';
}
function filterAdminDevices() { renderAdminDeviceLists(); }
function refreshAdminDashboard() {
    if (!adminIsAllowed()) return;
    ['app_stats/online_users','app_stats/unique_devices','admin_broadcasts'].forEach(path => {
        try { database.ref(path).off(); } catch (e) {}
    });
    adminDeviceCache = { online: {}, devices: {} };
    adminAttached = false; adminBroadcastAttached = false;
    attachAdminStats();
}

function renderAdminBroadcasts(snapshot) {
    const data = snapshot && snapshot.val() || {};
    adminBroadcastCache = data;
    adminSetLastSync();
    const rows = Object.values(data).sort((a,b) => Number(b.createdAt||0)-Number(a.createdAt||0));
    $('admin-broadcast-list').innerHTML = rows.length ? rows.map(item => {
        let status = 'حالة غير معروفة';
        if (item.status === 'sent' && Number(item.sentCount || 0) > 0) {
            status = `قبلت خدمة FCM الإرسال إلى ${Number(item.sentCount).toLocaleString('ar-EG')} جهاز`;
        } else if (item.status === 'sent') {
            status = 'لا توجد أجهزة مسجّلة لاستقبال الإشعارات';
        } else if (item.status === 'partial') {
            status = `إرسال جزئي • قُبل ${Number(item.sentCount||0)} / تعذّر ${Number(item.failedCount||0)}`;
        } else if (item.status === 'failed' && item.error === 'no_registered_tokens') {
            status = 'لم يُرسل: لا توجد أجهزة لديها رمز إشعارات FCM';
        } else if (item.status === 'failed') {
            status = 'تعذّر الإرسال' + (item.error ? ` • ${item.error}` : '');
        } else if (item.status === 'processing') {
            status = 'خدمة الإرسال بدأت معالجة الطلب…';
        } else if (item.status === 'queued') {
            status = 'في انتظار خدمة الإرسال • لو استمرت الحالة، راجع إعدادات Vercel';
        }
        return `<div class="device-item"><b>${esc(item.title || 'إشعار')}</b><span>${esc(new Date(item.createdAt||0).toLocaleString('ar-EG'))} • ${esc(status)}</span></div>`;
    }).join('') : '<div class="admin-privacy-note">لا توجد إشعارات مرسلة بعد.</div>';
}

async function sendGlobalPush() {
    const title = $('adminTitle').value.trim(), msg = $('adminMsg').value.trim();
    if (!adminUnlocked || !adminIsAllowed()) return toast('سجّل دخول حساب المطوّر المصرّح به أولًا');
    if (!title || !msg) return toast('اكتب عنوان الإشعار ونصه أولًا');
    if (title.length > 60 || msg.length > 220) return toast('العنوان 60 حرفًا كحد أقصى والنص 220 حرفًا');
    if (!database) return toast('لا يوجد اتصال بقاعدة البيانات');
    try {
        const ref = database.ref('admin_broadcasts').push();
        await ref.set({ title, body: msg, createdAt: Date.now(), status: 'queued', requestedBy: auth.currentUser.uid });
        $('adminTitle').value = ''; $('adminMsg').value = '';
        toast('تم تسجيل الطلب… جارٍ الإرسال.');
        const idToken = await auth.currentUser.getIdToken();
        const response = await fetch('/api/send-broadcast', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + idToken },
            body: JSON.stringify({ broadcastId: ref.key })
        });
        if (response.ok) {
            toast('انتهى الإرسال. راجع سجل الإشعارات للنتيجة.');
        } else {
            toast('تعذّر تشغيل خدمة الإرسال (' + response.status + '). راجع سجل الإشعارات وإعدادات Vercel.');
        }
    } catch (error) {
        toast('فشل إرسال الإشعار: تحقق من الاتصال وإعدادات خدمة الإرسال.');
        console.warn('Admin broadcast error:', error);
    }
}


/* ---------- أدوات لوحة المطوّر ---------- */
function adminSetLastSync() {
    const el = $('adminLastSync');
    if (el) el.textContent = 'آخر مزامنة: ' + new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
}

function switchAdminTab(tab, button) {
    if (!adminUnlocked) return;
    const allowed = ['overview', 'devices', 'notifications', 'tools'];
    if (!allowed.includes(tab)) return;
    allowed.forEach(key => {
        const panel = $('adminTab' + key.charAt(0).toUpperCase() + key.slice(1));
        if (panel) panel.hidden = key !== tab;
    });
    document.querySelectorAll('[data-admin-tab]').forEach(item => {
        const active = item.dataset.adminTab === tab;
        item.classList.toggle('active', active);
        item.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    if (tab === 'tools') adminRunDiagnostics();
}

async function adminRunDiagnostics() {
    if (!adminUnlocked || !adminIsAllowed()) return;
    const host = $('adminSystemChecks');
    if (!host) return;
    host.innerHTML = '<div class="admin-check-loading">جارٍ فحص الخدمات…</div>';
    const checks = [
        { label: 'اتصال الإنترنت', ok: navigator.onLine, detail: navigator.onLine ? 'الجهاز متصل بالشبكة' : 'لا يوجد اتصال حاليًا' },
        { label: 'جلسة المطوّر', ok: adminIsAllowed(), detail: adminIsAllowed() ? 'تم التحقق من UID المصرّح به' : 'الجلسة غير مخوّلة' },
        { label: 'Firebase Authentication', ok: !!(auth && auth.currentUser), detail: auth && auth.currentUser ? 'جلسة Firebase نشطة' : 'لا توجد جلسة Firebase' },
        { label: 'Realtime Database', ok: !!database, detail: database ? 'تم تهيئة عميل قاعدة البيانات' : 'عميل قاعدة البيانات غير متاح' },
        { label: 'Service Worker', ok: 'serviceWorker' in navigator, detail: 'serviceWorker' in navigator ? (navigator.serviceWorker.controller ? 'التطبيق يعمل تحت تحكم Service Worker' : 'مدعوم، ولم يتم التحكم في الصفحة بعد') : 'غير مدعوم في هذا المتصفح' },
        { label: 'الإشعارات', ok: typeof Notification !== 'undefined' && Notification.permission === 'granted', detail: typeof Notification === 'undefined' ? 'غير مدعوم' : 'حالة الإذن: ' + Notification.permission }
    ];
    if (database) {
        try {
            const snap = await database.ref('.info/connected').once('value');
            const connected = !!snap.val();
            checks.push({ label: 'اتصال Firebase الفعلي', ok: connected, detail: connected ? 'قاعدة البيانات متصلة الآن' : 'عميل Firebase غير متصل' });
        } catch (error) {
            checks.push({ label: 'اتصال Firebase الفعلي', ok: false, detail: 'تعذر قراءة حالة الاتصال' });
        }
        try {
            const tokenSnap = await database.ref('fcm_tokens').once('value');
            let tokenCount = 0;
            tokenSnap.forEach(child => { const value = child.val() || {}; if (typeof value.token === 'string' && value.token.length > 20) tokenCount++; });
            checks.push({ label: 'أجهزة مسجّلة للإشعارات', ok: tokenCount > 0, detail: tokenCount.toLocaleString('ar-EG') + ' جهاز لديه رمز FCM' });
        } catch (error) {
            checks.push({ label: 'أجهزة مسجّلة للإشعارات', ok: false, detail: 'تعذّر قراءة رموز FCM بحساب المطوّر' });
        }
    }
    try {
        const keys = 'caches' in window ? await caches.keys() : [];
        checks.push({ label: 'التخزين المؤقت', ok: keys.length > 0, detail: keys.length ? keys.length.toLocaleString('ar-EG') + ' مخزن مؤقت متاح' : 'لا توجد مخازن Cache متاحة' });
    } catch (error) {
        checks.push({ label: 'التخزين المؤقت', ok: false, detail: 'تعذر فحص Cache Storage' });
    }
    host.innerHTML = checks.map(check => `
        <div class="admin-check-row">
            <span class="admin-check-state ${check.ok ? 'ok' : 'warn'}">${check.ok ? '✓' : '!'}</span>
            <div><b>${esc(check.label)}</b><small>${esc(check.detail)}</small></div>
        </div>`).join('');
    adminSetLastSync();
}

function adminExportSnapshot() {
    if (!adminUnlocked || !adminIsAllowed()) return toast('سجّل دخول حساب المطوّر المصرّح به أولًا');
    const payload = {
        app: 'أَثَر',
        exportedAt: new Date().toISOString(),
        metrics: {
            onlineUsers: Object.keys(adminDeviceCache.online || {}).length,
            registeredDevices: Object.keys(adminDeviceCache.devices || {}).length,
            tasbihTotal: Object.values(adminDeviceCache.devices || {}).reduce((sum, item) => sum + Math.max(0, Number(item && item.tasbihTotal || 0)), 0)
        },
        onlineDevices: adminDeviceCache.online || {},
        registeredDevices: adminDeviceCache.devices || {},
        recentBroadcasts: adminBroadcastCache || {}
    };
    try {
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'athar-admin-report-' + new Date().toISOString().slice(0, 10) + '.json';
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        toast('تم تجهيز تقرير JSON على جهازك');
    } catch (error) {
        console.warn('Admin export failed:', error);
        toast('تعذر إنشاء التقرير على هذا الجهاز');
    }
}
