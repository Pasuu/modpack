const { createApp, ref, reactive, computed, onMounted, watch } = Vue;

const API_BASE = '/api';

// 缓存配置
const CACHE_CONFIG = {
    HOME: 24 * 60 * 60 * 1000,      // 首页：24小时
    SEARCH: 12 * 60 * 60 * 1000,        // 搜索：12小时
    FILTER: 6 * 60 * 60 * 1000         // 筛选：6小时
};

// 应用版本号
const APP_VERSION = '1.0.0';

const App = {
    setup() {
        const modpacks = ref([]);
        const loading = ref(true);
        const loadError = ref('');
        const searchQuery = ref('');
        
        const filters = reactive({
            version: null,
            loader: null,
            tags: []
        });
        
        const filterOptions = reactive({
            versions: [],
            loaders: ['Forge', 'Fabric', 'NeoForge', 'Quilt'],
            tags: []
        });
        
        const currentPage = ref(1);
        const totalPages = ref(1);
        const totalResults = ref(0);
        const loadingMore = ref(false);
        const filtersOpen = ref(false);
        const favoriteIds = ref(new Set(window.ModpackFavorites.all().map(pack => String(pack.id))));
        
        // 按大版本分组
        const versionGroups = computed(() => {
            const groups = {
                '1.21': [],
                '1.20': [],
                '1.19': [],
                '1.18': [],
                '1.16': [],
                '1.12': [],
                '其他': []
            };
            
            const uniqueVersions = [...new Set(filterOptions.versions)];
            
            uniqueVersions.forEach(v => {
                const major = v.split('.')[0] + '.' + v.split('.')[1];
                if (major === '1.21') groups['1.21'].push(v);
                else if (major === '1.20') groups['1.20'].push(v);
                else if (major === '1.19') groups['1.19'].push(v);
                else if (major === '1.18') groups['1.18'].push(v);
                else if (major === '1.16') groups['1.16'].push(v);
                else if (major === '1.12') groups['1.12'].push(v);
                else groups['其他'].push(v);
            });
            
            return groups;
        });
        
        // 获取筛选选项
        const fetchFilters = async () => {
            try {
                const res = await axios.get(`${API_BASE}/modpacks/filters/options`);
                if (res.data && res.data.versions) {
                    filterOptions.versions = [...new Set(res.data.versions)].sort((a, b) => {
                        const aParts = a.split('.').map(Number);
                        const bParts = b.split('.').map(Number);
                        for (let i = 0; i < Math.max(aParts.length, bParts.length); i++) {
                            const aVal = aParts[i] || 0;
                            const bVal = bParts[i] || 0;
                            if (aVal !== bVal) return bVal - aVal;
                        }
                        return 0;
                    });
                }
                if (res.data && res.data.tags) {
                    filterOptions.tags = [...new Set(res.data.tags)];
                }
            } catch (err) {
                console.error('获取筛选选项失败:', err);
                filterOptions.versions = [
                    '1.21.1', '1.20.4', '1.20.1', '1.19.2',
                    '1.18.2', '1.16.5', '1.12.2', '1.10.2', '1.7.10'
                ];
                filterOptions.tags = ['冒险', '科技', '魔法', '任务', '硬核', '休闲', '空岛', '大型', '轻量', '水槽', '地图', 'PvP', '国创', '剧情', '建筑'];
            }
        };
        
        // 判断是否为首页（无任何筛选）
        const isHomePage = () => {
            return !searchQuery.value && !filters.version && !filters.loader && filters.tags.length === 0;
        };
        
        // 获取整合包
        const fetchModpacks = async (reset = true) => {
            if (reset) {
                loading.value = true;
                loadError.value = '';
                currentPage.value = 1;
            } else {
                loadingMore.value = true;
            }
            
            try {
                const params = new URLSearchParams();
                params.append('page', currentPage.value);
                params.append('limit', 20);
                
                if (searchQuery.value) {
                    params.append('search', searchQuery.value);
                }
                
                // 版本筛选：只有选了具体版本才传参数
                if (filters.version && filters.version !== 'null' && filters.version !== '') {
                    params.append('version', filters.version);
                }
                
                // 加载器筛选：只有选了具体加载器才传参数
                if (filters.loader && filters.loader !== 'null' && filters.loader !== '') {
                    params.append('loader', filters.loader);
                }
                
                if (filters.tags.length > 0) {
                    params.append('tags', filters.tags.join(','));
                }
                
                // 尝试读取缓存（仅首页）
                const cacheKey = `modpacks_${searchQuery.value}_${filters.version}_${filters.loader}_${filters.tags.join('-')}`;
                if (reset && isHomePage()) {
                    const cachedData = localStorage.getItem(cacheKey);
                    if (cachedData) {
                        try {
                            const { data, timestamp } = JSON.parse(cachedData);
                            if (Date.now() - timestamp < CACHE_CONFIG.HOME) {
                                modpacks.value = data;
                                loading.value = false;
                                totalPages.value = 999;
                                // 静默更新
                                fetchModpacksBackground(params, cacheKey);
                                return;
                            }
                        } catch(e) {}
                    }
                }
                
                const res = await axios.get(`${API_BASE}/modpacks?${params}`);
                totalResults.value = res.data.total || 0;
                const data = res.data.data.map(item => ({
                    ...item,
                    tags_list: item.tags ? item.tags.split(',').map(t => t.trim()) : []
                }));
                
                // 保存缓存（仅首页）
                if (reset && isHomePage()) {
                    localStorage.setItem(cacheKey, JSON.stringify({
                        data: data,
                        timestamp: Date.now()
                    }));
                }
                
                if (reset) {
                    modpacks.value = data;
                } else {
                    modpacks.value = [...modpacks.value, ...data];
                }
                
                totalPages.value = res.data.totalPages;
            } catch (err) {
                console.error('加载失败:', err);
                if (reset) loadError.value = '整合包列表暂时没有加载出来，请检查网络后重试。';
                else currentPage.value = Math.max(1, currentPage.value - 1);
            } finally {
                loading.value = false;
                loadingMore.value = false;
            }
        };
        
        // 后台静默更新
        const fetchModpacksBackground = async (params, cacheKey) => {
            try {
                const res = await axios.get(`${API_BASE}/modpacks?${params}`);
                totalResults.value = res.data.total || 0;
                const data = res.data.data.map(item => ({
                    ...item,
                    tags_list: item.tags ? item.tags.split(',').map(t => t.trim()) : []
                }));
                
                localStorage.setItem(cacheKey, JSON.stringify({
                    data: data,
                    timestamp: Date.now()
                }));
                
                if (JSON.stringify(modpacks.value) !== JSON.stringify(data)) {
                    modpacks.value = data;
                    totalPages.value = 999;
                    showUpdateNotification();
                }
            } catch (err) {
                console.error('后台更新失败:', err);
            }
        };
        
        // 显示更新提示
        const showUpdateNotification = () => {
            const toast = document.createElement('div');
            toast.innerHTML = `
                <i class="fas fa-sync-alt"></i> 
                内容已更新
                <button onclick="location.reload()">刷新</button>
            `;
            toast.style.cssText = `
                position: fixed;
                bottom: 100px;
                right: 20px;
                background: #3b82f6;
                color: white;
                padding: 12px 20px;
                border-radius: 40px;
                font-size: 14px;
                display: flex;
                align-items: center;
                gap: 12px;
                z-index: 1000;
                box-shadow: 0 4px 12px rgba(0,0,0,0.2);
                animation: slideIn 0.3s ease;
            `;
            const btn = toast.querySelector('button');
            if (btn) {
                btn.style.cssText = `
                    background: white;
                    color: #3b82f6;
                    border: none;
                    padding: 4px 12px;
                    border-radius: 30px;
                    cursor: pointer;
                    font-weight: 600;
                `;
            }
            document.body.appendChild(toast);
            setTimeout(() => {
                toast.style.animation = 'slideOut 0.3s ease';
                setTimeout(() => toast.remove(), 300);
            }, 5000);
        };
        
        // 设置版本
        const setVersion = (version) => {
            // 处理空值，包括 "null" 字符串
            if (version === null || version === undefined || version === '' || version === 'null') {
                filters.version = null;
            } else {
                filters.version = version;
            }
            fetchModpacks(true);
        };
        
        // 设置加载器
        const setLoader = (loader) => {
            if (loader === null || loader === undefined || loader === '' || loader === 'null') {
                filters.loader = null;
            } else {
                filters.loader = loader;
            }
            fetchModpacks(true);
        };
        
        // 切换标签
        const toggleTag = (tag) => {
            const index = filters.tags.indexOf(tag);
            if (index > -1) {
                filters.tags.splice(index, 1);
            } else {
                filters.tags.push(tag);
            }
            fetchModpacks(true);
        };
        
        // 清除筛选
        const clearFilters = () => {
            filters.version = null;
            filters.loader = null;
            filters.tags = [];
            searchQuery.value = '';
            fetchModpacks(true);
        };

        const toggleFavorite = (pack) => {
            window.ModpackFavorites.toggle(pack);
            favoriteIds.value = new Set(window.ModpackFavorites.all().map(item => String(item.id)));
        };
        const closeFilters = () => { filtersOpen.value = false; };
        const toggleFilters = () => { filtersOpen.value = !filtersOpen.value; };
        
        // 清除所有缓存
        const clearAllCache = () => {
            const keys = Object.keys(localStorage);
            keys.forEach(key => {
                if (key.startsWith('modpacks_') || key === 'modpacks_version') {
                    localStorage.removeItem(key);
                }
            });
            fetchModpacks(true);
            showUpdateNotification();
        };
        
        const handleSearch = () => {
            fetchModpacks(true);
        };
        const retryLoading = async () => {
            await fetchFilters();
            await fetchModpacks(true);
        };
        
        // 滚动加载 - 节流
        let scrollTimer = null;
        const handleScroll = () => {
            if (scrollTimer) return;
            scrollTimer = setTimeout(() => {
                const scrollTop =
    window.pageYOffset || document.documentElement.scrollTop;

const scrollHeight =
    document.documentElement.scrollHeight;

const clientHeight =
    window.innerHeight;
                if (scrollTop + clientHeight >= scrollHeight - 500 && !loadingMore.value) {
                    if (currentPage.value < totalPages.value) {
                        currentPage.value++;
                        fetchModpacks(false);
                    }
                }
                scrollTimer = null;
            }, 100);
        };
        
        // 图片处理 - 直接返回原图
        const getImageUrl = (url) => {
            if (!url) return '';
            if (url.startsWith('/')) return url;
            return url;
        };
        
        // 图片加载失败处理
        const handleImageError = (e) => {
            const img = e.target;
            img.src = '';
            img.style.background = '#f1f5f9';
            img.style.minHeight = '180px';
            img.style.objectFit = 'cover';
            
            const parent = img.parentElement;
            if (parent && !parent.querySelector('.img-placeholder')) {
                const placeholder = document.createElement('div');
                placeholder.className = 'img-placeholder';
                placeholder.innerHTML = '<i class="fas fa-cube"></i>';
                placeholder.style.cssText = `
                    position: absolute;
                    top: 50%;
                    left: 50%;
                    transform: translate(-50%, -50%);
                    font-size: 48px;
                    color: #94a3b8;
                    pointer-events: none;
                `;
                parent.style.position = 'relative';
                parent.appendChild(placeholder);
            }
            img.onerror = null;
        };
        
        const getDownloadUrl = (path) => {
            if (!path) return '#';
            if (path.startsWith('http')) return path;
            return `/public/down/${path}`;
        };
        const detailUrl = id => `/pack.html?id=${encodeURIComponent(id)}`;
        
        const displayVersion = computed(() => {
            if (!filters.version) return null;
            return filters.version;
        });
        
        onMounted(() => {
            window.addEventListener('modpack-favorites-change', () => {
                favoriteIds.value = new Set(window.ModpackFavorites.all().map(item => String(item.id)));
            });
            // 允许首页的“按版本/标签浏览”链接直接带入筛选条件。
            const urlParams = new URLSearchParams(window.location.search);
            const initialSearch = urlParams.get('search');
            const initialVersion = urlParams.get('version');
            const initialTags = urlParams.get('tags');
            const initialLoader = urlParams.get('loader');
            if (initialSearch) searchQuery.value = initialSearch;
            if (initialVersion) filters.version = initialVersion;
            if (initialLoader) filters.loader = initialLoader;
            if (initialTags) filters.tags = initialTags.split(',').map(tag => tag.trim()).filter(Boolean);
            fetchFilters();
            fetchModpacks();
            window.addEventListener('scroll', handleScroll);
        });
        
        let searchTimeout;
        watch(searchQuery, () => {
            if (searchTimeout) clearTimeout(searchTimeout);
            searchTimeout = setTimeout(() => handleSearch(), 500);
        });
        watch(filtersOpen, (open) => document.body.classList.toggle('filter-drawer-open', open));
        
        const hasMore = computed(() => currentPage.value < totalPages.value);
        const loadMore = () => {
            if (hasMore.value && !loadingMore.value) {
                currentPage.value++;
                fetchModpacks(false);
            }
        };
        
        return {
            modpacks,
            loading,
            loadError,
            searchQuery,
            filters,
            filterOptions,
            filtersOpen,
            favoriteIds,
            versionGroups,
            loadingMore,
            hasMore,
            loadMore,
            totalResults,
            displayVersion,
            setVersion,
            setLoader,
            toggleTag,
            clearFilters,
            toggleFavorite,
            closeFilters,
            toggleFilters,
            clearAllCache,
            handleSearch,
            retryLoading,
            getImageUrl,
            handleImageError,
            getDownloadUrl,
            detailUrl
        };
    },
    template: `
        <div class="discover-page">
            <header class="hub-nav"><a href="/" class="hub-brand"><img src="/img/logo.svg" alt=""><span>Modpack <b>Hub</b></span></a><nav><a href="/">发现</a><a class="on" href="/modpacks.html">整合包</a><a href="/favorites.html">我的收藏</a><a href="/updates.html">最近更新</a><a href="/submit.html">投稿</a><a href="/my-submissions.html">我的投稿</a><a href="/disclaimer.html">说明</a></nav><a class="hub-submit" href="/submit.html"><i class="fa-solid fa-plus"></i> 分享汉化</a></header>
            <main class="discover-layout">
                <section class="discover-top"><div><span class="kicker">MODPACK TRANSLATION INDEX</span><h1>今天想玩什么？</h1><p>看封面认整合包，再按版本和玩法挑一个。</p></div><label class="discover-search"><i class="fa-solid fa-magnifying-glass"></i><input v-model="searchQuery" @keydown.enter="handleSearch" placeholder="搜整合包、版本或标签"><kbd>⌕</kbd></label></section>
                <div class="discover-columns" @keydown.esc.window="closeFilters">
                    <div v-if="filtersOpen" class="discover-filter-backdrop" @click="closeFilters"></div>
                    <aside class="discover-filters" :class="{'is-open':filtersOpen}"><div class="filter-head"><h2>筛选条件</h2><button v-if="filters.version || filters.loader || filters.tags.length" @click="clearFilters">重置</button><button class="filter-close" aria-label="关闭筛选" @click="closeFilters"><i class="fa-solid fa-xmark"></i></button></div>
                        <section class="filter-block"><h3><i class="fa-solid fa-cube"></i> 游戏版本</h3><div class="version-picks"><button :class="{selected:!filters.version}" @click="setVersion(null)">全部</button><button v-for="version in filterOptions.versions.slice(0,16)" :key="version" :class="{selected:filters.version===version}" @click="setVersion(version)">{{version}}</button></div></section>
                        <section class="filter-block"><h3><i class="fa-solid fa-gears"></i> 加载器</h3><div class="loader-picks"><button v-for="loader in filterOptions.loaders" :key="loader" :class="{selected:filters.loader===loader}" @click="setLoader(filters.loader===loader?null:loader)">{{loader}}</button></div></section>
                        <section class="filter-block"><h3><i class="fa-solid fa-hashtag"></i> 玩法标签</h3><div class="tag-picks"><button v-for="tag in filterOptions.tags" :key="tag" :class="{selected:filters.tags.includes(tag)}" @click="toggleTag(tag)">{{tag}}</button></div></section>
                        <button class="filter-cache" @click="clearAllCache"><i class="fa-solid fa-rotate"></i> 刷新本地列表</button>
                    </aside>
                    <section class="discover-results"><div class="results-heading"><div><span class="kicker">BROWSE THE COLLECTION</span><h2>{{filters.version || '全部版本'}}<small v-if="filters.loader"> / {{filters.loader}}</small></h2></div><button class="mobile-filter-trigger" @click="toggleFilters"><i class="fa-solid fa-sliders"></i> 筛选</button><span>{{totalResults}} 个整合包</span></div>
                        <div v-if="loading" class="discover-state"><div class="loading-spinner"></div><p>正在整理整合包…</p></div>
                        <div v-else-if="loadError" class="discover-state"><div class="empty-cube"><i class="fa-solid fa-plug-circle-xmark"></i></div><h3>列表暂时离线</h3><p>{{loadError}}</p><button class="hub-submit" @click="retryLoading">重新连接 <i class="fa-solid fa-rotate-right"></i></button></div>
                        <div v-else-if="modpacks.length===0" class="discover-state"><div class="empty-cube"><i class="fa-solid fa-cube"></i></div><h3>这次没搜到</h3><p>试试换一个版本、标签或关键词。</p><button class="hub-submit" @click="clearFilters">清除筛选</button></div>
                        <div v-else class="pack-collection"><article v-for="(pack,index) in modpacks" :key="pack.id" class="pack-tile" :style="{'--tile-index':index%12}"><a class="pack-art" :href="detailUrl(pack.id)"><img :src="getImageUrl(pack.img)" :alt="pack.name" loading="lazy" @error="handleImageError"><span class="pack-art-index">{{String(index+1).padStart(2,'0')}}</span><span class="pack-availability" :class="{'has-file':pack.isdownload}"><i :class="pack.isdownload?'fa-solid fa-download':'fa-solid fa-arrow-up-right-from-square'"></i>{{pack.isdownload?'本站可下载':(pack.link?.publish?'作者发布页':'查看来源')}}</span></a><button class="pack-art-favorite" :class="{'is-saved':favoriteIds.has(String(pack.id))}" :aria-label="favoriteIds.has(String(pack.id))?'取消收藏':'收藏'" @click.stop.prevent="toggleFavorite(pack)"><i :class="favoriteIds.has(String(pack.id))?'fa-solid fa-bookmark':'fa-regular fa-bookmark'"></i></button><div class="pack-tile-info"><div class="pack-tile-title"><div><span class="pack-version">{{pack.gversion}}</span><h3>{{pack.name}}</h3></div><a :href="detailUrl(pack.id)" aria-label="查看详情"><i class="fa-solid fa-arrow-up-right-from-square"></i></a></div><p><i class="fa-solid fa-language"></i> {{pack.i18team}} <span>·</span> 汉化 {{pack.i18version}}</p><div class="pack-tile-tags"><span v-for="tag in pack.tags_list" :key="tag">{{tag}}</span></div></div></article></div>
                        <div v-if="loadingMore" class="discover-state compact"><div class="loading-spinner"></div><p>继续加载…</p></div><div v-if="hasMore&&!loading" class="load-more"><button @click="loadMore">再看一些 <i class="fa-solid fa-arrow-down"></i></button></div>
                    </section>
                </div>
            </main>
            <footer class="hub-footer"><a href="/" class="hub-brand"><img src="/img/logo.svg" alt=""><span>Modpack <b>Hub</b></span></a><span>给每一份认真做的汉化，一个被看见的机会。</span><div><a href="/disclaimer.html">投稿与版权说明</a><a href="/admin/login.html">管理入口</a></div></footer>
        </div>
    `
};

createApp(App).mount('#app');
            if (initialSearch) searchQuery.value = initialSearch;
