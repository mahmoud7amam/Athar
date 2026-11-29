/* أَثَر — خطة ختم القرآن والتنبيه المحلي */
const KHATMA_TOTAL_PAGES = 604;
const KHATMA_STORAGE_KEY = 'athar_khatma_plan_v1';

function loadKhatmaPlan() {
    try {
        const saved = JSON.parse(store.get(KHATMA_STORAGE_KEY, 'null'));
        if (saved && typeof saved === 'object') {
            return {
                mode: saved.mode === 'pages' ? 'pages' : 'days',
                days: Math.max(1, Math.min(KHATMA_TOTAL_PAGES, Number(saved.days) || 30)),
                pagesPerDay: Math.max(1, Math.min(KHATMA_TOTAL_PAGES, Number(saved.pagesPerDay) || 20)),
                completedPages: Math.max(0, Math.min(KHATMA_TOTAL_PAGES, Number(saved.completedPages) || 0))
            };
        }
    } catch (e) {}
    return { mode: 'days', days: 30, pagesPerDay: 21, completedPages: 0 };
}
let khatmaPlan = loadKhatmaPlan();

function khatmaPlanMetrics() {
    const pagesPerDay = Math.max(1, Math.min(KHATMA_TOTAL_PAGES, Number(khatmaPlan.pagesPerDay) || 20));
    const completed = Math.max(0, Math.min(KHATMA_TOTAL_PAGES, Number(khatmaPlan.completedPages) || 0));
    const days = Math.max(1, Math.min(KHATMA_TOTAL_PAGES, Number(khatmaPlan.days) || 30));
    const day = khatmaPlan.mode === 'days'
        ? Math.min(days, Math.floor((completed + 1) * days / KHATMA_TOTAL_PAGES) + 1)
        : Math.min(Math.ceil(KHATMA_TOTAL_PAGES / pagesPerDay), Math.floor(completed / pagesPerDay) + 1);
    const startPage = khatmaPlan.mode === 'days'
        ? Math.max(completed + 1, Math.floor((day - 1) * KHATMA_TOTAL_PAGES / days) + 1)
        : completed + 1;
    const endPage = khatmaPlan.mode === 'days'
        ? Math.floor(day * KHATMA_TOTAL_PAGES / days)
        : Math.min(KHATMA_TOTAL_PAGES, day * pagesPerDay);
    return { pagesPerDay, completed, day, startPage, endPage, percent: Math.round(completed / KHATMA_TOTAL_PAGES * 100), done: completed >= KHATMA_TOTAL_PAGES };
}

function setKhatmaMode(mode, button) {
    khatmaPlan.mode = mode === 'pages' ? 'pages' : 'days';
    document.querySelectorAll('[data-khatma-mode]').forEach(el => el.classList.toggle('active', el === button));
    $('khatmaDaysField').hidden = khatmaPlan.mode !== 'days';
    $('khatmaPagesField').hidden = khatmaPlan.mode !== 'pages';
}

function persistKhatmaPlan() {
    store.set(KHATMA_STORAGE_KEY, JSON.stringify(khatmaPlan));
}

function renderKhatmaPlan() {
    if (!$('khatmaPanel')) return;
    $('khatmaDays').value = String(khatmaPlan.days);
    $('khatmaPagesPerDay').value = String(khatmaPlan.pagesPerDay);
    $('khatmaCurrentPage').value = String(khatmaPlan.completedPages);
    setKhatmaMode(khatmaPlan.mode, document.querySelector('[data-khatma-mode="' + khatmaPlan.mode + '"]'));
    const m = khatmaPlanMetrics();
    $('khatmaProgressText').textContent = toArabicDigits(m.completed) + ' من ' + toArabicDigits(KHATMA_TOTAL_PAGES) + ' صفحة';
    $('khatmaProgressPercent').textContent = toArabicDigits(m.percent) + '٪';
    $('khatmaProgressBar').style.width = m.percent + '%';
    $('khatmaDayLabel').textContent = m.done ? 'أحسنت، أتممت الختمة' : 'وردك المقترح — اليوم ' + toArabicDigits(m.day);
    $('khatmaPageRange').textContent = m.done ? 'الختمة مكتملة بفضل الله' : 'من صفحة ' + toArabicDigits(m.startPage) + ' إلى ' + toArabicDigits(m.endPage);
    $('khatmaDoneBtn').disabled = m.done;
    $('khatmaDoneBtn').textContent = m.done ? 'تمت الختمة ✓' : 'أنجزت ورد اليوم ✓';
    $('khatmaReminder').checked = store.get('athar_khatma_reminder') === '1';
    $('khatmaReminderTime').value = store.get('athar_khatma_reminder_time') || '20:00';
}

function saveKhatmaPlan() {
    const mode = document.querySelector('[data-khatma-mode].active')?.dataset.khatmaMode || khatmaPlan.mode;
    const progressInput = Number($('khatmaCurrentPage').value);
    if (!Number.isFinite(progressInput) || progressInput < 0 || progressInput > KHATMA_TOTAL_PAGES) {
        toast('اكتب رقم صفحة من ٠ إلى ٦٠٤'); return;
    }
    khatmaPlan.mode = mode;
    khatmaPlan.completedPages = Math.floor(progressInput);
    if (mode === 'days') {
        const days = Number($('khatmaDays').value);
        if (!Number.isInteger(days) || days < 1 || days > KHATMA_TOTAL_PAGES) { toast('عدد الأيام لازم يكون من ١ إلى ٦٠٤'); return; }
        khatmaPlan.days = days;
        khatmaPlan.pagesPerDay = Math.ceil(KHATMA_TOTAL_PAGES / days);
    } else {
        const pages = Number($('khatmaPagesPerDay').value);
        if (!Number.isInteger(pages) || pages < 1 || pages > KHATMA_TOTAL_PAGES) { toast('عدد الصفحات لازم يكون من ١ إلى ٦٠٤'); return; }
        khatmaPlan.pagesPerDay = pages;
        khatmaPlan.days = Math.ceil(KHATMA_TOTAL_PAGES / pages);
    }
    persistKhatmaPlan();
    renderKhatmaPlan();
    toast('تم حفظ خطة ختمتك على هذا الجهاز');
}

function completeKhatmaToday() {
    const m = khatmaPlanMetrics();
    if (m.done) return;
    khatmaPlan.completedPages = m.endPage;
    persistKhatmaPlan();
    renderKhatmaPlan();
    toast('تقبّل الله منك، تم تحديث تقدم الختمة');
}

async function setKhatmaReminder(enabled) {
    if (!enabled) {
        store.set('athar_khatma_reminder', '0');
        renderKhatmaPlan();
        toast('تم إيقاف تذكير الختمة');
        return;
    }
    if (!hasNotif()) {
        toast('الإشعارات غير مدعومة في هذا المتصفح');
        renderKhatmaPlan(); return;
    }
    let permission = Notification.permission;
    if (permission === 'default') {
        try { permission = await Notification.requestPermission(); } catch (e) { permission = 'denied'; }
    }
    if (permission !== 'granted') {
        store.set('athar_khatma_reminder', '0');
        renderKhatmaPlan();
        toast('اسمح بالإشعارات من إعدادات المتصفح أولاً');
        return;
    }
    store.set('athar_khatma_reminder', '1');
    checkKhatmaReminder();
    toast('تم تفعيل تذكير الورد اليومي');
}

function saveKhatmaReminderTime() {
    const time = $('khatmaReminderTime').value || '20:00';
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) { toast('اختَر وقتًا صحيحًا للتذكير'); return; }
    store.set('athar_khatma_reminder_time', time);
    checkKhatmaReminder();
}

function checkKhatmaReminder() {
    if (store.get('athar_khatma_reminder') !== '1' || !hasNotif() || Notification.permission !== 'granted') return;
    if (khatmaPlanMetrics().done) return;
    const now = new Date();
    const today = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
    if (store.get('athar_khatma_last_reminder') === today) return;
    const time = store.get('athar_khatma_reminder_time', '20:00') || '20:00';
    const parts = time.split(':').map(Number);
    if (now.getHours() * 60 + now.getMinutes() < parts[0] * 60 + parts[1]) return;
    const m = khatmaPlanMetrics();
    store.set('athar_khatma_last_reminder', today);
    showNotify('موعد ورد القرآن من أَثَر', {
        body: 'وردك اليوم: من صفحة ' + m.startPage + ' إلى ' + m.endPage + '. خذ وقتك واقرأ على مهل.',
        tag: 'athar-khatma-daily'
    });
}

document.addEventListener('visibilitychange', () => {
    if (!document.hidden && typeof checkKhatmaReminder === 'function') checkKhatmaReminder();
});
