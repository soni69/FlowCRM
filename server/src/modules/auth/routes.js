import { Router } from 'express';
import { loginSchema } from '@crm/contracts/auth';
import { API as API_PATHS } from '@crm/contracts/api';
import { asyncH, parseBody, httpError } from '../../core/errors.js';
import { createSession, destroySession, findUserByLogin, checkPassword, requireAuth } from './service.js';

export const authRouter = Router();
const p = API_PATHS.auth;

authRouter.post(p.login, asyncH(async (req, res) => {
  const data = parseBody(loginSchema, req.body);
  const dbUser = findUserByLogin(data.login);
  if (!dbUser || !checkPassword(dbUser, data.password)) {
    throw httpError(401, 'Неверный логин или пароль');
  }
  createSession(res, dbUser.id);
  const { password_hash: _ph, ...user } = dbUser;
  res.json({ user });
}));

authRouter.post(p.logout, (req, res) => {
  destroySession(req, res);
  res.status(204).end();
});

authRouter.get(p.me, requireAuth, (req, res) => {
  res.json({ user: req.user });
});
