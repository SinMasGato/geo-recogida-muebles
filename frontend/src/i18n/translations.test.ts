import { describe, expect, it } from 'vitest';
import { translations } from './translations';

describe('translations', () => {
  it('incluye los idiomas soportados con claves esenciales', () => {
    expect(translations).toHaveProperty('es');
    expect(translations).toHaveProperty('en');
    expect(translations.es.appTitle).toBeTruthy();
    expect(translations.en.appTitle).toBeTruthy();
  });
});
