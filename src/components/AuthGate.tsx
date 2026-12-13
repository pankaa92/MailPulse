import { useState, type FormEvent } from 'react';
import { Lock, Mail, ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';

type AuthMode = 'signin' | 'signup' | 'reset';

export function AuthGate() {
  const { signInWithGoogle, signInWithEmail, signUpWithEmail, resetPassword } = useAuth();
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleGoogle = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (mode === 'signin') {
        await signInWithEmail(email.trim(), password);
      } else if (mode === 'signup') {
        await signUpWithEmail(email.trim(), password, displayName.trim());
        setNotice('Account created. Check your inbox to verify your email address.');
      } else {
        await resetPassword(email.trim());
        setNotice('Password reset instructions sent to your email address.');
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Authentication failed.';
      if (raw.includes('auth/operation-not-allowed')) {
        setError(
          'Email/password authentication is not enabled in the Firebase Console yet. Enable Email/Password under Authentication > Sign-in method, or sign in with Google.',
        );
      } else {
        setError(raw);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 grid lg:grid-cols-12">
      <div className="lg:col-span-7 flex flex-col justify-between p-8 lg:p-16 border-b lg:border-b-0 lg:border-r border-slate-800/80">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-violet-600 flex items-center justify-center text-white font-bold text-base">
            M
          </div>
          <span className="text-xl font-bold tracking-tight text-white">MailPulse</span>
        </div>

        <div className="max-w-xl my-12 space-y-6">
          <p className="text-xs font-medium text-violet-400 tracking-wide">
            Gmail · Outlook Web · Yahoo Mail
          </p>
          <h1 className="text-3xl lg:text-5xl font-bold tracking-tight text-white leading-tight [text-wrap:balance]">
            Transparent email engagement tracking inside the inbox you already use.
          </h1>
          <p className="text-base text-slate-400 leading-relaxed">
            Enable per-message open signal pixels and tracked links directly from your compose window,
            review proxy-aware engagement timelines, and stay informed with deduplicated desktop alerts.
          </p>

          <div className="grid sm:grid-cols-3 gap-4 pt-4 border-t border-slate-800/80">
            <div>
              <div className="text-sm font-semibold text-white">Per-Email Control</div>
              <p className="text-xs text-slate-400 mt-1">
                Opt-in toggle in every compose window. Never tracks silently.
              </p>
            </div>
            <div>
              <div className="text-sm font-semibold text-white">Proxy Classification</div>
              <p className="text-xs text-slate-400 mt-1">
                Separates image proxies and link scanners from estimated human signals.
              </p>
            </div>
            <div>
              <div className="text-sm font-semibold text-white">Zero Inbox Access</div>
              <p className="text-xs text-slate-400 mt-1">
                Never reads unrelated emails or stores mailbox passwords.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-500">
          <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
          <span>
            Pixel requests provide estimated open signals affected by image blocking and privacy proxies, not guaranteed read confirmation.
          </span>
        </div>
      </div>

      <div className="lg:col-span-5 flex items-center justify-center p-8 lg:p-14 bg-[#090E1A]">
        <div className="w-full max-w-md space-y-6">
          <div>
            <h2 className="text-2xl font-semibold text-white">
              {mode === 'signin'
                ? 'Sign in to MailPulse'
                : mode === 'signup'
                  ? 'Create your MailPulse account'
                  : 'Reset your password'}
            </h2>
            <p className="text-sm text-slate-400 mt-1">
              Use one account across the Chrome extension and web analytics dashboard.
            </p>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleGoogle}
            className="w-full py-2.5 px-4 rounded-lg bg-white text-slate-950 hover:bg-slate-100 font-semibold text-sm transition-colors flex items-center justify-center gap-2.5 disabled:opacity-60"
          >
            <Mail className="w-4 h-4" />
            <span>Continue with Google</span>
          </button>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-slate-800" />
            <span className="px-3 text-xs text-slate-500">or with email</span>
            <div className="flex-grow border-t border-slate-800" />
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-950/50 border border-red-800/70 text-xs text-red-200">
              {error}
            </div>
          )}

          {notice && (
            <div className="p-3 rounded-lg bg-emerald-950/50 border border-emerald-800/70 text-xs text-emerald-200">
              {notice}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'signup' && (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">Full name</label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0D1322] border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-300">Email address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#0D1322] border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
              />
            </div>

            {mode !== 'reset' && (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0D1322] border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 px-4 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <Lock className="w-4 h-4" />
              <span>
                {mode === 'signin'
                  ? 'Sign in'
                  : mode === 'signup'
                    ? 'Create account'
                    : 'Send reset link'}
              </span>
            </button>
          </form>

          <div className="flex items-center justify-between text-xs text-slate-400 pt-2">
            {mode === 'signin' ? (
              <>
                <button type="button" onClick={() => setMode('signup')} className="hover:text-white transition-colors">
                  Create an account
                </button>
                <button type="button" onClick={() => setMode('reset')} className="hover:text-white transition-colors">
                  Forgot password?
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setMode('signin')} className="hover:text-white transition-colors">
                Back to sign in
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
