const updatesList = document.querySelector('#recentUpdatesList');
const updatesCount = document.querySelector('#recentUpdatesCount');
const refreshButton = document.querySelector('#refreshRecentUpdates');
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

function externalUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch { return ''; }
}

function updateDate(value) {
  return value ? new Date(value).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }) : '时间未记录';
}

function renderUpdate(item, index) {
  const pack = item.pack || {};
  const source = externalUrl(item.source_url);
  const packLink = `/pack.html?id=${encodeURIComponent(item.modpack_id)}`;
  return `<article class="recent-update-card">
    <div class="recent-update-index">${String(index + 1).padStart(2, '0')}</div>
    <div class="recent-update-main">
      <div class="recent-update-top"><span class="recent-update-badge"><i class="fa-solid fa-circle-check"></i> 已核对</span><time>${updateDate(item.reviewed_at || item.created_at)}</time></div>
      <h2><a href="${packLink}">${escapeHtml(pack.name || '已移除的整合包')}</a></h2>
      <div class="recent-update-meta"><span>${escapeHtml(item.reported_version || '新版本号未填写')}</span>${pack.gversion ? `<span>${escapeHtml(pack.gversion)}</span>` : ''}${pack.i18team ? `<span>${escapeHtml(pack.i18team)}</span>` : ''}</div>
      ${item.details ? `<p class="recent-update-details">${escapeHtml(item.details)}</p>` : ''}
      <div class="recent-update-actions">${source ? `<a href="${escapeHtml(source)}" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-arrow-up-right-from-square"></i> 查看作者来源</a>` : ''}<a href="${packLink}">查看汉化详情 <i class="fa-solid fa-arrow-right"></i></a></div>
      <p class="recent-update-note">这是原整合包的更新线索；汉化版本和本站托管文件请以详情页标注为准。</p>
    </div>
  </article>`;
}

async function loadRecentUpdates() {
  refreshButton.disabled = true;
  refreshButton.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 加载中';
  updatesList.innerHTML = '<div class="recent-updates-state"><i class="fa-solid fa-spinner fa-spin"></i><p>正在加载更新记录…</p></div>';
  try {
    const response = await fetch('/api/modpacks/updates/recent?limit=50');
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || '更新记录暂时无法加载。');
    const items = Array.isArray(result.data) ? result.data : [];
    updatesCount.textContent = result.total ? `共 ${result.total} 条核实记录` : '还没有核实更新';
    updatesList.innerHTML = items.length ? items.map(renderUpdate).join('') : '<div class="recent-updates-state"><i class="fa-solid fa-compass"></i><h2>还没有已核实的更新</h2><p>发现原整合包有新版时，可以在对应详情页提交提醒。</p><a class="hub-submit" href="/modpacks.html">去找整合包 <i class="fa-solid fa-arrow-right"></i></a></div>';
  } catch (error) {
    updatesCount.textContent = '暂时无法加载';
    updatesList.innerHTML = `<div class="recent-updates-state recent-updates-error"><i class="fa-solid fa-triangle-exclamation"></i><h2>更新记录暂时打不开</h2><p>${escapeHtml(error.message)}</p></div>`;
  } finally {
    refreshButton.disabled = false;
    refreshButton.innerHTML = '<i class="fa-solid fa-rotate"></i> 刷新';
  }
}

refreshButton.addEventListener('click', loadRecentUpdates);
loadRecentUpdates();
