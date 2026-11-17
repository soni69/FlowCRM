import bcrypt from 'bcryptjs';
import { q, tx } from './db.js';

// Демо-данные при первом запуске (SEED_DEMO=true)
export function seedDemo() {
  if (q.get('SELECT 1 FROM users LIMIT 1')) return;
  const hash = bcrypt.hashSync('demo123', 10);
  tx(() => {
    const ins = (name, email, role) =>
      Number(q.run('INSERT INTO users (name, email, password_hash, role) VALUES (?,?,?,?)', name, email, hash, role).lastInsertRowid);
    const admin = ins('Анна Админова', 'admin@demo.ru', 'admin');
    const lead = ins('Максим Тимлидов', 'lead@demo.ru', 'lead');
    const member = ins('Мария Менеджерова', 'member@demo.ru', 'manager');

    const tag = (name, color) => Number(q.run('INSERT INTO tags (name, color) VALUES (?,?)', name, color).lastInsertRowid);
    const tBug = tag('Баг', '#e06b6b');
    const tFeat = tag('Фича', '#5e6ad2');
    const tUrgent = tag('Срочно', '#f2994a');

    const today = new Date().toISOString().slice(0, 10);
    const plus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

    const task = (title, status, priority, assignee, creator, due, desc = '') =>
      Number(q.run(
        `INSERT INTO tasks (title, description, status, priority, due_date, assignee_id, creator_id)
         VALUES (?,?,?,?,?,?,?)`, title, desc, status, priority, due, assignee, creator).lastInsertRowid);

    const t1 = task('Сверстать страницу входа', 'done', 'medium', member, lead, plus(-2), 'Форма логина + регистрации');
    const t2 = task('Настроить CI для деплоя', 'in_progress', 'high', lead, admin, plus(3));
    const t3 = task('Починить фильтр по датам', 'in_progress', 'high', member, lead, today, 'Фильтр due_before не учитывает часовой пояс');
    const t4 = task('Написать README проекта', 'new', 'low', admin, admin, plus(7));
    const t5 = task('Спроектировать схему отчётов', 'new', 'medium', member, lead, plus(5));
    task('Обновить зависимости', 'new', 'low', null, lead, null);

    for (const [tid, uid, kind] of [[t2, member, 'observer'], [t3, admin, 'participant']]) {
      q.run('INSERT INTO task_members (task_id, user_id, kind) VALUES (?,?,?)', tid, uid, kind);
    }
    for (const [tid, tagId] of [[t3, tBug], [t3, tUrgent], [t1, tFeat], [t5, tFeat]]) {
      q.run('INSERT INTO task_tags (task_id, tag_id) VALUES (?,?)', tid, tagId);
    }
    q.run('INSERT INTO checklist_items (task_id, text, done, position) VALUES (?,?,?,?)', t3, 'Воспроизвести баг', 1, 0);
    q.run('INSERT INTO checklist_items (task_id, text, done, position) VALUES (?,?,?,?)', t3, 'Поправить SQL', 0, 1);
    q.run('INSERT INTO checklist_items (task_id, text, done, position) VALUES (?,?,?,?)', t3, 'Проверить на границе месяца', 0, 2);
    q.run('INSERT INTO task_comments (task_id, author_id, body) VALUES (?,?,?)', t3, lead, 'Баг подтверждён, возьми в работу');
    const proj = Number(q.run(
      "INSERT INTO projects (name, description, color, lead_id) VALUES (?,?,?,?)",
      'Запуск продукта', 'Подготовка релиза v1', '#5e6ad2', lead).lastInsertRowid);
    for (const uid of [admin, lead, member]) {
      q.run('INSERT INTO project_members (project_id, user_id) VALUES (?,?)', proj, uid);
    }
    q.run('UPDATE tasks SET project_id = ? WHERE id IN (?,?)', proj, t2, t3);

    q.run('INSERT INTO sprints (name, goal, start_date, end_date, status) VALUES (?,?,?,?,?)',
      'Спринт 1', 'Стабилизировать базовый функционал', today, plus(13), 'active');
    q.run('UPDATE tasks SET sprint_id = 1 WHERE id IN (?,?)', t2, t3);

    // Демо-лиды для режима «Продажи»
    const leadRow = (name, company, phone, email, source, amount, status, assignee, comment = '') =>
      Number(q.run(
        `INSERT INTO leads (name, company, phone, phone_norm, email, source, amount, comment, status, assignee_id, creator_id)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        name, company, phone, phone.replace(/\D/g, '').slice(-10), email, source, amount,
        comment, status, assignee, admin).lastInsertRowid);

    const l1 = leadRow('Игорь Соколов', 'ООО «Вектор»', '+7 916 555-12-34', 'sokolov@vector.ru', 'Сайт', 180000, 'qualified', member, 'Просит КП до пятницы');
    const l2 = leadRow('Ольга Демидова', 'ИП Демидова', '+7 925 111-22-33', 'olga@demidova.ru', 'Рекомендация', 45000, 'contacted', member);
    leadRow('Павел Круглов', 'АО «Север»', '+7 903 777-88-99', '', 'Холодный обзвон', 0, 'new', member);
    leadRow('Светлана Орлова', 'ООО «Меридиан»', '+7 985 222-44-66', 'orlova@meridian.ru', 'Реклама', 320000, 'offer', lead, 'Согласовывает договор с директором');
    leadRow('Дмитрий Фастов', '', '+7 999 333-55-77', 'fastov@gmail.com', 'Соцсети', 95000, 'won', lead);
    q.run('INSERT INTO lead_comments (lead_id, author_id, body) VALUES (?,?,?)', l1, member, 'Созвонились, интересует тариф «Бизнес»');
    q.run('INSERT INTO lead_comments (lead_id, author_id, body) VALUES (?,?,?)', l1, lead, 'Отправь КП и пример договора');
    q.run('INSERT INTO lead_calls (lead_id, user_id, phone, direction, duration_sec, started_at) VALUES (?,?,?,?,?,?)',
      l1, member, '+79165551234', 'out', 340, new Date(Date.now() - 86400e3).toISOString());
    q.run('INSERT INTO lead_calls (lead_id, user_id, phone, direction, duration_sec, started_at) VALUES (?,?,?,?,?,?)',
      l2, member, '+79251112233', 'in', 95, new Date(Date.now() - 3600e3).toISOString());
    q.run('INSERT INTO tasks (title, status, priority, due_date, assignee_id, creator_id, lead_id) VALUES (?,?,?,?,?,?,?)',
      'Отправить КП Игорю', 'new', 'high', plus(1), member, lead, l1);
    q.run('UPDATE tasks SET lead_id = ? WHERE id = ?', l2, t5);
  })();
  console.log('[seed] Демо-данные созданы: admin@demo.ru / lead@demo.ru / member@demo.ru, пароль demo123');
}
