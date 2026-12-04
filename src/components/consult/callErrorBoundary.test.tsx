/**
 * A crash inside a call: the fallback leaves the LiveKit room cleanly, never ends the consultation
 * on the server (the doctor's normal leave can mark the visit complete), reports the error, and
 * Retry rejoins with a fresh room.
 */
import * as Sentry from '@sentry/react-native';
import { DisconnectReason } from 'livekit-client';
import { act, type ReactNode } from 'react';
import { Text } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { initReporting, resetReportingForTests } from '@/lib/report';
import { cleanup, flush, render } from '@/test-utils/render';
import { CallErrorBoundary } from './call-error-boundary';

const RELEASE = { dsn: 'https://key@o1.ingest.sentry.io/2', dev: false, test: false, buildProfile: 'production' };

// A fake LiveKit: rooms remember the disconnect handler LiveKitRoom registers, so a disconnect
// during the crash reaches the call's onDisconnected exactly as on a phone.
const lk = vi.hoisted(() => ({
  rooms: [] as { disconnect: ReturnType<typeof import('vitest').vi.fn>; onDisconnected?: (r?: number) => void }[],
  connectError: null as Error | null,
}));
vi.mock('livekit-client', async (importOriginal) => {
  const real = await importOriginal<typeof import('livekit-client')>();
  const { vi: v } = await import('vitest');
  class Room {
    onDisconnected?: (r?: number) => void;
    disconnect = v.fn(async () => {
      this.onDisconnected?.(real.DisconnectReason.CLIENT_INITIATED);
    });
    constructor() {
      lk.rooms.push(this as never);
    }
  }
  return { ...real, Room };
});
vi.mock('@livekit/react-native', () => ({
  registerGlobals: vi.fn(),
  LiveKitRoom: ({ room, onDisconnected, onError, children }: { room: { onDisconnected?: unknown }; onDisconnected: unknown; onError: (e: Error) => void; children: ReactNode }) => {
    room.onDisconnected = onDisconnected;
    if (lk.connectError) onError(lk.connectError);
    return children;
  },
  useConnectionState: () => {
    if (call.crash) throw new Error('video track exploded');
    return 'connected';
  },
  useDataChannel: vi.fn(),
  useLocalParticipant: () => ({ localParticipant: { isMicrophoneEnabled: true, isCameraEnabled: true } }),
  useRemoteParticipants: () => [],
  useRoomContext: () => lk.rooms.at(-1),
  useTracks: () => [],
  VideoTrack: () => null,
}));
const call = vi.hoisted(() => ({ crash: false }));
vi.mock('@/lib/consult/useDoctorPresence', () => ({ useDoctorPresence: () => ({ status: 'waiting', doctor: undefined, statusMessage: '' }) }));
vi.mock('@/lib/consult/useNetworkAdaptation', () => ({ useNetworkAdaptation: () => ({ isAudioOnlyDegraded: false, tryVideoAgain: vi.fn() }) }));
vi.mock('./chat-panel', () => ({ ChatPanel: () => null }));
vi.mock('./patient-prescription', () => ({ PatientPrescription: () => null }));

beforeEach(() => {
  initReporting(RELEASE);
  vi.mocked(Sentry.captureException).mockClear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  lk.rooms = [];
  lk.connectError = null;
  call.crash = false;
});
afterEach(async () => {
  await cleanup();
  resetReportingForTests();
});

/** Modal content renders in a portal, outside the render container. */
const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const press = async (id: string) => {
  const el = byTestId(id);
  if (!el) throw new Error(`No element with testID "${id}"`);
  const { act } = await import('react');
  await act(async () => el.click());
};

describe('CallErrorBoundary', () => {
  function Bomb({ armed }: { armed: { on: boolean } }) {
    if (armed.on) throw new Error('call render failed');
    return <Text testID="in-call">in call</Text>;
  }

  it('leaves the room, reports the error, and shows the fallback with Retry and Leave call', async () => {
    const room = { disconnect: vi.fn(async () => {}) };
    const order: string[] = [];
    const onCrash = vi.fn(() => order.push('crash'));
    room.disconnect.mockImplementation(async () => void order.push('disconnect'));
    const onClose = vi.fn();
    const view = await render(
      <CallErrorBoundary room={room} onCrash={onCrash} onRetry={vi.fn()} onClose={onClose}>
        <Bomb armed={{ on: true }} />
      </CallErrorBoundary>,
    );

    expect(view.getByTestId('error-fallback-call').textContent).toContain('Something went wrong');
    expect(room.disconnect).toHaveBeenCalledTimes(1);
    // The call is told first, so it can ignore the disconnect it is about to see.
    expect(order).toEqual(['crash', 'disconnect']);
    await flush();
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);

    await view.press('error-secondary');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Retry asks for a fresh room and renders the call again', async () => {
    const armed = { on: true };
    const onRetry = vi.fn();
    const view = await render(
      <CallErrorBoundary room={{ disconnect: vi.fn() }} onRetry={onRetry} onClose={vi.fn()}>
        <Bomb armed={armed} />
      </CallErrorBoundary>,
    );
    armed.on = false;
    await view.press('error-retry');
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(view.queryByTestId('in-call')).not.toBeNull();
  });

  it('survives a room whose disconnect throws', async () => {
    const room = {
      disconnect: () => {
        throw new Error('already closed');
      },
    };
    const view = await render(
      <CallErrorBoundary room={room} onRetry={vi.fn()} onClose={vi.fn()}>
        <Bomb armed={{ on: true }} />
      </CallErrorBoundary>,
    );
    expect(view.queryByTestId('error-fallback-call')).not.toBeNull();
  });
});

describe('the call room', () => {
  const props = () => ({
    visible: true,
    url: 'wss://lk.example',
    token: 'lk-token',
    role: 'doctor',
    consultationId: 'c1',
    otherPartyName: 'Patient',
    onLeave: vi.fn(),
    onClose: vi.fn(),
  });

  it('on a crash, leaves the LiveKit room without running the normal leave (which can end the visit)', async () => {
    const { CallRoomLiveKit } = await import('./call-room-livekit');
    const p = props();
    call.crash = true;
    await render(<CallRoomLiveKit {...p} />);

    expect(byTestId('error-fallback-call')).not.toBeNull();
    // The room the call was in was left. (React may build and discard a first room in a render it
    // throws away; that one never connected, since connecting happens in an effect.)
    expect(lk.rooms.at(-1)!.disconnect).toHaveBeenCalledTimes(1);
    await flush();
    // The room did fire a client-initiated disconnect; the call ignored it.
    expect(p.onLeave).not.toHaveBeenCalled();

    await press('error-secondary');
    expect(p.onClose).toHaveBeenCalledTimes(1);
    expect(p.onLeave).not.toHaveBeenCalled();
  });

  it('Retry rejoins with a new room, and a normal hang-up after that still runs the leave', async () => {
    const { CallRoomLiveKit } = await import('./call-room-livekit');
    const p = props();
    call.crash = true;
    await render(<CallRoomLiveKit {...p} />);
    expect(lk.rooms.length).toBeGreaterThanOrEqual(1);
    const before = lk.rooms.length;

    call.crash = false;
    await press('error-retry');
    expect(byTestId('error-fallback-call')).toBeNull();
    expect(lk.rooms.length).toBe(before + 1);

    lk.rooms.at(-1)!.onDisconnected?.(DisconnectReason.CLIENT_INITIATED);
    expect(p.onLeave).toHaveBeenCalledTimes(1);
  });

  it('asks before the red button ends the call, then leaves once', async () => {
    const { Alert } = await import('react-native');
    const { useKeepAwake } = await import('expo-keep-awake');
    const ask = vi.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { CallRoomLiveKit } = await import('./call-room-livekit');
    const p = props();
    await render(<CallRoomLiveKit {...p} />);
    expect(useKeepAwake).toHaveBeenCalledWith('consult-call');

    const end = document.querySelector('[aria-label="End consultation"]') as HTMLElement;
    await act(async () => end.click());
    expect(ask).toHaveBeenCalledTimes(1);
    expect(lk.rooms.at(-1)!.disconnect).not.toHaveBeenCalled();
    expect(p.onLeave).not.toHaveBeenCalled();

    // "Stay in call" is a plain cancel; "End call" hangs up.
    const buttons = ask.mock.calls[0][2]!;
    expect(buttons.map((b) => b.text)).toEqual(['Stay in call', 'End call']);
    await act(async () => buttons[1].onPress?.());
    await flush();
    expect(lk.rooms.at(-1)!.disconnect).toHaveBeenCalledTimes(1);
    // The disconnect reports a leave and the button leaves too; the screen behind hears it once.
    expect(p.onLeave).toHaveBeenCalledTimes(1);
    ask.mockRestore();
  });

  it('reports a LiveKit connect failure without changing the screen', async () => {
    const { CallRoomLiveKit } = await import('./call-room-livekit');
    lk.connectError = new Error('could not establish signal connection to wss://lk.example?access_token=abc');
    await render(<CallRoomLiveKit {...props()} />);
    expect(byTestId('error-fallback-call')).toBeNull();
    await flush();
    const sent = vi.mocked(Sentry.captureException).mock.calls[0][0] as Error;
    expect(sent.message).toBe('could not establish signal connection to wss://lk.example');
  });
});
