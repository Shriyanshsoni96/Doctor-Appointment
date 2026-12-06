import { render, screen } from '@testing-library/react-native';
import HomeScreen from '@/app/index';

describe('<HomeScreen />', () => {
  it('renders the product title and mobile roles', async () => {
    await render(<HomeScreen />);
    expect(screen.getByRole('header', { name: 'MEDICARE' })).toBeOnTheScreen();
    expect(screen.getByLabelText('Mobile roles')).toBeOnTheScreen();
  });
});
