import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Colors, Radius, Space, Type } from '@/constants/theme';
import { consult, friendlyError } from '@/lib/consult/api';
import { freeFollowUpRoute, freeFollowUpText, QUERY_MAX, queryProblem } from '@/lib/consult/freeFollowUp';
import { withDr } from '@/lib/consult/reviews';
import { formatIstDateTime } from '@/lib/consult/time';
import type { FreeFollowUp } from '@/lib/consult/types';

interface Props {
  freeFollowUp: FreeFollowUp;
  /** The booking's bare name; the card adds "Dr.". */
  doctorName: string;
  /** The booking this screen shows; a BOOKED card on the booked follow-up itself is left out. */
  bookingId: string;
  /** After a query is sent: reload the booking. */
  onChange: () => void;
}

/**
 * Free follow-up on the booking (booker only): book the free visit within 7 days, or the one free
 * rebook after the doctor missed it; once the doctor has missed that too (or 30 days passed), a
 * query to our team and its answer. Mirrors the website's FreeFollowUpCard.
 */
export function FreeFollowUpCard({ freeFollowUp: f, doctorName, bookingId, onChange }: Props) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const dr = withDr(doctorName);
  const text = freeFollowUpText(f, dr);
  if (!text) return null;
  if (f.state === 'BOOKED' && f.booked.consultationId === bookingId) return null;

  async function send() {
    const bad = queryProblem(message);
    if (bad) {
      setProblem(bad);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      await consult.raiseFollowUpQuery(bookingId, message.trim());
      onChange();
    } catch (e) {
      setProblem(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  if (f.state === 'QUERY') {
    const q = f.query;
    return (
      <View style={styles.card} testID="free-follow-up-card">
        <Text style={styles.title} accessibilityRole="header">{q ? 'Your query' : text.title}</Text>
        {q ? (
          <>
            <Text style={styles.quote}>{q.message}</Text>
            <Text style={styles.body}>Sent {formatIstDateTime(q.createdAt)} · {q.status === 'RESOLVED' ? 'Resolved' : 'Our team is looking into it'}</Text>
            {q.reply ? (
              <View style={styles.reply}>
                <Text style={styles.small}>DocNow team{q.repliedAt ? ` · ${formatIstDateTime(q.repliedAt)}` : ''}</Text>
                <Text style={styles.note}>{q.reply}</Text>
              </View>
            ) : null}
          </>
        ) : !f.canRaiseQuery ? (
          <Text style={styles.body}>{text.body.replace(/ Send us a query.*$/, '')} Please contact DocNow support.</Text>
        ) : (
          <>
            <Text style={styles.body}>{text.body}</Text>
            <TextInput
              value={message}
              onChangeText={setMessage}
              maxLength={QUERY_MAX}
              multiline
              style={styles.input}
              placeholder="For example: the doctor did not join either follow-up."
              placeholderTextColor={Colors.inkMuted}
              accessibilityLabel="What happened?"
            />
            {problem ? <Text style={styles.problem} accessibilityRole="alert">{problem}</Text> : null}
            <Pressable
              style={[styles.primary, busy && styles.disabled]}
              disabled={busy}
              onPress={() => void send()}
              accessibilityRole="button"
              accessibilityLabel="Send query"
              accessibilityState={{ busy, disabled: busy }}>
              {busy ? <ActivityIndicator color={Colors.primaryForeground} /> : <Text style={styles.primaryText}>Send query</Text>}
            </Pressable>
          </>
        )}
      </View>
    );
  }

  return (
    <View style={styles.card} testID="free-follow-up-card">
      <Text style={styles.title} accessibilityRole="header">{text.title}</Text>
      {f.state === 'BOOKED' ? (
        <>
          <Text style={styles.body}>{formatIstDateTime(f.booked.startsAt)}.</Text>
          <Pressable
            style={styles.outline}
            onPress={() => router.push({ pathname: '/consult/booking/[id]', params: { id: f.booked.consultationId } })}
            accessibilityRole="button"
            accessibilityLabel="See the free follow-up booking">
            <Text style={styles.outlineText}>See booking</Text>
          </Pressable>
        </>
      ) : (
        <>
          <Text style={styles.body}>{text.body}</Text>
          {f.state === 'AVAILABLE' ? (
            <Pressable
              style={styles.primary}
              onPress={() => router.push(freeFollowUpRoute(f))}
              accessibilityRole="button"
              accessibilityLabel={`Book a free follow-up with ${dr}`}>
              <Text style={styles.primaryText}>Book free follow-up</Text>
            </Pressable>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: Space[2], padding: Space[4], borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  title: { ...Type.bodyStrong, color: Colors.ink },
  body: { ...Type.small, color: Colors.inkMuted },
  small: { ...Type.small, color: Colors.inkMuted },
  note: { ...Type.body, color: Colors.ink },
  quote: { ...Type.body, color: Colors.ink, padding: Space[3], borderRadius: Radius.md, backgroundColor: Colors.surfaceSubtle },
  reply: { gap: Space[1], padding: Space[3], borderRadius: Radius.md, backgroundColor: Colors.primarySoft },
  input: { ...Type.body, minHeight: 96, padding: Space[3], borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border, color: Colors.ink, textAlignVertical: 'top' },
  problem: { ...Type.small, color: Colors.destructive },
  primary: { alignItems: 'center', padding: 14, borderRadius: Radius.xl, backgroundColor: Colors.primary },
  primaryText: { color: Colors.primaryForeground, fontWeight: '700' },
  outline: { alignItems: 'center', padding: 14, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.primary },
  outlineText: { color: Colors.primary, fontWeight: '700' },
  disabled: { opacity: 0.5 },
});
