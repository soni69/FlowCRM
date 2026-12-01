import fs from 'node:fs';
import path from 'node:path';
import { config } from '../../core/config.js';
import { q } from '../../core/db.js';

// Фоновая транскрибация записей звонков через Groq Whisper API.
// Берёт звонки со статусом 'pending', шлёт файл, пишет текст в transcription.

const TABLES = ['lead_calls', 'orphan_calls'];
const MAX_ATTEMPTS = 8;

const pick = () => {
  for (const t of TABLES) {
    const row = q.get(
      `SELECT id, recording_name, transcribe_attempts FROM ${t}
       WHERE recording_name IS NOT NULL AND transcription_status = 'pending'
       ORDER BY id LIMIT 1`,
    );
    if (row) return { table: t, ...row };
  }
  return null;
};

async function transcribeFile(filePath) {
  const data = await fs.promises.readFile(filePath);
  const fd = new FormData();
  fd.append('file', new Blob([data]), path.basename(filePath));
  fd.append('model', config.groqModel);
  fd.append('language', 'ru');
  fd.append('response_format', 'text');
  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.groqApiKey}` },
    body: fd,
  });
  if (res.status === 429) return { retry: true }; // исчерпана квота — просто повторим позже
  if (!res.ok) throw new Error(`Groq ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return { text: (await res.text()).trim() };
}

let busy = false;
async function tick() {
  if (busy) return;
  busy = true;
  try {
    const job = pick();
    if (!job) return;
    const filePath = path.join(config.uploadsDir, job.recording_name);
    try {
      const r = await transcribeFile(filePath);
      if (r.retry) return;
      q.run(
        `UPDATE ${job.table} SET transcription = ?, transcription_status = 'done' WHERE id = ?`,
        r.text || '(тихо/неразборчиво)', job.id,
      );
      console.log(`[transcribe] ${job.table}#${job.id} done (${(r.text || '').length} chars)`);
    } catch (e) {
      const attempts = (job.transcribe_attempts ?? 0) + 1;
      q.run(
        `UPDATE ${job.table} SET transcribe_attempts = ?, transcription_status = ? WHERE id = ?`,
        attempts, attempts >= MAX_ATTEMPTS ? 'error' : 'pending', job.id,
      );
      console.warn(`[transcribe] ${job.table}#${job.id} attempt ${attempts}:`, e.message);
      await new Promise((r) => setTimeout(r, 15000));
    }
  } finally {
    busy = false;
  }
}

export function startTranscriber() {
  if (!config.groqApiKey) return;
  console.log('[transcribe] started, model:', config.groqModel);
  setTimeout(tick, 3000);
  setInterval(tick, 20000).unref();
}
