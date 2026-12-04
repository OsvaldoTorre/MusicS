import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../state/auth';
import { useNavDepth } from '../state/nav';
import { usePlayer } from '../state/player';
import { MiniPlayer } from './MiniPlayer';
import { Icon } from './icons';
import type { IconName } from './icons';

// Navegación igual que el vanilla: sidebar en escritorio, barra
// inferior en móvil, mini-reproductor persistente, navegación tipo app
// con botón Volver. El botón atrás del sistema está deshabilitado (ver
// src/state/nav.tsx): las vistas viven en una pila en memoria
// (MemoryRouter), no en el historial del navegador.
const SIDE_NAV: Array<{ to: string; label: string; icon: IconName; guest?: boolean }> = [
  { to: '/inicio', label: 'Inicio', icon: 'home', guest: true },
  { to: '/buscar', label: 'Buscar', icon: 'search', guest: true },
  { to: '/descubrir', label: 'Descubrir', icon: 'compass' },
  { to: '/radio', label: 'Radio en vivo', icon: 'radio' },
  { to: '/playlists', label: 'Playlists', icon: 'list' },
  { to: '/favoritos', label: 'Favoritos', icon: 'heart' },
  { to: '/karaoke', label: 'Karaoke', icon: 'mic', guest: true },
  { to: '/reproductor', label: 'Reproductor', icon: 'play', guest: true },
  { to: '/amigos', label: 'Amigos', icon: 'users' },
  { to: '/wrapped', label: 'Tu año en MusicS', icon: 'chart' },
  { to: '/perfil', label: 'Perfil', icon: 'user' },
];

const BOTTOM_NAV: Array<{ to: string; label: string; icon: IconName }> = [
  { to: '/inicio', label: 'Inicio', icon: 'home' },
  { to: '/buscar', label: 'Buscar', icon: 'search' },
  { to: '/descubrir', label: 'Descubrir', icon: 'compass' },
  { to: '/radio', label: 'Radio', icon: 'radio' },
  { to: '/perfil', label: 'Perfil', icon: 'user' },
];

export function Layout() {
  const { me, guest, exitGuest, isGuest } = useAuth();
  const { current } = usePlayer();
  const nav = isGuest ? SIDE_NAV.filter((n) => n.guest) : SIDE_NAV;
  return (
    <div id="app" className={current ? '' : 'no-track'}>
      <aside id="sidebar">
        <div className="logo logo-small">MusicS</div>
        <nav id="sideNav" aria-label="Navegación principal">
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
              <Icon name={n.icon} />
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="side-foot">
          {guest ? <p className="guest-badge">Fiesta: {guest.nickname} · sala {guest.roomCode}</p> : null}
          {guest ? (
            <button type="button" className="ghost" onClick={exitGuest}>
              Salir de la fiesta
            </button>
          ) : null}
          {me?.role === 'admin' ? (
            <NavLink to="/admin" className="ghost side-admin-link">
              Panel de admin
            </NavLink>
          ) : null}
          <p className="side-note">Sin transcodificar: se reproduce el archivo original.</p>
        </div>
      </aside>

      <main id="main">
        <Outlet />
      </main>

      <MiniPlayer />

      <nav id="bottomNav" aria-label="Navegación móvil" data-testid="bottom-nav">
        {BOTTOM_NAV.map((n) => (
          <NavLink key={n.to} to={n.to} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
            <Icon name={n.icon} />
            {n.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

// Botón Volver: atrás en la pila interna de la app; si no hay vista
// anterior (pila en la raíz), a Inicio. Nunca toca el historial del
// navegador: el botón atrás del sistema está deshabilitado.
export function BackButton({ fallback = '/inicio' }: { fallback?: string }) {
  const navigate = useNavigate();
  const depth = useNavDepth();
  return (
    <button
      type="button"
      className="ghost back-btn"
      onClick={() => {
        if (depth > 1) navigate(-1);
        else navigate(fallback);
      }}
    >
      ‹ Volver
    </button>
  );
}
