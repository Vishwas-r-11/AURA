import http from 'http';
import express from 'express';
import cors from 'cors';
import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '.env') });

// Initialize SQLite database (keep existing chat_history.db and data intact)
const dbPath = path.join(__dirname, 'chat_history.db');
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS chat_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender TEXT NOT NULL CHECK(sender IN ('user', 'aura')),
    message TEXT NOT NULL,
    timestamp TEXT NOT NULL
  )
`);

// Database helpers
const formatNow = () =>
  new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function getAllMessages() {
  return db
    .prepare('SELECT id, sender, message, timestamp FROM chat_history ORDER BY id ASC')
    .all();
}

export function saveMessage({ sender, role, message, text, timestamp }) {
  const rawSender = sender || role;
  const normalizedSender = rawSender?.toLowerCase() === 'user' ? 'user' : 'aura';
  const cleanMessage = String(message ?? text ?? '').trim();
  if (!cleanMessage) {
    throw new Error('Message text cannot be empty');
  }

  const cleanTimestamp = timestamp || formatNow();

  const stmt = db.prepare(
    'INSERT INTO chat_history (sender, message, timestamp) VALUES (?, ?, ?)'
  );
  const result = stmt.run(normalizedSender, cleanMessage, cleanTimestamp);

  return {
    id: Number(result.lastInsertRowid),
    sender: normalizedSender,
    message: cleanMessage,
    timestamp: cleanTimestamp,
  };
}

export function clearAllMessages() {
  db.prepare('DELETE FROM chat_history').run();
}

// Sanitize ESP32-S3 IP/host (never hardcoded)
function sanitizeS3Ip(rawIp) {
  const cleaned = String(rawIp || '')
    .trim()
    .replace(/^wss?:\/\//i, '')
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '');
  return cleaned || null;
}

// Express App Configuration
const app = express();
app.use(cors());
app.use(express.json());

// GET /api/chat-history - Fetch persisted SQLite chat history
app.get('/api/chat-history', (req, res) => {
  try {
    res.json(getAllMessages());
  } catch (error) {
    console.error('Error fetching chat history:', error);
    res.status(500).json({ error: 'Failed to fetch chat history' });
  }
});

// POST /api/chat-history - Save ESP32-S3 transcript to SQLite
app.post('/api/chat-history', (req, res) => {
  try {
    const { sender, role, message, text, timestamp } = req.body || {};
    if (!message && !text) {
      return res.status(400).json({ error: 'Message text is required' });
    }
    const saved = saveMessage({ sender, role, message, text, timestamp });
    res.status(201).json(saved);
  } catch (error) {
    console.error('Error saving chat message:', error);
    res.status(500).json({ error: error.message || 'Failed to save message' });
  }
});

// DELETE /api/chat-history - Clear SQLite chat_history table
app.delete('/api/chat-history', (req, res) => {
  try {
    clearAllMessages();
    res.json({ success: true, message: 'Chat history cleared' });
  } catch (error) {
    console.error('Error clearing chat history:', error);
    res.status(500).json({ error: 'Failed to clear chat history' });
  }
});

// GET /api/device-status: proxy GET http://<S3_IP>/status
app.get('/api/device-status', async (req, res) => {
  const s3Ip = sanitizeS3Ip(req.query.ip || req.headers['x-s3-ip'] || process.env.S3_IP);
  if (!s3Ip) {
    return res.status(400).json({ connected: false, error: 'ESP32-S3 IP is not configured.' });
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3000);

  try {
    const response = await fetch(`http://${s3Ip}/status`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!response.ok) {
      return res.status(response.status).json({
        connected: false,
        ip: s3Ip,
        error: `Device returned HTTP ${response.status}`,
      });
    }
    const statusData = await response.json();
    return res.json({
      connected: true,
      ip: s3Ip,
      ...statusData,
    });
  } catch (error) {
    return res.status(502).json({
      connected: false,
      ip: s3Ip,
      error: error.name === 'AbortError' ? 'Device status request timed out.' : error.message,
    });
  } finally {
    clearTimeout(timeoutId);
  }
});

const PORT = process.env.PORT || 3001;
const server = http.createServer(app);

server.listen(PORT, () => {
  console.log(`🚀 A.U.R.A SQLite Persistence Server running on http://localhost:${PORT}`);
  console.log(`🗄️ SQLite Database: ${dbPath}`);
});
