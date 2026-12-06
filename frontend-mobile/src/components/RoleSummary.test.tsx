import { render, screen } from '@testing-library/react-native';
import { MOBILE_ROLES, RoleSummary } from './RoleSummary';

describe('<RoleSummary />', () => {
  it('shows Patient and Doctor only (Admin is web-only, D3)', async () => {
    await render(<RoleSummary />);
    expect(screen.getByText(/^Patient/)).toBeOnTheScreen();
    expect(screen.getByText(/^Doctor/)).toBeOnTheScreen();
    expect(screen.queryByText('Admin')).toBeNull();
    expect(MOBILE_ROLES).toEqual(['DOCTOR', 'PATIENT']);
  });
});
