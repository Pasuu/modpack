const showcase = document.querySelector('.hero-showcase');
const htmlEscape = value => String(value || '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
async function loadShowcase() {
  if (!showcase) return;
  try {
    const response = await fetch('/api/modpacks?limit=3');
    if (!response.ok) throw new Error('index offline');
    const { data = [] } = await response.json();
    if (!data.length) throw new Error('no records');
    const cards = data.slice(0, 3).map((pack, index) => {
      const image = (/^https?:\/\//i.test(pack.img || '') || String(pack.img || '').startsWith('/')) ? pack.img : '';
      const tags = (pack.tags || '').split(',').map(item => item.trim()).filter(Boolean).slice(0, 2).join(' · ');
      const availability = pack.isdownload ? '本站有文件' : pack.link?.publish ? '作者有发布页' : '查看作品来源';
      return `<a class="showcase-card showcase-live-pack ${index === 0 ? 'showcase-main' : 'showcase-sub'}" href="/pack.html?id=${encodeURIComponent(pack.id)}"><div class="showcase-thumb">${image ? `<img src="${htmlEscape(image)}" alt="" loading="lazy">` : `<i class="fa-solid ${index ? 'fa-seedling' : 'fa-mountain-sun'}"></i>`}</div><div><b>${htmlEscape(pack.name)}</b><small>${htmlEscape(pack.gversion || '游戏版本未标注')} · ${htmlEscape(tags || pack.i18team || '玩家汉化')}</small></div><span class="lang-chip">${availability}</span></a>`;
    }).join('');
    showcase.innerHTML = `<div class="showcase-head"><span>整合包索引预览</span><span class="showcase-live">● LIVE INDEX</span></div>${cards}<a class="showcase-foot" href="/modpacks.html"><i class="fa-solid fa-compass"></i> 查看全部整合包 <i class="fa-solid fa-arrow-right"></i></a>`;
  } catch {
    showcase.innerHTML = `<div class="showcase-head"><span>整合包索引预览</span><span class="showcase-live">● COMMUNITY</span></div><div class="showcase-card showcase-main"><div class="showcase-thumb thumb-purple"><i class="fa-solid fa-cube"></i></div><div><b>作品索引</b><small>版本 · 加载器 · 汉化团队</small></div><span class="lang-chip">玩家分享</span></div><a class="showcase-foot" href="/modpacks.html"><i class="fa-solid fa-compass"></i> 打开整合包列表 <i class="fa-solid fa-arrow-right"></i></a>`;
  }
}
loadShowcase();
