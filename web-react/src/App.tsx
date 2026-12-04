import { MemoryRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { AuthProvider, useAuth } from './state/auth';
import { NavStackProvider, SystemBackBlocker } from './state/nav';
import { PlayerProvider } from './state/player';
import { ComingSoon } from './pages/ComingSoon';
import { HomePage } from './pages/Home';
import { KaraokePage } from './pages/Karaoke';
import { LoginPage } from './pages/Login';
import { PlayerPage } from './pages/Player';
import { SearchPage } from './pages/Search';
import type { ReactNode } from 'react';

// Rutas del hito 1: Login, Inicio, Búsqueda, Reproductor y Karaoke son
// reales contra la API. El resto tiene ruta y entrada de navegación
// (esqueleto "próximamente") para no romper la navegación en hitos 2+:
// Playlists, Favoritos, Descubrir, Radio, Amigos, Wrapped, Perfil,
// Artista y Admin.
function RequireAuth({ children }: { children: ReactNode }) {
  const { me, guest, loading } = useAuth();
  if (loading) {
    return (
      <section className="screen">
        <p className="muted">Cargando MusicS…</p>
      </section>
    );
  }
  if (!me && !guest) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function RequireUser({ children }: { children: ReactNode }) {
  const { me, loading } = useAuth();
  if (loading) return <p className="muted">Cargando…</p>;
  if (!me) return <Navigate to="/inicio" replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <AuthProvider>
      <PlayerProvider>
        <MemoryRouter initialEntries={initialEntries()}>
          <SystemBackBlocker />
          <NavStackProvider>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
            <Route
              element={
                <RequireAuth>
                  <Layout />
                </RequireAuth>
              }
            >
              <Route path="/" element={<Navigate to="/inicio" replace />} />
              <Route path="/inicio" element={<HomePage />} />
              <Route path="/buscar" element={<SearchPage />} />
              <Route path="/reproductor" element={<PlayerPage />} />
              <Route path="/karaoke" element={<KaraokePage />} />
              <Route
                path="/playlists"
                element={
                  <RequireUser>
                    <ComingSoon
                      title="Playlists"
                      note="Playlists locales (localStorage), como en el frontend actual."
                    />
                  </RequireUser>
                }
              />
              <Route
                path="/favoritos"
                element={
                  <RequireUser>
                    <ComingSoon
                      title="Favoritos e historial"
                      note="Los favoritos y el historial ya se guardan en localStorage; la pantalla llega en el hito 2."
                    />
                  </RequireUser>
                }
              />
              <Route
                path="/descubrir"
                element={<ComingSoon title="Descubrir" note="Flow, mixes diarios y artistas relacionados." />}
              />
              <Route
                path="/radio"
                element={
                  <ComingSoon
                    title="Radio en vivo"
                    note="El cliente de API para GET /api/radio/top y /api/radio/stations ya existe (src/api/client.ts); la pantalla llega en el hito 2."
                  />
                }
              />
              <Route
                path="/amigos"
                element={<ComingSoon title="Amigos" note="Demo con amigos de ejemplo, como en el frontend actual." />}
              />
              <Route
                path="/wrapped"
                element={<ComingSoon title="Tu año en MusicS" note="Estadísticas del historial local." />}
              />
              <Route
                path="/perfil"
                element={
                  <RequireUser>
                    <ComingSoon title="Perfil" note="Datos de la cuenta, vencimiento, logros y salir." />
                  </RequireUser>
                }
              />
              <Route
                path="/artista/:name"
                element={<ComingSoon title="Artista" note="Lanzamientos agrupados en Álbumes, EP y Sencillos (ver src/lib/utils.ts: groupReleases)." />}
              />
              <Route
                path="/admin"
                element={
                  <RequireUser>
                    <ComingSoon
                      title="Panel de admin"
                      note="El cliente de API para usuarios, escaneo, descargas y letras ya existe (src/api/client.ts). El panel de admin web sigue en el puerto 8081."
                    />
                  </RequireUser>
                }
              />
              <Route path="*" element={<Navigate to="/inicio" replace />} />
            </Route>
          </Routes>
          </NavStackProvider>
        </MemoryRouter>
      </PlayerProvider>
    </AuthProvider>
  );
}

// Entradas iniciales del router en memoria: si la app se abrió con un
// hash (#/buscar), se restaura esa vista; si no, '/' (que redirige a
// /inicio o a /login según la sesión). Después de cargar, el hash ya no
// manda: la navegación es interna y el botón atrás está bloqueado.
function initialEntries(): string[] {
  const hash = window.location.hash;
  if (hash.startsWith('#/')) return [hash.slice(1)];
  return ['/'];
}
