import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Home from './page';

describe('Home page', () => {
  it('shows the product heading and roles', () => {
    render(<Home />);
    expect(screen.getByRole('heading', { level: 1, name: 'MEDICARE' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Supported roles' })).toBeInTheDocument();
  });
});
