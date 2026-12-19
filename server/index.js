const express = require('express');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
const axios = require('axios');
const multer = require('multer');
require('dotenv').config();

// 先创建 app
const app = express();
const PORT = process.env.PORT || 3000;
const uploadAttempts = new Map();
const MAX_UPLOAD_SIZE = 10 * 1024 * 1024;

// 引入路由（在 app 创建之后）
const modpacksRoutes = require('./routes/modpacks');
const adminRoutes = require('./routes/admin');
const adminAuthRoutes = require('./routes/admin-auth');
const { supabase, supabaseAdmin } = require('./db');

const trackedPublicPages = new Set([
    '/', '/index.html', '/modpacks.html', '/pack.html', '/submit.html',
    '/my-submissions.html', '/favorites.html', '/updates.html', '/disclaimer.html'
]);

// 配置 multer
const storage = multer.memoryStorage();
const upload = multer({ 
    storage: storage,
    limits: { fileSize: MAX_UPLOAD_SIZE },
    fileFilter: (req, file, cb) => {
        const allowedTypes = ['.zip', '.rar', '.7z'];
        const ext = '.' + file.originalname.split('.').pop().toLowerCase();
        if (allowedTypes.includes(ext)) {
            cb(null, true);
        } else {
            cb(new Error('不支持的文件类型'));
        }
    }
});

// 中间件
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../client')));

function limitUploads(req, res, next) {
    const forwardedFor = req.get('x-forwarded-for');
    const clientIp = (forwardedFor ? forwardedFor.split(',')[0] : req.ip || 'unknown').trim();
    const now = Date.now();
    const previous = uploadAttempts.get(clientIp) || [];
    const recent = previous.filter(timestamp => now - timestamp < 60 * 60 * 1000);
    if (recent.length >= 5) {
        return res.status(429).json({ error: '上传过于频繁，请一小时后再试' });
    }
    recent.push(now);
    uploadAttempts.set(clientIp, recent);
    next();
}

// API 路由（在 app 创建之后使用）
app.use('/api/modpacks', modpacksRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/admin-auth', adminAuthRoutes);

app.post('/api/analytics/visit', async (req, res) => {
    const pagePath = String(req.body?.path || '').split(/[?#]/, 1)[0];
    if (!trackedPublicPages.has(pagePath)) return res.sendStatus(204);

    const origin = String(req.get('origin') || '').trim();
    const requestHosts = [req.get('x-forwarded-host'), req.get('host')]
        .filter(Boolean)
        .map(value => String(value).split(',')[0].trim().toLowerCase());
    if (origin) {
        try {
            if (!requestHosts.includes(new URL(origin).host.toLowerCase())) return res.sendStatus(204);
        } catch {
            return res.sendStatus(204);
        }
    } else if (req.get('sec-fetch-site') === 'cross-site') {
        return res.sendStatus(204);
    }

    if (!process.env.SUPABASE_SERVICE_KEY) return res.sendStatus(204);
    try {
        const { error } = await supabaseAdmin.rpc('record_site_page_view', { p_page_path: pagePath });
        if (error) throw error;
        res.sendStatus(204);
    } catch (error) {
        console.error('记录网站访问量失败:', error);
        res.sendStatus(204);
    }
});

app.get('/share/:id', async (req, res) => {
    const id = String(req.params.id || '');
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) return res.status(404).send('没有找到这份作品。');
    try {
        const { data: pack, error } = await supabase
            .from('modpacks')
            .select('id, name, img, gversion, i18version, i18team, isdownload, link')
            .eq('id', id)
            .maybeSingle();
        if (error) throw error;
        if (!pack) return res.status(404).send('没有找到这份作品。');

        const host = String(req.get('host') || '').trim();
        if (!/^(localhost|127\.0\.0\.1)(:\d{1,5})?$|^[a-z0-9.-]+(?::\d{1,5})?$|^\[[0-9a-f:]+\](?::\d{1,5})?$/i.test(host)) {
            return res.status(400).send('无效的访问域名。');
        }
        const forwardedProto = String(req.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
        const protocol = ['http', 'https'].includes(forwardedProto) ? forwardedProto : (host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https');
        const configuredOrigin = process.env.PUBLIC_SITE_URL || `${protocol}://${host}`;
        const originUrl = new URL(configuredOrigin);
        if (!['http:', 'https:'].includes(originUrl.protocol) || originUrl.username || originUrl.password) {
            return res.status(500).send('分享页面域名配置无效。');
        }
        const origin = originUrl.origin;
        const detailUrl = `${origin}/pack.html?id=${encodeURIComponent(String(pack.id))}`;
        const shareUrl = `${origin}/share/${encodeURIComponent(String(pack.id))}`;
        const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
        let imageUrl = `${origin}/img/logo.svg`;
        try {
            const candidate = new URL(String(pack.img || ''), origin);
            if (['http:', 'https:'].includes(candidate.protocol)) imageUrl = candidate.href;
        } catch {}
        const title = `${pack.name} · Modpack Hub`;
        const loader = String(pack.gversion || '').split('-')[1] || '';
        const description = `${pack.gversion || 'Minecraft 整合包'}${loader ? ` · ${loader}` : ''} · ${pack.i18team || '社区作者'} 汉化 ${pack.i18version || ''}。${pack.link?.download ? '本站托管文件可下载。' : '查看作者提供的作品来源。'}`;
        const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><meta name="description" content="${escapeHtml(description)}"><link rel="canonical" href="${escapeHtml(shareUrl)}"><meta property="og:type" content="website"><meta property="og:site_name" content="Modpack Hub"><meta property="og:locale" content="zh_CN"><meta property="og:title" content="${escapeHtml(title)}"><meta property="og:description" content="${escapeHtml(description)}"><meta property="og:image" content="${escapeHtml(imageUrl)}"><meta property="og:url" content="${escapeHtml(shareUrl)}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${escapeHtml(title)}"><meta name="twitter:description" content="${escapeHtml(description)}"><meta name="twitter:image" content="${escapeHtml(imageUrl)}"><style>body{margin:0;padding:12vh 20px;font:16px system-ui,'Microsoft YaHei',sans-serif;background:#f5f5fb;color:#282a37;text-align:center}img{width:min(240px,70vw);aspect-ratio:16/9;object-fit:cover;border-radius:14px}h1{font-size:26px}p{color:#707587}a{display:inline-block;margin-top:12px;padding:11px 16px;border-radius:9px;background:#6652d3;color:white;text-decoration:none;font-weight:700}</style></head><body><img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(pack.name)}"><h1>${escapeHtml(pack.name)}</h1><p>${escapeHtml(description)}</p><a href="${escapeHtml(detailUrl)}">打开 Modpack Hub 详情</a><script>window.location.replace(${JSON.stringify(detailUrl)});</script></body></html>`;
        res.setHeader('Cache-Control', 'public, max-age=300');
        res.type('html').send(html);
    } catch (error) {
        console.error('生成分享预览失败:', error);
        res.status(500).send('分享页面暂时无法加载。');
    }
});

// 图片代理
app.get('/api/image-proxy', async (req, res) => {
    const imageUrl = req.query.url;
    if (!imageUrl) {
        return res.status(400).json({ error: '缺少图片URL参数' });
    }
    let parsedUrl;
    try {
        parsedUrl = new URL(imageUrl);
    } catch {
        return res.status(400).json({ error: '无效的图片 URL' });
    }
    const allowedImageHosts = new Set(['media.forgecdn.net', 'cdn-raw.modrinth.com', 'feed-the-beast.com']);
    if (parsedUrl.protocol !== 'https:' || !allowedImageHosts.has(parsedUrl.hostname.toLowerCase())) {
        return res.status(400).json({ error: '不支持的图片来源' });
    }
    try {
        const response = await axios({
            method: 'get',
            url: imageUrl,
            responseType: 'stream',
            headers: {
                'User-Agent': 'Mozilla/5.0',
                'Referer': 'https://www.curseforge.com/',
                'Accept': 'image/webp,image/apng,image/*,*/*;q=0.8'
            },
            timeout: 10000
        });
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.setHeader('Content-Type', response.headers['content-type']);
        response.data.pipe(res);
    } catch (error) {
        console.error('图片代理失败:', imageUrl, error.message);
        res.redirect('/img/default-modpack.png');
    }
});

// 文件上传接口
app.post('/api/upload-url', limitUploads, async (req, res) => {
    try {
        const { supabaseAdmin, storageBucket } = require('./db');
        const fileName = String(req.body?.fileName || '').trim();
        const fileSize = Number(req.body?.fileSize);
        const extension = fileName.match(/\.(zip|rar|7z)$/i)?.[1]?.toLowerCase();
        if (!extension) return res.status(400).json({ error: '只支持 ZIP、RAR 或 7Z 文件。' });
        if (!Number.isSafeInteger(fileSize) || fileSize <= 0 || fileSize > 50 * 1024 * 1024) {
            return res.status(400).json({ error: '文件大小必须大于 0，且不能超过 50 MB。' });
        }
        if (!process.env.SUPABASE_SERVICE_KEY || !process.env.SUPABASE_ANON_KEY) {
            return res.status(503).json({ error: '服务器尚未配置 Supabase 上传密钥。' });
        }

        const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120) || `translation.${extension}`;
        const objectPath = `uploads/${Date.now()}_${crypto.randomUUID()}_${safeName}`;
        const bucket = storageBucket || 'modpacks';
        const { data, error } = await supabaseAdmin.storage.from(bucket).createSignedUploadUrl(objectPath);
        if (error) throw error;
        const { data: publicUrlData } = supabaseAdmin.storage.from(bucket).getPublicUrl(data.path);
        const contentType = extension === 'zip' ? 'application/zip'
            : extension === 'rar' ? 'application/vnd.rar'
                : 'application/x-7z-compressed';

        res.json({
            signedUrl: data.signedUrl,
            publicUrl: publicUrlData.publicUrl,
            path: data.path,
            anonKey: process.env.SUPABASE_ANON_KEY,
            contentType
        });
    } catch (error) {
        console.error('创建投稿文件上传地址失败:', error);
        res.status(500).json({ error: '无法创建 Supabase Storage 上传地址。请稍后重试。' });
    }
});

app.post('/api/upload', limitUploads, upload.single('file'), async (req, res) => {
    try {
        const { supabaseAdmin, storageBucket } = require('./db');
        
        if (!req.file) {
            return res.status(400).json({ error: '没有上传文件' });
        }
        
        const file = req.file;
        const fileName = file.originalname;
        
        let mimeType = 'application/octet-stream';
        const ext = fileName.split('.').pop().toLowerCase();
        switch (ext) {
            case 'zip': mimeType = 'application/zip'; break;
            case 'rar': mimeType = 'application/vnd.rar'; break;
            case '7z': mimeType = 'application/x-7z-compressed'; break;
        }
        
        console.log(`上传文件: ${fileName}, 类型: ${mimeType}, 大小: ${file.size} bytes`);
        
        const timestamp = Date.now();
        const safeFileName = `${timestamp}_${fileName.replace(/[^a-zA-Z0-9.-]/g, '_')}`;
        const filePath = `uploads/${safeFileName}`;
        
        const { data, error } = await supabaseAdmin.storage
            .from(storageBucket || 'modpacks')
            .upload(filePath, file.buffer, {
                contentType: mimeType,
                cacheControl: '3600',
                upsert: false
            });
        
        if (error) throw error;
        
        const { data: urlData } = supabaseAdmin.storage
            .from(storageBucket || 'modpacks')
            .getPublicUrl(data.path);
        
        console.log(`文件上传成功: ${urlData.publicUrl}`);
        
        res.json({
            success: true,
            url: urlData.publicUrl,
            path: data.path,
            fileName: fileName,
            fileSize: file.size
        });
    } catch (error) {
        console.error('上传失败:', error);
        res.status(500).json({ error: error.message });
    }
});

// SPA 回退路由
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '../client/index.html'));
});

app.listen(PORT, () => {
    console.log(`服务器运行在 http://localhost:${PORT}`);
});

app.use((error, req, res, next) => {
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ error: '文件不能超过 10 MB' });
    }
    if (error) return res.status(400).json({ error: error.message || '请求处理失败' });
    next();
});
