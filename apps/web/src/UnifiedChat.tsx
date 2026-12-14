import { useUnifiedChat } from '@app/shared/chat';
import { ChatComposer, ChatMessages, ChatRoot } from 'noop-ui';
import { Button } from 'noop-ui/ui';
import 'noop-ui/styles.css';

export default function UnifiedChat({ model, visible }: { model: string; visible: boolean }) {
  const chat = useUnifiedChat();
  return <section aria-label="AI chat" hidden={!visible}>
    <ChatRoot accent="var(--color-primary)" className="flex h-[clamp(380px,65dvh,760px)] flex-col gap-3">
      <header className="flex items-center justify-between">
        <span className="truncate text-sm text-muted">{model}</span>
        <Button variant="ghost" onClick={chat.reset} disabled={chat.busy || !chat.uiMessages.length}>New chat</Button>
      </header>
      <ChatMessages messages={chat.uiMessages} status={chat.status} error={chat.error}
        onRegenerate={() => void chat.regenerate()} className="min-h-0 flex-1 overflow-y-auto"
        emptyState={<p>Paste a draft or ask for an outline. Your notes and files stay out of this chat.</p>} />
      <ChatComposer value={chat.draft} onValueChange={chat.setDraft} accept="" status={chat.status}
        onSubmit={({ text }) => chat.send(text)} onStop={() => void chat.stop()} placeholder="Ask about a draft…" />
    </ChatRoot>
  </section>;
}
