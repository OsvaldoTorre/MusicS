import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// Vitest sin globals: la limpieza automática de testing-library no se
// registra sola; sin esto los renders de tests anteriores se acumulan.
afterEach(() => cleanup());

// jsdom no implementa scrollIntoView (lo usa LyricsBox para el
// auto-scroll de la línea activa).
Element.prototype.scrollIntoView = vi.fn();

// HTMLMediaElement.play/pause en jsdom: no-op con promesa resuelta.
HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
HTMLMediaElement.prototype.pause = vi.fn();
