import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, isTextUIPart, type HttpChatTransportInitOptions, type UIMessage } from 'ai';
import { useEffect, useState } from 'react';

const textOf = (message: UIMessage) => message.parts.filter(isTextUIPart).map(part => part.text).join('');

function context(messages: UIMessage[]) {
  const recent = [];
  let remaining = 24000;
  for (const message of messages.slice(-20).reverse()) {
    const content = textOf(message).trim();
    if (!content) continue;
    if (content.length > remaining) break;
    recent.unshift({ role: message.role, content });
    remaining -= content.length;
  }
  return recent;
}

/** Browser sessions use cookies. Expo supplies an API origin and a fresh bearer token per request. */
export function useUnifiedChat(options: Pick<HttpChatTransportInitOptions<UIMessage>, 'api' | 'headers'> = {}) {
  const [draft, setDraft] = useState('');
  const [transport] = useState(() => new DefaultChatTransport({
    ...options,
    prepareSendMessagesRequest: ({ messages }) => ({ body: { messages: context(messages) } }),
  }));
  const { messages, sendMessage, stop, status, error, clearError, setMessages, regenerate } = useChat({ transport });
  useEffect(() => () => { void stop(); }, [stop]);
  const busy = status === 'submitted' || status === 'streaming';

  return {
    uiMessages: messages, status,
    messages: messages.map(message => ({ id: message.id, role: message.role, text: textOf(message) })),
    draft, setDraft, busy, stop, regenerate, error,
    send(value = draft) {
      if (busy || !value.trim()) return;
      void sendMessage({ text: value.trim() });
      setDraft('');
    },
    reset() {
      clearError();
      setMessages([]);
      setDraft('');
    },
  };
}
