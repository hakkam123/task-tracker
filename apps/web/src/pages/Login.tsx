import { LogIn } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { Azrael } from '@/components/Azrael';
import { Button, Field, Input } from '@/components/ui';
import type { Mood } from '@/lib/mascot';
import { useAuthMutations, useMe } from '@/lib/queries';

export function LoginPage() {
  const { data: me } = useMe();
  const { login } = useAuthMutations();
  const nav = useNavigate();
  const loc = useLocation();
  const from = (loc.state as { from?: string } | null)?.from ?? '/';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [focus, setFocus] = useState<'email' | 'password' | null>(null);

  if (me) return <Navigate to={from} replace />;

  // Azrael waves, watches you type your email, and politely covers his eyes for the password.
  const mood: Mood = login.isError ? 'confused' : focus === 'password' ? 'shy' : focus === 'email' ? 'curious' : 'hello';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate({ email, password }, { onSuccess: () => nav(from, { replace: true }) });
  };

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="relative z-10 -mb-6 flex justify-center">
          <Azrael mood={mood} size={170} follow label="Azrael, burung hantu maskot" />
        </div>
        <form onSubmit={submit} className="sticker space-y-4 p-6 pt-9">
          <div className="text-center">
            <h1 className="text-3xl font-extrabold text-fg">
              Halo <span className="marker">lagi!</span>
            </h1>
            <p className="mt-1 text-sm text-muted">Masuk dulu, task-mu sudah menunggu.</p>
          </div>
          <Field label="Email">
            {(id) => (
              <Input
                id={id}
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onFocus={() => setFocus('email')}
                onBlur={() => setFocus(null)}
                required
                autoFocus
              />
            )}
          </Field>
          <Field label="Password" error={login.error?.message}>
            {(id) => (
              <Input
                id={id}
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (login.isError) login.reset();
                }}
                onFocus={() => setFocus('password')}
                onBlur={() => setFocus(null)}
                required
              />
            )}
          </Field>
          <Button type="submit" className="w-full" loading={login.isPending} icon={<LogIn className="size-4" />}>
            Masuk
          </Button>
        </form>
        <p className="mt-5 text-center text-xs text-muted">
          Akun dibuat lewat CLI: <code className="font-bold">npm run user:create</code>
        </p>
      </div>
    </main>
  );
}
