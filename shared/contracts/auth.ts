import { z } from 'zod';
import { userSchema, ROLES } from './user.js';

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Имя короче 2 символов').max(60, 'Имя слишком длинное'),
  login: z.string().trim().min(3, 'Логин короче 3 символов').max(40, 'Логин слишком длинный').toLowerCase(),
  password: z.string().min(6, 'Пароль короче 6 символов').max(100),
});

export const createUserSchema = registerSchema.extend({ role: z.enum(ROLES).default('manager') });
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const loginSchema = z.object({
  login: z.string().trim().min(1, 'Введите логин').toLowerCase(),
  password: z.string().min(1, 'Введите пароль'),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const sessionSchema = z.object({ user: userSchema });
export type Session = z.infer<typeof sessionSchema>;
