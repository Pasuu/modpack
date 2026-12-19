const form = document.querySelector('#newSubmitForm');
const fileInput = document.querySelector('#uploadFile');
const zone = document.querySelector('#uploadZone');
const alertBox = document.querySelector('#submitAlert');
const trackingPanel = document.querySelector('#submissionTracking');
const trackingCodeValue = document.querySelector('#trackingCodeValue');
const copyTrackingCodeButton = document.querySelector('#copyTrackingCode');
let uploaded = null;

function alertMessage(text, error = false) {
  alertBox.textContent = text;
  alertBox.className = `submit-alert show ${error ? 'error' : 'success'}`;
  alertBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function formatSize(bytes) {
  return bytes < 1048576 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
}

async function upload(file) {
  if (!file) return;
  uploaded = null;
  if (file.size > 50 * 1024 * 1024) return alertMessage('文件超过 50 MB，请压缩后再试。', true);
  if (!/\.(zip|rar|7z)$/i.test(file.name)) return alertMessage('只支持 ZIP、RAR、7Z 文件。', true);

  document.querySelector('#uploadTitle').textContent = file.name;
  document.querySelector('#uploadState').textContent = `${formatSize(file.size)} · 准备上传`;
  const progress = document.querySelector('#uploadProgress');
  progress.value = 0;
  try {
    const intentResponse = await fetch('/api/upload-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName: file.name, fileSize: file.size })
    });
    const intent = await intentResponse.json();
    if (!intentResponse.ok) throw new Error(intent.error || '无法创建文件上传地址。');

    await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', intent.signedUrl);
      xhr.setRequestHeader('apikey', intent.anonKey);
      xhr.setRequestHeader('Authorization', `Bearer ${intent.anonKey}`);
      xhr.setRequestHeader('Content-Type', intent.contentType || file.type || 'application/octet-stream');
      xhr.setRequestHeader('cache-control', 'max-age=3600');
      xhr.setRequestHeader('x-upsert', 'false');
      xhr.upload.onprogress = event => {
        if (!event.lengthComputable) return;
        progress.value = event.loaded / event.total * 100;
        document.querySelector('#uploadState').textContent = `正在上传 ${Math.round(progress.value)}%`;
      };
      xhr.onload = () => {
        if (xhr.status < 200 || xhr.status >= 300) {
          let message = 'Supabase Storage 拒绝了上传。';
          try {
            const result = JSON.parse(xhr.responseText);
            message = result.message || result.error || message;
          } catch {}
          reject(new Error(message));
          return;
        }
        resolve();
      };
      xhr.onerror = () => reject(new Error('网络错误，上传未完成'));
      xhr.send(file);
    });

    uploaded = { url: intent.publicUrl, path: intent.path, fileName: file.name, fileSize: file.size };
    progress.value = 100;
    document.querySelector('#uploadState').textContent = `已托管 · ${formatSize(file.size)}`;
  } catch (error) {
    uploaded = null;
    document.querySelector('#uploadState').textContent = error.message;
  }
}

fileInput.addEventListener('change', () => upload(fileInput.files[0]));
zone.addEventListener('click', event => { if (event.target !== fileInput) fileInput.click(); });
zone.addEventListener('keydown', event => {
  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); fileInput.click(); }
});
zone.setAttribute('tabindex', '0');
zone.setAttribute('role', 'button');
zone.addEventListener('dragover', event => { event.preventDefault(); zone.classList.add('dragging'); });
zone.addEventListener('dragleave', () => zone.classList.remove('dragging'));
zone.addEventListener('drop', event => {
  event.preventDefault();
  zone.classList.remove('dragging');
  upload(event.dataTransfer.files[0]);
});

copyTrackingCodeButton.addEventListener('click', async () => {
  const code = trackingCodeValue.textContent.trim();
  try {
    await navigator.clipboard.writeText(code);
  } catch {
    const field = document.createElement('textarea');
    field.value = code;
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.appendChild(field);
    field.select();
    document.execCommand('copy');
    field.remove();
  }
  copyTrackingCodeButton.innerHTML = '<i class="fa-solid fa-check"></i> 已复制';
  setTimeout(() => { copyTrackingCodeButton.innerHTML = '<i class="fa-regular fa-copy"></i> 复制查询码'; }, 1500);
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  alertBox.className = 'submit-alert';
  trackingPanel.hidden = true;
  const values = Object.fromEntries(new FormData(form).entries());
  const projectUrl = values.curseforge_url || '';
  const projectHost = projectUrl.toLowerCase();
  const projectLinks = projectHost.includes('modrinth.com')
    ? { modrinth_url: projectUrl }
    : projectHost.includes('mcmod.cn')
      ? { mcmod_url: projectUrl }
      : { curseforge_url: projectUrl };
  const body = {
    name: values.name,
    original_name: values.original_name,
    game_version: `${values.version}-${values.loader}`,
    i18n_version: values.i18n_version,
    i18n_team: values.i18n_team,
    author_name: values.author_name,
    author_email: values.author_email,
    ...projectLinks,
    publish_url: values.publish_url,
    image_url: values.image_url,
    download_url: uploaded?.url || values.download_url,
    file_name: uploaded?.fileName || '',
    file_size: uploaded?.fileSize || 0,
    notes: values.notes,
    tags: []
  };
  if (!body.download_url && !body.publish_url && !body.curseforge_url && !body.modrinth_url && !body.mcmod_url) {
    alertMessage('请上传一个汉化文件，或至少填写一个作品 / 下载链接。', true);
    return;
  }

  const button = document.querySelector('#sendSubmit');
  button.disabled = true;
  button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 正在提交';
  try {
    const response = await fetch('/api/modpacks/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || '提交失败');
    form.reset();
    uploaded = null;
    document.querySelector('#uploadTitle').textContent = '拖入汉化文件，或点击选择';
    document.querySelector('#uploadState').textContent = '';
    document.querySelector('#uploadProgress').value = 0;
    if (result.tracking_code) {
      trackingCodeValue.textContent = result.tracking_code;
      trackingPanel.hidden = false;
    }
    alertMessage('投稿已送出，感谢你分享汉化作品！');
    trackingPanel.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch (error) {
    alertMessage(error.message, true);
  } finally {
    button.disabled = false;
    button.innerHTML = '送交人工审核 <i class="fa-solid fa-arrow-right"></i>';
  }
});
