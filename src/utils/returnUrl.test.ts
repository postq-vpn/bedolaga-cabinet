// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { consumeReturnUrl, getAndClearReturnUrl, saveReturnUrl } from './token';

describe('consumeReturnUrl', () => {
  beforeEach(() => {
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  it('возвращает путь из sessionStorage после редиректа с /support', () => {
    window.history.replaceState({}, '', '/support');
    saveReturnUrl();

    expect(consumeReturnUrl()).toBe('/support');
    expect(getAndClearReturnUrl()).toBeNull();
  });

  it('предпочитает state.from и очищает sessionStorage', () => {
    window.history.replaceState({}, '', '/balance');
    saveReturnUrl();

    expect(consumeReturnUrl('/support')).toBe('/support');
    expect(getAndClearReturnUrl()).toBeNull();
  });

  it('отклоняет /login и небезопасные внешние URL', () => {
    expect(consumeReturnUrl('/login')).toBe('/');
    expect(consumeReturnUrl('//evil.example/support')).toBe('/');
    expect(consumeReturnUrl('https://evil.example/support')).toBe('/');
  });
});
