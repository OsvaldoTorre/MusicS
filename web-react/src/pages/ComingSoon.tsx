import { BackButton } from '../components/Layout';

// Esqueleto de las pantallas que llegan en los próximos hitos: la ruta
// y la entrada de navegación ya existen y no rompen la navegación.
export function ComingSoon({ title, note }: { title: string; note?: string }) {
  return (
    <section className="view">
      <BackButton />
      <h2>{title}</h2>
      <p className="muted">Próximamente en el frontend React.</p>
      {note ? <p className="muted">{note}</p> : null}
      <p className="muted">
        Mientras tanto, esta pantalla sigue disponible en el frontend actual (web/).
      </p>
    </section>
  );
}
