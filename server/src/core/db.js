import Database from 'better-sqlite3';
import path from 'node:path';
import { config } from './config.js';

export const db = new Database(path.join(config.dataDir, 'crm.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Регистронезависимый lower для Unicode (встроенный LOWER знает только ASCII)
db.function('loweruni', { deterministic: true }, (s) => String(s ?? '').toLowerCase());

// Короткие хелперы
export const q = {
  all: (sql, ...params) => db.prepare(sql).all(...params),
  get: (sql, ...params) => db.prepare(sql).get(...params),
  run: (sql, ...params) => db.prepare(sql).run(...params),
};
export const tx = (fn) => db.transaction(fn);
export const now = () => new Date().toISOString();

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  login         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'manager' CHECK (role IN ('admin','lead','manager')),
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sprints (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  goal       TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL,
  end_date   TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','active','closed'))
);
CREATE TABLE IF NOT EXISTS tasks (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  title         TEXT NOT NULL,
  description   TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'new',
  priority      TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high')),
  start_date    TEXT,
  due_date      TEXT,
  assignee_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  creator_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id     INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
  sprint_id     INTEGER REFERENCES sprints(id) ON DELETE SET NULL,
  lead_id       INTEGER REFERENCES leads(id) ON DELETE SET NULL,
  time_estimate INTEGER NOT NULL DEFAULT 0,
  recurrence    TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS task_members (
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind    TEXT NOT NULL CHECK (kind IN ('participant','observer')),
  PRIMARY KEY (task_id, user_id, kind)
);
CREATE TABLE IF NOT EXISTS checklist_items (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id  INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  text     TEXT NOT NULL,
  done     INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS task_comments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id    INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS task_attachments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  uploader_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  filename    TEXT NOT NULL,
  orig_name   TEXT NOT NULL,
  size        INTEGER NOT NULL,
  mime        TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS task_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id    INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  actor_id   INTEGER NOT NULL REFERENCES users(id),
  type       TEXT NOT NULL,
  payload    TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS tags (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  name  TEXT NOT NULL UNIQUE,
  color TEXT NOT NULL DEFAULT '#888888'
);
CREATE TABLE IF NOT EXISTS task_tags (
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  tag_id  INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, tag_id)
);
CREATE TABLE IF NOT EXISTS time_entries (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id    INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  minutes    INTEGER NOT NULL CHECK (minutes > 0),
  work_date  TEXT NOT NULL,
  comment    TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS notifications (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id    INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  read       INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, read);
CREATE TABLE IF NOT EXISTS board_columns (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  key      TEXT NOT NULL UNIQUE,
  name     TEXT NOT NULL,
  color    TEXT NOT NULL DEFAULT '#5e6ad2',
  position INTEGER NOT NULL DEFAULT 0,
  is_done       INTEGER NOT NULL DEFAULT 0,
  hidden        INTEGER NOT NULL DEFAULT 0,
  allowed_to    TEXT,
  auto_subtasks TEXT NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS task_templates (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  priority    TEXT NOT NULL DEFAULT 'medium',
  checklist   TEXT NOT NULL DEFAULT '[]',
  creator_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS report_presets (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  config     TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Режим «Продажи»: воронка лидов
CREATE TABLE IF NOT EXISTS lead_stages (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  key      TEXT NOT NULL UNIQUE,
  name     TEXT NOT NULL,
  color    TEXT NOT NULL DEFAULT '#5e6ad2',
  position INTEGER NOT NULL DEFAULT 0,
  outcome  TEXT CHECK (outcome IN ('won','lost'))
);
CREATE TABLE IF NOT EXISTS leads (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  company     TEXT NOT NULL DEFAULT '',
  phone       TEXT NOT NULL DEFAULT '',
  phone_norm  TEXT NOT NULL DEFAULT '',
  email       TEXT NOT NULL DEFAULT '',
  source      TEXT NOT NULL DEFAULT '',
  amount      INTEGER NOT NULL DEFAULT 0,
  comment     TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'new',
  assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  creator_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS lead_comments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id    INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS lead_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id    INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  actor_id   INTEGER NOT NULL REFERENCES users(id),
  type       TEXT NOT NULL,
  payload    TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS lead_pins (
  lead_id    INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('comment','task','call')),
  item_id    INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (lead_id, kind, item_id)
);
CREATE TABLE IF NOT EXISTS lead_calls (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id        INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  user_id        INTEGER REFERENCES users(id) ON DELETE SET NULL,
  phone          TEXT NOT NULL DEFAULT '',
  direction      TEXT NOT NULL DEFAULT 'out' CHECK (direction IN ('in','out')),
  duration_sec   INTEGER NOT NULL DEFAULT 0,
  started_at     TEXT NOT NULL,
  recording_name TEXT,
  recording_orig TEXT,
  transcription  TEXT,
  transcription_status TEXT,
  transcribe_attempts INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS orphan_calls (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id        INTEGER REFERENCES users(id) ON DELETE SET NULL,
  phone          TEXT NOT NULL DEFAULT '',
  direction      TEXT NOT NULL DEFAULT 'out' CHECK (direction IN ('in','out')),
  duration_sec   INTEGER NOT NULL DEFAULT 0,
  started_at     TEXT NOT NULL,
  recording_name TEXT,
  recording_orig TEXT,
  transcription  TEXT,
  transcription_status TEXT,
  transcribe_attempts INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_orphan_calls_user ON orphan_calls(user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status    ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_assignee  ON tasks(assignee_id);
CREATE INDEX IF NOT EXISTS idx_tasks_parent    ON tasks(parent_id);
CREATE INDEX IF NOT EXISTS idx_tasks_sprint    ON tasks(sprint_id);
CREATE INDEX IF NOT EXISTS idx_tasks_due       ON tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_events_task     ON task_events(task_id);
CREATE INDEX IF NOT EXISTS idx_members_user    ON task_members(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user   ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_leads_status    ON leads(status);
CREATE INDEX IF NOT EXISTS idx_leads_assignee  ON leads(assignee_id);
CREATE INDEX IF NOT EXISTS idx_leads_phonenorm ON leads(phone_norm);
CREATE INDEX IF NOT EXISTS idx_lead_events     ON lead_events(lead_id);
CREATE INDEX IF NOT EXISTS idx_lead_calls      ON lead_calls(lead_id);
`;

export function migrate() {
  db.exec(SCHEMA);
  let taskCols = db.prepare('PRAGMA table_info(tasks)').all().map((c) => c.name);
  if (!taskCols.includes('due_time')) db.exec('ALTER TABLE tasks ADD COLUMN due_time TEXT');

  // Сущность «проект» убрана из продукта: старые таблицы дропаем,
  // tasks.project_id — ребилдом (висячий FK иначе ломает любые записи в tasks)
  if (taskCols.includes('project_id')) {
    db.pragma('foreign_keys = OFF');
    db.transaction(() => {
      db.exec('DROP TABLE IF EXISTS project_stages');
      db.exec('DROP TABLE IF EXISTS project_members');
      db.exec('DROP TABLE IF EXISTS projects');
      db.exec(`CREATE TABLE tasks_new (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        title         TEXT NOT NULL,
        description   TEXT NOT NULL DEFAULT '',
        status        TEXT NOT NULL DEFAULT 'new',
        priority      TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high')),
        start_date    TEXT,
        due_date      TEXT,
        due_time      TEXT,
        assignee_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
        creator_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        parent_id     INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
        sprint_id     INTEGER REFERENCES sprints(id) ON DELETE SET NULL,
        lead_id       INTEGER REFERENCES leads(id) ON DELETE SET NULL,
        time_estimate INTEGER NOT NULL DEFAULT 0,
        recurrence    TEXT,
        created_at    TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
      )`);
      const keep = ['id','title','description','status','priority','start_date','due_date','due_time','assignee_id','creator_id','parent_id','sprint_id','lead_id','time_estimate','recurrence','created_at','updated_at']
        .filter((c) => taskCols.includes(c));
      db.exec(`INSERT INTO tasks_new (${keep.join(',')}) SELECT ${keep.join(',')} FROM tasks`);
      db.exec('DROP TABLE tasks');
      db.exec('ALTER TABLE tasks_new RENAME TO tasks');
      db.exec(`CREATE INDEX IF NOT EXISTS idx_tasks_status   ON tasks(status);
               CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(assignee_id);
               CREATE INDEX IF NOT EXISTS idx_tasks_parent   ON tasks(parent_id);
               CREATE INDEX IF NOT EXISTS idx_tasks_sprint   ON tasks(sprint_id);
               CREATE INDEX IF NOT EXISTS idx_tasks_due      ON tasks(due_date);
               CREATE INDEX IF NOT EXISTS idx_tasks_lead     ON tasks(lead_id)`);
    })();
    db.pragma('foreign_keys = ON');
    taskCols = db.prepare('PRAGMA table_info(tasks)').all().map((c) => c.name);
  }
  const userCols2 = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols2.includes('telegram_chat_id')) db.exec('ALTER TABLE users ADD COLUMN telegram_chat_id TEXT');
  // email → login: вход без почты
  if (userCols2.includes('email')) db.exec('ALTER TABLE users RENAME COLUMN email TO login');

  // Новые роли: member→manager, manager→lead (через временную метку)
  const usersSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get()?.sql ?? '';
  if (usersSql.includes("'member'")) {
    db.exec('DROP TABLE IF EXISTS users_new');
    db.exec(`CREATE TABLE users_new (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      name          TEXT NOT NULL,
      login         TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role          TEXT NOT NULL DEFAULT 'manager' CHECK (role IN ('admin','lead','manager')),
      phone         TEXT,
      telegram      TEXT,
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    const ucols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
    const keep = ['id','name','login','password_hash','role','phone','telegram','created_at'].filter((c) => ucols.includes(c));
    // ремап ролей прямо в SELECT (member→manager, manager→lead)
    const sel = keep.map((c) => c === 'role'
      ? `CASE role WHEN 'manager' THEN 'lead' WHEN 'member' THEN 'manager' ELSE role END`
      : c).join(',');
    db.exec(`INSERT INTO users_new (${keep.join(',')}) SELECT ${sel} FROM users`);
    db.exec('DROP TABLE users');
    db.exec('ALTER TABLE users_new RENAME TO users');
  }

  // Колонки доски по умолчанию
  if (!db.prepare('SELECT COUNT(*) c FROM board_columns').get().c) {
    const ins = db.prepare('INSERT INTO board_columns (key, name, color, position, is_done) VALUES (?,?,?,?,?)');
    ins.run('new', 'Новая', '#26b5ce', 0, 0);
    ins.run('in_progress', 'В работе', '#f2c94c', 1, 0);
    ins.run('done', 'Завершена', '#4cb782', 2, 1);
  }

  // Этапы воронки продаж по умолчанию
  if (!db.prepare('SELECT COUNT(*) c FROM lead_stages').get().c) {
    const ins = db.prepare('INSERT INTO lead_stages (key, name, color, position, outcome) VALUES (?,?,?,?,?)');
    ins.run('new', 'Новый', '#26b5ce', 0, null);
    ins.run('contacted', 'Контакт установлен', '#8b7cf6', 1, null);
    ins.run('qualified', 'Квалификация', '#f2c94c', 2, null);
    ins.run('offer', 'Предложение', '#f2994a', 3, null);
    ins.run('won', 'Успех', '#4cb782', 4, 'won');
    ins.run('lost', 'Отказ', '#e05c5c', 5, 'lost');
  }

  // Лиды ссылаются на задачи («задачи внутри лида») — tasks.lead_id
  const taskColsL = db.prepare('PRAGMA table_info(tasks)').all().map((c) => c.name);
  if (!taskColsL.includes('lead_id')) {
    db.exec('ALTER TABLE tasks ADD COLUMN lead_id INTEGER REFERENCES leads(id) ON DELETE SET NULL');
    db.exec('CREATE INDEX IF NOT EXISTS idx_tasks_lead ON tasks(lead_id)');
  }

  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols.includes('phone')) db.exec('ALTER TABLE users ADD COLUMN phone TEXT');
  if (!userCols.includes('telegram')) db.exec('ALTER TABLE users ADD COLUMN telegram TEXT');

  const colCols = db.prepare('PRAGMA table_info(board_columns)').all().map((c) => c.name);
  if (!colCols.includes('allowed_to')) db.exec('ALTER TABLE board_columns ADD COLUMN allowed_to TEXT');
  if (!colCols.includes('auto_subtasks')) db.exec("ALTER TABLE board_columns ADD COLUMN auto_subtasks TEXT NOT NULL DEFAULT '[]'");

  for (const tbl of ['lead_calls', 'orphan_calls']) {
    const cols = db.prepare(`PRAGMA table_info(${tbl})`).all().map((c) => c.name);
    if (!cols.includes('transcription')) db.exec(`ALTER TABLE ${tbl} ADD COLUMN transcription TEXT`);
    if (!cols.includes('transcription_status')) db.exec(`ALTER TABLE ${tbl} ADD COLUMN transcription_status TEXT`);
    if (!cols.includes('transcribe_attempts')) db.exec(`ALTER TABLE ${tbl} ADD COLUMN transcribe_attempts INTEGER NOT NULL DEFAULT 0`);
  }

  // Статусы стали динамическими — убираем CHECK со tasks.status ребилдом
  const tableSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='tasks'").get()?.sql ?? '';
  if (/CHECK\s*\(\s*status\s+IN/i.test(tableSql)) {
    db.pragma('foreign_keys = OFF');
    db.transaction(() => {
      const cols = db.prepare('PRAGMA table_info(tasks)').all().map((c) => c.name);
      db.exec(`CREATE TABLE tasks_new (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        title         TEXT NOT NULL,
        description   TEXT NOT NULL DEFAULT '',
        status        TEXT NOT NULL DEFAULT 'new',
        priority      TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high')),
        start_date    TEXT,
        due_date      TEXT,
        due_time      TEXT,
        assignee_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
        creator_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        parent_id     INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
        sprint_id     INTEGER REFERENCES sprints(id) ON DELETE SET NULL,
        lead_id       INTEGER REFERENCES leads(id) ON DELETE SET NULL,
        time_estimate INTEGER NOT NULL DEFAULT 0,
        recurrence    TEXT,
        created_at    TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
      )`);
      const keep = ['id','title','description','status','priority','start_date','due_date','due_time','assignee_id','creator_id','parent_id','sprint_id','lead_id','time_estimate','recurrence','created_at','updated_at']
        .filter((c) => cols.includes(c));
      db.exec(`INSERT INTO tasks_new (${keep.join(',')}) SELECT ${keep.join(',')} FROM tasks`);
      db.exec('DROP TABLE tasks');
      db.exec('ALTER TABLE tasks_new RENAME TO tasks');
      db.exec(`CREATE INDEX IF NOT EXISTS idx_tasks_status   ON tasks(status);
               CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(assignee_id);
               CREATE INDEX IF NOT EXISTS idx_tasks_parent   ON tasks(parent_id);
               CREATE INDEX IF NOT EXISTS idx_tasks_sprint   ON tasks(sprint_id);
               CREATE INDEX IF NOT EXISTS idx_tasks_due      ON tasks(due_date)`);
    })();
    db.pragma('foreign_keys = ON');
  }
}
