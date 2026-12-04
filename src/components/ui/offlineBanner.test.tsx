import { onlineManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { cleanup, render } from '@/test-utils/render';
import { OfflineBanner } from './offline-banner';

afterEach(async () => {
  act(() => onlineManager.setOnline(true));
  await cleanup();
});

const banner = () => document.querySelector('[data-testid="offline-banner"]');

describe('OfflineBanner', () => {
  it('shows only while the phone is offline', async () => {
    await render(<OfflineBanner />);
    expect(banner()).toBeNull();

    act(() => onlineManager.setOnline(false));
    expect(banner()?.textContent).toContain('You are offline');

    act(() => onlineManager.setOnline(true));
    expect(banner()).toBeNull();
  });
});
