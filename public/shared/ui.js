function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function renderLibraryStatus(library) {
  const status = document.getElementById('library-status');
  const issues = document.getElementById('library-issues');
  status.textContent = `${library.games.length} games found in ${library.directory}`;
  issues.replaceChildren();
  for (const issue of library.issues || []) {
    const item = document.createElement('li');
    item.textContent = `${issue.path}: ${issue.message}`;
    issues.append(item);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const status = document.createElement('div');
  status.id = 'connection-status';
  status.setAttribute('role', 'status');
  status.style.cssText = 'position:fixed;bottom:0;left:0;right:0;background:#8a2020;color:white;padding:.5rem;z-index:100;display:none;text-align:center';
  document.body.append(status);
  document.addEventListener('ws-disconnected', () => {
    status.textContent = 'Disconnected — reconnecting…';
    status.style.display = 'block';
  });
  document.addEventListener('ws-connected', () => { status.style.display = 'none'; });
  document.addEventListener('action-error', (event) => {
    status.textContent = event.detail;
    status.style.display = 'block';
    setTimeout(() => { status.style.display = 'none'; }, 6000);
  });
});
