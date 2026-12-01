// ── State ────────────────────────────────────────────────────────────────────
let sessionId = null;
let history = []; // { role, content }[]
let docs = [];    // { filename, chars }[]

// ── DOM refs ─────────────────────────────────────────────────────────────────
const uploadZone      = document.getElementById('uploadZone');
const fileInput       = document.getElementById('fileInput');
const uploadPlaceholder = document.getElementById('uploadPlaceholder');
const uploadProgress  = document.getElementById('uploadProgress');
const docList         = document.getElementById('docList');
const messages        = document.getElementById('messages');
const chatForm        = document.getElementById('chatForm');
const userInput       = document.getElementById('userInput');
const sendBtn         = document.getElementById('sendBtn');
const clearBtn        = document.getElementById('clearBtn');

// ── Init ─────────────────────────────────────────────────────────────────────
async function init() {
  const res = await fetch('/api/session', { method: 'POST' });
  const data = await res.json();
  sessionId = data.sessionId;
}
init();

// ── Upload ───────────────────────────────────────────────────────────────────
uploadZone.addEventListener('click', () => fileInput.click());

uploadZone.addEventListener('dragover', e => {
  e.preventDefault();
  uploadZone.classList.add('drag-over');
});
uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('drag-over'));
uploadZone.addEventListener('drop', e => {
  e.preventDefault();
  uploadZone.classList.remove('drag-over');
  if (e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files);
});

fileInput.addEventListener('change', () => {
  if (fileInput.files.length) uploadFiles(fileInput.files);
  fileInput.value = '';
});

async function uploadFiles(files) {
  uploadPlaceholder.classList.add('hidden');
  uploadProgress.classList.remove('hidden');
  uploadProgress.textContent = `Uploading ${files.length} file(s)…`;

  const form = new FormData();
  for (const f of files) form.append('files', f);

  try {
    const res = await fetch(`/api/upload/${sessionId}`, { method: 'POST', body: form });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Upload failed');
    await refreshDocs();
    uploadProgress.textContent = `✅ ${data.files.map(f => f.name).join(', ')} uploaded`;
    setTimeout(() => {
      uploadProgress.classList.add('hidden');
      uploadPlaceholder.classList.remove('hidden');
    }, 2000);
  } catch (err) {
    uploadProgress.textContent = '❌ ' + err.message;
    setTimeout(() => {
      uploadProgress.classList.add('hidden');
      uploadPlaceholder.classList.remove('hidden');
    }, 3000);
  }
}

async function refreshDocs() {
  const res = await fetch(`/api/docs/${sessionId}`);
  docs = await res.json();
  renderDocs();
}

function renderDocs() {
  docList.innerHTML = '';
  docs.forEach((doc, i) => {
    const li = document.createElement('li');
    li.className = 'doc-item';
    li.innerHTML = `
      <span class="doc-icon">${fileIcon(doc.filename)}</span>
      <span class="doc-name" title="${esc(doc.filename)}">${esc(doc.filename)}</span>
      <span class="doc-size">${fmtSize(doc.chars)}</span>
      <button class="doc-remove" title="Remove" data-idx="${i}">✕</button>
    `;
    docList.appendChild(li);
  });

  docList.querySelectorAll('.doc-remove').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      const idx = parseInt(e.currentTarget.dataset.idx, 10);
      await fetch(`/api/docs/${sessionId}/${idx}`, { method: 'DELETE' });
      await refreshDocs();
    });
  });
}

clearBtn.addEventListener('click', async () => {
  for (let i = docs.length - 1; i >= 0; i--) {
    await fetch(`/api/docs/${sessionId}/${i}`, { method: 'DELETE' });
  }
  await refreshDocs();
  history = [];
  messages.innerHTML = `<div class="welcome"><h2>Hello! 👋</h2><p>Upload one or more documents on the left, then ask me anything about them.</p></div>`;
});

// ── Chat ─────────────────────────────────────────────────────────────────────
chatForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = userInput.value.trim();
  if (!text || sendBtn.disabled) return;

  if (docs.length === 0) {
    addMsg('error', 'Please upload at least one document first.');
    return;
  }

  // Clear welcome
  document.querySelector('.welcome')?.remove();

  addMsg('user', text);
  history.push({ role: 'user', content: text });
  userInput.value = '';
  autoResize();

  sendBtn.disabled = true;
  const typingEl = addMsg('bot typing', '');

  try {
    const res = await fetch(`/api/chat/${sessionId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: history }),
    });
    const data = await res.json();
    typingEl.remove();
    if (!res.ok) throw new Error(data.error || 'Server error');
    const reply = data.reply;
    history.push({ role: 'assistant', content: reply });
    addMsg('bot', reply);
  } catch (err) {
    typingEl.remove();
    addMsg('error', err.message);
  } finally {
    sendBtn.disabled = false;
    userInput.focus();
  }
});

// Auto-resize textarea
userInput.addEventListener('input', autoResize);
function autoResize() {
  userInput.style.height = 'auto';
  userInput.style.height = Math.min(userInput.scrollHeight, 160) + 'px';
}

// Send on Enter (Shift+Enter = newline)
userInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    chatForm.requestSubmit();
  }
});

// ── Helpers ───────────────────────────────────────────────────────────────────
function addMsg(type, text) {
  const isUser  = type === 'user';
  const isTyping = type.includes('typing');
  const isError  = type === 'error';

  const div = document.createElement('div');
  div.className = `msg ${isUser ? 'user' : isError ? 'error bot' : 'bot'}${isTyping ? ' typing' : ''}`;
  div.innerHTML = `
    <span class="msg-label">${isUser ? 'You' : 'Assistant'}</span>
    <div class="bubble">${isTyping ? '' : esc(text)}</div>
  `;
  messages.appendChild(div);
  messages.scrollTop = messages.scrollHeight;
  return div;
}

function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fileIcon(name) {
  const ext = name.split('.').pop().toLowerCase();
  if (ext === 'pdf')  return '📕';
  if (ext === 'docx') return '📘';
  if (ext === 'md')   return '📝';
  if (ext === 'csv')  return '📊';
  return '📄';
}

function fmtSize(chars) {
  if (chars < 1000) return chars + ' ch';
  return (chars / 1000).toFixed(1) + 'k ch';
}
