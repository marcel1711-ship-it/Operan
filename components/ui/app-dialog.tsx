'use client';

// In-app replacement for window.confirm / alert / prompt.
// Native dialogs inside Nautium show "An embedded page at www.operan.io says…",
// so every question is asked with the platform's own modal instead.
//   if (!(await appConfirm('Delete this?'))) return;
//   const reason = await appPrompt('Reason?'); // null when cancelled
//   await appAlert('Could not save.');

import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Info } from 'lucide-react';
import { D } from '@/lib/dashboard-i18n';

type Kind = 'confirm' | 'alert' | 'prompt';
type Req = {
  kind: Kind; message: string; title?: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean; placeholder?: string;
  resolve: (v: boolean | string | null) => void;
};
type Opts = { title?: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean; placeholder?: string };

let listener: ((r: Req) => void) | null = null;
const queue: Req[] = [];

function ask(kind: Kind, message: string, opts: Opts = {}): Promise<boolean | string | null> {
  return new Promise(resolve => {
    const req: Req = { kind, message, ...opts, resolve };
    if (listener) listener(req); else queue.push(req);
  });
}

export const appConfirm = (message: string, opts?: Opts) => ask('confirm', message, opts) as Promise<boolean>;
export const appAlert = (message: string, opts?: Opts) => ask('alert', message, opts).then(() => undefined);
export const appPrompt = (message: string, opts?: Opts) => ask('prompt', message, opts) as Promise<string | null>;

export function AppDialogHost() {
  const [req, setReq] = useState<Req | null>(null);
  const [text, setText] = useState('');
  const pending = useRef<Req[]>([]);
  const okRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    listener = r => setReq(cur => { if (cur) { pending.current.push(r); return cur; } return r; });
    if (queue.length) { const first = queue.shift()!; pending.current.push(...queue.splice(0)); setReq(first); }
    return () => { listener = null; };
  }, []);

  useEffect(() => {
    if (!req) return;
    setText('');
    setTimeout(() => (req.kind === 'prompt' ? inputRef.current : okRef.current)?.focus(), 30);
  }, [req]);

  if (!req) return null;

  const close = (value: boolean | string | null) => {
    req.resolve(value);
    setReq(pending.current.shift() || null);
  };
  const ok = () => close(req.kind === 'prompt' ? text : true);
  const cancel = () => close(req.kind === 'prompt' ? null : false);
  const Icon = req.danger ? AlertTriangle : Info;
  const lines = req.message.split('\n');

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4"
      onClick={() => (req.kind === 'alert' ? ok() : cancel())}
      onKeyDown={e => { if (e.key === 'Escape') cancel(); }}>
      <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-card p-6 shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-start gap-3">
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${req.danger ? 'bg-red-50 text-red-600' : 'bg-[var(--accent-blue-bg)] text-[var(--brand-primary)]'}`}>
            <Icon className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-base font-semibold text-foreground">{req.title || lines[0]}</p>
            {(req.title ? lines : lines.slice(1)).map((l, i) => <p key={i} className="mt-1 text-sm text-muted-foreground">{l}</p>)}
          </div>
        </div>
        {req.kind === 'prompt' && (
          <input ref={inputRef} value={text} onChange={e => setText(e.target.value)} placeholder={req.placeholder}
            onKeyDown={e => { if (e.key === 'Enter') ok(); }}
            className="mt-4 w-full rounded-xl border border-border bg-background px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]" />
        )}
        <div className="mt-6 flex justify-end gap-2">
          {req.kind !== 'alert' && (
            <button type="button" onClick={cancel}
              className="rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted">{req.cancelLabel || D('Cancel')}</button>
          )}
          <button ref={okRef} type="button" onClick={ok}
            className={`rounded-xl px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90 ${req.danger ? 'bg-red-600' : 'bg-[var(--brand-primary)]'}`}>
            {req.confirmLabel || (req.kind === 'alert' ? D('OK') : D('Confirm'))}
          </button>
        </div>
      </div>
    </div>
  );
}
