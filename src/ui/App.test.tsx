import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from './App';
import { strings } from './strings';

describe('App', () => {
  it('renders the landing state', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: strings.appName })).toBeTruthy();
    expect(screen.getByRole('button', { name: strings.landing.openPdf })).toBeTruthy();
    expect(screen.getByText(strings.landing.privacy)).toBeTruthy();
  });
});
