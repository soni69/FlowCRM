import crypto from 'node:crypto';
import { q, tx, now } from '../../core/db.js';

// ---- Телефоны ----
// Нормализация: только цифры; 11 цифр на 7/8 (РФ) → последние 10.
// По номеру ищем суффиксным сравнением — переживает +7/8/скобки/пробелы.
export const normPhone = (s) => {
  const d = String(s ?? '').replace(/\D/g, '');
  if (d.length === 11 && (d[0] === '7' || d[0] === '8')) return d.slice(1);
  return d;
};

export const findLeadByPhone = (phone) => {
  const n = normPhone(phone);
  if (n.length < 5) return null;
  return q.get(
    `SELECT * FROM leads WHERE phone_norm != '' AND substr(phone_norm, -10) = substr(?, -10)
     ORDER BY updated_at DESC LIMIT 1`, n,
  ) ?? null;
};

// ---- Этапы воронки ----
export const listStages = () =>
  q.all('SELECT * FROM lead_stages ORDER BY position');
export const getStage = (id) => q.get('SELECT * FROM lead_stages WHERE id = ?', id);
export const stageByKey = (key) => q.get('SELECT * FROM lead_stages WHERE key = ?', key);
export const firstStageKey = () =>
  q.get('SELECT key FROM lead_stages ORDER BY position LIMIT 1')?.key ?? 'new';
export const doneStageKeys = () =>
  q.all("SELECT key FROM lead_stages WHERE outcome IS NOT NULL").map((r) => r.key);

export function createStage({ name, color }) {
  const pos = q.get('SELECT COALESCE(MAX(position), -1) + 1 p FROM lead_stages').p;
  const key = 'stg_' + crypto.randomBytes(4).toString('hex');
  const { lastInsertRowid } = q.run(
    'INSERT INTO lead_stages (key, name, color, position) VALUES (?,?,?,?)', key, name, color, pos,
  );
  return getStage(Number(lastInsertRowid));
}

export function updateStage(id, { name, color, outcome }) {
  const st = getStage(id);
  if (!st) return null;
  q.run(
    'UPDATE lead_stages SET name = ?, color = ?, outcome = ? WHERE id = ?',
    name ?? st.name, color ?? st.color,
    outcome === undefined ? st.outcome : outcome, id,
  );
  return getStage(id);
}

export const reorderStages = (ids) => tx(() => {
  ids.forEach((id, i) => q.run('UPDATE lead_stages SET position = ? WHERE id = ?', i, id));
})();

export function deleteStage(id) {
  const st = getStage(id);
  if (!st) return { error: 'Этап не найден', status: 404 };
  const cnt = q.get('SELECT COUNT(*) c FROM leads WHERE status = ?', st.key).c;
  if (cnt) return { error: `На этапе ${cnt} лидов — сначала переместите их`, status: 409 };
  if (q.get('SELECT COUNT(*) c FROM lead_stages').c <= 1) {
    return { error: 'Нельзя удалить последний этап', status: 400 };
  }
  q.run('DELETE FROM lead_stages WHERE id = ?', id);
  return { ok: true };
}

// ---- Лиды ----
export const getLead = (id) => q.get('SELECT * FROM leads WHERE id = ?', id);

export function attachView(leads) {
  if (!leads.length) return [];
  const ids = leads.map((l) => l.id);
  const ph = ids.map(() => '?').join(',');
  const userIds = [...new Set(leads.flatMap((l) => [l.assignee_id, l.creator_id]).filter(Boolean))];
  const users = userIds.length
    ? Object.fromEntries(
        q.all(`SELECT id,name,login,role,created_at FROM users WHERE id IN (${userIds.map(() => '?').join(',')})`, ...userIds)
          .map((u) => [u.id, u]),
      )
    : {};
  const counts = new Map(q.all(
    `SELECT l.id,
       (SELECT COUNT(*) FROM lead_comments c WHERE c.lead_id = l.id)   AS comments,
       (SELECT COUNT(*) FROM tasks t WHERE t.lead_id = l.id)           AS tasks,
       (SELECT COUNT(*) FROM lead_calls lc WHERE lc.lead_id = l.id)    AS calls
     FROM leads l WHERE l.id IN (${ph})`, ...ids,
  ).map((r) => [r.id, r]));
  return leads.map((l) => ({
    ...l,
    assignee: l.assignee_id ? (users[l.assignee_id] ?? null) : null,
    creator: users[l.creator_id],
    counts: counts.get(l.id),
  }));
}

export function listLeads(user, { q: search, status, assignee_id } = {}) {
  const where = [];
  const params = [];
  if (user.role === 'manager') {
    where.push('(l.assignee_id = ? OR l.creator_id = ?)');
    params.push(user.id, user.id);
  }
  if (status) { where.push('l.status = ?'); params.push(status); }
  if (assignee_id) { where.push('l.assignee_id = ?'); params.push(assignee_id); }
  if (search) {
    where.push(`(loweruni(l.name) LIKE ? OR loweruni(l.company) LIKE ? OR l.phone LIKE ? OR loweruni(l.email) LIKE ?)`);
    const p = `%${String(search).toLowerCase()}%`;
    params.push(p, p, `%${normPhone(search) || search}%`, p);
  }
  const rows = q.all(
    `SELECT l.* FROM leads l ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY l.updated_at DESC`,
    ...params,
  );
  return attachView(rows);
}

export function createLeadRow(data, creatorId) {
  const { lastInsertRowid } = q.run(
    `INSERT INTO leads (name, company, phone, phone_norm, email, source, amount, comment, status, assignee_id, creator_id)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    data.name, data.company ?? '', data.phone ?? '', normPhone(data.phone),
    data.email ?? '', data.source ?? '', data.amount ?? 0, data.comment ?? '',
    data.status ?? firstStageKey(), data.assignee_id ?? null, creatorId,
  );
  return Number(lastInsertRowid);
}

export function updateLeadRow(id, fields) {
  if ('phone' in fields) fields.phone_norm = normPhone(fields.phone);
  const sets = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
  q.run(`UPDATE leads SET ${sets}, updated_at = ? WHERE id = ?`, ...Object.values(fields), now(), id);
}

export const deleteLeadRow = (id) => q.run('DELETE FROM leads WHERE id = ?', id);

// ---- Комментарии ----
export const listComments = (leadId) =>
  q.all(
    `SELECT c.*, u.name, u.login, u.role, u.created_at AS u_created
     FROM lead_comments c JOIN users u ON u.id = c.author_id
     WHERE c.lead_id = ? ORDER BY c.id ASC`, leadId,
  ).map((c) => ({
    id: c.id, lead_id: c.lead_id, author_id: c.author_id, body: c.body, created_at: c.created_at,
    author: { id: c.author_id, name: c.name, login: c.login, role: c.role, created_at: c.u_created },
  }));

export const getComment = (id) => q.get('SELECT * FROM lead_comments WHERE id = ?', id);

// ---- События ----
export function recordLeadEvent(leadId, actorId, type, payload = {}) {
  q.run(
    'INSERT INTO lead_events (lead_id, actor_id, type, payload) VALUES (?,?,?,?)',
    leadId, actorId, type, JSON.stringify(payload),
  );
}

export const listLeadEvents = (leadId, limit = 200) =>
  q.all(
    `SELECT e.*, u.name AS actor_name, u.login AS actor_login, u.role AS actor_role, u.created_at AS actor_created
     FROM lead_events e JOIN users u ON u.id = e.actor_id
     WHERE e.lead_id = ? ORDER BY e.id DESC LIMIT ?`, leadId, limit,
  ).map((e) => ({
    id: e.id, lead_id: e.lead_id, actor_id: e.actor_id, type: e.type,
    payload: JSON.parse(e.payload), created_at: e.created_at,
    actor: { id: e.actor_id, name: e.actor_name, login: e.actor_login, role: e.actor_role, created_at: e.actor_created },
  }));

// ---- Звонки ----
const withCallUser = (c) => ({
  ...c,
  user: c.user_id ? q.get('SELECT id, name, login, role, created_at FROM users WHERE id = ?', c.user_id) : null,
});

export const listCalls = (leadId) =>
  q.all('SELECT * FROM lead_calls WHERE lead_id = ? ORDER BY started_at DESC', leadId).map(withCallUser);

export const listAllCalls = (user) => {
  const vis = user.role === 'manager'
    ? 'WHERE l.assignee_id = ? OR l.creator_id = ?'
    : '';
  const params = user.role === 'manager' ? [user.id, user.id] : [];
  return q.all(
    `SELECT c.*, l.name AS lead_name, l.company AS lead_company
     FROM lead_calls c JOIN leads l ON l.id = c.lead_id ${vis}
     ORDER BY c.started_at DESC LIMIT 500`, ...params,
  ).map((c) => ({ ...withCallUser(c), lead_name: c.lead_name, lead_company: c.lead_company }));
};

export const getCall = (id) => q.get('SELECT * FROM lead_calls WHERE id = ?', id);

export function createCallRow({ lead_id, user_id, phone, direction, duration_sec, started_at }) {
  const { lastInsertRowid } = q.run(
    `INSERT INTO lead_calls (lead_id, user_id, phone, direction, duration_sec, started_at)
     VALUES (?,?,?,?,?,?)`,
    lead_id, user_id ?? null, phone ?? '', direction ?? 'out', duration_sec ?? 0, started_at,
  );
  return Number(lastInsertRowid);
}

export const setCallRecording = (id, filename, origName) =>
  q.run('UPDATE lead_calls SET recording_name = ?, recording_orig = ? WHERE id = ?', filename, origName, id);

// Запись загружена — пометить на транскрибацию (воркер подхватит)
export const markTranscriptionPending = (table, id) =>
  q.run(`UPDATE ${table} SET transcription = NULL, transcription_status = 'pending', transcribe_attempts = 0 WHERE id = ?`, id);

// ---- Неопознанные звонки (без лида) ----
export function createOrphanCall({ user_id, phone, direction, duration_sec, started_at }) {
  const { lastInsertRowid } = q.run(
    `INSERT INTO orphan_calls (user_id, phone, direction, duration_sec, started_at)
     VALUES (?,?,?,?,?)`,
    user_id ?? null, phone ?? '', direction ?? 'out', duration_sec ?? 0, started_at,
  );
  return Number(lastInsertRowid);
}

export const getOrphanCall = (id) => q.get('SELECT * FROM orphan_calls WHERE id = ?', id);

export const setOrphanRecording = (id, filename, origName) =>
  q.run('UPDATE orphan_calls SET recording_name = ?, recording_orig = ? WHERE id = ?', filename, origName, id);

export const deleteOrphanCall = (id) => q.run('DELETE FROM orphan_calls WHERE id = ?', id);

// Когда появляется лид с номером — переносим в него все неопознанные звонки с этого номера.
// Менеджер переносит только свои сироты, тимлид/админ — всех.
export function attachOrphansToLead(lead, user = null) {
  const n = normPhone(lead?.phone);
  if (!lead || n.length < 5) return 0;
  const suffix = n.slice(-10);
  let moved = 0;
  for (const oc of q.all('SELECT * FROM orphan_calls')) {
    if (normPhone(oc.phone).slice(-10) !== suffix) continue;
    if (user?.role === 'manager' && oc.user_id !== user.id) continue;
    const callId = createCallRow({
      lead_id: lead.id, user_id: oc.user_id, phone: oc.phone,
      direction: oc.direction, duration_sec: oc.duration_sec, started_at: oc.started_at,
    });
    if (oc.recording_name) {
      setCallRecording(callId, oc.recording_name, oc.recording_orig);
      q.run('UPDATE lead_calls SET transcription = ?, transcription_status = ? WHERE id = ?',
        oc.transcription, oc.transcription_status, callId);
    }
    deleteOrphanCall(oc.id);
    moved += 1;
  }
  return moved;
}

// Менеджер видит свои, тимлид и админ — все
export const listOrphanCalls = (user) =>
  q.all(
    `SELECT * FROM orphan_calls ${user.role === 'manager' ? 'WHERE user_id = ?' : ''}
     ORDER BY started_at DESC LIMIT 500`,
    ...(user.role === 'manager' ? [user.id] : []),
  ).map(withCallUser);

// ---- Закрепы ленты ----
export const listPins = (leadId) =>
  q.all('SELECT kind, item_id, created_at FROM lead_pins WHERE lead_id = ?', leadId);

// Переключение закрепа; возвращает новое состояние
export function togglePin(leadId, kind, itemId) {
  const exists = q.get(
    'SELECT 1 FROM lead_pins WHERE lead_id = ? AND kind = ? AND item_id = ?', leadId, kind, itemId,
  );
  if (exists) {
    q.run('DELETE FROM lead_pins WHERE lead_id = ? AND kind = ? AND item_id = ?', leadId, kind, itemId);
    return false;
  }
  q.run('INSERT INTO lead_pins (lead_id, kind, item_id) VALUES (?,?,?)', leadId, kind, itemId);
  return true;
}

export { tx, q, now };
