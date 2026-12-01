import { Router } from 'express';
import { z } from 'zod';
import { asyncH, parseBody } from '../../core/errors.js';
import { can, visibleTasksWhere } from '../roles/index.js';
import { q } from '../../core/db.js';

export const reportsRouter = Router();

const overviewSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  users: z.string().optional(),          // '1,2,3' — сотрудники
  stage: z.string().optional(),          // этап воронки
  status: z.string().optional(),         // статус задачи
  source: z.string().optional(),         // источник лида
  tag_id: z.coerce.number().int().positive().optional(),
  group: z.enum(['stage', 'user', 'period']).default('stage'),
});

// Видимость лидов — та же логика, что в leads/repo: manager видит только свои
const leadsVis = (user) => user.role === 'manager'
  ? { sql: '(l.assignee_id = ? OR l.creator_id = ?)', params: [user.id, user.id] }
  : { sql: '1=1', params: [] };

reportsRouter.get('/api/reports/overview', asyncH(async (req, res) => {
  const p = parseBody(overviewSchema, req.query);
  const from = p.from ?? '2000-01-01';
  const to = p.to ?? '2100-01-01';
  const toTs = `${to}T23:59:59`;
  const teamWide = can(req.user, 'report.team');
  const userIds = (p.users ?? '').split(',').map(Number).filter((n) => n > 0);
  const userPh = userIds.map(() => '?').join(',');
  const useUsers = teamWide && userIds.length > 0;

  // ---- Лиды (продажи) ----
  const lv = leadsVis(req.user);
  const lConds = [lv.sql, 'date(l.created_at) BETWEEN ? AND ?'];
  const lArgs = [...lv.params, from, to];
  if (useUsers) { lConds.push(`l.assignee_id IN (${userPh})`); lArgs.push(...userIds); }
  if (p.stage) { lConds.push('l.status = ?'); lArgs.push(p.stage); }
  if (p.source) { lConds.push('l.source = ?'); lArgs.push(p.source); }
  const lWhere = lConds.join(' AND ');

  const sources = q.all(
    `SELECT DISTINCT l.source FROM leads l WHERE ${lv.sql} AND l.source != '' ORDER BY l.source`,
    ...lv.params,
  ).map((r) => r.source);

  const salesTotals = q.get(`
    SELECT COUNT(*) AS leads, COALESCE(SUM(l.amount),0) AS amount,
      COALESCE(SUM(s.outcome = 'won'),0)  AS won,
      COALESCE(SUM(CASE WHEN s.outcome = 'won'  THEN l.amount ELSE 0 END),0) AS won_amount,
      COALESCE(SUM(s.outcome = 'lost'),0) AS lost,
      COALESCE(SUM(CASE WHEN s.outcome = 'lost' THEN l.amount ELSE 0 END),0) AS lost_amount
    FROM leads l LEFT JOIN lead_stages s ON s.key = l.status
    WHERE ${lWhere}`, ...lArgs);
  const decided = salesTotals.won + salesTotals.lost;
  salesTotals.conversion = decided ? Math.round((100 * salesTotals.won) / decided) : null;

  let salesRows;
  if (p.group === 'user') {
    salesRows = q.all(`
      SELECT u.id AS user_id, COALESCE(u.name, 'Без ответственного') AS name,
        COUNT(l.id) AS count, COALESCE(SUM(l.amount),0) AS amount,
        COALESCE(SUM(s.outcome = 'won'),0) AS won,
        COALESCE(SUM(CASE WHEN s.outcome = 'won' THEN l.amount ELSE 0 END),0) AS won_amount
      FROM leads l LEFT JOIN lead_stages s ON s.key = l.status LEFT JOIN users u ON u.id = l.assignee_id
      WHERE ${lWhere} GROUP BY l.assignee_id ORDER BY amount DESC`, ...lArgs);
  } else if (p.group === 'period') {
    const monthly = (new Date(to) - new Date(from)) > 62 * 864e5 || from === '2000-01-01';
    const bucket = monthly ? "strftime('%Y-%m', l.created_at)" : "strftime('%Y-%W', l.created_at)";
    salesRows = q.all(`
      SELECT ${bucket} AS period, COUNT(*) AS count, COALESCE(SUM(l.amount),0) AS amount
      FROM leads l WHERE ${lWhere} GROUP BY period ORDER BY period`, ...lArgs);
  } else {
    salesRows = q.all(`
      SELECT s.key, s.name, s.color, s.outcome,
        COUNT(l.id) AS count, COALESCE(SUM(l.amount),0) AS amount
      FROM lead_stages s LEFT JOIN leads l ON l.status = s.key AND ${lWhere}
      GROUP BY s.id ORDER BY s.position`, ...lArgs);
  }

  // ---- Задачи ----
  const tv = visibleTasksWhere(req.user, 't');
  const tConds = [tv.sql];
  const tArgs = [...tv.params];
  if (!teamWide) { tConds.push('(t.assignee_id = ? OR t.creator_id = ?)'); tArgs.push(req.user.id, req.user.id); }
  if (useUsers) { tConds.push(`t.assignee_id IN (${userPh})`); tArgs.push(...userIds); }
  if (p.status) { tConds.push('t.status = ?'); tArgs.push(p.status); }
  if (p.tag_id) { tConds.push('EXISTS (SELECT 1 FROM task_tags tt WHERE tt.task_id = t.id AND tt.tag_id = ?)'); tArgs.push(p.tag_id); }
  const tWhere = tConds.join(' AND ');

  const taskTotals = q.get(`
    SELECT COUNT(*) AS total,
      COALESCE(SUM(t.status NOT IN (SELECT key FROM board_columns WHERE is_done = 1)),0) AS in_progress,
      COALESCE(SUM(t.status     IN (SELECT key FROM board_columns WHERE is_done = 1)),0) AS done,
      COALESCE(SUM(t.due_date IS NOT NULL AND t.due_date < date('now')
        AND t.status NOT IN (SELECT key FROM board_columns WHERE is_done = 1)),0) AS overdue
    FROM tasks t WHERE ${tWhere} AND date(t.created_at) BETWEEN ? AND ?`, ...tArgs, from, to);

  const byStatus = q.all(`
    SELECT c.key, c.name, c.color, COUNT(t.id) AS count
    FROM board_columns c
    LEFT JOIN tasks t ON t.status = c.key AND ${tWhere} AND date(t.created_at) BETWEEN ? AND ?
    GROUP BY c.id ORDER BY c.position`, ...tArgs, from, to);

  const doneByUser = q.all(`
    SELECT u.id AS user_id, u.name, COUNT(t.id) AS done_count
    FROM tasks t JOIN users u ON u.id = COALESCE(t.assignee_id, t.creator_id)
    WHERE ${tWhere} AND t.status IN (SELECT key FROM board_columns WHERE is_done = 1)
      AND t.updated_at BETWEEN ? AND ?
    GROUP BY u.id ORDER BY done_count DESC`, ...tArgs, from, toTs);

  const overdue = q.all(`
    SELECT t.id AS task_id, t.title, t.due_date, u.name AS assignee_name
    FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id
    WHERE ${tWhere} AND t.due_date IS NOT NULL AND t.due_date < date('now')
      AND t.status NOT IN (SELECT key FROM board_columns WHERE is_done = 1)
    ORDER BY t.due_date`, ...tArgs);

  // ---- Звонки ----
  const cConds = [lv.sql, 'date(c.started_at) BETWEEN ? AND ?'];
  const cArgs = [...lv.params, from, to];
  if (useUsers) { cConds.push(`c.user_id IN (${userPh})`); cArgs.push(...userIds); }
  const cWhere = cConds.join(' AND ');

  const callsTotals = q.get(`
    SELECT COUNT(*) AS count, COALESCE(SUM(c.duration_sec),0) AS seconds
    FROM lead_calls c JOIN leads l ON l.id = c.lead_id WHERE ${cWhere}`, ...cArgs);

  const callsByUser = q.all(`
    SELECT c.user_id, COALESCE(u.name, 'Система') AS name, COUNT(*) AS count,
      COALESCE(SUM(c.duration_sec),0) AS seconds,
      COALESCE(SUM(c.direction = 'in'),0) AS in_count,
      COALESCE(SUM(c.direction = 'out'),0) AS out_count
    FROM lead_calls c JOIN leads l ON l.id = c.lead_id LEFT JOIN users u ON u.id = c.user_id
    WHERE ${cWhere} GROUP BY c.user_id ORDER BY count DESC`, ...cArgs);

  // ---- Время ----
  const timeByUser = q.all(`
    SELECT u.id AS user_id, u.name, COALESCE(SUM(te.minutes),0) AS minutes
    FROM time_entries te JOIN users u ON u.id = te.user_id
    JOIN tasks t ON t.id = te.task_id
    WHERE ${tWhere} AND te.work_date BETWEEN ? AND ?
    GROUP BY u.id ORDER BY minutes DESC`, ...tArgs, from, to);

  res.json({
    sources,
    sales: { totals: salesTotals, rows: salesRows },
    tasks: { totals: taskTotals, by_status: byStatus, by_user: doneByUser, overdue },
    calls: { totals: callsTotals, by_user: callsByUser },
    time: { by_user: timeByUser },
  });
}));

// ---- Сохранённые пресеты отчётов (персональные) ----
const presetSchema = z.object({
  name: z.string().trim().min(1, 'Введите название').max(80),
  config: z.record(z.string(), z.unknown()).default({}),
});

reportsRouter.get('/api/reports/presets', asyncH(async (req, res) => {
  const presets = q.all('SELECT * FROM report_presets WHERE user_id = ? ORDER BY id', req.user.id)
    .map((r) => ({ ...r, config: JSON.parse(r.config) }));
  res.json({ presets });
}));

reportsRouter.post('/api/reports/presets', asyncH(async (req, res) => {
  const { name, config } = parseBody(presetSchema, req.body);
  const { lastInsertRowid } = q.run(
    'INSERT INTO report_presets (user_id, name, config) VALUES (?,?,?)',
    req.user.id, name, JSON.stringify(config),
  );
  res.status(201).json({ preset: { id: Number(lastInsertRowid), name, config } });
}));

reportsRouter.delete('/api/reports/presets/:id', asyncH(async (req, res) => {
  q.run('DELETE FROM report_presets WHERE id = ? AND user_id = ?', Number(req.params.id), req.user.id);
  res.status(204).end();
}));
