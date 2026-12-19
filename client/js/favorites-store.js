(function () {
  const STORAGE_KEY = 'modpackHubFavoritesV1';

  function read() {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      return Array.isArray(value) ? value.filter(item => item && item.id != null) : [];
    } catch {
      return [];
    }
  }

  function snapshot(pack) {
    return {
      id: pack.id,
      name: pack.name || '未命名整合包',
      original_name: pack.original_name || '',
      img: pack.img || '',
      gversion: pack.gversion || '',
      i18team: pack.i18team || '',
      i18version: pack.i18version || '',
      tags: pack.tags || '',
      isdownload: Boolean(pack.isdownload || pack.link?.download),
      upstream_version: pack.upstream_version || '',
      upstream_updated_at: pack.upstream_updated_at || null,
      translation_status: pack.translation_status || '',
      translation_updated_at: pack.translation_updated_at || null,
      translation_updated_version: pack.translation_updated_version || '',
      link: {
        download: pack.link?.download || '',
        publish: pack.link?.publish || ''
      }
    };
  }

  function save(items) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent('modpack-favorites-change', { detail: items }));
    return items;
  }

  window.ModpackFavorites = {
    all: read,
    has(id) { return read().some(item => String(item.id) === String(id)); },
    toggle(pack) {
      const items = read();
      const index = items.findIndex(item => String(item.id) === String(pack.id));
      if (index >= 0) {
        items.splice(index, 1);
        save(items);
        return false;
      }
      items.unshift(snapshot(pack));
      save(items);
      return true;
    },
    remove(id) { return save(read().filter(item => String(item.id) !== String(id))); },
    clear() { return save([]); }
  };
})();
