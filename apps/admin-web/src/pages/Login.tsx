import { studio } from '../studio';
import { Brand } from '../studio/Brand';
import { useState } from 'react';
import { ApiError } from '../api';
import { useAuth } from '../auth';
import { navigate } from '../router';
import { Button, Field, TextInput } from '../components/ui';

export function LoginPage() {
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!username.trim() || !password) {
      setError('请输入账号与密码');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await login(username.trim(), password);
      navigate('/dashboard', { replace: true });
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : '登录失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <div className="login__card">
        <div className="login__brand">
          {studio ? <Brand /> : <span className="login__mark" aria-hidden="true" />}
          <div>
            <strong>BOMB CAT</strong>
            <p>{studio ? '炸弹猫咪管理后台' : '管理后台'}</p>
          </div>
        </div>
        {studio && <h1>管理员登录</h1>}
        <form
          onSubmit={event => {
            event.preventDefault();
            void submit();
          }}
        >
          <Field label="管理员账号">
            <TextInput
              value={username}
              autoComplete="username"
              autoFocus
              onChange={event => setUsername(event.target.value)}
              placeholder="请输入账号"
            />
          </Field>
          <Field label="密码">
            <TextInput
              type="password"
              value={password}
              autoComplete="current-password"
              onChange={event => setPassword(event.target.value)}
              placeholder="请输入密码"
            />
          </Field>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <Button type="submit" variant="primary" loading={busy}>
            登录
          </Button>
        </form>
        <p className="login__note">仅限授权管理员访问；登录与敏感操作均会写入审计日志。</p>
      </div>
    </div>
  );
}
