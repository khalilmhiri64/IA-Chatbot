require('dotenv').config();
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const OpenAI = require('openai');
const pdfParse = require('pdf-parse');
const mammoth = require('mammoth');

const app = express();
const PORT = 3000;

const openai = new OpenAI({
  apiKey: process.env.GROQ_API_KEY,
  baseURL: 'https://api.groq.com/openai/v1',
});

// In-memory store: { sessionId: { filename, text }[] }
const sessions = {};

// Multer — store uploads in /uploads
const upload = multer({
  dest: 'uploads/',
  limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB
});

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ── helpers ──────────────────────────────────────────────────────────────────

function makeSessionId() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

async function extractText(filePath, originalName) {
  const ext = path.extname(originalName).toLowerCase();
  if (ext === '.pdf') {
    const buffer = fs.readFileSync(filePath);
    const data = await pdfParse(buffer);
    return data.text;
  }
  if (ext === '.docx') {
    const result = await mammoth.extractRawText({ path: filePath });
    return result.value;
  }
  // Plain text / markdown / csv / etc.
  return fs.readFileSync(filePath, 'utf8');
}

function buildContext(docs) {
  return docs
    .map((d, i) => `### Document ${i + 1}: ${d.filename}\n\n${d.text}`)
    .join('\n\n---\n\n');
}

// ── routes ───────────────────────────────────────────────────────────────────

// Create a new session
app.post('/api/session', (req, res) => {
  const id = makeSessionId();
  sessions[id] = [];
  res.json({ sessionId: id });
});

// Upload one or more files into a session
app.post('/api/upload/:sessionId', upload.array('files', 10), async (req, res) => {
  const { sessionId } = req.params;
  if (!sessions[sessionId]) sessions[sessionId] = [];

  try {
    const results = [];
    for (const file of req.files) {
      const text = await extractText(file.path, file.originalname);
      sessions[sessionId].push({ filename: file.originalname, text });
      fs.unlinkSync(file.path); // remove temp file
      results.push({ name: file.originalname, chars: text.length });
    }
    res.json({ ok: true, files: results, total: sessions[sessionId].length });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// List documents in a session
app.get('/api/docs/:sessionId', (req, res) => {
  const docs = sessions[req.params.sessionId] || [];
  res.json(docs.map(d => ({ filename: d.filename, chars: d.text.length })));
});

// Remove one document from a session
app.delete('/api/docs/:sessionId/:index', (req, res) => {
  const docs = sessions[req.params.sessionId];
  if (!docs) return res.status(404).json({ error: 'Session not found' });
  const idx = parseInt(req.params.index, 10);
  if (idx < 0 || idx >= docs.length) return res.status(400).json({ error: 'Invalid index' });
  docs.splice(idx, 1);
  res.json({ ok: true });
});

// Chat
app.post('/api/chat/:sessionId', async (req, res) => {
  const { sessionId } = req.params;
  const { messages } = req.body; // full history from client
  const docs = sessions[sessionId];

  if (!docs || docs.length === 0) {
    return res.status(400).json({ error: 'No documents uploaded for this session.' });
  }

  const context = buildContext(docs);
  const systemPrompt = `You are a helpful assistant. The user has uploaded the following documents. Answer questions based strictly on their content. If the answer is not in the documents, say so clearly.\n\n${context}`;

  try {
    const completion = await openai.chat.completions.create({
      model: 'openai/gpt-oss-20b',
      messages: [
        { role: 'system', content: systemPrompt },
        ...messages,
      ],
    });
    res.json({ reply: completion.choices[0].message.content });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// ── start ─────────────────────────────────────────────────────────────────────

if (!fs.existsSync('uploads')) fs.mkdirSync('uploads');

app.listen(PORT, () => {
  console.log(`\n✅  RAG Chatbot running at http://localhost:${PORT}\n`);
});
