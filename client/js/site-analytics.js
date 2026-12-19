(() => {
  const path = window.location.pathname || '/';
  if (path.startsWith('/admin/')) return;

  const payload = JSON.stringify({ path });
  const body = new Blob([payload], { type: 'application/json' });
  if (navigator.sendBeacon?.('/api/analytics/visit', body)) return;

  fetch('/api/analytics/visit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload,
    credentials: 'same-origin',
    keepalive: true
  }).catch(() => {});
})();
