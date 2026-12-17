import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../App';

vi.mock('../lib/supabase', () => ({
  isSupabaseConfigured: false,
  supabase: null,
}));

describe('Quality Gate 4: Anti-Slop & Editorial UI Audit', () => {
  it('renders all 4 views with 0 currency text, 0 technical jargon (ROI/Yield), 0 emojis, and 0 filter pills', async () => {
    const { container } = render(<App />);

    // Pass AuthPage gate in local mode
    const localBtn = screen.queryByRole('button', { name: 'Entrar en modo local' });
    if (localBtn) {
      fireEvent.click(localBtn);
    }
    await waitFor(() => expect(screen.queryByRole('button', { name: 'BetPlay' })).toBeTruthy());

    const forbiddenText = /\b(COP|USD|ROI|Yield)\b|Actualizado hace|\$/i;
    const emojiRegex = /[\u{1F300}-\u{1FAFF}]/u;

    // 1. Live View
    expect(container.textContent).not.toMatch(forbiddenText);
    expect(container.textContent).not.toMatch(emojiRegex);

    const filterBtn = screen.getByRole('button', { name: 'BetPlay' });
    expect(filterBtn.className).not.toMatch(/rounded-full|bg-\[/);

    // 2. History View
    fireEvent.click(screen.getByRole('button', { name: 'Historial' }));
    await waitFor(() => expect(container.textContent).toContain('Ganados'));
    expect(container.textContent).not.toMatch(forbiddenText);
    expect(container.textContent).not.toMatch(emojiRegex);

    // 3. Wallet View & Privacy Mode
    fireEvent.click(screen.getByRole('button', { name: 'Billetera' }));
    await waitFor(() => expect(container.textContent).toContain('Saldo disponible'));
    expect(container.textContent).not.toMatch(forbiddenText);
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar montos' }));
    await waitFor(() => expect(container.textContent).toContain('••••••'));

    // 4. Profile View
    fireEvent.click(screen.getByRole('button', { name: 'Perfil' }));
    await waitFor(() => expect(container.textContent).toContain('Rendimiento'));
    expect(container.textContent).not.toMatch(forbiddenText);
    expect(container.textContent).not.toMatch(emojiRegex);
  });
});
