import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../state/auth';

export function LoginPage() {
  const { login, guestJoin } = useAuth();
  const navigate = useNavigate();
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [showGuest, setShowGuest] = useState(false);
  const [guestCode, setGuestCode] = useState('');
  const [guestNick, setGuestNick] = useState('');
  const [guestMsg, setGuestMsg] = useState('');

  const onLogin = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setBusy(true);
    try {
      await login(user, pass);
      navigate('/inicio', { replace: true });
    } catch {
      setMsg('Usuario o contraseña incorrectos.');
    } finally {
      setBusy(false);
    }
  };

  const onGuest = async (e: FormEvent) => {
    e.preventDefault();
    setGuestMsg('');
    setBusy(true);
    try {
      await guestJoin(guestCode.trim(), guestNick.trim());
      navigate('/karaoke', { replace: true });
    } catch (err) {
      setGuestMsg(err instanceof Error ? err.message : 'No se pudo entrar a la fiesta.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="login" className="screen">
      <div className="login-box">
        <div className="logo">MusicS</div>
        <p className="login-sub">Tu música, en tu casa.</p>
        <form id="loginForm" onSubmit={onLogin}>
          <label htmlFor="user">Usuario</label>
          <input
            id="user"
            autoComplete="username"
            placeholder="Usuario"
            required
            value={user}
            onChange={(e) => setUser(e.target.value)}
          />
          <label htmlFor="pass">Contraseña</label>
          <input
            id="pass"
            type="password"
            autoComplete="current-password"
            placeholder="Contraseña"
            required
            value={pass}
            onChange={(e) => setPass(e.target.value)}
          />
          <button id="loginBtn" type="submit" disabled={busy}>
            Entrar
          </button>
        </form>
        <p id="loginMsg" className="err" role="alert">{msg}</p>
        <p className="login-note">Sesión segura: tu sesión dura 30 días en este dispositivo.</p>
        <button type="button" className="ghost" onClick={() => setShowGuest((s) => !s)}>
          Entrar como invitado a una fiesta
        </button>
        {showGuest ? (
          <div id="guestLoginBox">
            <p className="login-note">
              Entrá a una sala de karaoke con el código que te pasó el anfitrión. Solo podés ver
              la biblioteca y pedir canciones.
            </p>
            <form id="guestLoginForm" onSubmit={onGuest}>
              <label htmlFor="guestLoginCode">Código de la sala</label>
              <input
                id="guestLoginCode"
                placeholder="ABC123"
                maxLength={6}
                required
                value={guestCode}
                onChange={(e) => setGuestCode(e.target.value)}
              />
              <label htmlFor="guestLoginNickname">Tu apodo</label>
              <input
                id="guestLoginNickname"
                placeholder="Apodo (2 a 20 caracteres)"
                maxLength={20}
                required
                value={guestNick}
                onChange={(e) => setGuestNick(e.target.value)}
              />
              <button id="guestLoginBtn" type="submit" disabled={busy}>
                Entrar a la fiesta
              </button>
            </form>
            <p id="guestLoginMsg" className="err" role="alert">{guestMsg}</p>
            <button type="button" className="ghost" onClick={() => setShowGuest(false)}>
              Volver al login
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
