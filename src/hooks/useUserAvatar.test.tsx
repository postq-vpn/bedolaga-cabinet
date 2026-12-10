// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Аватар — только фото профиля Telegram из initData (photo_url). К боту за
 * фото не ходим: аватарки не проходят через наш сервер.
 */

const { initDataUser } = vi.hoisted(() => ({ initDataUser: vi.fn() }));

vi.mock('@telegram-apps/sdk-react', () => ({ initDataUser }));

beforeEach(() => {
  initDataUser.mockReset();
});

afterEach(() => cleanup());

describe('useUserAvatar', () => {
  it('показывает фото из initData', () => {
    initDataUser.mockReturnValue({ photo_url: 'https://t.me/i/userpic/320/a.jpg' });

    const { result } = renderHook(() => useUserAvatar());

    expect(result.current.src).toBe('https://t.me/i/userpic/320/a.jpg');
  });

  it('без photo_url в initData — заглушка', () => {
    initDataUser.mockReturnValue({});

    const { result } = renderHook(() => useUserAvatar());

    expect(result.current.src).toBeNull();
  });

  it('если фото не загрузилось — заглушка', () => {
    initDataUser.mockReturnValue({ photo_url: 'https://t.me/i/userpic/320/a.jpg' });

    const { result } = renderHook(() => useUserAvatar());
    act(() => result.current.onError());

    expect(result.current.src).toBeNull();
  });

  it('вне Telegram (initDataUser бросает) не падает', () => {
    initDataUser.mockImplementation(() => {
      throw new Error('not in Telegram');
    });

    const { result } = renderHook(() => useUserAvatar());

    expect(result.current.src).toBeNull();
  });
});

// Импорт после vi.mock, чтобы хук получил замоканный модуль.
const { useUserAvatar } = await import('./useUserAvatar');
