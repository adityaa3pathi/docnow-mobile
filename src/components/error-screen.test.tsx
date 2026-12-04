import { afterEach, expect, it, vi } from 'vitest';

import { reportError } from '@/lib/monitoring';
import { cleanup, deferred, flush, render } from '@/test-utils/render';

import { ERROR_TEXT, ErrorScreen } from './error-screen';

vi.mock('expo-splash-screen', () => ({ hideAsync: vi.fn(async () => {}) }));
vi.mock('@/lib/monitoring', () => ({ reportError: vi.fn() }));

afterEach(cleanup);

it('shows a calm message with Retry, reports the error once and hides the splash', async () => {
  const SplashScreen = await import('expo-splash-screen');
  const error = new Error('render failed');
  const { container, getByTestId, rerender } = await render(<ErrorScreen error={error} retry={async () => {}} area="checkout" />);

  expect(container.textContent).toContain('Something went wrong');
  expect(container.textContent).toContain(ERROR_TEXT.checkout);
  expect(getByTestId('error-retry').getAttribute('aria-label')).toBe('Retry');
  expect(reportError).toHaveBeenCalledWith(error, 'error-boundary:checkout');
  expect(SplashScreen.hideAsync).toHaveBeenCalled();

  await rerender(<ErrorScreen error={error} retry={async () => {}} area="checkout" />);
  expect(reportError).toHaveBeenCalledTimes(1);
});

it('Retry re-renders the route, and ignores taps while it runs', async () => {
  const pending = deferred<void>();
  const retry = vi.fn(() => pending.promise);
  const { press } = await render(<ErrorScreen error={new Error('x')} retry={retry} area="call" />);

  await press('error-retry');
  await press('error-retry');
  expect(retry).toHaveBeenCalledTimes(1);

  pending.resolve();
  await flush();
  await press('error-retry');
  expect(retry).toHaveBeenCalledTimes(2);
});

it('has wording for every area', () => {
  for (const text of Object.values(ERROR_TEXT)) expect(text.length).toBeGreaterThan(20);
});
