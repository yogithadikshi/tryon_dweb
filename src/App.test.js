import { fireEvent, render, screen, within } from '@testing-library/react';
import App from './App';

test('renders DIKSHI header with Live Studio, Women\'s, Men\'s and Try On button', () => {
  render(<App />);
  expect(screen.getByText(/DIKSHI/i)).toBeInTheDocument();

  const headerNav = screen.getByRole('navigation', { name: 'Primary' });
  expect(within(headerNav).getByRole('button', { name: 'Live Studio' })).toBeInTheDocument();
  expect(within(headerNav).getByRole('button', { name: "Women's" })).toBeInTheDocument();
  expect(within(headerNav).getByRole('button', { name: "Men's" })).toBeInTheDocument();
  expect(within(headerNav).queryByRole('button', { name: 'Try On' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Kids' })).not.toBeInTheDocument();

  expect(screen.getByRole('button', { name: /Try On/i })).toBeInTheDocument();
  expect(screen.getByText(/Step Into the Full-Screen Mirror/i)).toBeInTheDocument();
});

test('switches between Women\'s and Men\'s collections from header links', () => {
  render(<App />);
  const headerNav = screen.getByRole('navigation', { name: 'Primary' });

  fireEvent.click(within(headerNav).getByRole('button', { name: "Women's" }));
  expect(screen.getByText(/Collection Pieces/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Dollar with Chain' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Nosepin' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Haram' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Bangles' })).toBeInTheDocument();

  fireEvent.click(within(headerNav).getByRole('button', { name: "Men's" }));
  expect(screen.getAllByText('Monarch Franco Chain').length).toBeGreaterThanOrEqual(1);
  expect(screen.queryByRole('button', { name: 'Haram' })).not.toBeInTheDocument();
});

test('filters jewellery live from header search bar without dropdown pills', () => {
  render(<App />);

  const searchInput = screen.getByPlaceholderText(
    'Search jewellery (e.g., ring, necklace, earrings)'
  );
  expect(searchInput).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Gender:/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Category:/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Metal:/i })).not.toBeInTheDocument();

  fireEvent.change(searchInput, { target: { value: 'ring' } });
  expect(screen.getByText(/Collection Pieces/i)).toBeInTheDocument();
  expect(screen.getAllByText('Solitaire Crown Ring').length).toBeGreaterThanOrEqual(1);
  expect(screen.queryByText('Royal Heritage Necklace')).not.toBeInTheDocument();
});
