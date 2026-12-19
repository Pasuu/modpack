const form = document.querySelector('#trackForm');
const input = document.querySelector('#authorNameInput');
const list = document.querySelector('#submissionsList');
const button = document.querySelector('#searchSubmissions');
const resultCaption = document.querySelector('#trackResultCaption');

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const dateText = value => value ? new Date(value).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }) : '等待审核';
const statuses = {
  pending: ['审核中', 'pending', 'fa-hourglass-half'],
  approved: ['已收录', 'approved', 'fa-circle-check'],
  rejected: ['需要修改', 'rejected', 'fa-circle-exclamation']
};

function safeLink(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
  } catch { return ''; }
}

function timelineFor(status) {
  if (status === 'approved') return [['done', '已提交'], ['done', '审核通过'], ['done', '公开收录']];
  if (status === 'rejected') return [['done', '已提交'], ['rejected', '需要修改'], ['', '修改后重投']];
  return [['done', '已提交'], ['current', '人工审核'], ['', '等待收录']];
}

function renderCard(item) {
  const [label, status, icon] = statuses[item.status] || ['状态未知', 'pending', 'fa-circle-question'];
  const links = [
    ['下载文件', item.download_url, 'fa-download'],
    ['作品发布页', item.other_url || item.bilibili_url, 'fa-arrow-up-right-from-square'],
    ['整合包页面', item.curseforge_url || item.modrinth_url || item.mcmod_url, 'fa-cube']
  ].filter(([, url]) => safeLink(url));
  const timeline = timelineFor(item.status).map(([stepClass, name], index) => `
    <div class="track-step ${stepClass}"><span>0${index + 1}</span><b>${name}</b></div>`).join('');
  const linkMarkup = links.map(([name, url, iconName]) => `
    <a href="${escapeHtml(safeLink(url))}" target="_blank" rel="noopener noreferrer"><i class="fa-solid ${iconName}"></i>${name}</a>`).join('');

  return `<article class="track-card">
    <div class="track-card-top"><span class="track-status ${status}"><i class="fa-solid ${icon}"></i>${label}</span><time>${dateText(item.created_at)}</time></div>
    <h2>${escapeHtml(item.name)}</h2>
    ${item.original_name ? `<p class="track-original">${escapeHtml(item.original_name)}</p>` : ''}
    <div class="track-meta"><span><i class="fa-solid fa-cube"></i>${escapeHtml(item.game_version || '版本未填写')}</span><span><i class="fa-solid fa-language"></i>${escapeHtml(item.i18n_team || '汉化团队未填写')} · ${escapeHtml(item.i18n_version || '')}</span></div>
    <div class="track-timeline">${timeline}</div>
    ${item.description ? `<div class="track-note"><b>补充说明</b><p>${escapeHtml(item.description)}</p></div>` : ''}
    ${item.admin_notes ? `<div class="track-note"><b>审核备注</b><p>${escapeHtml(item.admin_notes)}</p></div>` : ''}
    ${linkMarkup ? `<div class="track-links">${linkMarkup}</div>` : ''}
    <div class="track-card-bottom"><span>提交时间</span><time>${dateText(item.created_at)}</time>${item.reviewed_at ? `<span class="reviewed-time">审核于 ${dateText(item.reviewed_at)}</span>` : ''}</div>
  </article>`;
}

function emptyState(title, message) {
  return `<div class="track-empty"><span><i class="fa-solid fa-box-open"></i></span><h2>${title}</h2><p>${message}</p><a class="hub-submit" href="/submit.html">去提交汉化 <i class="fa-solid fa-arrow-right"></i></a></div>`;
}

async function searchSubmissions(value = input.value.trim()) {
  if (!value) { input.focus(); return; }
  const isTrackingCode = /^[a-f\d]{16}$/i.test(value);
  button.disabled = true;
  button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 查询中';
  resultCaption.textContent = '正在查找记录…';
  list.innerHTML = '<div class="track-empty"><span><i class="fa-solid fa-spinner fa-spin"></i></span><h2>正在查询</h2><p>稍等一下，正在查找投稿记录。</p></div>';

  try {
    const lookup = isTrackingCode
      ? { tracking_code: value }
      : value.includes('@') ? { author_email: value } : { author_name: value };
    const response = await fetch('/api/modpacks/submissions/my', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(lookup)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || '查询失败，请稍后重试。');
    const items = Array.isArray(result) ? result : [];
    const counts = {
      all: items.length,
      pending: items.filter(item => item.status === 'pending').length,
      approved: items.filter(item => item.status === 'approved').length,
      rejected: items.filter(item => item.status === 'rejected').length
    };
    resultCaption.textContent = items.length ? `共 ${items.length} 条投稿` : '没有找到匹配记录';
    if (!items.length) {
      list.innerHTML = emptyState('没有找到投稿', isTrackingCode ? '检查查询码是否输入完整；查询码只会在提交成功时显示。' : '旧投稿的称呼或邮箱只能查到已经公开收录的作品。');
      return;
    }
    list.innerHTML = `<div class="track-count-grid"><div><b>${counts.all}</b><span>全部投稿</span></div><div><b>${counts.pending}</b><span>审核中</span></div><div><b>${counts.approved}</b><span>已收录</span></div><div><b>${counts.rejected}</b><span>需要修改</span></div></div><div class="track-list">${items.map(renderCard).join('')}</div>`;
  } catch (error) {
    resultCaption.textContent = '查询暂时失败';
    list.innerHTML = `<div class="track-empty track-error"><span><i class="fa-solid fa-triangle-exclamation"></i></span><h2>暂时查不了</h2><p>${escapeHtml(error.message)}</p><button class="track-retry" type="button" onclick="searchSubmissions()">再试一次</button></div>`;
  } finally {
    button.disabled = false;
    button.innerHTML = '查询记录 <i class="fa-solid fa-arrow-right"></i>';
  }
}

form.addEventListener('submit', event => { event.preventDefault(); searchSubmissions(); });
window.searchSubmissions = searchSubmissions;
