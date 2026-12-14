import type { AuthConfig, Product } from '@app/shared';
import { ArrowRight, NotebookPen } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { request } from './api';

export const input = 'h-11 min-w-0 rounded-md border border-line bg-surface px-3 text-base text-fg outline-primary';
export const button = 'inline-flex h-11 items-center justify-center gap-2 rounded-md bg-primary px-4 font-semibold text-on-primary disabled:opacity-50';
const link = 'text-left font-semibold text-primary hover:underline';

type Step = 'email-intent' | 'sign-in' | 'sign-up' | 'request-password-reset' | 'reset-password' | 'verify-email';
const params = new URLSearchParams(location.search);
const token = params.get('token');
const emailLink = location.pathname.match(/^\/(reset-password|verify-email)(?:\/([a-z0-9-]+))?$/);
const productId = emailLink?.[2] ?? params.get('product');
const providers: Record<string, string> = { google: 'Google', github: 'GitHub', apple: 'Apple', microsoft: 'Microsoft' };

function EmailForm({ product, done }: { product?: Product; done: () => Promise<void> }) {
  const first = product ? 'email-intent' : 'sign-in';
  const [step, setStep] = useState<Step>(product && token && emailLink?.[1] === 'reset-password' ? 'reset-password'
    : product && token && emailLink?.[1] === 'verify-email' ? 'verify-email' : first);
  const [email, setEmail] = useState('');
  const [methods, setMethods] = useState<string[]>([]);
  const [otp, setOtp] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const titles = { 'email-intent': 'Continue', 'sign-in': 'Sign in', 'sign-up': 'Create account',
    'request-password-reset': 'Send reset link', 'reset-password': 'Set password', 'verify-email': 'Verify email' };

  function change(next: Step, note = '') {
    setStep(next);
    setMessage(note);
    setMethods([]);
    setError('');
    setOtp(false);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await action(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  function send(action: string, fields = {}) {
    return request<{ methods?: string[] }>('/api/session/email/' + action, { body: { email, product: product?.id, ...fields } });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    void run(async () => {
      if (!product) {
        await request('/api/auth/sign-in/email', { body: fields });
        return done();
      }
      const result = await send(step, { ...fields, ...(['reset-password', 'verify-email'].includes(step) && { token }) });
      if (step === 'sign-in') return done();
      if (step === 'email-intent') {
        if (!result.methods?.length) throw new Error('No available methods. Check your email or create an account.');
        setMethods(result.methods);
        return;
      }
      history.replaceState(null, '', '/');
      change(first, step === 'verify-email' ? 'Email verified. Sign in to continue.' :
        step === 'reset-password' ? 'Password updated. Sign in to continue.' : 'Check your inbox for a link.');
    });
  }

  return <form className="flex flex-col gap-3" onSubmit={submit}>
    {message && <p role="status">{message}</p>}
    {step === 'sign-up' && <label className="grid gap-1">Name<input className={input} name="name" required autoComplete="name" /></label>}
    {step !== 'reset-password' && step !== 'verify-email' &&
      <label className="grid gap-1">Email<input className={input} name="email" type="email" value={email} required
        readOnly={!!methods.length} onChange={e => setEmail(e.target.value)} autoComplete="username" /></label>}
    {step === 'sign-in' && otp ? <label className="grid gap-1">Email code
      <input className={input} name="otp" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required /></label>
      : ['sign-in', 'sign-up', 'reset-password'].includes(step) && <label className="grid gap-1">Password
        <input key={step} className={input} name="password" type="password" required autoComplete={step === 'sign-in' ? 'current-password' : 'new-password'} /></label>}
    {error && <p role="alert" className="text-bad">{error}</p>}
    {methods.length && step === 'email-intent' ? methods.map(method =>
      <button key={method} type="button" disabled={busy} className={button} onClick={() => run(async () => {
        if (method === 'email-otp') { await send('send-code'); setOtp(true); }
        else if (method !== 'password') {
          location.assign('/api/session/start?' + new URLSearchParams({ product: product!.id, provider: method }));
          return;
        }
        setStep('sign-in');
      })}>{method === 'email-otp' ? 'Send email code' : method === 'password' ? 'Use password' : 'Continue with ' + (providers[method] ?? method)}</button>)
      : <button disabled={busy} className={button}>{titles[step]} <ArrowRight size={16} /></button>}
    {product && <div className="flex flex-wrap justify-between gap-2 text-sm">
      {step === first && !methods.length ? <button type="button" className={link} onClick={() => change('sign-up')}>Create account</button>
        : <button type="button" className={link} onClick={() => { history.replaceState(null, '', '/'); change(first); }}>Start over</button>}
      {['sign-in','email-intent'].includes(step) && <button type="button" className={link} onClick={() => change('request-password-reset')}>Forgot password?</button>}
      {email && step === first && <button type="button" className={link} onClick={() => run(async () => {
        await send('request-verification'); setMessage('Check your inbox for a verification link.');
      })}>Resend verification</button>}
    </div>}
  </form>;
}

export function SignIn({ config, done, invited }: { config: AuthConfig; done: () => Promise<void>; invited: boolean }) {
  const [product, setProduct] = useState(config.products.find(p => p.id === productId) ?? config.products[0]);
  const [custom, setCustom] = useState(!!token);
  if (token && emailLink && (!product?.headless || (productId ? product.id !== productId : config.products.length > 1))) {
    return <p role="alert" className="p-6">This link does not identify a registered product. <a className={link} href="/">Return to sign in</a></p>;
  }
  return <main className="mx-auto grid min-h-dvh max-w-4xl content-center items-center gap-10 px-6 py-12 md:grid-cols-2 md:gap-16">
    <section>
      <div className="mb-6 flex items-center gap-2 font-semibold"><NotebookPen className="text-primary" /> Fieldnotes</div>
      <h1 className="text-display font-bold tracking-tight">{invited ? 'Join your team.' : 'One notebook for your team.'}</h1>
      <p className="mt-4 max-w-sm text-lg leading-relaxed text-muted">{invited ? 'Sign in with the account you want to use, then accept your invitation.' : 'Write notes on any device. Share files from the web or desktop and choose who can read or edit.'}</p>
    </section>
    <section className="grid gap-5 rounded-lg border border-line bg-surface p-6 shadow-card">
      <h2 className="text-2xl font-bold">Sign in</h2>
      {params.has('signin') && <p role="alert" className="text-bad">Sign-in expired or was cancelled. Please try again.</p>}
      {config.products.length > 1 && !token && <label className="grid gap-1">Product
        <select className={input} value={product.id} onChange={e => {
          setProduct(config.products.find(p => p.id === e.target.value)!); setCustom(false);
        }}>{config.products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
      {product && !(custom && product.headless)
        ? <a className={button} href={'/api/session/start?product=' + encodeURIComponent(product.id)}>Continue with Vertile <ArrowRight size={16} /></a>
        : <EmailForm key={product?.id} product={product} done={done} />}
      {product?.headless && <button className={link} onClick={() => setCustom(!custom)}>{custom ? 'Use hosted sign-in' : 'Use email instead'}</button>}
    </section>
  </main>;
}
