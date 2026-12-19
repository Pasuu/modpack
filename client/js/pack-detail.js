const detail = document.querySelector('#packDetail');
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

function safeUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value, location.origin);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch { return ''; }
}

function externalUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch { return ''; }
}

function keyedUrl(value, prefix, suffix = '') {
  const direct = externalUrl(value);
  if (direct) return direct;
  if (typeof value !== 'string' || !value.trim()) return '';
  return value.startsWith('/') ? safeUrl(value) : `${prefix}${encodeURIComponent(value)}${suffix}`;
}

function sourceLink(label, value, icon = 'fa-arrow-up-right-from-square', direct = false) {
  const href = direct ? safeUrl(value) : value;
  if (!href) return '';
  const iconClass = /^(fa-solid|fa-regular|fa-brands)\s/.test(icon) ? icon : `fa-solid ${icon}`;
  return `<a class="source-link" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer"><i class="${iconClass}"></i><span>${escapeHtml(label)}</span><i class="fa-solid fa-arrow-up-right-from-square source-out"></i></a>`;
}

function getSources(link = {}) {
  const rows = [];
  const add = (key, label, href, icon) => { if (link[key]) rows.push(sourceLink(label, href, icon)); };
  if (link.download) rows.push(sourceLink('下载汉化文件', keyedUrl(link.download, '/public/down/'), 'fa-download'));
  add('publish', '作者发布页', externalUrl(link.publish), 'fa-solid fa-arrow-up-right-from-square');
  add('curseforge', 'CurseForge', keyedUrl(link.curseforge, 'https://www.curseforge.com/minecraft/modpacks/'), 'fa-solid fa-cube');
  add('modrinth', 'Modrinth', keyedUrl(link.modrinth, 'https://modrinth.com/modpack/'), 'fa-solid fa-cube');
  add('ftb', 'FTB', keyedUrl(link.ftb, 'https://www.feed-the-beast.com/modpacks/'), 'fa-solid fa-cube');
  add('mcmod', 'MC百科', keyedUrl(link.mcmod, 'https://www.mcmod.cn/modpack/', '.html'), 'fa-solid fa-book');
  add('github', 'GitHub', keyedUrl(link.github, 'https://github.com/'), 'fa-brands fa-github');
  add('bilibili', 'B站主页', keyedUrl(link.bilibili, 'https://space.bilibili.com/'), 'fa-brands fa-bilibili');
  add('bilibilidwvideo', 'B站视频', keyedUrl(link.bilibilidwvideo, 'https://www.bilibili.com/video/'), 'fa-brands fa-bilibili');
  add('bilibilidwred', 'B站专栏', keyedUrl(link.bilibilidwred, 'https://www.bilibili.com/read/'), 'fa-regular fa-file-lines');
  add('bilibilidwyellow', 'B站专栏', keyedUrl(link.bilibilidwyellow, 'https://www.bilibili.com/read/'), 'fa-regular fa-file-lines');
  add('baidupan', '百度网盘', keyedUrl(link.baidupan, 'https://pan.baidu.com/s/'), 'fa-solid fa-cloud-arrow-down');
  if (link.VM || link.VM0) rows.push(sourceLink('VM 中文社区', link.VM ? keyedUrl(link.VM, 'https://vmct-cn.top/') : 'https://vmct-cn.top/', 'fa-solid fa-users'));
  if (link.CFPAOrg) rows.push(sourceLink('CFPA', 'https://cfpa.site/', 'fa-solid fa-users'));
  if (link.anyijun) rows.push(sourceLink('安逸菌', 'https://anyijun.com/', 'fa-solid fa-globe'));
  if (link.gtnh) rows.push(sourceLink('GTNH Wiki', 'https://gtnh.huijiwiki.com/wiki/首页', 'fa-solid fa-book'));

  const knownKeys = new Set(['download', 'publish', 'curseforge', 'modrinth', 'ftb', 'mcmod', 'github', 'bilibili', 'bilibilidwvideo', 'bilibilidwred', 'bilibilidwyellow', 'baidupan', 'VM', 'VM0', 'CFPAOrg', 'anyijun', 'gtnh', 'tags']);
  for (const [key, value] of Object.entries(link)) {
    if (knownKeys.has(key) || typeof value !== 'string' || !externalUrl(value)) continue;
    rows.push(sourceLink(key, value, 'fa-solid fa-link', true));
  }
  return rows.filter(Boolean).join('');
}

function render(pack) {
  const tags = String(pack.tags || '').split(',').map(tag => tag.trim()).filter(Boolean);
  const game = String(pack.gversion || '').split('-');
  const hasFile = Boolean(pack.link?.download);
  const downloadUrl = hasFile ? keyedUrl(pack.link.download, '/public/down/') : '';
  const saved = window.ModpackFavorites.has(pack.id);
  const upstreamUrl = externalUrl(pack.upstream_url);
  const translationPending = pack.translation_status === 'pending';
  const translationFollowUp = translationPending
    ? `<small>汉化状态：<b class="translation-status pending">待跟进</b> · 这表示原整合包更新了，汉化文件尚未确认同步。</small>`
    : `<small>汉化状态：<b class="translation-status current">已跟进</b>${pack.translation_updated_version ? ` · ${escapeHtml(pack.translation_updated_version)}` : ''}${pack.translation_updated_at ? ` · ${new Date(pack.translation_updated_at).toLocaleDateString('zh-CN')}` : ''}</small>`;
  const upstreamNotice = pack.upstream_updated_at
    ? `<div class="upstream-confirmed ${translationPending ? 'translation-needs-followup' : ''}"><i class="fa-solid fa-bell"></i><span><b>社区已核对原整合包有更新</b><small>${escapeHtml(pack.upstream_version || '已发现新版本')} · ${new Date(pack.upstream_updated_at).toLocaleDateString('zh-CN')}${upstreamUrl ? ` · <a href="${escapeHtml(upstreamUrl)}" target="_blank" rel="noopener noreferrer">查看作者发布页</a>` : ''}</small>${translationFollowUp}</span></div>`
    : '';
  document.title = `${pack.name} · Modpack Hub`;
  detail.innerHTML = `
    <a class="detail-back" href="/modpacks.html"><i class="fa-solid fa-arrow-left"></i> 返回整合包列表</a>
    <section class="detail-hero">
      <div class="detail-art"><img src="${escapeHtml(safeUrl(pack.img) || '/img/logo.svg')}" alt="${escapeHtml(pack.name)}" onerror="this.src='/img/logo.svg'"><span>${hasFile ? '本站托管文件' : '社区作品链接'}</span></div>
      <div class="detail-title">
        <span class="kicker">TRANSLATION / ${escapeHtml(game[0] || 'MODPACK')}</span>
        <h1>${escapeHtml(pack.name)}</h1>
        <p class="detail-original">${pack.original_name ? escapeHtml(pack.original_name) : 'Minecraft 整合包汉化'}</p>
        <div class="detail-tags"><span>${escapeHtml(game[0] || pack.gversion || '版本未标注')}</span>${game[1] ? `<span>${escapeHtml(game[1])}</span>` : ''}${tags.map(tag => `<span>${escapeHtml(tag)}</span>`).join('')}</div>
        <div class="detail-byline"><div class="team-avatar">${escapeHtml((pack.i18team || '汉').slice(0, 1))}</div><div><small>汉化作者 / 团队</small><b>${escapeHtml(pack.i18team || '社区作者')}</b></div><span class="detail-version">汉化版本 <b>${escapeHtml(pack.i18version || '未标注')}</b></span></div>
        ${upstreamNotice}
        <div class="detail-actions"><a class="detail-primary" href="${hasFile ? escapeHtml(downloadUrl) : '#sources'}" ${hasFile && !/^https?:/i.test(pack.link.download) ? 'download' : ''}><i class="fa-solid ${hasFile ? 'fa-download' : 'fa-arrow-down'}"></i>${hasFile ? '下载汉化文件' : '查看作品来源'}<small>${hasFile ? '文件由 Modpack Hub 托管' : '跳转到作者提供的外部链接'}</small></a><button class="detail-favorite ${saved ? 'is-saved' : ''}" type="button" aria-pressed="${saved}" id="detailFavorite"><i class="${saved ? 'fa-solid' : 'fa-regular'} fa-bookmark"></i><span>${saved ? '已收藏' : '收藏'}</span></button><button class="detail-share" type="button" id="sharePack"><i class="fa-solid fa-link"></i><span>复制链接</span></button></div>
      </div>
    </section>
    <div class="detail-columns">
      <article class="detail-main">
        <section class="detail-panel" id="sources"><div class="detail-section-title"><div><span class="kicker">GET THE TRANSLATION</span><h2>文件与作品来源</h2></div><i class="fa-solid fa-link"></i></div><div class="detail-sources">${getSources(pack.link) || '<p class="no-source">作者暂未添加可用来源。</p>'}</div><p class="source-note"><i class="fa-solid fa-circle-info"></i> 部分汉化由本站托管，其他资源会跳转到作者或第三方页面。下载前请核对版本和来源。</p></section>
        <section class="detail-panel"><div class="detail-section-title"><div><span class="kicker">PACK INFO</span><h2>整合包信息</h2></div><i class="fa-solid fa-cube"></i></div><dl class="detail-facts"><div><dt>游戏版本</dt><dd>${escapeHtml(game[0] || pack.gversion || '未标注')}</dd></div><div><dt>加载器</dt><dd>${escapeHtml(game[1] || '未标注')}</dd></div><div><dt>汉化版本</dt><dd>${escapeHtml(pack.i18version || '未标注')}</dd></div><div><dt>汉化团队</dt><dd>${escapeHtml(pack.i18team || '社区作者')}</dd></div><div><dt>资源状态</dt><dd>${hasFile ? '本站可下载' : '外部链接 / 暂无托管文件'}</dd></div></dl></section>
        <section class="detail-panel release-history-panel"><div class="detail-section-title"><div><span class="kicker">TRANSLATION RELEASES</span><h2>汉化版本记录</h2></div><i class="fa-solid fa-clock-rotate-left"></i></div><p class="release-history-note">版本更新会保留历史文件；此处展示版本信息，不提供旧版本下载链接。</p><div id="translationReleaseList" class="translation-release-list"><p class="community-muted">正在加载版本记录…</p></div></section>
        <section class="detail-panel community-panel" id="communityComments">
          <div class="detail-section-title"><div><span class="kicker">COMMUNITY NOTES</span><h2>玩家评论 <small id="commentCount">加载中</small></h2></div><i class="fa-regular fa-comments"></i></div>
          <div id="commentsList" class="community-comments" aria-live="polite"><p class="community-muted">正在加载评论…</p></div>
          <form id="commentForm" class="community-form">
            <label>昵称 <small>选填</small><input name="author_name" maxlength="30" placeholder="显示为“玩家”也可以"></label>
            <label>评论内容<textarea name="content" maxlength="1000" minlength="2" required rows="3" placeholder="分享使用体验、汉化问题或建议"></textarea></label>
            <div class="community-form-foot"><small>评论经人工审核后公开；请勿留下邮箱、账号等隐私信息。</small><button type="submit">提交评论 <i class="fa-solid fa-arrow-right"></i></button></div>
            <p id="commentFeedback" class="community-feedback" aria-live="polite"></p>
          </form>
        </section>
        <section class="detail-panel community-panel compatibility-panel">
          <div class="detail-section-title"><div><span class="kicker">PLAYER TESTED</span><h2>玩家实测 <small id="compatibilityTotal">加载中</small></h2></div><i class="fa-solid fa-vial"></i></div>
          <div id="compatibilitySummary" class="compatibility-summary" aria-live="polite"><span>读取实测结果中…</span></div>
          <div id="compatibilityList" class="compatibility-list"><p class="community-muted">正在加载已审核的实测记录…</p></div>
          <form id="compatibilityForm" class="community-form">
            <div class="field-pair"><label>你使用的游戏版本<input name="game_version" required maxlength="40" placeholder="例如：1.20.1"></label><label>加载器<select name="loader" required><option value="Forge">Forge</option><option value="Fabric">Fabric</option><option value="NeoForge">NeoForge</option><option value="Quilt">Quilt</option><option value="其他">其他</option></select></label></div>
            <label>实测结果<select name="result" required><option value="works">能正常使用</option><option value="issues">遇到问题</option></select></label>
            <label>补充说明 <small>遇到问题时请说明现象</small><textarea name="details" maxlength="1000" rows="3" placeholder="例如：加载器版本、启动报错或缺失的翻译"></textarea></label>
            <label>你的称呼 <small>选填</small><input name="reporter_name" maxlength="30" placeholder="玩家"></label>
            <div class="community-form-foot"><small>反馈审核后公开；请勿填写账号、邮箱等个人信息。</small><button type="submit">提交实测 <i class="fa-solid fa-arrow-right"></i></button></div>
            <p id="compatibilityFeedback" class="community-feedback" aria-live="polite"></p>
          </form>
        </section>
        <details class="detail-panel update-report-box">
          <summary><span><i class="fa-solid fa-bell"></i> 发现原整合包有更新？</span><small>提交作者发布页，帮站长少翻几个网页</small><i class="fa-solid fa-chevron-down"></i></summary>
          <form id="updateReportForm" class="community-form">
            <label>新版本号 <small>选填</small><input name="reported_version" maxlength="100" placeholder="例如：2.5.1"></label>
            <label>作者发布页 <input name="source_url" type="url" required placeholder="整合包官方页面或更新日志链接"></label>
            <label>补充说明 <small>选填</small><textarea name="details" maxlength="1000" rows="3" placeholder="说明你看到的更新内容或日期"></textarea></label>
            <label>你的称呼 <small>选填</small><input name="reporter_name" maxlength="30" placeholder="玩家"></label>
            <div class="community-form-foot"><small>提醒会先进入后台审核；通过后才显示为已核实更新。</small><button type="submit">提交更新提醒 <i class="fa-solid fa-arrow-right"></i></button></div>
            <p id="updateReportFeedback" class="community-feedback" aria-live="polite"></p>
          </form>
        </details>
        <details class="detail-panel issue-report-box">
          <summary><span><i class="fa-solid fa-triangle-exclamation"></i> 链接或文件有问题？</span><small>告诉维护者哪里打不开或不匹配</small><i class="fa-solid fa-chevron-down"></i></summary>
          <form id="issueReportForm" class="community-form">
            <label>问题类型<select name="issue_type" required><option value="download_broken">本站下载失败 / 文件损坏</option><option value="file_mismatch">文件与游戏版本不匹配</option><option value="source_broken">作者来源链接失效</option><option value="other">其他问题</option></select></label>
            <label>问题说明<textarea name="details" maxlength="1000" minlength="3" required rows="3" placeholder="可以写下报错提示、你的游戏版本或失效链接"></textarea></label>
            <label>你的称呼 <small>选填</small><input name="reporter_name" maxlength="30" placeholder="玩家"></label>
            <div class="community-form-foot"><small>反馈只会进入后台审核，不会公开显示。</small><button type="submit">提交反馈 <i class="fa-solid fa-arrow-right"></i></button></div>
            <p id="issueReportFeedback" class="community-feedback" aria-live="polite"></p>
          </form>
        </details>
      </article>
      <aside class="detail-aside"><div class="detail-aside-art"><span>PLAY YOUR<br>NEXT WORLD</span><i class="fa-solid fa-cubes-stacked"></i><small>MODPACK HUB / COMMUNITY</small></div><div class="detail-safety"><i class="fa-solid fa-shield-halved"></i><div><b>下载前看一眼</b><p>确认游戏版本、加载器与汉化包版本相符。本网站只对本站托管文件提供存储，不扫描第三方文件。</p></div></div><a class="detail-report" href="/disclaimer.html">版权、来源与反馈说明 <i class="fa-solid fa-arrow-up-right-from-square"></i></a></aside>
    </div>`;

  const favoriteButton = document.querySelector('#detailFavorite');
  favoriteButton.addEventListener('click', () => {
    const isSaved = window.ModpackFavorites.toggle(pack);
    favoriteButton.classList.toggle('is-saved', isSaved);
    favoriteButton.setAttribute('aria-pressed', String(isSaved));
    favoriteButton.innerHTML = `<i class="${isSaved ? 'fa-solid' : 'fa-regular'} fa-bookmark"></i><span>${isSaved ? '已收藏' : '收藏'}</span>`;
  });
  document.querySelector('#sharePack').addEventListener('click', async event => {
    const button = event.currentTarget;
    const shareUrl = `${location.origin}/share/${encodeURIComponent(pack.id)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      const field = document.createElement('textarea');
      field.value = shareUrl;
      field.style.position = 'fixed';
      field.style.opacity = '0';
      document.body.appendChild(field);
      field.select();
      document.execCommand('copy');
      field.remove();
    }
    button.classList.add('detail-share-copied');
    button.innerHTML = '<i class="fa-solid fa-check"></i><span>已复制</span>';
    setTimeout(() => { button.classList.remove('detail-share-copied'); button.innerHTML = '<i class="fa-solid fa-link"></i><span>复制链接</span>'; }, 1800);
  });
  loadComments(pack.id);
  loadTranslationReleases(pack.id);
  loadCompatibility(pack.id);
  bindCommunityForms(pack.id);
}

function formatFileSize(value) {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes <= 0) return '大小未记录';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function loadTranslationReleases(packId) {
  const list = document.querySelector('#translationReleaseList');
  try {
    const response = await fetch(`/api/modpacks/${encodeURIComponent(packId)}/releases`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || '版本记录暂时无法加载。');
    const releases = result.data || [];
    list.innerHTML = releases.length ? releases.map((release, index) => `
      <article class="translation-release-row">
        <div class="translation-release-top"><b>汉化 ${escapeHtml(release.version || '版本未标注')}</b>${index === 0 ? '<span class="release-current">当前记录</span>' : ''}<time>${new Date(release.created_at).toLocaleDateString('zh-CN')}</time></div>
        <p>${escapeHtml(release.file_name || '文件名未记录')} <span>·</span> ${formatFileSize(release.file_size)} <span>·</span> ${release.has_hosted_file ? (index === 0 ? '本站当前托管' : '历史版本文件保留在 Storage') : '外部文件 / 来源'}</p>
        ${release.release_notes ? `<small>${escapeHtml(release.release_notes)}</small>` : ''}
      </article>`).join('') : '<p class="community-muted">还没有版本记录。作者更新并经维护者登记后会显示在这里。</p>';
  } catch (error) {
    list.innerHTML = `<p class="community-muted">${escapeHtml(error.message)}</p>`;
  }
}

async function loadCompatibility(packId) {
  const list = document.querySelector('#compatibilityList');
  const summary = document.querySelector('#compatibilitySummary');
  const total = document.querySelector('#compatibilityTotal');
  try {
    const response = await fetch(`/api/modpacks/${encodeURIComponent(packId)}/compatibility`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || '实测记录暂时无法加载。');
    const reports = result.data || [];
    const works = Number(result.summary?.works) || 0;
    const issues = Number(result.summary?.issues) || 0;
    total.textContent = `${result.total || 0} 条`;
    summary.innerHTML = `<span class="compatibility-count works"><i class="fa-solid fa-circle-check"></i> ${works} 人反馈可用</span><span class="compatibility-count issues"><i class="fa-solid fa-triangle-exclamation"></i> ${issues} 人遇到问题</span>`;
    list.innerHTML = reports.length ? reports.map(report => `
      <article class="compatibility-report"><div class="compatibility-report-head"><b>${escapeHtml(report.game_version)} · ${escapeHtml(report.loader)}</b><span class="compatibility-result ${report.result === 'works' ? 'works' : 'issues'}">${report.result === 'works' ? '能正常使用' : '遇到问题'}</span><time>${new Date(report.created_at).toLocaleDateString('zh-CN')}</time></div>${report.details ? `<p>${escapeHtml(report.details)}</p>` : ''}<small>${escapeHtml(report.reporter_name || '玩家')}</small></article>`).join('') : '<p class="community-muted">还没有已审核的实测记录，欢迎分享你的结果。</p>';
  } catch (error) {
    total.textContent = '';
    summary.innerHTML = '';
    list.innerHTML = `<p class="community-muted">${escapeHtml(error.message)}</p>`;
  }
}

async function loadComments(packId) {
  const list = document.querySelector('#commentsList');
  const count = document.querySelector('#commentCount');
  try {
    const response = await fetch(`/api/modpacks/${encodeURIComponent(packId)}/comments`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || '评论暂时无法加载。');
    const comments = result.data || [];
    count.textContent = `${result.total || 0} 条`;
    list.innerHTML = comments.length ? comments.map(comment => `
      <article class="community-comment"><div class="community-comment-head"><b>${escapeHtml(comment.author_name || '玩家')}</b><time>${new Date(comment.created_at).toLocaleDateString('zh-CN')}</time></div><p>${escapeHtml(comment.content).replace(/\n/g, '<br>')}</p></article>`).join('') : '<p class="community-muted">还没有公开评论，欢迎分享你的使用体验。</p>';
  } catch (error) {
    count.textContent = '';
    list.innerHTML = `<p class="community-muted">${escapeHtml(error.message)}</p>`;
  }
}

function bindCommunityForms(packId) {
  const commentForm = document.querySelector('#commentForm');
  const updateForm = document.querySelector('#updateReportForm');
  const issueForm = document.querySelector('#issueReportForm');
  const compatibilityForm = document.querySelector('#compatibilityForm');
  commentForm.addEventListener('submit', event => submitCommunityForm(event, commentForm, `/api/modpacks/${encodeURIComponent(packId)}/comments`, 'commentFeedback'));
  updateForm.addEventListener('submit', event => submitCommunityForm(event, updateForm, `/api/modpacks/${encodeURIComponent(packId)}/update-reports`, 'updateReportFeedback'));
  issueForm.addEventListener('submit', event => submitCommunityForm(event, issueForm, `/api/modpacks/${encodeURIComponent(packId)}/issues`, 'issueReportFeedback'));
  compatibilityForm.addEventListener('submit', event => submitCommunityForm(event, compatibilityForm, `/api/modpacks/${encodeURIComponent(packId)}/compatibility`, 'compatibilityFeedback'));
}

async function submitCommunityForm(event, form, endpoint, feedbackId) {
  event.preventDefault();
  const feedback = document.querySelector(`#${feedbackId}`);
  const button = form.querySelector('button[type="submit"]');
  const originalText = button.innerHTML;
  const payload = Object.fromEntries(new FormData(form).entries());
  button.disabled = true;
  button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 正在提交';
  feedback.className = 'community-feedback';
  feedback.textContent = '';
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || '提交失败，请稍后再试。');
    form.reset();
    feedback.className = 'community-feedback success';
    feedback.textContent = result.message || '已提交。';
  } catch (error) {
    feedback.className = 'community-feedback error';
    feedback.textContent = error.message;
  } finally {
    button.disabled = false;
    button.innerHTML = originalText;
  }
}

async function init() {
  const id = new URLSearchParams(location.search).get('id');
  if (!id) {
    detail.innerHTML = '<div class="detail-error"><h1>没有找到这份作品</h1><p>链接中缺少整合包编号。</p><a class="hub-submit" href="/modpacks.html">返回查找页</a></div>';
    return;
  }
  try {
    const response = await fetch(`/api/modpacks/${encodeURIComponent(id)}`);
    if (!response.ok) throw new Error('暂时无法读取整合包信息。');
    render(await response.json());
  } catch (error) {
    detail.innerHTML = `<div class="detail-error"><h1>页面暂时打不开</h1><p>${escapeHtml(error.message)}</p><a class="hub-submit" href="/modpacks.html">回到整合包列表</a></div>`;
  }
}

init();
