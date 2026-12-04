import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  addToRoomQueue,
  createRoom,
  getRoom,
  guestJoinRoom,
  joinRoom,
  roomClose,
  roomNext,
  writeGuest,
} from '../api/client';
import type { Room } from '../api/client';
import { BackButton } from '../components/Layout';
import { LyricsBox } from '../components/LyricsBox';
import { duoAssignment } from '../lib/lyrics';
import { useAuth } from '../state/auth';
import { usePlayer } from '../state/player';

// Karaoke: letra sincronizada con resaltado (comparte el lyricsState
// del reproductor: si venís del botón Karaoke, es la misma canción y
// la misma letra, sin volver a cargarla), modo Dúo y salas de fiesta
// con cola e invitados (sondeo cada 3 s, sin WebSocket, como el vanilla).
export function KaraokePage() {
  const {
    current, lyrics, lyricsTimed, lyricsLoading, activeLyric, seek, tracks, playTrack,
  } = usePlayer();
  const { me, guest, guestJoin, exitGuest } = useAuth();
  const [duo, setDuo] = useState(false);
  const [partner, setPartner] = useState('María');

  const [room, setRoom] = useState<Room | null>(null);
  const [roomCode, setRoomCode] = useState('');
  const [roomName, setRoomName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [guestCode, setGuestCode] = useState('');
  const [guestNick, setGuestNick] = useState('');
  const [partyMsg, setPartyMsg] = useState('');
  const [partyAddId, setPartyAddId] = useState('');

  const code = room?.code || guest?.roomCode || '';

  // Sondeo de la sala cada 3 s; al cambiar la canción actual de la
  // sala, cada dispositivo la carga y canta (la reproducción es por
  // dispositivo, sin sincronización de audio exacta).
  useEffect(() => {
    if (!code) return;
    let alive = true;
    const poll = async () => {
      try {
        const r = await getRoom(code);
        if (alive) setRoom(r);
      } catch {
        /* la sala se cerró o el token venció */
      }
    };
    void poll();
    const id = setInterval(poll, 3000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [code]);

  // Cuando la sala cambia de canción, cargarla (solo usuarios logueados;
  // los invitados no reproducen en su dispositivo).
  useEffect(() => {
    if (!room?.current || !me) return;
    const id = String(room.current.trackId);
    if (!current || String(current.id) !== id) playTrack(id);
  }, [room?.current?.trackId]); // eslint-disable-line react-hooks/exhaustive-deps

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setPartyMsg('');
    try {
      const r = await createRoom(roomName.trim() || undefined);
      setRoom(r);
      setRoomCode(r.code);
    } catch (err) {
      setPartyMsg(err instanceof Error ? err.message : 'No se pudo crear la sala.');
    }
  };

  const join = async (e: FormEvent) => {
    e.preventDefault();
    setPartyMsg('');
    try {
      const r = await joinRoom(joinCode.trim());
      setRoom(r);
      setRoomCode(r.code);
    } catch (err) {
      setPartyMsg(err instanceof Error ? err.message : 'No se pudo entrar a la sala.');
    }
  };

  const joinAsGuest = async (e: FormEvent) => {
    e.preventDefault();
    setPartyMsg('');
    try {
      await guestJoin(guestCode.trim(), guestNick.trim());
      const r = await getRoom(guestCode.trim());
      setRoom(r);
    } catch (err) {
      setPartyMsg(err instanceof Error ? err.message : 'No se pudo entrar como invitado.');
    }
  };

  const addToQueue = async () => {
    if (!code || !partyAddId) return;
    setPartyMsg('');
    try {
      const data = await addToRoomQueue(code, partyAddId);
      setRoom(data.room);
    } catch (err) {
      setPartyMsg(err instanceof Error ? err.message : 'No se pudo agregar a la cola.');
    }
  };

  const nextInRoom = async () => {
    if (!code) return;
    try {
      const data = await roomNext(code);
      setRoom(data.room);
    } catch (err) {
      setPartyMsg(err instanceof Error ? err.message : 'No se pudo avanzar la cola.');
    }
  };

  const closeRoom = async () => {
    if (!code) return;
    try {
      await roomClose(code);
      setRoom(null);
      setRoomCode('');
    } catch (err) {
      setPartyMsg(err instanceof Error ? err.message : 'No se pudo cerrar la sala.');
    }
  };

  const leaveRoom = () => {
    if (guest) {
      writeGuest(null);
      exitGuest();
    }
    setRoom(null);
    setRoomCode('');
  };

  const turn =
    duo && activeLyric >= 0 && lyrics[activeLyric]
      ? duoAssignment(activeLyric, lyrics[activeLyric].text, partner)
      : null;

  return (
    <section className="view">
      <BackButton />
      <h2>Karaoke</h2>

      <div className="party-box">
        <h3>Fiesta</h3>
        <p className="muted">
          Cantá en grupo: creá una sala, compartí el código y armen la cola entre todos. La sala
          vive solo mientras el servidor esté prendido.
        </p>
        {guest ? <p className="guest-badge">Invitado: {guest.nickname} · sala {guest.roomCode}</p> : null}
        {!room ? (
          <div>
            {me ? (
              <>
                <form className="inline-form" onSubmit={create}>
                  <input
                    placeholder="Nombre de la sala (ej. Cumple de Ana)"
                    maxLength={60}
                    aria-label="Nombre de la sala"
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                  />
                  <button type="submit">Crear sala</button>
                </form>
                <form className="inline-form" onSubmit={join}>
                  <input
                    placeholder="Código de la sala (ej. ABC123)"
                    maxLength={6}
                    aria-label="Código de la sala"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value)}
                  />
                  <button type="submit">Unirse con código</button>
                </form>
              </>
            ) : null}
            {!me ? (
              <form className="inline-form" onSubmit={joinAsGuest}>
                <input
                  placeholder="Código de la sala"
                  maxLength={6}
                  aria-label="Código de la sala para invitado"
                  value={guestCode}
                  onChange={(e) => setGuestCode(e.target.value)}
                />
                <input
                  placeholder="Tu apodo"
                  maxLength={20}
                  aria-label="Apodo de invitado"
                  value={guestNick}
                  onChange={(e) => setGuestNick(e.target.value)}
                />
                <button type="submit">Entrar como invitado</button>
              </form>
            ) : null}
            <p className="err" role="alert">{partyMsg}</p>
          </div>
        ) : (
          <div>
            <p>
              Compartí este código: <span className="code-big">{room.code}</span>
            </p>
            <h4>Miembros</h4>
            <ul className="member-list">
              {room.members.map((m) => (
                <li key={m.id}>
                  {m.name}
                  {m.isHost ? ' (anfitrión)' : ''}
                </li>
              ))}
            </ul>
            <h4>Sonando ahora</h4>
            <p className="muted">
              {room.current
                ? `${room.current.title} — ${room.current.artist || 'Artista desconocido'}`
                : 'Todavía no suena nada.'}
            </p>
            <h4>Cola</h4>
            {room.queue.length ? (
              <ol className="party-queue">
                {room.queue.map((q, i) => (
                  <li key={`${q.trackId}-${i}`}>
                    {q.title} — {q.artist || 'Artista desconocido'}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted">La cola está vacía. Agregá una canción de la biblioteca.</p>
            )}
            <div className="inline-form">
              <select
                value={partyAddId}
                onChange={(e) => setPartyAddId(e.target.value)}
                aria-label="Agregar canción a la cola de la fiesta"
              >
                <option value="">Elegí una canción…</option>
                {tracks.map((t) => (
                  <option key={t.id} value={String(t.id)}>
                    {t.title} — {t.artist || 'Artista desconocido'}
                  </option>
                ))}
              </select>
              <button type="button" onClick={addToQueue} disabled={!partyAddId}>
                Agregar a la cola
              </button>
            </div>
            <div className="detail-actions">
              {me ? <button type="button" onClick={nextInRoom}>Siguiente canción</button> : null}
              {me ? (
                <button type="button" className="danger" onClick={closeRoom}>
                  Cerrar sala
                </button>
              ) : null}
              <button type="button" className="ghost" onClick={leaveRoom}>
                Salir de la sala
              </button>
            </div>
            <p className="err" role="alert">{partyMsg}</p>
          </div>
        )}
      </div>

      <p className="muted" data-testid="karaoke-track">
        {current ? `${current.title} — ${current.artist || 'Artista desconocido'}` : 'Elegí una canción para ver su letra.'}
      </p>
      <div className="karaoke-controls">
        <label className="check">
          <input type="checkbox" checked={duo} onChange={(e) => setDuo(e.target.checked)} /> Modo
          Dúo
        </label>
        <label htmlFor="duoPartner">Compañero/a:</label>
        <select id="duoPartner" value={partner} onChange={(e) => setPartner(e.target.value)}>
          <option value="María">María</option>
          <option value="Diego">Diego</option>
          <option value="Lucía">Lucía</option>
        </select>
      </div>
      {turn ? <p className={`turn ${turn.key}`}>Turno: {turn.who}</p> : null}
      <LyricsBox
        lines={lyrics}
        activeIdx={activeLyric}
        timed={lyricsTimed}
        loading={lyricsLoading}
        seekable
        onSeek={seek}
        duo={duo}
        partner={partner}
        testId="karaoke-lyrics"
      />
    </section>
  );
}
