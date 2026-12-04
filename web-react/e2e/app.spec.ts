import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

// API stubbeada: el frontend React habla con los mismos endpoints del
// servidor real, pero en el test no hace falta levantar el servidor.
const TRACKS = [
  {
    id: 1,
    title: 'Lo Busqué (una canción con un título muy largo para probar el clamp a dos líneas)',
    artist: 'Ana Bárbara',
    album: 'Loca De Amar',
    genre: 'Regional',
    duration: 210,
    format: 'OPUS',
  },
  { id: 2, title: 'Segunda canción', artist: 'Artista Dos', album: 'Disco Dos', genre: 'Pop', duration: 180, format: 'MP3' },
  { id: 3, title: 'Tercera canción', artist: 'Artista Tres', album: 'Disco Tres', genre: 'Rock', duration: 200, format: 'FLAC' },
];

const LRC = '[00:01.00] Primera línea de la letra\n[00:05.00] Segunda línea de la letra\n[00:10.00] Tercera línea de la letra\n';

async function stubApi(page: Page, loggedIn: boolean) {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api/, '');
    if (path === '/me') {
      return loggedIn
        ? route.fulfill({ status: 200, json: { id: 1, username: 'osvaldo', role: 'user' } })
        : route.fulfill({ status: 401, json: { error: 'no autorizado' } });
    }
    if (path === '/login') {
      return route.fulfill({ status: 200, json: { username: 'osvaldo', role: 'user' } });
    }
    if (path === '/tracks') return route.fulfill({ status: 200, json: TRACKS });
    if (path === '/tracks/1') {
      return route.fulfill({ status: 200, json: { ...TRACKS[0], lyrics: LRC } });
    }
    if (path.startsWith('/tracks/')) {
      return route.fulfill({ status: 200, json: { ...TRACKS[1], lyrics: null } });
    }
    if (path.startsWith('/cover/')) return route.fulfill({ status: 404, json: { error: 'sin portada' } });
    if (path.startsWith('/stream/')) return route.fulfill({ status: 404, json: { error: 'sin audio en el test' } });
    if (path === '/download-requests') return route.fulfill({ status: 200, json: [] });
    return route.fulfill({ status: 404, json: { error: 'no stubbeado' } });
  });
}

// Sin canción no hay desplazamiento lateral (scrollWidth == innerWidth).
async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
}

for (const width of [360, 390]) {
  test.describe(`viewport ${width}px`, () => {
    test(`login, home y reproductor a ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await stubApi(page, false);
      await page.goto('/#/login');

      // Login: formulario visible y error si las credenciales fallan.
      await expect(page.locator('#loginForm')).toBeVisible();
      await page.fill('#user', 'osvaldo');
      await page.fill('#pass', 'secreto');
      // La segunda llamada a /api/me (tras el login) ya devuelve usuario.
      await stubApi(page, true);
      await page.click('#loginBtn');
      await expect(page.getByRole('heading', { name: 'Tu biblioteca' })).toBeVisible();
      await expect(page.locator('[data-testid="library-grid"] .card').first()).toBeVisible();

      // Home sin canción: mini-barra oculta y nav inferior visible.
      await expect(page.getByTestId('mini-player')).toHaveCount(0);
      const nav = page.getByTestId('bottom-nav');
      await expect(nav).toBeVisible();
      const navBox = (await nav.boundingBox())!;
      expect(navBox.y + navBox.height).toBeLessThanOrEqual(800);
      await expectNoHorizontalScroll(page);

      // Títulos de tarjetas a 2 líneas con clamp (no ellipsis de 1 línea).
      const clamp = await page.evaluate(() => {
        const el = document.querySelector('.card .card-title') as HTMLElement;
        const cs = getComputedStyle(el);
        return { lineClamp: cs.webkitLineClamp || cs.lineClamp, display: cs.display };
      });
      expect(clamp.lineClamp).toBe('2');

      // Reproducir la primera canción: aparece la mini-barra.
      await page.locator('[data-testid="library-grid"] .card').first().click();
      await expect(page.getByTestId('mini-player')).toBeVisible();
      await expect(page.locator('#barTitle')).toHaveText(TRACKS[0].title);
      await expectNoHorizontalScroll(page);

      // Reproductor completo: letra sincronizada y botón Karaoke.
      // La navegación es interna (MemoryRouter): se abre tocando la
      // mini-barra, no cambiando el hash.
      await page.locator('#barNow').click();
      await expect(page.getByTestId('full-title')).toHaveText(TRACKS[0].title);
      const lyrics = page.getByTestId('player-lyrics');
      await expect(lyrics.locator('.line').nth(0)).toHaveText('Primera línea de la letra');

      // Avanzar el audio a 6 s: la línea activa pasa a la segunda.
      await page.evaluate(() => {
        const audio = document.querySelector('audio') as HTMLAudioElement;
        Object.defineProperty(audio, 'currentTime', { value: 6, configurable: true });
        audio.dispatchEvent(new Event('timeupdate'));
      });
      await expect(lyrics.locator('.line.active')).toHaveText('Segunda línea de la letra');

      // Tocar una línea salta a ese momento: la línea activa pasa a la tercera.
      await lyrics.locator('.line').nth(2).click();
      await expect(lyrics.locator('.line.active')).toHaveText('Tercera línea de la letra');

      // Botón Karaoke: abre el karaoke con la misma canción.
      // (La URL no cambia: la navegación es interna, MemoryRouter.)
      await page.getByTestId('karaoke-btn').click();
      await expect(page.getByTestId('karaoke-track')).toContainText('Lo Busqué');
      const karaokeLyrics = page.getByTestId('karaoke-lyrics');
      await expect(karaokeLyrics.locator('.line').nth(0)).toHaveText('Primera línea de la letra');
      await expectNoHorizontalScroll(page);
    });

    test(`atrás del sistema deshabilitado a ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await stubApi(page, true);
      await page.goto('/#/inicio');
      await expect(page.getByRole('heading', { name: 'Tu biblioteca' })).toBeVisible();

      // Inicio → Buscar → Reproductor (tocando una tarjeta y la mini-barra).
      await page.locator('[data-testid="library-grid"] .card').first().click();
      await expect(page.getByTestId('mini-player')).toBeVisible();
      await page.getByTestId('bottom-nav').getByText('Buscar').click();
      await expect(page.getByRole('heading', { name: 'Buscar' })).toBeVisible();
      await page.locator('#barNow').click();
      await expect(page.getByTestId('full-title')).toHaveText(TRACKS[0].title);

      // (a) Atrás del sistema no cambia la vista ni muestra el login.
      await page.goBack();
      await expect(page.getByTestId('full-title')).toHaveText(TRACKS[0].title);
      await expect(page.locator('#loginForm')).toHaveCount(0);

      // (b) Volver recorre el flujo: Reproductor → Buscar → Inicio.
      await page.getByText('‹ Volver').first().click();
      await expect(page.getByRole('heading', { name: 'Buscar' })).toBeVisible();
      await page.getByText('‹ Volver').first().click();
      await expect(page.getByRole('heading', { name: 'Tu biblioteca' })).toBeVisible();

      // (c) Atrás del sistema en Inicio no hace nada (no muestra el login).
      await page.goBack();
      await expect(page.getByRole('heading', { name: 'Tu biblioteca' })).toBeVisible();
      await expect(page.locator('#loginForm')).toHaveCount(0);
      await expectNoHorizontalScroll(page);
    });
  });
}
