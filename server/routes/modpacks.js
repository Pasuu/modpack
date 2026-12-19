const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { supabase, supabaseAdmin } = require('../db');
const communityPostAttempts = new Map();

function requireServiceRole(res) {
    if (process.env.SUPABASE_SERVICE_KEY) return true;
    res.status(503).json({ error: '社区功能暂不可用：服务器尚未配置 Supabase Service Key。' });
    return false;
}

function allowCommunityPost(req, res, category, maxPerHour = 8) {
    const forwardedFor = req.get('x-forwarded-for');
    const ip = (forwardedFor ? forwardedFor.split(',')[0] : req.ip || req.socket?.remoteAddress || 'unknown').trim();
    const key = `${category}:${ip}`;
    const now = Date.now();
    if (communityPostAttempts.size > 2000) {
        for (const [attemptKey, times] of communityPostAttempts) {
            if (!times.some(time => now - time < 60 * 60 * 1000)) communityPostAttempts.delete(attemptKey);
        }
    }
    const previous = (communityPostAttempts.get(key) || []).filter(time => now - time < 60 * 60 * 1000);
    if (previous.length >= maxPerHour) {
        res.status(429).json({ error: '提交得有点频繁，请过一会儿再试。' });
        return false;
    }
    previous.push(now);
    communityPostAttempts.set(key, previous);
    return true;
}

function validPackId(value) {
    return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value);
}

// 获取所有整合包（支持分页和筛选）
router.get('/', async (req, res) => {
    try {
        const { search, version, loader, tags, download } = req.query;
        const requestedIds = typeof req.query.ids === 'string' ? req.query.ids.split(',').map(id => id.trim()).filter(Boolean) : [];
        const selectFields = 'id, name, img, gversion, i18version, i18team, isdownload, link, tags, upstream_version, upstream_url, upstream_updated_at, translation_status, translation_updated_at, translation_updated_version';
        if (requestedIds.length) {
            if (requestedIds.length > 100 || requestedIds.some(id => !validPackId(id))) {
                return res.status(400).json({ error: '收藏编号无效或一次请求过多。' });
            }
            const { data, error } = await supabase
                .from('modpacks')
                .select(selectFields)
                .in('id', requestedIds);
            if (error) throw error;
            const processedData = (data || []).map(item => ({
                ...item,
                tags_list: item.tags ? item.tags.split(',').map(tag => tag.trim()) : []
            }));
            return res.json({ data: processedData, total: processedData.length, page: 1, limit: requestedIds.length, totalPages: 1 });
        }
        const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
        const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
        const start = (page - 1) * limit;
        const end = start + limit - 1;
        
        let query = supabase
            .from('modpacks')
            .select(selectFields, { count: 'exact' });
        
        // 搜索筛选
        if (search) {
            query = query.or(`name.ilike.%${search}%,tags.ilike.%${search}%,gversion.ilike.%${search}%`);
        }
        
        // 版本筛选：匹配数字版本前缀
        if (version) {
            const majorVersion = /^\d+\.\d+$/.test(version);
            query = query.ilike('gversion', majorVersion ? `${version}.%-` : `${version}-%`);
        }
        
        // 加载器筛选
        if (loader) {
            query = query.ilike('gversion', `%-${loader}`);
        }
        
        // 可下载筛选
        if (download === 'true') {
            query = query.eq('isdownload', true);
        }
        
        // 标签筛选 - AND 逻辑
        if (tags) {
            const tagList = tags.split(',').map(t => t.trim());
            for (const tag of tagList) {
                query = query.ilike('tags', `%${tag}%`);
            }
        }
        
        const { data,error,count } =
            await query
            .range(start,end)
            .order('name');
                    
        if (error) throw error;
        
        const processedData = data.map(item => ({
            ...item,
            tags_list: item.tags ? item.tags.split(',').map(t => t.trim()) : []
        }));
        
        res.json({
            data: processedData,
            total: count,
            page,
            limit,
            totalPages: Math.ceil(count / limit)
        });
    } catch (error) {
        console.error('获取整合包失败:', error);
        res.status(500).json({ error: error.message });
    }
});

// 获取单个整合包
// Community comments are public only after moderation.
router.get('/updates/recent', async (req, res) => {
    try {
        if (!requireServiceRole(res)) return;
        const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 30));
        const { data: reports, error, count } = await supabaseAdmin
            .from('modpack_update_reports')
            .select('id, modpack_id, reporter_name, reported_version, source_url, details, reviewed_at, created_at', { count: 'exact' })
            .eq('status', 'approved')
            .order('reviewed_at', { ascending: false, nullsFirst: false })
            .limit(limit);
        if (error) throw error;
        const packIds = [...new Set((reports || []).map(report => String(report.modpack_id)))];
        const { data: packs, error: packError } = packIds.length
            ? await supabaseAdmin.from('modpacks').select('id, name, img, gversion, i18team').in('id', packIds)
            : { data: [], error: null };
        if (packError) throw packError;
        const packsById = new Map((packs || []).map(pack => [String(pack.id), pack]));
        res.json({
            data: (reports || []).map(report => ({
                ...report,
                pack: packsById.get(String(report.modpack_id)) || null
            })),
            total: count || 0
        });
    } catch (error) {
        console.error('加载最近确认更新失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.get('/:id/releases', async (req, res) => {
    try {
        if (!requireServiceRole(res)) return;
        if (!validPackId(req.params.id)) return res.status(400).json({ error: '整合包编号无效。' });
        const { data, error, count } = await supabaseAdmin
            .from('modpack_translation_releases')
            .select('id, version, file_name, file_size, release_notes, has_hosted_file, created_at', { count: 'exact' })
            .eq('modpack_id', req.params.id)
            .order('created_at', { ascending: false })
            .limit(30);
        if (error) throw error;
        res.json({ data: data || [], total: count || 0 });
    } catch (error) {
        console.error('加载汉化版本记录失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.get('/:id/compatibility', async (req, res) => {
    try {
        if (!requireServiceRole(res)) return;
        if (!validPackId(req.params.id)) return res.status(400).json({ error: '整合包编号无效。' });
        const { data, error, count } = await supabaseAdmin
            .from('modpack_compatibility_reports')
            .select('id, reporter_name, game_version, loader, result, details, created_at', { count: 'exact' })
            .eq('modpack_id', req.params.id)
            .eq('status', 'approved')
            .order('created_at', { ascending: false })
            .limit(30);
        if (error) throw error;
        const [worksResult, issuesResult] = await Promise.all([
            supabaseAdmin.from('modpack_compatibility_reports').select('id', { count: 'exact', head: true }).eq('modpack_id', req.params.id).eq('status', 'approved').eq('result', 'works'),
            supabaseAdmin.from('modpack_compatibility_reports').select('id', { count: 'exact', head: true }).eq('modpack_id', req.params.id).eq('status', 'approved').eq('result', 'issues')
        ]);
        if (worksResult.error) throw worksResult.error;
        if (issuesResult.error) throw issuesResult.error;
        res.json({ data: data || [], total: count || 0, summary: { works: worksResult.count || 0, issues: issuesResult.count || 0 } });
    } catch (error) {
        console.error('加载玩家实测反馈失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.post('/:id/compatibility', async (req, res) => {
    try {
        if (!requireServiceRole(res)) return;
        if (!validPackId(req.params.id)) return res.status(400).json({ error: '整合包编号无效。' });
        if (!allowCommunityPost(req, res, 'compatibility-report', 4)) return;
        const gameVersion = String(req.body?.game_version || '').trim().slice(0, 40);
        const loader = String(req.body?.loader || '').trim();
        const result = String(req.body?.result || '');
        const reporterName = String(req.body?.reporter_name || '玩家').trim().slice(0, 30) || '玩家';
        const details = String(req.body?.details || '').trim().slice(0, 1000);
        const allowedLoaders = new Set(['Forge', 'Fabric', 'NeoForge', 'Quilt', '其他']);
        if (!gameVersion || !allowedLoaders.has(loader) || !['works', 'issues'].includes(result)) {
            return res.status(400).json({ error: '请填写游戏版本、加载器和实测结果。' });
        }
        if (result === 'issues' && details.length < 3) {
            return res.status(400).json({ error: '遇到问题时，请简单说明情况。' });
        }
        const { data: pack, error: packError } = await supabaseAdmin
            .from('modpacks').select('id').eq('id', req.params.id).maybeSingle();
        if (packError) throw packError;
        if (!pack) return res.status(404).json({ error: '没有找到这个整合包。' });
        const { data, error } = await supabaseAdmin
            .from('modpack_compatibility_reports')
            .insert([{ modpack_id: req.params.id, reporter_name: reporterName, game_version: gameVersion, loader, result, details, status: 'pending' }])
            .select('id, status, created_at')
            .single();
        if (error) throw error;
        res.status(201).json({ success: true, message: '实测反馈已提交，审核通过后会显示。', report: data });
    } catch (error) {
        console.error('提交玩家实测反馈失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.get('/:id/comments', async (req, res) => {
    try {
        if (!requireServiceRole(res)) return;
        if (!validPackId(req.params.id)) return res.status(400).json({ error: '整合包编号无效。' });
        const { data, error, count } = await supabaseAdmin
            .from('modpack_comments')
            .select('id, author_name, content, created_at', { count: 'exact' })
            .eq('modpack_id', req.params.id)
            .eq('status', 'approved')
            .order('created_at', { ascending: false })
            .limit(50);
        if (error) throw error;
        res.json({ data: data || [], total: count || 0 });
    } catch (error) {
        console.error('加载社区评论失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.post('/:id/comments', async (req, res) => {
    try {
        if (!requireServiceRole(res)) return;
        if (!validPackId(req.params.id)) return res.status(400).json({ error: '整合包编号无效。' });
        if (!allowCommunityPost(req, res, 'comment', 8)) return;
        const authorName = String(req.body?.author_name || '玩家').trim().slice(0, 30) || '玩家';
        const content = String(req.body?.content || '').trim();
        if (content.length < 2 || content.length > 1000) {
            return res.status(400).json({ error: '评论请填写 2 到 1000 个字。' });
        }
        const { data: pack, error: packError } = await supabaseAdmin
            .from('modpacks').select('id').eq('id', req.params.id).maybeSingle();
        if (packError) throw packError;
        if (!pack) return res.status(404).json({ error: '没有找到这个整合包。' });
        const { data, error } = await supabaseAdmin
            .from('modpack_comments')
            .insert([{ modpack_id: req.params.id, author_name: authorName, content, status: 'pending' }])
            .select('id, status, created_at')
            .single();
        if (error) throw error;
        res.status(201).json({ success: true, message: '评论已提交，审核通过后会显示。', comment: data });
    } catch (error) {
        console.error('提交社区评论失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.post('/:id/update-reports', async (req, res) => {
    try {
        if (!requireServiceRole(res)) return;
        if (!validPackId(req.params.id)) return res.status(400).json({ error: '整合包编号无效。' });
        if (!allowCommunityPost(req, res, 'update-report', 5)) return;
        const reporterName = String(req.body?.reporter_name || '玩家').trim().slice(0, 30) || '玩家';
        const reportedVersion = String(req.body?.reported_version || '').trim().slice(0, 100);
        const sourceUrl = String(req.body?.source_url || '').trim();
        const details = String(req.body?.details || '').trim().slice(0, 1000);
        if (!sourceUrl || !isHttpUrl(sourceUrl)) {
            return res.status(400).json({ error: '请填写有效的作者发布页链接（HTTP 或 HTTPS）。' });
        }
        const { data: pack, error: packError } = await supabaseAdmin
            .from('modpacks').select('id').eq('id', req.params.id).maybeSingle();
        if (packError) throw packError;
        if (!pack) return res.status(404).json({ error: '没有找到这个整合包。' });
        const { data, error } = await supabaseAdmin
            .from('modpack_update_reports')
            .insert([{
                modpack_id: req.params.id,
                reporter_name: reporterName,
                reported_version: reportedVersion,
                source_url: sourceUrl,
                details,
                status: 'pending'
            }])
            .select('id, status, created_at')
            .single();
        if (error?.code === '23505') {
            return res.status(409).json({ error: '这个来源已经有一条待审核提醒，不用重复提交。' });
        }
        if (error) throw error;
        res.status(201).json({ success: true, message: '更新提醒已送出，核对通过后会显示在整合包页面。', report: data });
    } catch (error) {
        console.error('提交整合包更新提醒失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.post('/:id/issues', async (req, res) => {
    try {
        if (!requireServiceRole(res)) return;
        if (!validPackId(req.params.id)) return res.status(400).json({ error: '整合包编号无效。' });
        if (!allowCommunityPost(req, res, 'issue-report', 5)) return;
        const allowedTypes = new Set(['download_broken', 'file_mismatch', 'source_broken', 'other']);
        const issueType = String(req.body?.issue_type || 'other');
        const reporterName = String(req.body?.reporter_name || '玩家').trim().slice(0, 30) || '玩家';
        const details = String(req.body?.details || '').trim().slice(0, 1000);
        if (!allowedTypes.has(issueType)) return res.status(400).json({ error: '请选择有效的问题类型。' });
        if (details.length < 3) return res.status(400).json({ error: '请简单说明遇到的问题。' });
        const { data: pack, error: packError } = await supabaseAdmin
            .from('modpacks').select('id').eq('id', req.params.id).maybeSingle();
        if (packError) throw packError;
        if (!pack) return res.status(404).json({ error: '没有找到这个整合包。' });
        const { data, error } = await supabaseAdmin
            .from('modpack_issue_reports')
            .insert([{ modpack_id: req.params.id, reporter_name: reporterName, issue_type: issueType, details, status: 'pending' }])
            .select('id, status, created_at')
            .single();
        if (error) throw error;
        res.status(201).json({ success: true, message: '问题反馈已提交，维护者核对后会处理。', report: data });
    } catch (error) {
        console.error('提交问题反馈失败:', error);
        res.status(500).json({ error: error.message });
    }
});

router.get('/:id', async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('modpacks')
            .select('*')
            .eq('id', req.params.id)
            .single();
        
        if (error) throw error;
        
        res.json(data);
    } catch (error) {
        console.error('获取整合包失败:', error);
        res.status(500).json({ error: error.message });
    }
});

// 获取统计数据
router.get('/stats/summary', async (req, res) => {
    try {
        const { count: total } = await supabase
            .from('modpacks')
            .select('*', { count: 'exact', head: true });
        
        const { count: downloadable } = await supabase
            .from('modpacks')
            .select('*', { count: 'exact', head: true })
            .eq('isdownload', true);
        
        const { data: versions } = await supabase
            .from('modpacks')
            .select('gversion');
        
        const uniqueVersions = new Set();
        versions?.forEach(v => {
            const version = v.gversion?.split('-')[0];
            if (version) uniqueVersions.add(version);
        });
        
        const { data: teams } = await supabase
            .from('modpacks')
            .select('i18team');
        
        const uniqueTeams = new Set();
        teams?.forEach(t => {
            if (t.i18team) uniqueTeams.add(t.i18team);
        });
        
        res.json({
            total: total || 0,
            downloadable: downloadable || 0,
            versions: uniqueVersions.size,
            teams: uniqueTeams.size
        });
    } catch (error) {
        console.error('获取统计失败:', error);
        res.status(500).json({ error: error.message });
    }
});

// 获取所有可用的筛选选项
router.get('/filters/options', async (req, res) => {
    try {
        // 获取所有版本
        const { data: versions } = await supabase
            .from('modpacks')
            .select('gversion');
        
        // 提取数字版本（去掉加载器后缀）并去重
        const versionSet = new Set();
        versions?.forEach(v => {
            if (v.gversion) {
                const numericVersion = v.gversion.split('-')[0];
                if (numericVersion) versionSet.add(numericVersion);
            }
        });
        
        // 获取所有标签
        const { data: tags } = await supabase
            .from('modpacks')
            .select('tags');
        
        const tagSet = new Set();
        tags?.forEach(t => {
            if (t.tags) {
                t.tags.split(',').forEach(tag => {
                    const cleanTag = tag.trim();
                    if (cleanTag) tagSet.add(cleanTag);
                });
            }
        });
        
        // 过滤掉版本相关的标签
        const versionKeywords = [
            'Forge', 'Fabric', 'NeoForge',
            '1.7', '1.8', '1.9', '1.10', '1.11', '1.12', '1.13', '1.14', '1.15',
            '1.16', '1.17', '1.18', '1.19', '1.20', '1.21'
        ];
        
        const filteredTags = Array.from(tagSet).filter(tag => {
            if (!tag) return false;
            const isVersion = versionKeywords.some(keyword => tag.includes(keyword));
            const isNumeric = /^[\d.-]+$/.test(tag);
            return !isVersion && !isNumeric && tag.length > 0;
        }).sort();
        
        // 版本排序（数字排序，从高到低）
        const uniqueVersions = Array.from(versionSet).sort((a, b) => {
            const aParts = a.split('.').map(Number);
            const bParts = b.split('.').map(Number);
            for (let i = 0; i < Math.max(aParts.length, bParts.length); i++) {
                const aVal = aParts[i] || 0;
                const bVal = bParts[i] || 0;
                if (aVal !== bVal) return bVal - aVal;
            }
            return 0;
        });
        
        res.json({
            versions: uniqueVersions,
            tags: filteredTags
        });
    } catch (error) {
        console.error('获取筛选选项失败:', error);
        res.status(500).json({ error: error.message });
    }
});

// 提交汉化包
router.post('/submit', async (req, res) => {
    try {
        const submissionData = req.body;
        const trackingCode = crypto.randomBytes(8).toString('hex').toUpperCase();
        const trackingCodeHash = crypto.createHash('sha256').update(trackingCode).digest('hex');
        
        // 验证必填字段
        const requiredFields = ['name', 'game_version', 'i18n_version', 'i18n_team', 'author_name'];
        for (const field of requiredFields) {
            if (!submissionData[field]) {
                return res.status(400).json({ error: `缺少必填字段: ${field}` });
            }
        }

        const urlFields = ['curseforge_url', 'modrinth_url', 'mcmod_url', 'github_url', 'bilibili_url', 'publish_url', 'image_url', 'download_url'];
        for (const field of urlFields) {
            if (submissionData[field] && !isHttpUrl(submissionData[field])) {
                return res.status(400).json({ error: `${field} 必须是 HTTP 或 HTTPS 链接` });
            }
        }
        
        // 处理标签
        let tagsString = '';
        if (submissionData.tags && Array.isArray(submissionData.tags)) {
            tagsString = submissionData.tags.join(',');
        } else if (typeof submissionData.tags === 'string') {
            tagsString = submissionData.tags;
        }
        
        // 插入数据
        const { data, error } = await supabase
            .from('modpack_submissions')
            .insert([{
                name: submissionData.name,
                original_name: submissionData.original_name || '',
                description: submissionData.notes || submissionData.description || '',
                game_version: submissionData.game_version,
                i18n_version: submissionData.i18n_version,
                i18n_team: submissionData.i18n_team,
                author_name: submissionData.author_name,
                author_email: submissionData.author_email || '',
                author_discord: submissionData.author_discord || '',
                curseforge_url: submissionData.curseforge_url || '',
                modrinth_url: submissionData.modrinth_url || '',
                mcmod_url: submissionData.mcmod_url || '',
                github_url: submissionData.github_url || '',
                bilibili_url: submissionData.bilibili_url || '',
                other_url: submissionData.publish_url || '',
                image_url: submissionData.image_url || '',
                download_url: submissionData.download_url || '',
                file_name: submissionData.file_name || '',
                file_size: submissionData.file_size || 0,
                tags: tagsString,
                status: 'pending',
                tracking_code_hash: trackingCodeHash
            }])
            .select('id, name, status, created_at');
        
        if (error) {
            if (/tracking_code_hash|column/i.test(error.message || '')) {
                return res.status(503).json({ error: '投稿查询码功能尚未配置：请先在 Supabase 执行项目中的数据库升级 SQL，然后重试。' });
            }
            console.error('Supabase 插入错误:', error);
            throw error;
        }
        
        console.log('提交成功:', data[0].id);
        
        res.status(201).json({
            success: true,
            message: '提交成功！请保存查询码，之后用它查看审核状态。',
            tracking_code: trackingCode,
            submission: data[0]
        });
    } catch (error) {
        console.error('提交失败:', error);
        res.status(500).json({ error: error.message });
    }
});

// 获取我的提交记录
router.post('/submissions/my', async (req, res) => {
    try {
        const { author_email, author_name, tracking_code } = req.body || {};
        const privateFields = 'id, name, original_name, description, game_version, i18n_version, i18n_team, author_name, curseforge_url, modrinth_url, mcmod_url, github_url, bilibili_url, other_url, download_url, tags, status, admin_notes, created_at, reviewed_at';

        if (tracking_code) {
            const normalizedCode = String(tracking_code).trim().toUpperCase();
            if (!/^[A-F0-9]{16}$/.test(normalizedCode)) {
                return res.status(400).json({ error: '查询码格式不正确，请输入提交成功时显示的 16 位代码。' });
            }
            const trackingCodeHash = crypto.createHash('sha256').update(normalizedCode).digest('hex');
            const { data, error } = await supabase
                .from('modpack_submissions')
                .select(privateFields)
                .eq('tracking_code_hash', trackingCodeHash)
                .order('created_at', { ascending: false });
            if (error) {
                if (/tracking_code_hash|column/i.test(error.message || '')) {
                    return res.status(503).json({ error: '投稿查询码功能尚未配置，请管理员先完成数据库升级。' });
                }
                throw error;
            }
            return res.json(data || []);
        }
        
        if (!author_email && !author_name) {
            return res.status(400).json({ error: '请输入查询码；旧投稿也可输入原称呼或邮箱查看已公开收录的作品。' });
        }
        
        // 历史投稿没有查询码：只返回公开收录内容，不暴露待审核记录或管理备注。
        let query = supabase
            .from('modpack_submissions')
            .select('id, name, original_name, description, game_version, i18n_version, i18n_team, author_name, curseforge_url, modrinth_url, mcmod_url, github_url, bilibili_url, other_url, download_url, tags, status, created_at, reviewed_at')
            .eq('status', 'approved')
            .order('created_at', { ascending: false });
        
        if (author_email) {
            query = query.eq('author_email', author_email);
        }
        if (author_name) {
            query = query.eq('author_name', author_name);
        }
        
        const { data, error } = await query;
        
        if (error) throw error;
        
        res.json(data);
    } catch (error) {
        console.error('获取提交记录失败:', error);
        res.status(500).json({ error: error.message });
    }
});

// Keep old links working, but only return submissions that are already public.
router.get('/submissions/my', async (req, res) => {
    try {
        const { author_email, author_name } = req.query;
        if (!author_email && !author_name) {
            return res.status(400).json({ error: '请输入投稿查询码；旧投稿可用称呼或邮箱查询已公开收录的作品。' });
        }
        let query = supabase
            .from('modpack_submissions')
            .select('id, name, original_name, description, game_version, i18n_version, i18n_team, author_name, curseforge_url, modrinth_url, mcmod_url, github_url, bilibili_url, other_url, download_url, tags, status, created_at, reviewed_at')
            .eq('status', 'approved')
            .order('created_at', { ascending: false });
        if (author_email) query = query.eq('author_email', author_email);
        if (author_name) query = query.eq('author_name', author_name);
        const { data, error } = await query;
        if (error) throw error;
        res.json(data || []);
    } catch (error) {
        console.error('获取公开投稿记录失败:', error);
        res.status(500).json({ error: error.message });
    }
});

function isHttpUrl(value) {
    try {
        const url = new URL(value);
        return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
        return false;
    }
}

module.exports = router;
