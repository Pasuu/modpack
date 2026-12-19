const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { supabase, supabaseAdmin, storageBucket } = require('../db');
const axios = require('axios'); // 直接引入，不要用 let 声明
const { requireAdmin, requireSuperAdmin } = require('./admin-auth');

// 中间件：验证管理员 token
const verifyAdmin = requireAdmin;

function packSourceUrl(pack) {
    const links = pack.link && typeof pack.link === 'object' ? pack.link : {};
    const directUrl = value => {
        if (typeof value !== 'string' || !value.trim()) return '';
        try {
            const url = new URL(value);
            return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
        } catch { return ''; }
    };
    const candidates = [
        directUrl(links.publish),
        directUrl(links.curseforge) || (links.curseforge ? `https://www.curseforge.com/minecraft/modpacks/${encodeURIComponent(links.curseforge)}` : ''),
        directUrl(links.modrinth) || (links.modrinth ? `https://modrinth.com/modpack/${encodeURIComponent(links.modrinth)}` : ''),
        directUrl(links.ftb) || (links.ftb ? `https://www.feed-the-beast.com/modpacks/${encodeURIComponent(links.ftb)}` : ''),
        directUrl(links.mcmod) || (links.mcmod ? `https://www.mcmod.cn/modpack/${encodeURIComponent(links.mcmod)}.html` : ''),
        directUrl(links.github) || (links.github ? `https://github.com/${String(links.github).replace(/^\/+|\/+$/g, '')}` : ''),
        directUrl(links.bilibili) || (links.bilibili ? `https://space.bilibili.com/${encodeURIComponent(links.bilibili)}` : ''),
        directUrl(links.bilibilidwred) || (links.bilibilidwred ? `https://www.bilibili.com/read/${encodeURIComponent(links.bilibilidwred)}` : ''),
        directUrl(links.bilibilidwyellow) || (links.bilibilidwyellow ? `https://www.bilibili.com/read/${encodeURIComponent(links.bilibilidwyellow)}` : ''),
        directUrl(links.bilibilidwvideo) || (links.bilibilidwvideo ? `https://www.bilibili.com/video/${encodeURIComponent(links.bilibilidwvideo)}` : '')
    ];
    if (pack.upstream_url) candidates.unshift(directUrl(pack.upstream_url));
    if (!candidates.some(Boolean)) {
        for (const [key, value] of Object.entries(links)) {
            if (['download', 'tags', 'CFPAOrg', 'anyijun', 'gtnh', 'VM0'].includes(key)) continue;
            const url = directUrl(value);
            if (url) candidates.push(url);
        }
    }
    return candidates.find(Boolean) || '';
}

const HISTORY_FIELD_LABELS = {
    name: '整合包名称', img: '封面图片', i18version: '汉化版本', gversion: '游戏版本',
    i18team: '汉化团队', isdownload: '托管状态', tags: '标签', link: '链接资料',
    upstream_version: '原整合包版本', upstream_url: '原包来源', upstream_updated_at: '原包更新时间',
    last_checked_at: '巡查时间', last_checked_by: '巡查人', translation_status: '汉化跟进状态',
    translation_updated_at: '汉化跟进时间', translation_updated_version: '已跟进汉化版本', translation_updated_by: '汉化跟进人'
};

function stableJson(value) {
    if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
    if (value && typeof value === 'object') {
        return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
    }
    return JSON.stringify(value);
}

function changedPackFields(before, after) {
    return Object.keys(HISTORY_FIELD_LABELS)
        .filter(key => stableJson(before?.[key]) !== stableJson(after?.[key]))
        .map(key => HISTORY_FIELD_LABELS[key]);
}

async function writePackHistory({ modpackId, action, actor, before = null, after = null, targetChangeId = null, undoBlockedReason = null }) {
    try {
        const { error } = await supabaseAdmin.from('modpack_change_log').insert([{
            modpack_id: String(modpackId), action, actor: actor || 'admin',
            snapshot_before: before, snapshot_after: after, target_change_id: targetChangeId,
            undo_blocked_reason: undoBlockedReason
        }]);
        if (error) throw error;
        return true;
    } catch (error) {
        console.error('写入整合包修改记录失败:', error);
        return false;
    }
}

function managedStoragePath(value) {
    if (typeof value !== 'string' || !value.trim() || !process.env.SUPABASE_URL) return '';
    try {
        const url = new URL(value);
        const project = new URL(process.env.SUPABASE_URL);
        const prefix = `/storage/v1/object/public/${encodeURIComponent(storageBucket)}/`;
        if (url.origin !== project.origin || !url.pathname.startsWith(prefix)) return '';
        const objectPath = decodeURIComponent(url.pathname.slice(prefix.length));
        const segments = objectPath.split('/');
        if (!objectPath.startsWith('uploads/') || objectPath.includes('\\') || /[\u0000-\u001f]/.test(objectPath)) return '';
        if (segments.some(segment => !segment || segment === '.' || segment === '..')) return '';
        return objectPath;
    } catch { return ''; }
}

function releaseFileName(value) {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
        const url = new URL(value);
        return decodeURIComponent(url.pathname.split('/').pop() || '').slice(0, 240);
    } catch { return value.split('/').pop().split('?')[0].slice(0, 240); }
}

async function recordTranslationRelease({ modpack, actor, notes = '', fileName = '', fileSize = null }) {
    const download = modpack?.link?.download || '';
    const parsedSize = fileSize === '' || fileSize == null ? null : Number(fileSize);
    try {
        const { error } = await supabaseAdmin.from('modpack_translation_releases').insert([{
            modpack_id: String(modpack.id),
            version: String(modpack.i18version || '').trim(),
            file_name: String(fileName || releaseFileName(download)).trim().slice(0, 240),
            file_size: Number.isSafeInteger(parsedSize) && parsedSize >= 0 ? parsedSize : null,
            release_notes: String(notes || '').trim().slice(0, 1200),
            has_hosted_file: Boolean(managedStoragePath(download)),
            created_by: actor || 'admin'
        }]);
        if (error) throw error;
        return true;
    } catch (error) {
        console.error('写入汉化版本记录失败:', error);
        return false;
    }
}

// ========== 统计接口 ==========
router.get('/stats', verifyAdmin, async (req, res) => {
    try {
        const { count: total } = await supabase
            .from('modpacks')
            .select('*', { count: 'exact', head: true });
        
        const { count: pending } = await supabase
            .from('modpack_submissions')
            .select('*', { count: 'exact', head: true })
            .eq('status', 'pending');
        
        const { count: approved } = await supabase
            .from('modpack_submissions')
            .select('*', { count: 'exact', head: true })
            .eq('status', 'approved');
        
        const { count: rejected } = await supabase
            .from('modpack_submissions')
            .select('*', { count: 'exact', head: true })
            .eq('status', 'rejected');
        
        res.json({ 
            total: total || 0, 
            pending: pending || 0, 
            approved: approved || 0, 
            rejected: rejected || 0 
        });
    } catch (error) {
        console.error('获取统计失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.get('/analytics/visits', verifyAdmin, async (req, res) => {
    try {
        if (!process.env.SUPABASE_SERVICE_KEY) {
            return res.status(503).json({ error: '访问统计尚未配置服务器端 Supabase Service Key。' });
        }
        const now = new Date();
        const today = now.toISOString().slice(0, 10);
        const utcDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
        const shiftDate = days => {
            const value = new Date(utcDay);
            value.setUTCDate(value.getUTCDate() - days);
            return value.toISOString().slice(0, 10);
        };
        const [totalsResult, dailyResult] = await Promise.all([
            supabaseAdmin.from('site_page_view_totals')
                .select('page_path, total_views')
                .order('total_views', { ascending: false }),
            supabaseAdmin.from('site_daily_page_views')
                .select('view_date, page_path, view_count')
                .gte('view_date', shiftDate(29))
                .lte('view_date', today)
                .order('view_date', { ascending: true })
        ]);
        if (totalsResult.error) throw totalsResult.error;
        if (dailyResult.error) throw dailyResult.error;

        const totals = totalsResult.data || [];
        const daily = dailyResult.data || [];
        const sumViews = rows => rows.reduce((sum, row) => sum + Number(row.view_count || 0), 0);
        const dailyMap = new Map();
        for (const row of daily) {
            dailyMap.set(row.view_date, (dailyMap.get(row.view_date) || 0) + Number(row.view_count || 0));
        }
        const chart = [];
        for (let offset = 29; offset >= 0; offset--) {
            const date = shiftDate(offset);
            chart.push({ date, views: dailyMap.get(date) || 0 });
        }

        res.json({
            totalViews: totals.reduce((sum, row) => sum + Number(row.total_views || 0), 0),
            todayViews: sumViews(daily.filter(row => row.view_date === today)),
            last7Days: sumViews(daily.filter(row => row.view_date >= shiftDate(6))),
            last30Days: sumViews(daily),
            chart,
            topPages: totals.slice(0, 10).map(row => ({ path: row.page_path, views: Number(row.total_views || 0) }))
        });
    } catch (error) {
        console.error('获取网站访问统计失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.post('/storage/upload-url', verifyAdmin, requireSuperAdmin, async (req, res) => {
    try {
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
        const { data, error } = await supabaseAdmin.storage.from(storageBucket).createSignedUploadUrl(objectPath);
        if (error) throw error;
        const { data: publicUrlData } = supabaseAdmin.storage.from(storageBucket).getPublicUrl(data.path);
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
        console.error('创建托管文件上传地址失败:', error);
        res.status(500).json({ error: '无法创建 Supabase Storage 上传地址。请检查 Bucket 和服务器端密钥配置。' });
    }
});

router.get('/storage/usage', verifyAdmin, requireSuperAdmin, async (req, res) => {
    try {
        if (!process.env.SUPABASE_SERVICE_KEY) {
            return res.status(503).json({ error: '空间统计需要服务器端 Supabase Service Key。' });
        }
        const { data, error } = await supabaseAdmin.rpc('get_admin_storage_usage');
        if (error) throw error;
        const usage = typeof data === 'string' ? JSON.parse(data) : (data || {});
        const quota = (name, fallback) => {
            const parsed = Number(process.env[name]);
            return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
        };
        const metric = (usedValue, quotaValue) => {
            const usedBytes = Math.max(0, Number(usedValue) || 0);
            return {
                usedBytes,
                quotaBytes: quotaValue,
                remainingBytes: Math.max(0, quotaValue - usedBytes),
                percent: quotaValue ? Math.round(usedBytes / quotaValue * 1000) / 10 : 0,
                overQuota: usedBytes > quotaValue
            };
        };
        const databaseQuotaBytes = quota('SUPABASE_DATABASE_QUOTA_BYTES', 500_000_000);
        const storageQuotaBytes = quota('SUPABASE_STORAGE_QUOTA_BYTES', 1_000_000_000);
        res.json({
            snapshotAt: new Date().toISOString(),
            database: metric(usage.database_bytes, databaseQuotaBytes),
            storage: metric(usage.storage_bytes, storageQuotaBytes),
            objectCount: Number(usage.object_count) || 0,
            buckets: Array.isArray(usage.buckets) ? usage.buckets : [],
            quotaSource: 'environment-or-free-plan-default'
        });
    } catch (error) {
        console.error('获取数据库空间用量失败:', error);
        res.status(503).json({ error: '空间统计暂时不可用。请确认已在 Supabase 执行 add-storage-usage.sql。' });
    }
});

// ========== CurseForge 图片获取接口 ==========
router.get('/community/comments', verifyAdmin, async (req, res) => {
    try {
        const status = req.query.status || 'pending';
        let query = supabaseAdmin.from('modpack_comments').select('*').order('created_at', { ascending: false });
        if (status !== 'all') query = query.eq('status', status);
        const { data, error } = await query;
        if (error) throw error;
        const packIds = [...new Set((data || []).map(row => String(row.modpack_id)))];
        const { data: packs, error: packsError } = packIds.length
            ? await supabaseAdmin.from('modpacks').select('id, name').in('id', packIds)
            : { data: [], error: null };
        if (packsError) throw packsError;
        const packNames = new Map((packs || []).map(pack => [String(pack.id), pack.name]));
        res.json((data || []).map(row => ({ ...row, pack_name: packNames.get(String(row.modpack_id)) || '已删除的整合包' })));
    } catch (error) {
        console.error('加载评论审核队列失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.put('/community/comments/:id', verifyAdmin, requireSuperAdmin, async (req, res) => {
    try {
        const status = req.body?.status;
        if (!['approved', 'rejected'].includes(status)) return res.status(400).json({ error: '审核状态无效。' });
        const { data, error } = await supabaseAdmin
            .from('modpack_comments')
            .update({ status, reviewed_at: new Date().toISOString(), reviewed_by: req.adminUser.username })
            .eq('id', req.params.id)
            .eq('status', 'pending')
            .select('id')
            .maybeSingle();
        if (error) throw error;
        if (!data) return res.status(409).json({ error: '这条评论已被其他管理员处理。' });
        res.json({ success: true });
    } catch (error) {
        console.error('审核评论失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.get('/community/issue-reports', verifyAdmin, async (req, res) => {
    try {
        const status = req.query.status || 'pending';
        let query = supabaseAdmin.from('modpack_issue_reports').select('*').order('created_at', { ascending: false });
        if (status !== 'all') query = query.eq('status', status);
        const { data, error } = await query;
        if (error) throw error;
        const packIds = [...new Set((data || []).map(row => String(row.modpack_id)))];
        const { data: packs, error: packsError } = packIds.length
            ? await supabaseAdmin.from('modpacks').select('id, name').in('id', packIds)
            : { data: [], error: null };
        if (packsError) throw packsError;
        const packNames = new Map((packs || []).map(pack => [String(pack.id), pack.name]));
        res.json((data || []).map(row => ({ ...row, pack_name: packNames.get(String(row.modpack_id)) || '已删除的整合包' })));
    } catch (error) {
        console.error('加载问题反馈失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.put('/community/issue-reports/:id', verifyAdmin, requireSuperAdmin, async (req, res) => {
    try {
        const status = req.body?.status;
        if (!['resolved', 'rejected'].includes(status)) return res.status(400).json({ error: '处理状态无效。' });
        const adminNotes = String(req.body?.admin_notes || '').trim().slice(0, 1000);
        const { data, error } = await supabaseAdmin
            .from('modpack_issue_reports')
            .update({ status, admin_notes: adminNotes, reviewed_at: new Date().toISOString(), reviewed_by: req.adminUser.username })
            .eq('id', req.params.id)
            .eq('status', 'pending')
            .select('id, status')
            .maybeSingle();
        if (error) throw error;
        if (!data) return res.status(409).json({ error: '这条反馈已被其他管理员处理。' });
        res.json({ success: true, data });
    } catch (error) {
        console.error('处理问题反馈失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.get('/community/compatibility-reports', verifyAdmin, async (req, res) => {
    try {
        const status = req.query.status || 'pending';
        let query = supabaseAdmin.from('modpack_compatibility_reports').select('*').order('created_at', { ascending: false });
        if (status !== 'all') query = query.eq('status', status);
        const { data, error } = await query;
        if (error) throw error;
        const packIds = [...new Set((data || []).map(row => String(row.modpack_id)))];
        const { data: packs, error: packsError } = packIds.length
            ? await supabaseAdmin.from('modpacks').select('id, name').in('id', packIds)
            : { data: [], error: null };
        if (packsError) throw packsError;
        const packNames = new Map((packs || []).map(pack => [String(pack.id), pack.name]));
        res.json((data || []).map(row => ({ ...row, pack_name: packNames.get(String(row.modpack_id)) || '已删除的整合包' })));
    } catch (error) {
        console.error('加载玩家实测反馈失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.put('/community/compatibility-reports/:id', verifyAdmin, requireSuperAdmin, async (req, res) => {
    try {
        const status = req.body?.status;
        if (!['approved', 'rejected'].includes(status)) return res.status(400).json({ error: '审核状态无效。' });
        const { data, error } = await supabaseAdmin
            .from('modpack_compatibility_reports')
            .update({ status, reviewed_at: new Date().toISOString(), reviewed_by: req.adminUser.username })
            .eq('id', req.params.id)
            .eq('status', 'pending')
            .select('id, status')
            .maybeSingle();
        if (error) throw error;
        if (!data) return res.status(409).json({ error: '这条实测反馈已被其他管理员处理。' });
        res.json({ success: true, data });
    } catch (error) {
        console.error('审核玩家实测反馈失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.get('/community/update-reports', verifyAdmin, async (req, res) => {
    try {
        const status = req.query.status || 'pending';
        let query = supabaseAdmin.from('modpack_update_reports').select('*').order('created_at', { ascending: false });
        if (status !== 'all') query = query.eq('status', status);
        const { data, error } = await query;
        if (error) throw error;
        const packIds = [...new Set((data || []).map(row => String(row.modpack_id)))];
        const { data: packs, error: packsError } = packIds.length
            ? await supabaseAdmin.from('modpacks').select('id, name').in('id', packIds)
            : { data: [], error: null };
        if (packsError) throw packsError;
        const packNames = new Map((packs || []).map(pack => [String(pack.id), pack.name]));
        res.json((data || []).map(row => ({ ...row, pack_name: packNames.get(String(row.modpack_id)) || '已删除的整合包' })));
    } catch (error) {
        console.error('加载更新提醒队列失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.put('/community/update-reports/:id/approve', verifyAdmin, requireSuperAdmin, async (req, res) => {
    try {
        const { error } = await supabaseAdmin.rpc('approve_modpack_update_report', {
            p_report_id: req.params.id,
            p_reviewer: req.adminUser.username
        });
        if (error) {
            const conflict = /no longer pending|not found/i.test(error.message || '');
            return res.status(conflict ? 409 : 500).json({ error: error.message });
        }
        res.json({ success: true, message: '已核实，整合包页面的原包更新信息已更新。' });
    } catch (error) {
        console.error('通过更新提醒失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.put('/community/update-reports/:id/reject', verifyAdmin, requireSuperAdmin, async (req, res) => {
    try {
        const adminNotes = String(req.body?.reason || '').trim().slice(0, 1000);
        const { data, error } = await supabaseAdmin
            .from('modpack_update_reports')
            .update({ status: 'rejected', admin_notes: adminNotes, reviewed_at: new Date().toISOString(), reviewed_by: req.adminUser.username })
            .eq('id', req.params.id)
            .eq('status', 'pending')
            .select('id')
            .maybeSingle();
        if (error) throw error;
        if (!data) return res.status(409).json({ error: '这条更新提醒已被其他管理员处理。' });
        res.json({ success: true });
    } catch (error) {
        console.error('拒绝更新提醒失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.get('/community/patrol', verifyAdmin, async (req, res) => {
    try {
        const { data, error } = await supabaseAdmin
            .from('modpacks')
            .select('id, name, gversion, i18team, i18version, link, upstream_version, upstream_url, upstream_updated_at, last_checked_at, last_checked_by, translation_status, translation_updated_at, translation_updated_version, translation_updated_by')
            .order('last_checked_at', { ascending: true, nullsFirst: true })
            .order('name', { ascending: true })
            .limit(1000);
        if (error) throw error;
        res.json((data || []).map(pack => ({ ...pack, source_url: packSourceUrl(pack) })));
    } catch (error) {
        console.error('加载巡查清单失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.put('/community/patrol/:id/checked', verifyAdmin, requireSuperAdmin, async (req, res) => {
    try {
        const { data: before, error: beforeError } = await supabaseAdmin
            .from('modpacks').select('*').eq('id', req.params.id).maybeSingle();
        if (beforeError) throw beforeError;
        if (!before) return res.status(404).json({ error: '没有找到这个整合包。' });
        const { data, error } = await supabaseAdmin
            .from('modpacks')
            .update({ last_checked_at: new Date().toISOString(), last_checked_by: req.adminUser.username })
            .eq('id', req.params.id)
            .select()
            .maybeSingle();
        if (error) throw error;
        if (!data) return res.status(404).json({ error: '没有找到这个整合包。' });
        const historySaved = await writePackHistory({ modpackId: data.id, action: 'update', actor: req.adminUser.username, before, after: data });
        res.json({ success: true, data, historySaved });
    } catch (error) {
        console.error('更新巡查时间失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.put('/community/patrol/:id/translation-current', verifyAdmin, requireSuperAdmin, async (req, res) => {
    try {
        const { data: pack, error: packError } = await supabaseAdmin
            .from('modpacks')
            .select('*')
            .eq('id', req.params.id)
            .maybeSingle();
        if (packError) throw packError;
        if (!pack) return res.status(404).json({ error: '没有找到这个整合包。' });
        const { data, error } = await supabaseAdmin
            .from('modpacks')
            .update({
                translation_status: 'current',
                translation_updated_at: new Date().toISOString(),
                translation_updated_version: pack.i18version || '',
                translation_updated_by: req.adminUser.username
            })
            .eq('id', req.params.id)
            .select()
            .maybeSingle();
        if (error) throw error;
        const historySaved = await writePackHistory({ modpackId: data.id, action: 'update', actor: req.adminUser.username, before: pack, after: data });
        res.json({ success: true, data, historySaved });
    } catch (error) {
        console.error('标记汉化已跟进失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.get('/modpacks/history', verifyAdmin, requireSuperAdmin, async (req, res) => {
    try {
        const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit, 10) || 100));
        const { data, error } = await supabaseAdmin
            .from('modpack_change_log')
            .select('id, modpack_id, action, actor, snapshot_before, snapshot_after, target_change_id, undone_at, undone_by, undo_blocked_reason, created_at')
            .order('created_at', { ascending: false })
            .limit(limit);
        if (error) throw error;
        res.json((data || []).map(row => ({
            id: row.id,
            modpack_id: row.modpack_id,
            pack_name: row.snapshot_after?.name || row.snapshot_before?.name || '已删除的整合包',
            action: row.action,
            actor: row.actor,
            created_at: row.created_at,
            undone_at: row.undone_at,
            undone_by: row.undone_by,
            undo_blocked_reason: row.undo_blocked_reason,
            target_change_id: row.target_change_id,
            changed_fields: changedPackFields(row.snapshot_before, row.snapshot_after)
        })));
    } catch (error) {
        console.error('加载整合包修改记录失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.post('/modpacks/history/:changeId/undo', verifyAdmin, requireSuperAdmin, async (req, res) => {
    try {
        const { data: change, error: changeError } = await supabaseAdmin
            .from('modpack_change_log')
            .select('*')
            .eq('id', req.params.changeId)
            .maybeSingle();
        if (changeError) throw changeError;
        if (!change) return res.status(404).json({ error: '没有找到这条修改记录。' });
        if (!['insert', 'update', 'delete'].includes(change.action)) return res.status(400).json({ error: '这条记录不能撤销。' });
        if (change.undone_at) return res.status(409).json({ error: '这条修改已经撤销。' });
        if (change.undo_blocked_reason) return res.status(409).json({ error: change.undo_blocked_reason });

        const { data: newer, error: newerError } = await supabaseAdmin
            .from('modpack_change_log')
            .select('id')
            .eq('modpack_id', change.modpack_id)
            .gt('created_at', change.created_at)
            .neq('action', 'undo')
            .is('undone_at', null)
            .limit(1);
        if (newerError) throw newerError;
        if (newer?.length) return res.status(409).json({ error: '这个整合包之后还有修改，请先从最新记录开始撤销。' });

        const { data: current, error: currentError } = await supabaseAdmin
            .from('modpacks').select('*').eq('id', change.modpack_id).maybeSingle();
        if (currentError) throw currentError;

        let restored = null;
        if (change.action === 'update') {
            if (!current || !change.snapshot_before) return res.status(409).json({ error: '当前整合包状态已变化，不能安全撤销。' });
            const fields = ['name', 'img', 'i18version', 'gversion', 'i18team', 'isdownload', 'tags', 'link', 'upstream_version', 'upstream_url', 'upstream_updated_at', 'last_checked_at', 'last_checked_by', 'translation_status', 'translation_updated_at', 'translation_updated_version', 'translation_updated_by'];
            const values = Object.fromEntries(fields.map(key => [key, change.snapshot_before[key]]));
            const { data, error } = await supabaseAdmin.from('modpacks').update(values).eq('id', change.modpack_id).select().single();
            if (error) throw error;
            restored = data;
        } else if (change.action === 'insert') {
            if (!current) return res.status(409).json({ error: '这个整合包已经不存在，无法撤销新增。' });
            const { error } = await supabaseAdmin.from('modpacks').delete().eq('id', change.modpack_id);
            if (error) throw error;
        } else {
            if (current || !change.snapshot_before) return res.status(409).json({ error: '整合包已重新创建或记录不完整，不能安全恢复。' });
            const { data, error } = await supabaseAdmin.from('modpacks').insert([change.snapshot_before]).select().single();
            if (error) throw error;
            restored = data;
        }

        const { data: marked, error: markError } = await supabaseAdmin
            .from('modpack_change_log')
            .update({ undone_at: new Date().toISOString(), undone_by: req.adminUser.username })
            .eq('id', change.id)
            .is('undone_at', null)
            .select('id')
            .maybeSingle();
        if (markError) throw markError;
        if (!marked) return res.status(409).json({ error: '这条记录刚刚已被撤销。' });
        const historySaved = await writePackHistory({
            modpackId: change.modpack_id,
            action: 'undo',
            actor: req.adminUser.username,
            before: current,
            after: restored,
            targetChangeId: change.id
        });
        res.json({ success: true, historySaved, hostedFilesRetained: true });
    } catch (error) {
        console.error('撤销整合包修改失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.get('/backup/export', verifyAdmin, requireSuperAdmin, async (req, res) => {
    try {
        if (!process.env.SUPABASE_SERVICE_KEY) {
            return res.status(503).json({ error: '导出需要配置服务器端 Supabase Service Key。' });
        }
        const fields = 'id, name, img, i18version, gversion, i18team, isdownload, tags, link, upstream_version, upstream_url, upstream_updated_at, last_checked_at, translation_status, translation_updated_at, translation_updated_version';
        const { data: modpacks, error: packsError } = await supabaseAdmin
            .from('modpacks')
            .select(fields)
            .order('name', { ascending: true });
        if (packsError) throw packsError;
        const translationReleases = [];
        for (let offset = 0; offset < 20000; offset += 1000) {
            const { data, error } = await supabaseAdmin
                .from('modpack_translation_releases')
                .select('modpack_id, version, file_name, file_size, release_notes, has_hosted_file, created_at')
                .order('created_at', { ascending: true })
                .range(offset, offset + 999);
            if (error) throw error;
            translationReleases.push(...(data || []));
            if ((data || []).length < 1000) break;
        }

        const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'modpacks';
        const storageFiles = [];
        for (let offset = 0; offset < 20000; offset += 1000) {
            const { data, error } = await supabaseAdmin.storage.from(bucket).list('uploads', {
                limit: 1000, offset, sortBy: { column: 'name', order: 'asc' }
            });
            if (error) throw error;
            const page = data || [];
            storageFiles.push(...page.filter(file => file.id).map(file => ({
                path: `uploads/${file.name}`,
                name: file.name,
                created_at: file.created_at || null,
                updated_at: file.updated_at || null,
                size: file.metadata?.size ?? null,
                mimetype: file.metadata?.mimetype || null
            })));
            if (page.length < 1000) break;
        }
        res.setHeader('Content-Disposition', 'attachment; filename="modpack-hub-backup.json"');
        res.json({
            format: 'modpack-hub-backup-v1',
            exported_at: new Date().toISOString(),
            includes: ['整合包公开资料', '汉化版本记录（不含旧文件链接）', 'Supabase Storage 托管文件清单（不含文件本体）'],
            excludes: ['投稿者邮箱和联系方式', '评论、实测和社区举报内容'],
            storage_bucket: bucket,
            modpacks: modpacks || [],
            translation_releases: translationReleases || [],
            storage_files: storageFiles
        });
    } catch (error) {
        console.error('导出整合包备份失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.get('/curseforge/image/:id', verifyAdmin, async (req, res) => {
    try {
        const curseforgeId = req.params.id;
        const pageUrl = `https://www.curseforge.com/minecraft/modpacks/${curseforgeId}`;
        
        console.log('正在获取 CurseForge 页面:', pageUrl);
        
        // 添加请求头模拟真实浏览器
        const response = await axios.get(pageUrl, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
                'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
                'Accept-Encoding': 'gzip, deflate, br',
                'Connection': 'keep-alive',
                'Upgrade-Insecure-Requests': '1'
            },
            timeout: 15000,
            maxRedirects: 5
        });
        
        const html = response.data;
        let imageUrl = null;
        
        // 多种匹配模式
        const patterns = [
            /<meta[^>]*property="og:image"[^>]*content="([^"]+)"/i,
            /<meta[^>]*name="twitter:image"[^>]*content="([^"]+)"/i,
            /<img[^>]*class="[^"]*avatar[^"]*"[^>]*src="([^"]+)"/i,
            /<img[^>]*id="row-image"[^>]*src="([^"]+)"/i,
            /https:\/\/media\.forgecdn\.net\/avatars\/[^"'\s>]+\.(png|jpg|jpeg|webp)/i
        ];
        
        for (const pattern of patterns) {
            const match = html.match(pattern);
            if (match) {
                imageUrl = match[1] || match[0];
                console.log('匹配到图片:', imageUrl);
                break;
            }
        }
        
        if (imageUrl) {
            // 清理 URL
            imageUrl = imageUrl.split('?')[0];
            // 如果是缩略图，转换为大图
            if (imageUrl.includes('/thumbnails/')) {
                imageUrl = imageUrl.replace(/\/thumbnails\/[^/]+\/\d+\/\d+/, '');
            }
            // 确保使用 https
            if (imageUrl.startsWith('//')) {
                imageUrl = 'https:' + imageUrl;
            }
            
            console.log('最终图片 URL:', imageUrl);
            res.json({ 
                success: true, 
                imageUrl: imageUrl
            });
        } else {
            console.log('未找到图片');
            res.status(404).json({ 
                success: false, 
                error: '未找到图片，请手动复制',
                tip: '在 CurseForge 页面右键点击图片 → "复制图片地址"'
            });
        }
    } catch (error) {
        console.error('获取 CurseForge 图片失败:', error.message);
        res.status(500).json({ 
            success: false,
            error: error.message,
            tip: '请手动从 CurseForge 页面复制图片链接'
        });
    }
});

// ========== 提交记录接口 ==========

// 获取所有提交记录
router.get('/submissions/all', verifyAdmin, async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('modpack_submissions')
            .select('*')
            .order('created_at', { ascending: false });
        
        if (error) throw error;
        res.json(data || []);
    } catch (error) {
        console.error('获取所有提交记录失败:', error);
        res.status(500).json({ error: error.message });
    }
});

// 获取指定状态的提交记录
router.get('/submissions', verifyAdmin, async (req, res) => {
    try {
        const { status } = req.query;
        let query = supabase.from('modpack_submissions').select('*');
        
        if (status && status !== 'all' && status !== 'undefined') {
            query = query.eq('status', status);
        }
        
        const { data, error } = await query.order('created_at', { ascending: false });
        
        if (error) throw error;
        res.json(data || []);
    } catch (error) {
        console.error('获取提交记录失败:', error);
        res.status(500).json({ error: error.message });
    }
});

// 获取单个提交详情
router.get('/submissions/:id', verifyAdmin, async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('modpack_submissions')
            .select('*')
            .eq('id', req.params.id)
            .single();
        
        if (error) throw error;
        res.json(data);
    } catch (error) {
        console.error('获取提交详情失败:', error);
        res.status(500).json({ error: error.message });
    }
});

// 通过审核
router.put('/submissions/:id/approve', verifyAdmin, requireSuperAdmin, async (req, res) => {
    try {
        const { data: existingSubmission, error: fetchError } = await supabase
            .from('modpack_submissions')
            .select('*')
            .eq('id', req.params.id)
            .single();
        
        if (fetchError) throw fetchError;
        
        if (!existingSubmission) {
            return res.status(404).json({ error: '提交记录不存在' });
        }
        if (existingSubmission.status !== 'pending') {
            return res.status(409).json({ error: '该提交已经审核，不能重复通过' });
        }

        // 先用条件更新“认领”待审核记录，防止两个管理员同时通过同一份提交。
        const { data: claimedRows, error: claimError } = await supabase
            .from('modpack_submissions')
            .update({
                status: 'approved',
                reviewed_at: new Date().toISOString(),
                reviewed_by: req.adminUser.username
            })
            .eq('id', req.params.id)
            .eq('status', 'pending')
            .select();
        if (claimError) throw claimError;
        if (!claimedRows?.length) {
            return res.status(409).json({ error: '该提交已被其他管理员审核' });
        }
        const submission = claimedRows[0];
        
        const modpackData = {
            name: submission.name,
            img: submission.image_url || '',
            i18version: submission.i18n_version,
            gversion: submission.game_version,
            i18team: submission.i18n_team,
            isdownload: !!submission.download_url,
            tags: submission.tags || '',
            link: {
                tags: submission.tags || '',
                download: submission.download_url || '',
                curseforge: extractCurseforgeId(submission.curseforge_url),
                modrinth: extractModrinthSlug(submission.modrinth_url),
                mcmod: extractMcmodId(submission.mcmod_url),
                github: extractGithubPath(submission.github_url),
                bilibili: extractBilibiliUid(submission.bilibili_url),
                publish: submission.other_url || ''
            }
        };
        
        const { data: insertedModpack, error: insertError } = await supabase
            .from('modpacks')
            .insert([modpackData])
            .select()
            .single();
        
        if (insertError) {
            // Supabase 的两张表不能在这里使用跨表事务；插入失败时恢复待审核状态，避免“已通过但未发布”。
            await supabase.from('modpack_submissions').update({
                status: 'pending', reviewed_at: null, reviewed_by: null
            }).eq('id', req.params.id).eq('status', 'approved');
            throw insertError;
        }

        const releaseSaved = await recordTranslationRelease({
            modpack: insertedModpack,
            actor: req.adminUser.username,
            notes: submission.description,
            fileName: submission.file_name,
            fileSize: submission.file_size
        });
        res.json({ success: true, releaseSaved, message: '审核通过，已添加到整合包列表' });
    } catch (error) {
        console.error('审核通过失败:', error);
        res.status(500).json({ error: error.message });
    }
});

// 拒绝审核
router.put('/submissions/:id/reject', verifyAdmin, requireSuperAdmin, async (req, res) => {
    try {
        const { reason } = req.body;
        
        const { error } = await supabase
            .from('modpack_submissions')
            .update({ 
                status: 'rejected', 
                admin_notes: reason || '未说明原因',
                reviewed_at: new Date().toISOString(),
                reviewed_by: 'admin'
            })
            .eq('id', req.params.id);
        
        if (error) throw error;
        
        res.json({ success: true, message: '已拒绝' });
    } catch (error) {
        console.error('拒绝审核失败:', error);
        res.status(500).json({ error: error.message });
    }
});

// ========== 整合包管理接口 ==========

// 添加整合包
router.post('/modpacks', verifyAdmin, requireSuperAdmin, async (req, res) => {
    try {
        const modpack = normalizeModpack(req.body);
        const { data, error } = await supabase
            .from('modpacks')
            .insert([modpack])
            .select()
            .single();
        
        if (error) throw error;
        const historySaved = await writePackHistory({
            modpackId: data.id, action: 'insert', actor: req.adminUser.username, after: data
        });
        const releaseSaved = await recordTranslationRelease({
            modpack: data,
            actor: req.adminUser.username,
            notes: req.body?.release_notes,
            fileName: req.body?.release_file_name,
            fileSize: req.body?.release_file_size
        });
        res.json({ success: true, data, historySaved, releaseSaved });
    } catch (error) {
        console.error('添加整合包失败:', error);
        res.status(500).json({ error: error.message });
    }
});

// 更新整合包
router.put('/modpacks/:id', verifyAdmin, requireSuperAdmin, async (req, res) => {
    try {
        const modpack = normalizeModpack(req.body);
        const { data: before, error: beforeError } = await supabase
            .from('modpacks').select('*').eq('id', req.params.id).maybeSingle();
        if (beforeError) throw beforeError;
        if (!before) return res.status(404).json({ error: '没有找到这个整合包。' });
        const { data, error } = await supabase
            .from('modpacks')
            .update(modpack)
            .eq('id', req.params.id)
            .select()
            .maybeSingle();
        
        if (error) throw error;
        if (!data) return res.status(404).json({ error: '没有找到这个整合包。' });
        const oldDownload = before.link?.download || '';
        const newDownload = data.link?.download || '';
        const releaseChanged = before.i18version !== data.i18version || (newDownload && oldDownload !== newDownload);
        const releaseSaved = releaseChanged ? await recordTranslationRelease({
            modpack: data,
            actor: req.adminUser.username,
            notes: req.body?.release_notes,
            fileName: req.body?.release_file_name,
            fileSize: req.body?.release_file_size
        }) : null;
        const historySaved = await writePackHistory({
            modpackId: data.id,
            action: 'update',
            actor: req.adminUser.username,
            before,
            after: data,
            undoBlockedReason: null
        });
        res.json({
            success: true,
            data,
            historySaved,
            releaseSaved,
            hostedFilesRetained: true
        });
    } catch (error) {
        console.error('更新整合包失败:', error);
        res.status(500).json({ error: error.message });
    }
});

// 删除整合包
router.delete('/modpacks/:id', verifyAdmin, requireSuperAdmin, async (req, res) => {
    try {
        const { data: before, error: beforeError } = await supabase
            .from('modpacks').select('*').eq('id', req.params.id).maybeSingle();
        if (beforeError) throw beforeError;
        if (!before) return res.status(404).json({ error: '没有找到这个整合包。' });
        const { error } = await supabase
            .from('modpacks')
            .delete()
            .eq('id', req.params.id);
        
        if (error) throw error;
        const historySaved = await writePackHistory({
            modpackId: before.id, action: 'delete', actor: req.adminUser.username, before
        });
        res.json({ success: true, historySaved });
    } catch (error) {
        console.error('删除整合包失败:', error);
        res.status(500).json({ error: error.message });
    }
});

// ========== 辅助函数 ==========

function normalizeModpack(input = {}) {
    const requiredFields = ['name', 'i18version', 'gversion', 'i18team'];
    for (const field of requiredFields) {
        if (typeof input[field] !== 'string' || !input[field].trim()) {
            throw new Error(`缺少必填字段: ${field}`);
        }
    }

    const link = input.link && typeof input.link === 'object' && !Array.isArray(input.link) ? input.link : {};
    const cleanLink = Object.fromEntries(
        Object.entries(link)
            .filter(([key]) => /^[a-zA-Z0-9_-]{1,64}$/.test(key))
            .map(([key, value]) => [key, typeof value === 'boolean' ? value : String(value ?? '').trim()])
    );
    for (const key of ['tags', 'download', 'curseforge', 'modrinth', 'mcmod', 'github', 'bilibili']) {
        if (!(key in cleanLink)) cleanLink[key] = '';
    }

    return {
        name: input.name.trim(),
        img: typeof input.img === 'string' ? input.img.trim() : '',
        i18version: input.i18version.trim(),
        gversion: input.gversion.trim(),
        i18team: input.i18team.trim(),
        isdownload: Boolean(input.isdownload),
        tags: cleanLink.tags,
        link: cleanLink
    };
}

function extractCurseforgeId(url) {
    if (!url) return null;
    const match = url.match(/modpacks\/([^\/]+)/);
    return match ? match[1] : null;
}

function extractModrinthSlug(url) {
    if (!url) return null;
    const match = url.match(/modrinth\.com\/modpack\/([^/?#]+)/i);
    return match ? match[1] : null;
}

function extractMcmodId(url) {
    if (!url) return null;
    const match = url.match(/modpack\/(\d+)/);
    return match ? match[1] : null;
}

function extractGithubPath(url) {
    if (!url) return null;
    const match = url.match(/github\.com\/([^\/]+\/[^\/]+)/);
    return match ? match[1] : null;
}

function extractBilibiliUid(url) {
    if (!url) return null;
    const match = url.match(/(?:space\.bilibili\.com\/|uid=)(\d+)/);
    return match ? match[1] : null;
}

module.exports = router;
