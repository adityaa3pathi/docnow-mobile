import React from 'react';
import { KeyboardAvoidingView, Modal, NativeModules, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Video } from 'lucide-react-native';
import { Pressable } from '@/components/ui/pressable';
import { Colors, Radius, Fonts } from '@/constants/theme';
import type { ChatApi, ChatLanguage } from '@/lib/consult/chat';
import type { ConsultRoomEvent } from '@/lib/consult/types';
import { ChatPanel } from './chat-panel';

export interface Props {
  visible: boolean;
  url: string;
  token: string;
  role: string;
  consultationId?: string;
  otherPartyName?: string;
  onLeave: () => void;
  /**
   * Closes the call screen after a crash inside the call. Unlike onLeave it must not end the
   * consultation (the doctor's leave can mark the visit complete). Defaults to onLeave.
   */
  onClose?: () => void;
  /** Doctor tools shown in a collapsible sheet during the call (e.g. the prescription pad). */
  renderTools?: (tools: RoomTools) => React.ReactNode;
  toolsLabel?: string;
  /** Patient only: shown over the call while the doctor is not in the room (the late-doctor card). */
  renderWaitingAid?: (ctx: WaitingAidContext) => React.ReactNode;
  /** Shown on the video for the whole call (the doctor's allergy banner). */
  alert?: React.ReactNode;
  /** The call's text chat (P9), behind a Chat button so the video stays visible. */
  chat?: ChatApi;
  /** The chat's language and larger text (the family link). */
  chatLanguage?: ChatLanguage;
  senior?: boolean;
}

export interface WaitingAidContext {
  /** The doctor is connected to the room right now (live presence, not the booking record). */
  doctorPresent: boolean;
}

export interface RoomTools {
  /** Sends an event to everyone in the room on the `consult-events` data topic. */
  publish: (event: ConsultRoomEvent) => Promise<void>;
}

let LiveRoomComponent: React.ComponentType<Props> | null = null;
if (NativeModules && NativeModules.WebRTCModule) {
  try {
    // Loaded only when WebRTC native module exists (e.g. standalone/dev build)
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    LiveRoomComponent = require('./call-room-livekit').CallRoomLiveKit;
  } catch {
    LiveRoomComponent = null;
  }
}

export function CallRoomView(props: Props) {
  const insets = useSafeAreaInsets();

  if (!props.visible) return null;

  if (LiveRoomComponent) {
    return <LiveRoomComponent {...props} />;
  }

  // Graceful fallback screen when running inside Expo Go. The chat still works here: typing reaches the other side.
  return (
    <Modal visible={props.visible} animationType="slide" transparent={false} onRequestClose={props.onLeave}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={styles.flex} contentContainerStyle={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]} keyboardShouldPersistTaps="handled">
        <View style={styles.content}>
          <View style={styles.icon}>
            <Video size={32} color={Colors.primary} />
          </View>
          <Text style={styles.title}>Live Video Consultation</Text>
          <Text style={styles.sub}>
            WebRTC video calling requires a standalone or development build (
            <Text style={{ fontFamily: Fonts.bold }}>npx expo run:android</Text>
            ). Native WebRTC drivers are not bundled inside Expo Go.
          </Text>

          <View style={styles.infoBox}>
            <Text style={styles.infoTitle}>Appointment Connected</Text>
            <Text style={styles.infoText}>Consultation with: {props.otherPartyName || 'Doctor'}</Text>
            <Text style={styles.infoText}>Role: {props.role}</Text>
          </View>

          <Pressable accessibilityRole="button" style={styles.closeBtn} onPress={props.onLeave}>
            <Text style={styles.closeBtnText}>Return to Appointment</Text>
          </Pressable>
        </View>
        {props.chat ? <ChatPanel api={props.chat} live language={props.chatLanguage} senior={props.senior} /> : null}
      </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Colors.background },
  container: {
    flexGrow: 1,
    backgroundColor: Colors.background,
    justifyContent: 'center',
    padding: 24,
    gap: 16,
  },
  content: {
    backgroundColor: Colors.card,
    borderRadius: Radius.xl,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  icon: {
    width: 64,
    height: 64,
    borderRadius: Radius.full,
    backgroundColor: Colors.primaryTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 20,
    fontFamily: Fonts.bold,
    color: Colors.foreground,
    textAlign: 'center',
  },
  sub: {
    fontFamily: Fonts.regular, fontSize: 14,
    color: Colors.mutedForeground,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
  },
  infoBox: {
    backgroundColor: Colors.primaryTint,
    borderRadius: Radius.md,
    padding: 14,
    width: '100%',
    marginTop: 18,
    marginBottom: 20,
  },
  infoTitle: {
    fontSize: 12,
    fontFamily: Fonts.bold,
    color: Colors.primary,
    marginBottom: 4,
  },
  infoText: {
    fontFamily: Fonts.regular, fontSize: 13,
    color: Colors.foreground,
    marginTop: 2,
  },
  closeBtn: {
    backgroundColor: Colors.primary,
    borderRadius: Radius.md,
    paddingVertical: 14,
    paddingHorizontal: 24,
    width: '100%',
    alignItems: 'center',
  },
  closeBtnText: {
    color: '#fff',
    fontSize: 15,
    fontFamily: Fonts.bold,
  },
});
