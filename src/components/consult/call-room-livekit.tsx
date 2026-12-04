import {
  LiveKitRoom,
  registerGlobals,
  useConnectionState,
  useDataChannel,
  useLocalParticipant,
  useRemoteParticipants,
  useRoomContext,
  useTracks,
  VideoTrack,
} from '@livekit/react-native';
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import {
  FileText,
  Hand,
  Hourglass,
  MessageCircle,
  Mic,
  MicOff,
  NotebookPen,
  PenLine,
  PhoneOff,
  Stethoscope,
  User,
  Video,
  VideoOff,
  X,
} from 'lucide-react-native';
import { StatusBar } from 'expo-status-bar';
import { ConnectionState, DisconnectReason, Room, Track } from 'livekit-client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Pressable } from '@/components/ui/pressable';
import { Colors, Radius, Fonts } from '@/constants/theme';
import { type ReconnectState, ObservableReconnectPolicy } from '@/lib/consult/reconnectPolicy';
import { CONNECT_OPTIONS, buildRoomOptions } from '@/lib/consult/roomOptions';
import { useDoctorPresence } from '@/lib/consult/useDoctorPresence';
import { useNetworkAdaptation } from '@/lib/consult/useNetworkAdaptation';
import { chatCopy, type ChatApi, type ChatLanguage } from '@/lib/consult/chat';
import { partyOf } from '@/lib/consult/family';
import { hapticImpact, ImpactFeedbackStyle } from '@/lib/haptics';
import { reportError } from '@/lib/report';
import type { ConsultRoomEvent } from '@/lib/consult/types';
import { CallErrorBoundary } from './call-error-boundary';
import type { RoomTools, WaitingAidContext } from './call-room-view';
import { ChatPanel } from './chat-panel';
import { NetworkBanner } from './network-banner';
import { PatientPrescription } from './patient-prescription';
import { ReconnectOverlay } from './reconnect-overlay';

try {
  registerGlobals();
} catch {
  // WebRTC globals
}

export interface Props {
  visible: boolean;
  url: string;
  token: string;
  role: string;
  consultationId?: string;
  otherPartyName?: string;
  onLeave: () => void;
  renderTools?: (tools: RoomTools) => React.ReactNode;
  toolsLabel?: string;
  renderWaitingAid?: (ctx: WaitingAidContext) => React.ReactNode;
  alert?: React.ReactNode;
  chat?: ChatApi;
  chatLanguage?: ChatLanguage;
  senior?: boolean;
  onClose?: () => void;
}

/** The Chat button in the controls, with how many messages came while the chat was closed. */
interface ChatButton {
  open: boolean;
  unread: number;
  onToggle: () => void;
  language?: ChatLanguage;
}

export const CONSULT_EVENTS_TOPIC = 'consult-events';

/** White on the dark room and its round controls. */
const CTRL_ICON = '#fff';
const STATUS_ICON = 'rgba(255, 255, 255, 0.85)';

/**
 * Asks before the call ends, from the red button and from Android's back gesture alike: a stray
 * tap or swipe used to hang up mid-consultation with no way to tell it was not meant.
 */
export function confirmEndCall(isDoctor: boolean, onConfirm: () => void) {
  Alert.alert(
    'End this call?',
    isDoctor ? 'You will leave the video room. The patient stays until they leave too.' : 'You will leave the video room and the doctor will no longer see or hear you.',
    [
      { text: 'Stay in call', style: 'cancel' },
      { text: 'End call', style: 'destructive', onPress: onConfirm },
    ],
    { cancelable: true },
  );
}

/** The doctor's in-call tools, collapsed to a pill so the video stays visible until needed. */
function ToolsSheet({
  label,
  open,
  onToggle,
  renderTools,
  lowerPill,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  renderTools: (tools: RoomTools) => React.ReactNode;
  /** Sits below the patient's prescription pill instead of on top of it. */
  lowerPill?: boolean;
}) {
  const room = useRoomContext();
  const tools = useMemo<RoomTools>(
    () => ({
      publish: async (event: ConsultRoomEvent) => {
        const payload = new TextEncoder().encode(JSON.stringify(event));
        await room.localParticipant.publishData(payload, { reliable: true, topic: CONSULT_EVENTS_TOPIC });
      },
    }),
    [room],
  );

  // Minimised, the sheet stays mounted but hidden, so the prescription pad keeps what was typed (opening the chat minimises it).
  return (
    <>
      {open ? null : (
        <Pressable style={[styles.openSplitPill, lowerPill && styles.lowerPill]} onPress={onToggle} accessibilityRole="button" accessibilityLabel={`Open ${label}`}>
          <NotebookPen size={15} color={Colors.onPrimary} />
          <Text style={styles.openSplitText}>{label}</Text>
        </Pressable>
      )}
    <View style={[styles.splitSheet, !open && styles.hidden]}>
      <View style={styles.splitHeader}>
        <View>
          <Text style={styles.splitTitle}>{label}</Text>
          <Text style={styles.splitSub}>The patient can still see and hear you</Text>
        </View>
        <Pressable style={styles.splitCloseBtn} onPress={onToggle} accessibilityRole="button" accessibilityLabel={`Minimize ${label}`}>
          <Text style={styles.splitCloseText}>Minimize</Text>
          <X size={14} color={Colors.foreground} />
        </Pressable>
      </View>
      <ScrollView style={styles.splitScroll} contentContainerStyle={styles.splitScrollPad} keyboardShouldPersistTaps="handled">
        {renderTools(tools)}
      </ScrollView>
    </View>
    </>
  );
}

function RoomControls({
  onLeave,
  audioOnly,
  chat,
  isDoctor,
}: {
  onLeave: () => void;
  audioOnly: boolean;
  chat?: ChatButton;
  isDoctor: boolean;
}) {
  const { localParticipant } = useLocalParticipant();
  const room = useRoomContext();
  const insets = useSafeAreaInsets();

  const isMicOn = localParticipant.isMicrophoneEnabled;
  const isCamOn = localParticipant.isCameraEnabled;

  const toggleMic = async () => {
    try {
      await localParticipant.setMicrophoneEnabled(!isMicOn);
    } catch {
      // Ignore
    }
  };

  const toggleCam = async () => {
    try {
      await localParticipant.setCameraEnabled(!isCamOn);
    } catch {
      // Ignore
    }
  };

  return (
    <View style={[styles.controls, { paddingBottom: Math.max(insets.bottom, 16) }]}>
      <Pressable
        style={[styles.ctrlBtn, !isMicOn && styles.ctrlBtnOff]}
        onPress={toggleMic}
        accessibilityRole="button"
        accessibilityLabel={isMicOn ? 'Mute microphone' : 'Unmute microphone'}>
        {isMicOn ? <Mic size={24} color={CTRL_ICON} /> : <MicOff size={24} color={CTRL_ICON} />}
      </Pressable>

      {!audioOnly && (
        <Pressable
          style={[styles.ctrlBtn, !isCamOn && styles.ctrlBtnOff]}
          onPress={toggleCam}
          accessibilityRole="button"
          accessibilityLabel={isCamOn ? 'Turn camera off' : 'Turn camera on'}>
          {isCamOn ? <Video size={24} color={CTRL_ICON} /> : <VideoOff size={24} color={CTRL_ICON} />}
        </Pressable>
      )}

      {chat ? (
        <Pressable
          testID="call-chat-button"
          style={[styles.ctrlBtn, chat.open && styles.ctrlBtnOn]}
          onPress={chat.onToggle}
          accessibilityRole="button"
          accessibilityLabel={chat.open ? chatCopy(chat.language).minimize : chatCopy(chat.language).open(chat.unread)}>
          <MessageCircle size={24} color={CTRL_ICON} />
          {chat.unread > 0 && !chat.open ? (
            <View style={styles.unreadBadge} importantForAccessibility="no-hide-descendants">
              <Text style={styles.unreadText}>{chat.unread > 9 ? '9+' : chat.unread}</Text>
            </View>
          ) : null}
        </Pressable>
      ) : null}

      <Pressable
        style={[styles.ctrlBtn, styles.leaveBtn]}
        onPress={() =>
          confirmEndCall(isDoctor, async () => {
            try {
              await room.disconnect();
            } finally {
              onLeave();
            }
          })
        }
        accessibilityRole="button"
        accessibilityLabel="End consultation"
        accessibilityHint="Asks before leaving the call">
        <PhoneOff size={24} color={CTRL_ICON} />
      </Pressable>
    </View>
  );
}

function Stage({
  otherPartyName,
  audioOnly,
  isSplit,
  isDoctor,
  alert,
}: {
  otherPartyName?: string;
  audioOnly: boolean;
  isSplit?: boolean;
  isDoctor: boolean;
  alert?: React.ReactNode;
}) {
  // Bottom edge of every state, video included: the doctor's own camera is top right and the tools pill top centre.
  const alertBox = alert ? <View style={styles.alert} pointerEvents="box-none">{alert}</View> : null;
  const connectionState = useConnectionState();
  const remoteParticipants = useRemoteParticipants();
  const tracks = useTracks([Track.Source.Camera, Track.Source.ScreenShare]);
  const presence = useDoctorPresence(otherPartyName, isDoctor ? 'doctor' : 'patient');
  const primary = presence.doctor;
  // Three-way calls: everyone else (the caregiver, or the patient for the caregiver) as small tiles.
  const others = remoteParticipants.filter((p) => p !== primary);

  const trackOf = (identity: string) =>
    tracks.find((t) => !t.participant.isLocal && t.participant.identity === identity && t.publication.isSubscribed && t.publication.track);
  const remoteVideoTrack = primary ? trackOf(primary.identity) : undefined;
  const localVideoTrack = tracks.find((t) => t.participant.isLocal && t.publication.track);
  const roster = others.map((p) => p.name || (partyOf(p.identity) === 'caretaker' ? 'Family member' : 'Patient'));

  if (connectionState === ConnectionState.Connecting) {
    return (
      <View style={styles.statusBox}>
        <View style={styles.statusIcon}>
          <Hourglass size={40} color={STATUS_ICON} />
        </View>
        <Text style={styles.statusText}>Connecting to consultation room...</Text>
        {alertBox}
      </View>
    );
  }

  if (presence.status === 'waiting' || remoteParticipants.length === 0) {
    return (
      <View style={styles.statusBox}>
        <View style={styles.statusIcon}>
          {isDoctor ? <User size={40} color={STATUS_ICON} /> : <Stethoscope size={40} color={STATUS_ICON} />}
        </View>
        <Text style={styles.statusText}>
          Waiting for {otherPartyName || (isDoctor ? 'the patient' : 'the doctor')} to join...
        </Text>
        <Text style={styles.statusSub}>You will see and hear them as soon as they enter.</Text>
        {roster.length ? <Text style={styles.rosterLine} testID="call-roster">Already here: {roster.join(', ')}</Text> : null}
        {alertBox}
      </View>
    );
  }

  if (presence.status === 'disconnected') {
    return (
      <View style={styles.statusBox}>
        <View style={styles.statusIcon}>
          <Hand size={40} color={STATUS_ICON} />
        </View>
        <Text style={styles.statusText}>{presence.statusMessage}</Text>
        <Text style={styles.statusSub}>The consultation has ended.</Text>
        {alertBox}
      </View>
    );
  }

  return (
    <View style={[styles.stage, isSplit && styles.splitStage]}>
      {remoteVideoTrack && !audioOnly ? (
        <VideoTrack trackRef={remoteVideoTrack} style={styles.remoteVideo} />
      ) : (
        <View style={styles.audioOnlyBox}>
          <View style={[styles.audioOnlyIcon, isSplit && styles.audioOnlyIconSmall]}>
            {isDoctor ? <User size={isSplit ? 36 : 56} color={STATUS_ICON} /> : <Stethoscope size={isSplit ? 36 : 56} color={STATUS_ICON} />}
          </View>
          <Text style={[styles.audioOnlyName, isSplit && { fontSize: 17 }]}>
            {otherPartyName || 'Doctor'}
          </Text>
          <Text style={styles.audioOnlyBadge}>
            {presence.status === 'unstable' ? 'Weak Connection' : 'Audio Connected'}
          </Text>
        </View>
      )}

      {localVideoTrack && !audioOnly && (
        <View style={[styles.pipContainer, isSplit && styles.pipSplit]}>
          <VideoTrack trackRef={localVideoTrack} style={styles.pipVideo} />
        </View>
      )}

      {others.length > 0 && (
        <View style={styles.othersColumn} testID="call-others">
          {others.map((p) => {
            const t = audioOnly ? undefined : trackOf(p.identity);
            const name = p.name || (partyOf(p.identity) === 'caretaker' ? 'Family member' : 'Patient');
            return (
              <View key={p.identity} style={styles.otherTile}>
                {t ? <VideoTrack trackRef={t} style={styles.pipVideo} /> : <Text style={styles.otherInitial}>{name.slice(0, 1).toUpperCase()}</Text>}
                <Text style={styles.otherName} numberOfLines={1}>{name}</Text>
              </View>
            );
          })}
        </View>
      )}
      {alertBox}
    </View>
  );
}

function InCallExperience({
  consultationId,
  otherPartyName,
  onLeave,
  reconnectState,
  isDoctor,
  renderTools,
  toolsLabel,
  renderWaitingAid,
  alert,
  chat,
  chatLanguage,
  senior,
}: {
  alert?: React.ReactNode;
  chat?: ChatApi;
  chatLanguage?: ChatLanguage;
  senior?: boolean;
  consultationId?: string;
  otherPartyName?: string;
  onLeave: () => void;
  reconnectState: ReconnectState | null;
  isDoctor: boolean;
  renderTools?: (tools: RoomTools) => React.ReactNode;
  toolsLabel: string;
  renderWaitingAid?: (ctx: WaitingAidContext) => React.ReactNode;
}) {
  // A consultation is mostly listening, so the screen must not dim and lock mid-call.
  useKeepAwake('consult-call');
  const connectionState = useConnectionState();
  const presence = useDoctorPresence(otherPartyName, isDoctor ? 'doctor' : 'patient');
  const { isAudioOnlyDegraded, tryVideoAgain } = useNetworkAdaptation();
  const [isDoctorDrafting, setIsDoctorDrafting] = useState(false);
  const [hasIssuedPrescription, setHasIssuedPrescription] = useState(false);
  const [splitPrescriptionOpen, setSplitPrescriptionOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  // The chat stays mounted while minimised, so it keeps polling (for the badge) and keeps the draft.
  const [chatOpen, setChatOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const chatOpenRef = useRef(false);
  useEffect(() => {
    chatOpenRef.current = chatOpen;
  }, [chatOpen]);
  // One sheet at a time: the chat, the tools, or the patient's prescription.
  const toggleChat = () => {
    setChatOpen((o) => !o);
    setUnread(0);
    setToolsOpen(false);
    setSplitPrescriptionOpen(false);
  };
  // The server and the doctor's app both announce an issued prescription; react once.
  const issuedSeen = useRef(false);

  // LiveKit DataChannel: listen for prescription updates from doctor. The doctor's own app
  // receives the server's broadcast too, but the patient prescription view is not theirs to open.
  useDataChannel(CONSULT_EVENTS_TOPIC, (msg) => {
    if (isDoctor) return;
    try {
      const text = new TextDecoder().decode(msg.payload);
      const data = JSON.parse(text);
      if (data?.type === 'PRESCRIPTION_DRAFTING') {
        if (!issuedSeen.current) setIsDoctorDrafting(true);
      } else if (data?.type === 'PRESCRIPTION_ISSUED') {
        if (issuedSeen.current) return;
        issuedSeen.current = true;
        setIsDoctorDrafting(false);
        setHasIssuedPrescription(true);
        setSplitPrescriptionOpen(true);
        setChatOpen(false);
        try {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        } catch {
          // Ignore
        }
      }
    } catch {
      // Ignore parse errors
    }
  });

  const isReconnecting =
    connectionState === ConnectionState.Reconnecting || (reconnectState?.isReconnecting ?? false);

  const canShowSplit = Boolean(splitPrescriptionOpen && consultationId);
  // The patient's own notes share the sheet slot with the prescription, so only one is open at a time.
  const showTools = !!renderTools && (isDoctor || !canShowSplit);
  const waitingAid = !isDoctor && renderWaitingAid ? renderWaitingAid({ doctorPresent: presence.status !== 'waiting' }) : null;

  return (
    <KeyboardAvoidingView style={styles.roomRoot} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <NetworkBanner
        visible={isAudioOnlyDegraded}
        message="Switched to audio-only due to weak network"
        onTryVideoAgain={tryVideoAgain}
      />

      {isDoctorDrafting && !hasIssuedPrescription && (
        <View style={styles.draftingPill}>
          <PenLine size={14} color={Colors.onPrimary} />
          <Text style={styles.draftingText}>Doctor is preparing your prescription</Text>
        </View>
      )}

      {hasIssuedPrescription && !splitPrescriptionOpen && consultationId && (
        <Pressable
          style={styles.openSplitPill}
          onPress={() => {
            setSplitPrescriptionOpen(true);
            setChatOpen(false);
          }}
          accessibilityRole="button"
          accessibilityLabel="Open prescription viewer">
          <FileText size={15} color={Colors.onPrimary} />
          <Text style={styles.openSplitText}>View Prescription (Ready)</Text>
        </Pressable>
      )}

      <View style={styles.bodyContainer}>
        <Stage
          otherPartyName={otherPartyName}
          audioOnly={isAudioOnlyDegraded}
          isSplit={canShowSplit || (showTools && toolsOpen) || chatOpen}
          isDoctor={isDoctor}
          alert={alert}
        />

        {showTools && renderTools ? (
          <ToolsSheet
            label={toolsLabel}
            open={toolsOpen}
            onToggle={() => {
              setToolsOpen((o) => !o);
              setChatOpen(false);
            }}
            renderTools={renderTools}
            lowerPill={!isDoctor}
          />
        ) : null}

        {waitingAid ? (
          <ScrollView style={styles.waitingAid} contentContainerStyle={styles.waitingAidPad} pointerEvents="box-none">
            {waitingAid}
          </ScrollView>
        ) : null}

        {canShowSplit && (
          <View style={styles.splitSheet}>
            <View style={styles.splitHeader}>
              <View>
                <Text style={styles.splitTitle}>Prescription Issued</Text>
                <Text style={styles.splitSub}>Doctor is walking you through your advice</Text>
              </View>
              <Pressable
                style={styles.splitCloseBtn}
                onPress={() => setSplitPrescriptionOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="Collapse prescription view">
                <Text style={styles.splitCloseText}>Minimize</Text>
          <X size={14} color={Colors.foreground} />
              </Pressable>
            </View>
            <ScrollView style={styles.splitScroll} contentContainerStyle={styles.splitScrollPad}>
              <PatientPrescription bookingId={consultationId!} />
            </ScrollView>
          </View>
        )}

        {chat ? (
          <View style={[styles.splitSheet, !chatOpen && styles.hidden]} testID="call-chat-sheet">
            <View style={styles.splitHeader}>
              <View style={styles.splitTitleRow}>
                <MessageCircle size={16} color={Colors.foreground} />
                <Text style={styles.splitTitle}>{chatCopy(chatLanguage).title}</Text>
              </View>
              <Pressable style={styles.splitCloseBtn} onPress={toggleChat} accessibilityRole="button" accessibilityLabel={chatCopy(chatLanguage).minimize}>
                <X size={16} color={Colors.foreground} />
              </Pressable>
            </View>
            <View style={styles.chatBody}>
              <ChatPanel
                api={chat}
                live
                fill
                language={chatLanguage}
                senior={senior}
                onIncoming={(n) => {
                  if (chatOpenRef.current) return;
                  setUnread((u) => u + n);
                  hapticImpact(ImpactFeedbackStyle.Light);
                }}
              />
            </View>
          </View>
        ) : null}
      </View>

      <RoomControls
        onLeave={onLeave}
        isDoctor={isDoctor}
        audioOnly={isAudioOnlyDegraded}
        chat={chat ? { open: chatOpen, unread, onToggle: toggleChat, language: chatLanguage } : undefined}
      />

      <ReconnectOverlay
        visible={isReconnecting}
        reconnectState={reconnectState}
        onLeave={onLeave}
      />
    </KeyboardAvoidingView>
  );
}

export function CallRoomLiveKit(props: Props) {
  const reconnectPolicy = useMemo(() => new ObservableReconnectPolicy(), []);
  const roomOptions = useMemo(() => buildRoomOptions(reconnectPolicy), [reconnectPolicy]);
  const [reconnectState, setReconnectState] = useState<ReconnectState | null>(null);
  // Our own room, so a crash inside the call can leave it; Retry rejoins with a fresh one.
  const [{ room, attempt }, setCallRoom] = useState(() => ({ room: new Room(roomOptions), attempt: 0 }));
  // Set while the crash fallback is up: its disconnect must not run the normal leave (which can end the visit).
  const crashed = useRef(false);
  const insets = useSafeAreaInsets();
  const isDoctor = props.role.startsWith('doctor');

  // The end button disconnects and then leaves, and the disconnect reports a leave of its own; the
  // screen behind (which may complete the visit) hears about it once per room.
  const left = useRef(false);
  useEffect(() => {
    if (props.visible) left.current = false;
  }, [props.visible, room]);
  const { onLeave: parentLeave } = props;
  const leave = useCallback(() => {
    if (left.current) return;
    left.current = true;
    parentLeave();
  }, [parentLeave]);

  useEffect(() => {
    return reconnectPolicy.subscribe((state) => {
      setReconnectState(state);
    });
  }, [reconnectPolicy]);

  const handleDisconnected = (reason?: DisconnectReason) => {
    if (crashed.current) return;
    // End session when intentionally closed or room ended
    if (
      reason === DisconnectReason.CLIENT_INITIATED ||
      reason === DisconnectReason.ROOM_DELETED ||
      reason === DisconnectReason.ROOM_CLOSED ||
      reason === DisconnectReason.PARTICIPANT_REMOVED
    ) {
      leave();
    }
  };

  return (
    <Modal
      visible={props.visible}
      animationType="slide"
      transparent={false}
      // Drawn under the status bar on Android as on iOS, so one top inset clears the notch on both.
      statusBarTranslucent
      // Android back asks first, like the end button, instead of hanging up.
      onRequestClose={() =>
        confirmEndCall(isDoctor, () => {
          void room.disconnect().finally(leave);
        })
      }>
      <StatusBar style="light" />
      <View style={[styles.roomRoot, { paddingTop: insets.top }]}>
        <CallErrorBoundary
          room={room}
          onCrash={() => {
            crashed.current = true;
          }}
          onRetry={() => {
            crashed.current = false;
            setCallRoom((cur) => ({ room: new Room(roomOptions), attempt: cur.attempt + 1 }));
          }}
          onClose={props.onClose ?? leave}>
        <LiveKitRoom
          key={attempt}
          room={room}
          serverUrl={props.url}
          token={props.token}
          connect={true}
          video={true}
          audio={true}
          connectOptions={CONNECT_OPTIONS}
          onDisconnected={handleDisconnected}
          // The person already sees the room's own state; this only makes the failure visible to us.
          onError={(e) => reportError(e, { area: 'call', tags: { stage: 'connect' } })}>
          <InCallExperience
            consultationId={props.consultationId}
            otherPartyName={props.otherPartyName}
            onLeave={leave}
            reconnectState={reconnectState}
            isDoctor={isDoctor}
            renderTools={props.renderTools}
            toolsLabel={props.toolsLabel ?? 'Prescription pad'}
            renderWaitingAid={props.renderWaitingAid}
            alert={props.alert}
            chat={props.chat}
            chatLanguage={props.chatLanguage}
            senior={props.senior}
          />
        </LiveKitRoom>
        </CallErrorBoundary>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  roomRoot: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  bodyContainer: {
    flex: 1,
  },
  stage: {
    flex: 1,
    position: 'relative',
  },
  splitStage: {
    flex: 0.42,
  },
  alert: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    zIndex: 35,
  },
  remoteVideo: {
    flex: 1,
  },
  audioOnlyBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  audioOnlyIcon: {
    width: 112,
    height: 112,
    borderRadius: Radius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  audioOnlyIconSmall: {
    width: 72,
    height: 72,
  },
  audioOnlyName: {
    color: '#fff',
    fontSize: 22,
    fontFamily: Fonts.bold,
  },
  audioOnlyBadge: {
    color: Colors.teal,
    backgroundColor: Colors.tealTint,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: Radius.full,
    marginTop: 8,
    fontSize: 12,
    fontFamily: Fonts.bold,
  },
  // Overlay offsets count from below the status bar: the room is padded by the top inset.
  pipContainer: {
    position: 'absolute',
    top: 12,
    right: 16,
    width: 100,
    height: 140,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: '#fff',
    elevation: 8,
  },
  pipSplit: {
    top: 10,
    right: 10,
    width: 75,
    height: 105,
  },
  othersColumn: {
    position: 'absolute',
    top: 10,
    left: 10,
    gap: 8,
  },
  otherTile: {
    width: 84,
    height: 112,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.7)',
    backgroundColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  otherInitial: {
    color: '#fff',
    fontSize: 28,
    fontFamily: Fonts.bold,
  },
  otherName: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingVertical: 2,
    textAlign: 'center',
    fontSize: 11,
    fontFamily: Fonts.bold,
    color: '#fff',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  rosterLine: {
    color: '#C4B5FD',
    fontSize: 13,
    fontFamily: Fonts.bold,
    marginTop: 12,
    textAlign: 'center',
  },
  pipVideo: {
    flex: 1,
  },
  statusBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  statusIcon: {
    width: 80,
    height: 80,
    borderRadius: Radius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  statusText: {
    color: '#fff',
    fontSize: 18,
    fontFamily: Fonts.bold,
    textAlign: 'center',
  },
  statusSub: {
    color: 'rgba(255, 255, 255, 0.6)',
    fontFamily: Fonts.regular, fontSize: 13,
    textAlign: 'center',
    marginTop: 8,
  },
  draftingPill: {
    position: 'absolute',
    top: 12,
    alignSelf: 'center',
    zIndex: 40,
    backgroundColor: 'rgba(75, 33, 146, 0.95)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  draftingText: {
    color: '#fff',
    fontSize: 13,
    fontFamily: Fonts.semibold,
  },
  lowerPill: {
    top: 60,
  },
  waitingAid: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    maxHeight: '72%',
    zIndex: 30,
  },
  waitingAidPad: {
    flexGrow: 1,
    justifyContent: 'flex-end',
  },
  openSplitPill: {
    position: 'absolute',
    top: 12,
    alignSelf: 'center',
    zIndex: 40,
    backgroundColor: Colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: Radius.full,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    elevation: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  openSplitText: {
    color: '#fff',
    fontSize: 13,
    fontFamily: Fonts.bold,
  },
  splitSheet: {
    flex: 0.58,
    backgroundColor: Colors.background,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    overflow: 'hidden',
  },
  splitHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    backgroundColor: '#fff',
  },
  splitTitle: {
    fontSize: 15,
    fontFamily: Fonts.bold,
    color: Colors.foreground,
  },
  splitSub: {
    fontFamily: Fonts.regular, fontSize: 11,
    color: Colors.mutedForeground,
  },
  splitTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  splitCloseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 36,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.md,
    backgroundColor: Colors.muted,
  },
  splitCloseText: {
    fontSize: 12,
    fontFamily: Fonts.bold,
    color: Colors.foreground,
  },
  splitScroll: {
    flex: 1,
  },
  splitScrollPad: {
    padding: 16,
    paddingBottom: 32,
  },
  controls: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 20,
    paddingTop: 16,
    backgroundColor: 'rgba(15, 23, 42, 0.95)',
  },
  ctrlBtn: {
    width: 54,
    height: 54,
    borderRadius: Radius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctrlBtnOff: {
    backgroundColor: Colors.destructive,
  },
  ctrlBtnOn: {
    backgroundColor: Colors.primary,
  },
  unreadBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: Radius.full,
    backgroundColor: Colors.destructive,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadText: {
    fontSize: 11,
    fontFamily: Fonts.bold,
    color: '#fff',
  },
  hidden: {
    display: 'none',
  },
  chatBody: {
    flex: 1,
    padding: 8,
  },
  leaveBtn: {
    backgroundColor: Colors.destructive,
  },
});
