import { LogIn } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import helloUrl from '@mascot/hello.svg';
import { Button, Field, Input } from '@/components/ui';
import { useAuthMutations, useMe } from '@/lib/queries';

export function LoginPage() {
  const { data: me } = useMe();
  const { login } = useAuthMutations();
  const nav = useNavigate();
  const loc = useLocation();
  const from = (loc.state as { from?: string } | null)?.from ?? '/';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  if (me) return <Navigate to={from} replace />;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate({ email, password }, { onSuccess: () => nav(from, { replace: true }) });
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-bg px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <img src={helloUrl} alt="Azrael, burung hantu maskot" className="size-28" />
          <h1 className="mt-3 text-2xl font-bold tracking-tight text-fg">Halo lagi!</h1>
          <p className="mt-1 text-sm text-muted">Masuk untuk melihat task-mu.</p>
        </div>
        <form onSubmit={submit} className="space-y-4 rounded-2xl border border-line bg-surface p-6 shadow-sm">
          <Field label="Email">
            {(id) => <Input id={id} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />}
          </Field>
          <Field label="Password" error={login.error?.message}>
            {(id) => (
              <Input id={id} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            )}
          </Field>
          <Button type="submit" className="w-full" loading={login.isPending} icon={<LogIn className="size-4" />}>
            Masuk
          </Button>
        </form>
        <p className="mt-4 text-center text-xs text-muted">Akun dibuat lewat CLI: npm run user:create</p>
      </div>
    </main>
  );
}
