/* أَثَر — قائمة الأدعية */
function renderDuasList() {
    const list = $('duasList'); if (!list) return;
    list.innerHTML = subSupplications.map(d => {
        const source = d.source ? '<small class="dua-source">' + esc(d.source) + '</small>' : '';
        return '<article class="s-card dua-card"><div class="dua-head">' + esc(d.title) + source + '</div><b>' + esc(d.content) + '</b></article>';
    }).join('');
}
