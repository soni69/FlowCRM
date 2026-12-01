import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { authApi } from '../api';
import { Button, Field, Input } from '../../../shared/ui';
import { ApiError } from '../../../shared/api/client';
import { AuthLayout } from './AuthLayout';

export function LoginPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [login_, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const login = useMutation({
    mutationFn: () => authApi.login({ login: login_, password }),
    onSuccess: (d) => { qc.setQueryData(['me'], d.user); nav('/'); },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Ошибка входа'),
  });

  const submit = (e: FormEvent) => { e.preventDefault(); setError(''); login.mutate(); };

  return (
    <AuthLayout
      title="С возвращением"
      subtitle="Войдите, чтобы продолжить работу с задачами"
    >
      <form onSubmit={submit} className="flex flex-col gap-3.5">
        <Field label="Логин"><Input required autoFocus value={login_} onChange={(e) => setLogin(e.target.value)} placeholder="ivan" /></Field>
        <Field label="Пароль"><Input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••" /></Field>
        {error && <p className="text-sm text-danger">{error}</p>}
        <Button type="submit" disabled={login.isPending}>{login.isPending ? 'Вход…' : 'Войти'}</Button>
      </form>
    </AuthLayout>
  );
}
