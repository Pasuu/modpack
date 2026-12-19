(function () {
  const list = document.querySelector('#favoritesList');
  const count = document.querySelector('#favoritesCount');
  const syncState = document.querySelector('#favoritesSyncState');
  const livePacks = new Map();
  const escapeHtml = value => String(value || '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const imageUrl = value => {
    try {
      const url = new URL(value || '', location.origin);
      return ['http:', 'https:'].includes(url.protocol) ? url.href : '/img/logo.svg';
    } catch { return '/img/logo.svg'; }
  };

  function updateBadge(pack) {
    if (pack.translation_status === 'pending') return '<span class="favorite-update-badge pending"><i class="fa-solid fa-arrow-up"></i> 原包已更新 · 汉化待跟进</span>';
    if (pack.translation_updated_at) return `<span class="favorite-update-badge current"><i class="fa-solid fa-language"></i> 汉化已更新${pack.translation_updated_version ? ` · ${escapeHtml(pack.translation_updated_version)}` : ''}</span>`;
    if (pack.upstream_updated_at) return '<span class="favorite-update-badge current"><i class="fa-solid fa-circle-check"></i> 原包更新已核实</span>';
    return '';
  }

  function render() {
    const items = window.ModpackFavorites.all().map(pack => ({ ...pack, ...(livePacks.get(String(pack.id)) || {}) }));
    count.textContent = `${items.length} 份收藏`;
    if (!items.length) {
      list.innerHTML = '<section class="favorite-empty"><span><i class="fa-regular fa-bookmark"></i></span><h2>还没有收藏</h2><p>在整合包列表或详情页点书签，喜欢的汉化就会留在这里。</p><a class="hub-submit" href="/modpacks.html">去找汉化 <i class="fa-solid fa-arrow-right"></i></a></section>';
      return;
    }
    list.innerHTML = items.map(pack => `
      <article class="favorite-card">
        <a class="favorite-art" href="/pack.html?id=${encodeURIComponent(pack.id)}"><img src="${escapeHtml(imageUrl(pack.img))}" alt="${escapeHtml(pack.name)}" loading="lazy"><span>${pack.isdownload ? '本站托管' : '作品索引'}</span></a>
        <div class="favorite-info"><span class="favorite-version">${escapeHtml(pack.gversion || '版本未标注')}</span><h2><a href="/pack.html?id=${encodeURIComponent(pack.id)}">${escapeHtml(pack.name)}</a></h2><p><i class="fa-solid fa-language"></i> ${escapeHtml(pack.i18team || '社区作者')} · 汉化 ${escapeHtml(pack.i18version || '版本未标注')}</p>${updateBadge(pack)}<div class="favorite-tags">${String(pack.tags || '').split(',').map(tag => tag.trim()).filter(Boolean).map(tag => `<span>${escapeHtml(tag)}</span>`).join('')}</div><div class="favorite-actions"><a href="/pack.html?id=${encodeURIComponent(pack.id)}">查看汉化 <i class="fa-solid fa-arrow-right"></i></a><button type="button" data-remove="${escapeHtml(pack.id)}"><i class="fa-solid fa-bookmark"></i> 移除</button></div></div>
      </article>`).join('');
  }

  async function refreshLiveStatus() {
    const items = window.ModpackFavorites.all();
    if (!items.length) return;
    syncState.textContent = '正在同步更新状态…';
    try {
      const chunks = [];
      for (let i = 0; i < items.length; i += 100) chunks.push(items.slice(i, i + 100));
      const responses = await Promise.all(chunks.map(async chunk => {
        const ids = chunk.map(pack => String(pack.id)).join(',');
        const response = await fetch(`/api/modpacks?ids=${encodeURIComponent(ids)}&limit=100`);
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || '同步失败');
        return result.data || [];
      }));
      livePacks.clear();
      responses.flat().forEach(pack => livePacks.set(String(pack.id), pack));
      syncState.textContent = '更新状态已同步';
      render();
    } catch {
      syncState.textContent = '更新状态暂时无法同步';
    }
  }

  list.addEventListener('click', event => {
    const button = event.target.closest('[data-remove]');
    if (!button) return;
    window.ModpackFavorites.remove(button.dataset.remove);
  });
  window.addEventListener('modpack-favorites-change', () => { render(); refreshLiveStatus(); });
  render();
  refreshLiveStatus();
})();
