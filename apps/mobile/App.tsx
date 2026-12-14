import { NeedsInvitation, type Me, type Note, can } from '@app/shared';
import { useUnifiedChat } from '@app/shared/chat';
import { StatusBar } from 'expo-status-bar';
import * as WebBrowser from 'expo-web-browser';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { AppState, FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useColorScheme } from 'react-native';
import Markdown from 'react-native-markdown-renderer';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { API_URL, SignedOut, api, bearerHeaders, loadTokens, signIn, signOut } from './src/auth';

// On the web, the sign-in popup lands back on this app at /auth/callback; this hands the result to the opener.
WebBrowser.maybeCompleteAuthSession();

const LIGHT = { bg: '#f4f4f2', card: '#ffffff', text: '#17181a', muted: '#5f6368', line: '#d7d8d4', primary: '#2457d6', onPrimary: '#ffffff', bad: '#b3261e' };
const DARK = { bg: '#121314', card: '#1c1d1f', text: '#ececea', muted: '#a2a5a9', line: '#34363a', primary: '#7ea2ff', onPrimary: '#0b1a3d', bad: '#ff8a80' };

export default function App() {
  const c = useColorScheme() === 'dark' ? DARK : LIGHT;
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [notes, setNotes] = useState<Note[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [showChat, setShowChat] = useState(false);

  const generation = useRef(0);
  const account = useRef<string | null>(null);

  function resetAccount() {
    account.current = null;
    setMe(null);
    setNotes([]);
    setText('');
    setShowChat(false);
  }

  async function load() {
    const current = ++generation.current;
    try {
      const m = await api.me();
      if (generation.current !== current) return;
      const key = m.user.id + ':' + m.org.id;
      if (account.current !== key) resetAccount();
      account.current = key;
      setMe(m);
      if (!m.chatModel) setShowChat(false);
      const n = await api.notes();
      if (generation.current !== current) return;
      setError('');
      setNotes(n);
    } catch (e) {
      if (generation.current !== current) return;
      if (e instanceof SignedOut || e instanceof NeedsInvitation) resetAccount();
      if (!(e instanceof SignedOut)) {
        setError(e instanceof NeedsInvitation ? 'Accept your invitation on the web, then sign in here.' : (e as Error).message);
        setMe(previous => previous ?? null);
      }
    }
  }
  useEffect(() => {
    void loadTokens().then(load).catch(e => { setMe(null); setError(e.message); });
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active' && account.current) void load();
    });
    return () => sub.remove();
  }, []);

  const run = (p: Promise<unknown>) => p.then(load, (e: Error) => setError(e.message));

  const s = styles(c);
  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.screen}>
        <StatusBar style="auto" />
        {!!error && !me && <Text style={s.error}>{error}</Text>}
        {me === null && (
          <View style={s.center}>
            <Text style={s.title}>Welcome</Text>
            <Pressable style={s.button} onPress={() => run(signIn())}>
              <Text style={s.buttonText}>Sign in</Text>
            </Pressable>
          </View>
        )}
        {me && (
          <View style={s.body}>
            <View style={s.row}>
              <Text style={[s.title, { flex: 1 }]}>{me.org.name}</Text>
              <Pressable onPress={() => { generation.current++; resetAccount(); setError(''); void signOut().catch(e => setError(e.message)); }} accessibilityRole="button">
                <Text style={s.link}>Sign out</Text>
              </Pressable>
            </View>
            <Text style={s.muted}>
              {me.user.name} · {me.role.name}
            </Text>
            {me.chatModel && <View style={s.row}>
              {['Notes', 'Chat'].map(tab => (
                <Pressable key={tab} accessibilityRole="tab" accessibilityState={{ selected: showChat === (tab === 'Chat') }}
                  onPress={() => setShowChat(tab === 'Chat')} style={s.tab}>
                  <Text style={showChat === (tab === 'Chat') ? s.link : s.text}>{tab}</Text>
                </Pressable>
              ))}
            </View>}
            {me.chatModel && <Chat key={me.user.id} model={me.chatModel} visible={showChat} c={c} />}
            {!showChat && can(me.role, 'notes.write') && (
              <View style={s.row}>
                <TextInput style={s.input} value={text} onChangeText={setText} placeholder="New note" placeholderTextColor={c.muted} accessibilityLabel="New note" />
                <Pressable style={s.button} disabled={!text.trim()} onPress={() => run(api.addNote(text).then(() => setText('')))}>
                  <Text style={s.buttonText}>Add</Text>
                </Pressable>
              </View>
            )}
            {!showChat && !!error && <Text style={s.error}>{error}</Text>}
            {!showChat && <FlatList
              style={s.list}
              data={notes}
              keyExtractor={(n) => n.id}
              ItemSeparatorComponent={() => <View style={s.separator} />}
              ListEmptyComponent={<Text style={[s.muted, s.item]}>No notes yet</Text>}
              renderItem={({ item }) => (
                <View style={s.item}>
                  <Text style={s.text}>{item.text}</Text>
                  <Text style={s.muted}>{item.authorName}</Text>
                </View>
              )}
            />}
          </View>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function Chat({ model, visible, c }: { model: string; visible: boolean; c: typeof LIGHT }) {
  const s = styles(c);
  const chat = useUnifiedChat({ api: API_URL + '/api/chat', headers: bearerHeaders });
  const log = useRef<ComponentRef<typeof ScrollView>>(null);
  if (!visible) return null;
  return <KeyboardAvoidingView style={{ flex: 1, gap: 12 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View style={s.row}>
      <Text numberOfLines={1} style={[s.muted, { flex: 1 }]}>{model}</Text>
      <Pressable accessibilityRole="button" disabled={chat.busy} onPress={chat.reset}>
        <Text style={chat.busy ? s.muted : s.link}>New chat</Text>
      </Pressable>
    </View>
    <ScrollView ref={log} style={{ flex: 1 }} contentContainerStyle={{ gap: 16 }}
      onContentSizeChange={() => log.current?.scrollToEnd({ animated: false })}>
      {!chat.messages.length && <Text style={s.muted}>Paste a draft or ask for an outline. Only chat messages go to the model.</Text>}
      {chat.messages.map(m => m.role === 'user'
        ? <Text selectable key={m.id} style={[s.text, s.bubble]}>{m.text}</Text>
        : <Markdown key={m.id} rules={{ image: () => null }}
            onLinkPress={url => { if (url.startsWith('https://')) void WebBrowser.openBrowserAsync(url); }}
            style={{ text: s.text, codeBlock: { backgroundColor: c.card, color: c.text }, link: s.link }}>
            {m.text}
          </Markdown>)}
      {chat.busy && <Text style={s.muted}>Writing…</Text>}
      {chat.error && <Pressable accessibilityRole="button" onPress={() => void chat.regenerate()}>
        <Text style={s.error}>Could not finish the reply. Try again</Text>
      </Pressable>}
    </ScrollView>
    <View style={s.row}>
      <TextInput multiline maxLength={8000} accessibilityLabel="Message" placeholder="Ask about your draft…"
        placeholderTextColor={c.muted} style={[s.input, { height: 72, paddingVertical: 10 }]}
        value={chat.draft} onChangeText={chat.setDraft} />
      <Pressable accessibilityRole="button" style={s.button} disabled={!chat.busy && !chat.draft.trim()}
        onPress={() => chat.busy ? void chat.stop() : chat.send()}>
        <Text style={s.buttonText}>{chat.busy ? 'Stop' : 'Send'}</Text>
      </Pressable>
    </View>
  </KeyboardAvoidingView>;
}

const styles = (c: typeof LIGHT) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.bg },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 20, padding: 16 },
    body: { flex: 1, gap: 12, padding: 16 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    tab: { paddingVertical: 10, paddingRight: 16 },
    bubble: { alignSelf: 'flex-end', maxWidth: '90%', padding: 12, borderRadius: 14, backgroundColor: c.card },
    title: { fontSize: 22, fontWeight: '700', color: c.text },
    text: { fontSize: 15, color: c.text },
    muted: { fontSize: 13, color: c.muted },
    link: { fontSize: 15, fontWeight: '600', color: c.primary },
    error: { fontSize: 14, fontWeight: '600', color: c.bad },
    input: { flex: 1, height: 44, paddingHorizontal: 12, borderWidth: 1, borderColor: c.line, borderRadius: 10, backgroundColor: c.card, color: c.text, fontSize: 16 },
    button: { height: 44, paddingHorizontal: 18, borderRadius: 10, backgroundColor: c.primary, justifyContent: 'center' },
    buttonText: { fontSize: 15, fontWeight: '600', color: c.onPrimary },
    list: { borderWidth: 1, borderColor: c.line, borderRadius: 14, backgroundColor: c.card, flexGrow: 0 },
    item: { gap: 2, paddingHorizontal: 16, paddingVertical: 12 },
    separator: { height: 1, backgroundColor: c.line },
  });
