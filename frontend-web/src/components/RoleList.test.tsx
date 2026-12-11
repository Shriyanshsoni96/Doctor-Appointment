import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RoleList } from './RoleList';

describe('<RoleList />', () => {
  it('renders one item per role', () => {
    render(<RoleList />);
    const list = screen.getByRole('list', { name: 'Supported roles' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(within(list).getByText('Admins')).toBeInTheDocument();
    expect(within(list).getByText('Doctors')).toBeInTheDocument();
    expect(within(list).getByText('Patients')).toBeInTheDocument();
  });
});
