import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { NavStackProvider, SystemBackBlocker, useNavDepth } from './nav';

function Probe() {
  const navigate = useNavigate();
  const depth = useNavDepth();
  return (
    <div>
      <span data-testid="depth">{depth}</span>
      <button type="button" onClick={() => navigate('/buscar')}>
        ir a buscar
      </button>
      <button type="button" onClick={() => navigate(-1)}>
        atrás
      </button>
    </div>
  );
}

function renderProbe() {
  render(
    <MemoryRouter initialEntries={['/inicio']}>
      <NavStackProvider>
        <Routes>
          <Route path="/inicio" element={<Probe />} />
          <Route path="/buscar" element={<Probe />} />
        </Routes>
      </NavStackProvider>
    </MemoryRouter>,
  );
}

describe('NavStackProvider', () => {
  it('la profundidad crece al navegar y baja al ir atrás', () => {
    renderProbe();
    expect(screen.getByTestId('depth')).toHaveTextContent('1');
    fireEvent.click(screen.getByText('ir a buscar'));
    expect(screen.getByTestId('depth')).toHaveTextContent('2');
    fireEvent.click(screen.getByText('atrás'));
    expect(screen.getByTestId('depth')).toHaveTextContent('1');
  });

  it('no baja de 1 al ir atrás desde la raíz', () => {
    renderProbe();
    fireEvent.click(screen.getByText('atrás'));
    expect(screen.getByTestId('depth')).toHaveTextContent('1');
  });
});

describe('SystemBackBlocker', () => {
  it('empuja una entrada guardia y la repone al pulsar atrás', async () => {
    render(<SystemBackBlocker />);
    expect(window.history.state).toEqual({ musicsBackGuard: true });
    window.history.back();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(window.history.state).toEqual({ musicsBackGuard: true });
  });
});
