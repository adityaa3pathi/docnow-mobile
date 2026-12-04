import * as Crypto from 'expo-crypto';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { MessageCircle } from 'lucide-react-native';
import { Pressable } from '@/components/ui/pressable';
import { Colors, Radius, Fonts } from '@/constants/theme';
import { useAppActive } from '@/hooks/use-app-active';
import { errorStatus, friendlyError } from '@/lib/consult/api';
import {
  CHAT_POLL_MS,
  chatClientId,
  chatCopy,
  lastSeq,
  mergeMessages,
  newFromOthers,
  type ChatApi,
  type ChatLanguage,
  type ChatMessage,
} from '@/lib/consult/chat';
import { formatIstTime } from '@/lib/consult/time';

const MAX_PAGES_PER_READ = 5;

/** My messages a read added that were not shown before (their local copies can go). */
function pendingMatches(shown: ChatMessage[], page: ChatMessage[]): string[] {
  const seen = new Set(shown.map((m) => m.id));
  return page.filter((m) => m.mine && !seen.has(m.id)).map((m) => m.body);
}

/** Drops one local copy per arrived body, oldest first (the server keeps no client id on a message). */
function dropDelivered(pending: Pending[], bodies: string[]): Pending[] {
  const left = [...bodies];
  return pending.filter((p) => {
    const i = left.indexOf(p.body);
    if (i < 0) return true;
    left.splice(i, 1);
    return false;
  });
}

interface Pending {
  clientId: string;
  body: string;
  failed: boolean;
}

interface Props {
  api: ChatApi;
  /** In the call or waiting: poll for new messages while the chat is open. Otherwise read once (the record). */
  live: boolean;
  language?: ChatLanguage;
  /** Larger text for the family link. */
  senior?: boolean;
  /** Outside the call, show nothing when the chat is closed and had no messages. */
  hideWhenEmpty?: boolean;
  /** In the call's sheet: fill the space given instead of a fixed-height card. */
  fill?: boolean;
  /** Called with how many new messages from the other side a read brought (not on the first read). */
  onIncoming?: (count: number) => void;
}

/** The call's text chat (P9). Read-only once the server says it is closed. */
export function ChatPanel({ api, live, language = 'en', senior = false, hideWhenEmpty = false, fill = false, onIncoming }: Props) {
  const copy = chatCopy(language);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  // null until the first read; false once the server says the chat is closed (polling then stops).
  const [open, setOpen] = useState<boolean | null>(null);
  const [maxChars, setMaxChars] = useState(1000);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Kept apart from read errors: the re-read after a failed send must not wipe out why it failed.
  const [sendError, setSendError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<Pending[]>([]);
  const cursor = useRef(0);
  const shown = useRef<ChatMessage[]>([]);
  const firstRead = useRef(true);
  const reading = useRef(false);
  const listRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const atBottom = useRef(true);
  const incoming = useRef(onIncoming);
  useEffect(() => {
    incoming.current = onIncoming;
  });

  const show = useCallback((page: ChatMessage[]) => {
    const fresh = newFromOthers(shown.current, page);
    const before = shown.current;
    shown.current = mergeMessages(before, page);
    setMessages(shown.current);
    // The send's reply can be lost after the server saved it: a read then brings the message, so drop its local copy.
    const arrived = pendingMatches(before, page);
    if (arrived.length) setPending((p) => dropDelivered(p, arrived));
    return fresh;
  }, []);

  const poll = useCallback(async () => {
    // A slow network must not stack reads on top of each other.
    if (reading.current) return;
    reading.current = true;
    let fresh = 0;
    let ok = false;
    try {
      // A long thread comes in pages of 200: keep reading while the server says there is more.
      for (let i = 0; i < MAX_PAGES_PER_READ; i++) {
        const page = await api.read(cursor.current);
        cursor.current = Math.max(cursor.current, lastSeq(page.messages));
        fresh += show(page.messages);
        ok = true;
        setOpen(page.open);
        setMaxChars(page.maxChars);
        setLoadError(null);
        if (!page.hasMore) break;
      }
    } catch (e) {
      // Gone (the family link expired) or not ours: stop asking.
      const status = errorStatus(e);
      if (status === 404 || status === 410) setOpen(false);
      setLoadError(friendlyError(e, copy.loadError));
    } finally {
      // Pages read before a failure still count. What the first good read brings is history, not news.
      if (fresh > 0 && !firstRead.current) incoming.current?.(fresh);
      if (ok) firstRead.current = false;
      reading.current = false;
      setLoaded(true);
    }
  }, [api, show, copy.loadError]);

  // Coming back to the app reads at once.
  const active = useAppActive(() => {
    if (live && open !== false) void poll();
  });

  // First read, and again when the screen says the call started or ended.
  useEffect(() => {
    const t = setTimeout(() => void poll(), 0);
    return () => clearTimeout(t);
  }, [poll, live]);

  useEffect(() => {
    // In the background the app skips beats.
    if (!live || open === false || !active) return;
    const t = setInterval(() => void poll(), CHAT_POLL_MS);
    return () => clearInterval(t);
  }, [live, open, active, poll]);

  async function deliver(item: Pending) {
    setPending((p) => p.map((x) => (x.clientId === item.clientId ? { ...x, failed: false } : x)));
    try {
      const saved = await api.send(item.body, item.clientId);
      show([saved]);
      setPending((p) => p.filter((x) => x.clientId !== item.clientId));
      setSendError(null);
    } catch (e) {
      setPending((p) => p.map((x) => (x.clientId === item.clientId ? { ...x, failed: true } : x)));
      setSendError(friendlyError(e));
      // A 409 means the chat closed: re-read so the composer goes away.
      void poll();
    }
  }

  function submit() {
    const body = draft.trim();
    if (!body || body.length > maxChars) return;
    const item = { clientId: chatClientId(Crypto.randomUUID()), body, failed: false };
    setPending((p) => [...p, item]);
    setDraft('');
    atBottom.current = true;
    void deliver(item);
  }

  if (!loaded) {
    return live && !hideWhenEmpty ? (
      <View style={[styles.card, styles.loading]} accessibilityRole="progressbar" accessibilityLabel={copy.title}>
        <ActivityIndicator color={Colors.primary} />
        <Text style={styles.muted}>{copy.title}</Text>
      </View>
    ) : null;
  }
  if (hideWhenEmpty && messages.length === 0 && pending.length === 0 && !open) return null;

  const left = maxChars - draft.trim().length;
  const text = senior ? styles.textSenior : styles.text;
  const canSend = !!draft.trim() && left >= 0;
  return (
    <View style={[styles.card, fill && styles.fill]} testID="chat-panel" accessibilityLabel={copy.title}>
      {fill ? null : (
        <View style={styles.titleRow}>
          <MessageCircle size={senior ? 20 : 16} color={Colors.foreground} />
          <Text style={[styles.title, senior && styles.titleSenior]} accessibilityRole="header">
            {copy.title}
          </Text>
        </View>
      )}
      <ScrollView
        ref={listRef}
        style={fill ? styles.fill : styles.list}
        contentContainerStyle={styles.listPad}
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
        accessibilityLiveRegion="polite"
        scrollEventThrottle={100}
        onScroll={(e) => {
          const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
          atBottom.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 40;
        }}
        // Follow new messages only when the reader is already at the bottom.
        onContentSizeChange={() => {
          if (atBottom.current) listRef.current?.scrollToEnd({ animated: false });
        }}>
        {messages.length === 0 && pending.length === 0 ? <Text style={[styles.muted, text]}>{copy.empty}</Text> : null}
        {messages.map((m) => (
          <View key={m.id} style={[styles.item, m.mine ? styles.right : styles.left]} testID={`chat-msg-${m.seq}`}>
            <Text style={styles.meta}>
              {m.mine ? copy.you : m.name} · {formatIstTime(m.sentAt)}
            </Text>
            <Text style={[styles.bubble, text, m.mine ? styles.mine : styles.theirs]} selectable>
              {m.body}
            </Text>
          </View>
        ))}
        {pending.map((p) => (
          <View key={p.clientId} style={[styles.item, styles.right]}>
            <Text style={[styles.bubble, text, styles.mine, styles.pending]}>{p.body}</Text>
            {p.failed ? (
              <View style={styles.failedRow}>
                <Text style={styles.failed}>{copy.failed}</Text>
                {open ? (
                  <Pressable onPress={() => void deliver(p)} accessibilityRole="button" accessibilityLabel={copy.retry} testID="chat-retry" hitSlop={8}>
                    <Text style={styles.retry}>{copy.retry}</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : (
              <Text style={styles.meta}>{copy.sending}</Text>
            )}
          </View>
        ))}
      </ScrollView>
      {/* Once closed, the closed line says it all; a send's 409 would only repeat it. */}
      {[loadError, open === false || sendError === loadError ? null : sendError].filter(Boolean).map((error) => (
        <Text key={error} style={styles.failed} accessibilityRole="alert">
          {error}
        </Text>
      ))}
      {open ? (
        <View style={styles.composer}>
          <View style={styles.inputRow}>
            <TextInput
              testID="chat-input"
              value={draft}
              onChangeText={setDraft}
              multiline
              maxLength={maxChars + 50}
              placeholder={copy.placeholder}
              placeholderTextColor={Colors.mutedForeground}
              accessibilityLabel={copy.placeholder}
              style={[styles.input, senior && styles.inputSenior]}
            />
            <Pressable
              testID="chat-send"
              onPress={submit}
              disabled={!canSend}
              style={[styles.send, !canSend && styles.dim]}
              accessibilityRole="button"
              accessibilityLabel={copy.send}
              accessibilityState={{ disabled: !canSend }}>
              <Text style={[styles.sendText, senior && styles.sendSenior]}>{copy.send}</Text>
            </Pressable>
          </View>
          {left < 100 ? <Text style={[styles.meta, left < 0 && styles.failed]}>{copy.left(Math.max(left, 0))}</Text> : null}
        </View>
      ) : open === false ? (
        <Text style={[styles.muted, senior && styles.textSenior]}>{copy.closed}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 8,
    padding: 12,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.muted,
    backgroundColor: Colors.card,
  },
  fill: { flex: 1 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 15, fontFamily: Fonts.bold, color: Colors.foreground },
  titleSenior: { fontSize: 19 },
  list: { maxHeight: 280 },
  listPad: { gap: 8, paddingBottom: 4 },
  item: { maxWidth: '85%', gap: 2 },
  left: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  right: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  meta: { fontFamily: Fonts.regular, fontSize: 11, color: Colors.mutedForeground },
  bubble: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: Radius.xl, overflow: 'hidden' },
  text: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 20 },
  textSenior: { fontFamily: Fonts.regular, fontSize: 18, lineHeight: 26 },
  mine: { backgroundColor: Colors.primary, color: Colors.primaryForeground },
  theirs: { backgroundColor: Colors.cardMuted, color: Colors.foreground },
  pending: { opacity: 0.6 },
  muted: { fontFamily: Fonts.regular, fontSize: 13, color: Colors.mutedForeground },
  failedRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  failed: { fontSize: 12, fontFamily: Fonts.semibold, color: Colors.destructive },
  retry: { fontSize: 12, fontFamily: Fonts.bold, color: Colors.destructive, textDecorationLine: 'underline' },
  composer: { gap: 4 },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.muted,
    fontFamily: Fonts.regular, fontSize: 16,
    color: Colors.foreground,
    backgroundColor: Colors.card,
  },
  inputSenior: { fontFamily: Fonts.regular, fontSize: 19, minHeight: 56 },
  send: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
  },
  sendText: { fontSize: 15, fontFamily: Fonts.bold, color: Colors.primaryForeground },
  sendSenior: { fontSize: 19 },
  dim: { opacity: 0.5 },
});
