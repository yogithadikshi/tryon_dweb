import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';
import { computeFaceAnchors, computeHandAnchors } from './services/mediapipeTryOn';

afterEach(() => {
  jest.restoreAllMocks();
});

test('renders DIKSHI header with Live Studio, Women\'s, Men\'s, Catalog and Try On button', () => {
  render(<App />);
  expect(screen.getByText('DIKSHI')).toBeInTheDocument();

  const headerNav = screen.getByRole('navigation', { name: 'Primary' });
  expect(within(headerNav).getByRole('button', { name: 'Live Studio' })).toBeInTheDocument();
  const womensButton = within(headerNav).getByRole('button', { name: "Women's" });
  expect(womensButton).toBeInTheDocument();
  expect(within(headerNav).queryByText("Women's")).not.toBeInTheDocument();
  expect(womensButton.querySelector('.gold-emblem-sweep')).toBeInTheDocument();

  const mensButton = within(headerNav).getByRole('button', { name: "Men's" });
  expect(mensButton).toBeInTheDocument();
  expect(within(headerNav).queryByText("Men's")).not.toBeInTheDocument();
  expect(mensButton.querySelector('.gold-emblem-sweep')).toBeInTheDocument();
  expect(within(headerNav).getByRole('button', { name: 'Catalog' })).toBeInTheDocument();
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

test('loads live backend API catalog and opens Catalog Admin for all 6 modules', async () => {
  const mockFetch = jest.spyOn(global, 'fetch').mockImplementation((url) => {
    const u = String(url);
    const json = (data) =>
      Promise.resolve({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => data,
      });

    if (u.endsWith('/api/genders')) {
      return json([
        { genderId: 1, genderName: 'Male', isActive: true },
        { genderId: 2, genderName: 'Female', isActive: true },
      ]);
    }
    if (u.endsWith('/api/categories')) {
      return json([
        { categoryId: 1, categoryName: 'Necklace', description: 'Neck', isActive: true },
      ]);
    }
    if (u.endsWith('/api/gender-categories')) {
      return json([
        {
          genderCategoryId: 1,
          genderId: 2,
          genderName: 'Female',
          categoryId: 1,
          categoryName: 'Necklace',
          isActive: true,
        },
      ]);
    }
    if (u.endsWith('/api/metal-types')) {
      return json({
        success: true,
        data: [{ metalTypeId: 1, metalName: 'Gold', isActive: true }],
      });
    }
    if (u.includes('/api/products')) {
      return json({
        success: true,
        pagination: { pageNumber: 1, pageSize: 100, totalRecords: 1, totalPages: 1 },
        data: [
          {
            productId: 1,
            productName: 'Traditional Gold Necklace',
            itemCode: 'WNE001',
            metalType: 'Gold',
            description: 'Traditional gold necklace',
            genderCategoryId: 1,
            gender: 'Female',
            category: 'Necklace',
            primaryImage: null,
            images: [],
          },
        ],
      });
    }
    return json([]);
  });

  render(<App />);

  await waitFor(() => {
    expect(screen.getByText(/Connected \(Live SQL Catalog\)/i)).toBeInTheDocument();
  });

  const headerNav = screen.getByRole('navigation', { name: 'Primary' });
  fireEvent.click(within(headerNav).getByRole('button', { name: "Women's" }));
  expect(screen.getAllByText('Traditional Gold Necklace').length).toBeGreaterThanOrEqual(1);

  fireEvent.click(within(headerNav).getByRole('button', { name: 'Catalog' }));
  expect(screen.getByText(/Catalog & Asset Manager/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Products & Images' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Genders' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Categories' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Gender-Category Mappings' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Metal Types' })).toBeInTheDocument();

  await waitFor(() => {
    expect(screen.getByText('WNE001')).toBeInTheDocument();
  });

  expect(mockFetch).toHaveBeenCalled();
});

test('computes MediaPipe face and hand landmark anchors for earrings, necklace, ring, and bracelet', () => {
  const faceLandmarks = Array.from({ length: 468 }, () => ({ x: 0.5, y: 0.5 }));
  faceLandmarks[10] = { x: 0.5, y: 0.2 };
  faceLandmarks[152] = { x: 0.5, y: 0.6 };
  faceLandmarks[33] = { x: 0.4, y: 0.35 };
  faceLandmarks[263] = { x: 0.6, y: 0.35 };
  faceLandmarks[234] = { x: 0.32, y: 0.42 };
  faceLandmarks[454] = { x: 0.68, y: 0.42 };
  faceLandmarks[177] = { x: 0.34, y: 0.5 };
  faceLandmarks[401] = { x: 0.66, y: 0.5 };
  faceLandmarks[279] = { x: 0.54, y: 0.44 };

  const earrings = computeFaceAnchors(faceLandmarks, 'earrings', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: true,
  });
  expect(earrings.anchors).toHaveLength(2);

  const necklace = computeFaceAnchors(faceLandmarks, 'necklace', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: true,
    category: 'Necklace',
  });
  expect(necklace.anchors).toHaveLength(1);
  expect(necklace.anchors[0].y).toBeGreaterThan(60);

  const handLandmarks = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  handLandmarks[0] = { x: 0.5, y: 0.8 };
  handLandmarks[5] = { x: 0.42, y: 0.55 };
  handLandmarks[9] = { x: 0.5, y: 0.52 };
  handLandmarks[13] = { x: 0.56, y: 0.54 };
  handLandmarks[14] = { x: 0.57, y: 0.44 };
  handLandmarks[17] = { x: 0.62, y: 0.58 };

  const ring = computeHandAnchors(handLandmarks, 'ring', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: true,
  });
  expect(ring.anchors).toHaveLength(1);

  const bracelet = computeHandAnchors(handLandmarks, 'bracelet', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: true,
  });
  expect(bracelet.anchors).toHaveLength(1);
});
