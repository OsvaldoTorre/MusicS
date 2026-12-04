import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

// Navegación tipo app: el botón atrás del sistema está deshabilitado y
// el regreso se hace solo con el flujo propio de la app (botones
// "Volver" y navegación interna). Para eso la app usa MemoryRouter
// (ver App.tsx): las vistas viven en una pila en memoria, no en el
// historial del navegador.
//
// Dos piezas:
// - `SystemBackBlocker` mantiene una entrada "guardia" en el historial
//   del navegador: cuando el usuario pulsa atrás, el popstate la vuelve
//   a empujar de inmediato, así la vista no cambia y no se sale de la app.
// - `NavStackProvider` sigue la profundidad de la pila interna para que
//   el botón Volver sepa si hay una vista anterior o debe ir a Inicio.

// Estado que marca la entrada "guardia" del historial del navegador.
const GUARD_STATE = { musicsBackGuard: true } as const;

function isGuardState(state: unknown): boolean {
  return (
    !!state &&
    typeof state === 'object' &&
    (state as { musicsBackGuard?: unknown }).musicsBackGuard === true
  );
}

// Bloquea el botón atrás del sistema: no cambia de vista, no muestra el
// login y no saca de la app. No renderiza nada; solo instala el guard.
export function SystemBackBlocker() {
  useEffect(() => {
    // Empujar el guard una sola vez (el estado actual ya puede serlo si
    // el efecto se re-ejecuta, p. ej. con StrictMode en desarrollo).
    if (!isGuardState(window.history.state)) {
      window.history.pushState(GUARD_STATE, '');
    }
    const onPopState = () => {
      // El usuario pulsó atrás: reponer el guard para quedarse en la app
      // con la vista exactamente igual.
      window.history.pushState(GUARD_STATE, '');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  return null;
}

const NavStackContext = createContext<{ depth: number }>({ depth: 1 });

// Sigue la pila interna de navegación (MemoryRouter): PUSH agrega una
// vista, POP quita una, REPLACE sustituye la última. El botón Volver
// usa `depth` para decidir entre ir atrás o a Inicio.
export function NavStackProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const action = useNavigationType();
  const [stack, setStack] = useState<string[]>([location.pathname]);

  useEffect(() => {
    setStack((prev) => {
      if (action === 'PUSH') {
        // Evitar duplicar la misma ruta (p. ej. tocar dos veces el
        // mismo ítem de navegación).
        if (prev[prev.length - 1] === location.pathname) return prev;
        return [...prev, location.pathname];
      }
      if (action === 'POP') {
        return prev.length > 1 ? prev.slice(0, -1) : prev;
      }
      // REPLACE: sustituir la última entrada (redirecciones, login).
      return [...prev.slice(0, -1), location.pathname];
    });
  }, [location, action]);

  const value = useMemo(() => ({ depth: stack.length }), [stack.length]);
  return <NavStackContext.Provider value={value}>{children}</NavStackContext.Provider>;
}

// Profundidad actual de la pila interna (1 = vista raíz, sin anterior).
export function useNavDepth(): number {
  return useContext(NavStackContext).depth;
}
