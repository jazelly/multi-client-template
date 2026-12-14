import { type Activity, type AuthConfig, type Me, type MemberSummary, type Note, type PendingInvite, can } from '@app/shared';
import { Download, LogOut, NotebookPen, Paperclip, Trash2 } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { NeedsInvitation, SignedOut, api, request } from './api';
import { SignIn, button, input } from './SignIn';

const UnifiedChat = lazy(() => import('./UnifiedChat'));
const invite = new URLSearchParams(location.hash.slice(1)).get('invite');
if (invite) {
  sessionStorage.setItem('invite', invite);
  history.replaceState(null, '', location.pathname + location.search);
}
const code = sessionStorage.getItem('invite');

export default function App() {
  const [config, setConfig] = useState<AuthConfig>();
  const [me, setMe] = useState<Me | 'guest' | null>();
  const [error, setError] = useState('');

  async function load() {
    setError('');
    try {
      setMe(await api.me());
    } catch (e) {
      if (e instanceof SignedOut) setMe(null);
      else if (e instanceof NeedsInvitation) setMe('guest');
      else setError((e as Error).message);
    }
  }
  useEffect(() => { void api.config().then(setConfig).then(load).catch(e => setError(e.message)); }, []);

  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  async function signOut() {
    try {
      await request(config?.hosted ? '/api/session/sign-out' : '/api/auth/sign-out', { body: {} });
      location.replace('/');
    } catch (e) { setError((e as Error).message); }
  }

  if (!config || me === undefined) return <p className="p-6">{error || 'Loading…'}</p>;
  if (!me) return <SignIn config={config} done={load} invited={!!code} />;
  return <main className="mx-auto flex max-w-3xl flex-col gap-6 px-5 py-8">
    <header className="flex flex-wrap items-center gap-3">
      <NotebookPen className="text-primary" />
      <h1 className="flex-1 text-2xl font-bold">{me === 'guest' ? 'Fieldnotes' : me.org.name}</h1>
      {me !== 'guest' && <span className="text-sm text-muted">{me.user.name} · {me.role.name}</span>}
      <button onClick={signOut} aria-label="Sign out" title="Sign out" className="rounded-sm p-2 hover:bg-surface"><LogOut size={18} /></button>
    </header>
    {error && <p role="alert" className="text-bad">{error}</p>}
    {code && <section className="grid gap-3 rounded-lg border border-line bg-surface p-5">
      <p>{me === 'guest' ? 'Accept this invitation with the signed-in account?' : 'You already belong to a workspace. Sign out to accept this invitation with a different account.'}</p>
      <div className="flex gap-4">
        {me === 'guest' && <button className={button} onClick={() => api.join(code).then(() => {
          sessionStorage.removeItem('invite'); location.replace('/');
        }).catch(e => setError(e.message))}>Accept invitation</button>}
        <button onClick={() => { sessionStorage.removeItem('invite'); location.replace('/'); }}>Dismiss</button>
      </div>
    </section>}
    {me === 'guest' ? !code && <p>Open an invitation link from your workspace owner to get started.</p> : <Workspace key={me.user.id + me.org.id} me={me} uploadLimitMiB={config.uploadLimitMiB} />}
    {config.hosted && <details className="border-t border-line py-4">
      <summary className="cursor-pointer font-semibold">Account settings</summary>
      <div className="mt-4 flex flex-wrap gap-5">
        <button className="text-primary" onClick={() => request<{ url: string }>('/api/session/account', { body: {} })
          .then(({ url }) => location.assign(url)).catch(e => setError(e.message))}>Manage sign-in emails</button>
        <button className="text-bad" onClick={async () => {
          if (!confirm('Delete your Vertile account for this product and remove workspace access? Shared notes, files and activity will remain. This cannot be undone.')) return;
          try {
            await request('/api/session/delete-account', { body: { confirm: true } });
            location.replace('/');
          } catch (e) { setError((e as Error).message); }
        }}>Delete account</button>
      </div>
    </details>}
  </main>;
}

function Workspace({ me, uploadLimitMiB }: { me: Me; uploadLimitMiB: number }) {
  const [tab, setPage] = useState('Notes');
  const [openedChat, setOpenedChat] = useState(false);
  const [notes, setNotes] = useState<Note[]>([]);
  const [members, setMembers] = useState<MemberSummary[]>([]);
  const [pending, setPending] = useState<PendingInvite[]>([]);
  const [events, setEvents] = useState<Activity[]>([]);
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const canWrite = can(me.role, 'notes.write');
  const admin = can(me.role, 'members.manage');
  const tabs = ['Notes', ...(me.chatModel ? ['Chat'] : []), ...(admin ? ['Team', 'Activity'] : [])];

  const page = tabs.includes(tab) ? tab : 'Notes';

  async function run(action: () => Promise<unknown>) {
    setError('');
    try { await action(); }
    catch (e) {
      if (e instanceof SignedOut) location.reload();
      else setError((e as Error).message);
    }
  }

  const load = () => api.notes().then(setNotes);
  const loadPending = () => api.invitations().then(setPending);
  useEffect(() => {
    if (!admin) { setUrl(''); setPending([]); setEvents([]); setMembers([]); }
    if (page === 'Chat') return;
    void run(() => page === 'Notes' ? load() : page === 'Team'
      ? Promise.all([api.members().then(setMembers), loadPending()]) : api.activity().then(setEvents));
  }, [page, me]);

  return <>
    {tabs.length > 1 && <nav className="flex gap-5 border-b border-line">
      {tabs.map(tab => <button key={tab} aria-pressed={page === tab}
        className="border-b-2 border-transparent pb-3 font-semibold text-muted aria-pressed:border-primary aria-pressed:text-primary"
        onClick={() => { setError(''); setPage(tab); if (tab === 'Chat') setOpenedChat(true); }}>{tab}</button>)}
    </nav>}
    {error && <p role="alert" className="text-bad">{error}</p>}
    {openedChat && me.chatModel && <Suspense fallback={page === 'Chat' && <p>Loading chat…</p>}>
      <UnifiedChat model={me.chatModel} visible={page === 'Chat'} />
    </Suspense>}
    {page === 'Notes' && <>
      {canWrite && <form className="flex items-center gap-2" onSubmit={e => {
        e.preventDefault();
        void run(async () => { await api.addNote(text); setText(''); await load(); });
      }}>
        <input value={text} onChange={e => setText(e.target.value)} placeholder="New note" aria-label="New note" className={input + ' flex-1'} />
        <label title={`Upload file (${uploadLimitMiB} MiB maximum)`} className="cursor-pointer rounded-md p-3 hover:bg-surface focus-within:outline">
          <Paperclip size={18} /><input type="file" aria-label="Upload file" className="sr-only" onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            if (file.size > uploadLimitMiB * 1024 * 1024) return setError(`File exceeds ${uploadLimitMiB} MiB.`);
            const body = new FormData();
            body.set('file', file);
            void run(async () => { await request('/api/files', { body }); await load(); });
          }} />
        </label>
        <button disabled={!text.trim()} className={button}>Add</button>
      </form>}
      <ul className="divide-y divide-line rounded-lg border border-line bg-surface shadow-card">
        {notes.map(n => <li key={n.id} className="flex items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1 wrap-anywhere">
            {n.fileName ? <a href={'/api/files/' + n.id} download className="flex items-center gap-2 font-semibold text-primary">
              <Download size={16} />{n.fileName}</a> : <p>{n.text}</p>}
            <p className="mt-1 text-sm text-muted">{n.authorName} · {new Date(n.createdAt).toLocaleString()}</p>
          </div>
          {canWrite && <button onClick={() => run(async () => { await api.deleteNote(n.id); await load(); })}
            aria-label="Delete note" title="Delete" className="rounded-sm p-2 text-muted hover:text-bad"><Trash2 size={16} /></button>}
        </li>)}
        {!notes.length && <li className="p-8 text-center text-muted">No notes yet</li>}
      </ul>
    </>}
    {page === 'Team' && <>
      <form className="flex flex-wrap gap-3" onChange={() => setUrl('')} onSubmit={e => {
        e.preventDefault();
        const values = new FormData(e.currentTarget);
        const recipient = String(values.get('recipient')).trim() || undefined;
        void run(async () => {
          setUrl((await api.invite(String(values.get('role')), recipient)).url);
          await loadPending();
        });
      }}>
        <input name="recipient" type="email" placeholder="Recipient email (optional)" aria-label="Recipient email" className={input + ' flex-1'} />
        <select name="role" aria-label="Invitation role" className={input + ' flex-1'} onChange={() => setUrl('')}>
          <option value="viewer">Viewer</option><option value="editor">Editor</option>
        </select>
        <button className={button}>Create invite link</button>
      </form>
      {url && <label className="grid gap-2">Share privately. A link works once within 24 hours. Without an email, anyone with the link can join.
        <input readOnly className={input} value={url} onFocus={e => e.target.select()} /></label>}
      {pending.length > 0 && <section aria-label="Pending invitations">
        <h2 className="font-semibold">Pending invitations</h2>
        {pending.map(item => <div key={item.id} className="flex flex-wrap items-center gap-3 border-b border-line py-3">
          <div className="flex-1">
            <p>{item.recipient ?? 'Anyone with the link'} · {item.roleKey}</p>
            <p className="text-sm text-muted">Expires {new Date(item.expiresAt).toLocaleString()}</p>
          </div>
          <button className="text-sm text-bad" onClick={() => run(async () => {
            await api.revoke(item.id);
            setUrl('');
            await loadPending();
          })}>Revoke</button>
        </div>)}
      </section>}
      <ul className="divide-y divide-line">{members.map(m => <li key={m.id} className="flex flex-wrap items-center gap-3 py-3">
        <span className="flex-1">{m.name} <small className="text-muted">{m.id.slice(0, 8)}</small></span>
        <span className="text-muted">{m.roleKey}</span>
        {me.role.key === 'owner' && m.id !== me.user.id && <button className="text-sm text-primary" onClick={() => {
          if (!confirm('Transfer ownership to ' + m.name + ' (' + m.id.slice(0, 8) + ')? You will become an editor and lose admin access.')) return;
          void run(async () => {
            await request('/api/transfer', { body: { userId: m.id } });
            location.reload();
          });
        }}>Transfer ownership</button>}
      </li>)}</ul>
    </>}
    {page === 'Activity' && <ol className="divide-y divide-line">
      {events.map((event, i) => <li key={i} className="py-3">
        <p>{event.actor} · {event.action} · {event.outcome}</p>
        {event.usage && <p className="text-sm">{event.usage.model} · {event.usage.inputTokens ?? '—'} in / {event.usage.outputTokens ?? '—'} out · {event.usage.costUsd === null ? 'Cost unavailable' : '$' + event.usage.costUsd.toFixed(6) + ' USD (estimate)'}</p>}
        {event.requestId && <small className="text-muted">Request {event.requestId}</small>}
        <p className="mt-1 text-sm text-muted">{new Date(event.createdAt).toLocaleString()} · {event.target}</p>
      </li>)}
      {!events.length && <li>No activity yet</li>}
    </ol>}
  </>;
}
