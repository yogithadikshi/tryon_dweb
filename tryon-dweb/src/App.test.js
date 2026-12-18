import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';
import JewelleryVisual from './components/JewelleryVisual';
import {
  FINGER_OPTIONS,
  computeFaceAnchors,
  computeHandAnchors,
  computeRing3DPose,
} from './services/mediapipeTryOn';

afterEach(() => {
  jest.restoreAllMocks();
});

function mockBackendFetch() {
  return jest.spyOn(global, 'fetch').mockImplementation((url) => {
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
        { categoryId: 2, categoryName: 'Ring', description: 'Ring', isActive: true },
        { categoryId: 11, categoryName: 'Gents Chain', description: 'Chain', isActive: true },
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
        {
          genderCategoryId: 2,
          genderId: 2,
          genderName: 'Female',
          categoryId: 2,
          categoryName: 'Ring',
          isActive: true,
        },
        {
          genderCategoryId: 14,
          genderId: 1,
          genderName: 'Male',
          categoryId: 11,
          categoryName: 'Gents Chain',
          isActive: true,
        },
      ]);
    }
    if (u.endsWith('/api/metal-types')) {
      return json({
        success: true,
        data: [
          { metalTypeId: 1, metalName: 'Gold', isActive: true },
          { metalTypeId: 2, metalName: 'Silver', isActive: true },
        ],
      });
    }
    if (u.includes('/api/products')) {
      return json({
        success: true,
        pagination: { pageNumber: 1, pageSize: 100, totalRecords: 3, totalPages: 1 },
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
            primaryImage: '/uploads/1/e9fd2c59bb1641a99919d07ca20f26c0.png',
            images: [
              {
                imageId: 17,
                imagePath: '/uploads/1/e9fd2c59bb1641a99919d07ca20f26c0.png',
                isPrimary: true,
                displayOrder: 1,
              },
            ],
          },
          {
            productId: 17,
            productName: 'Silver Ring',
            itemCode: 'SRN01',
            metalType: 'Silver',
            description: null,
            genderCategoryId: 2,
            gender: 'Female',
            category: 'Ring',
            primaryImage: '/uploads/17/6763a62b4bc040c7a248443b221a3faa.png',
            images: [
              {
                imageId: 16,
                imagePath: '/uploads/17/6763a62b4bc040c7a248443b221a3faa.png',
                isPrimary: true,
                displayOrder: 1,
              },
            ],
          },
          {
            productId: 11,
            productName: 'Mens Gold Chain',
            itemCode: 'MCH001',
            metalType: 'Gold',
            description: 'Mens heavy gold chain',
            genderCategoryId: 14,
            gender: 'Male',
            category: 'Gents Chain',
            primaryImage: null,
            images: [
              {
                imageId: 21,
                imagePath: '/uploads/11/chain.png',
                isPrimary: false,
                displayOrder: 1,
              },
            ],
          },
        ],
      });
    }
    return json([]);
  });
}

test('renders DIKSHI header, shows jewellery collection catalogue on homepage, and loads backend API on port 5143', async () => {
  const fetchSpy = mockBackendFetch();
  render(<App />);

  expect(screen.getByText('DIKSHI')).toBeInTheDocument();
  const headerNav = screen.getByRole('navigation', { name: 'Primary' });
  expect(within(headerNav).queryByRole('button', { name: 'Live Studio' })).not.toBeInTheDocument();
  expect(within(headerNav).getByRole('button', { name: "Women's" })).toBeInTheDocument();
  expect(within(headerNav).getByRole('button', { name: "Men's" })).toBeInTheDocument();
  expect(within(headerNav).getByRole('button', { name: 'Catalog' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Try On/i })).toBeInTheDocument();

  // Homepage directly renders collection catalogue instead of Live Studio splash
  expect(screen.getByLabelText('Jewellery Collection Catalogue')).toBeInTheDocument();
  expect(screen.queryByText(/Step Into the Full-Screen Mirror/i)).not.toBeInTheDocument();

  await waitFor(() => {
    expect(screen.getByText(/Connected \(Live SQL Catalog\)/i)).toBeInTheDocument();
  });

  expect(fetchSpy).toHaveBeenCalledWith(
    'http://localhost:5143/api/products?pageNumber=1&pageSize=100',
    expect.any(Object)
  );

  // Cards render database name, itemCode, gender|category|metal, image, and Try On button
  expect(screen.getByText('Traditional Gold Necklace')).toBeInTheDocument();
  expect(screen.getByText('WNE001')).toBeInTheDocument();
  expect(screen.getByText('Silver Ring')).toBeInTheDocument();
  expect(screen.getByText('Mens Gold Chain')).toBeInTheDocument();

  // Header Try On icon opens full-screen Mirror Studio, and DIKSHI logo returns to homepage collection
  const headerBanner = screen.getByRole('banner');
  fireEvent.click(within(headerBanner).getByRole('button', { name: 'Try On' }));
  expect(screen.getByText(/Mirror Studio/i)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Exit Mirror/i }));
  fireEvent.click(within(headerBanner).getByRole('button', { name: /DIKSHI/i }));
  expect(screen.getByLabelText('Jewellery Collection Catalogue')).toBeInTheDocument();
});

test('switches between Women\'s and Men\'s collections and renders database product images on homepage', async () => {
  mockBackendFetch();
  render(<App />);

  await waitFor(() => {
    expect(screen.getByText(/Connected \(Live SQL Catalog\)/i)).toBeInTheDocument();
  });

  const headerNav = screen.getByRole('navigation', { name: 'Primary' });
  fireEvent.click(within(headerNav).getByRole('button', { name: "Women's" }));

  expect(screen.getByLabelText('Jewellery Collection Catalogue')).toBeInTheDocument();
  expect(screen.getAllByText('Traditional Gold Necklace').length).toBeGreaterThanOrEqual(1);
  expect(screen.queryByText('Mens Gold Chain')).not.toBeInTheDocument();

  const necklaceImgs = screen.getAllByAltText('Traditional Gold Necklace');
  expect(necklaceImgs[0]).toHaveAttribute(
    'src',
    'http://localhost:5143/uploads/1/e9fd2c59bb1641a99919d07ca20f26c0.png'
  );

  // Filter by Metal: Silver
  fireEvent.click(screen.getByRole('button', { name: 'Silver' }));
  expect(screen.getAllByText('Silver Ring').length).toBeGreaterThanOrEqual(1);
  expect(screen.queryByText('Traditional Gold Necklace')).not.toBeInTheDocument();

  // Switch to Men's collection
  fireEvent.click(within(headerNav).getByRole('button', { name: "Men's" }));
  expect(screen.getAllByText('Mens Gold Chain').length).toBeGreaterThanOrEqual(1);
  expect(screen.getAllByAltText('Mens Gold Chain')[0]).toHaveAttribute(
    'src',
    'http://localhost:5143/uploads/11/chain.png'
  );
});

test('filters database jewellery live from header search bar and opens Catalog Admin', async () => {
  mockBackendFetch();
  render(<App />);

  await waitFor(() => {
    expect(screen.getByText(/Connected \(Live SQL Catalog\)/i)).toBeInTheDocument();
  });

  const searchButton = screen.getByRole('button', { name: 'Search' });
  fireEvent.click(searchButton);

  const searchInput = screen.getByPlaceholderText(
    'Search jewellery (e.g., ring, necklace, earrings)'
  );
  fireEvent.change(searchInput, { target: { value: 'Silver' } });

  expect(screen.getByLabelText('Jewellery Collection Catalogue')).toBeInTheDocument();
  expect(screen.getAllByText('Silver Ring').length).toBeGreaterThanOrEqual(1);
  expect(screen.queryByText('Traditional Gold Necklace')).not.toBeInTheDocument();

  const headerNav = screen.getByRole('navigation', { name: 'Primary' });
  fireEvent.click(within(headerNav).getByRole('button', { name: 'Catalog' }));

  expect(screen.getByText(/Catalog & Asset Manager/i)).toBeInTheDocument();
  await waitFor(() => {
    expect(screen.getByText('WNE001')).toBeInTheDocument();
  });

  // Confirm Waist Chains and Anklet are not selectable in Admin Gender -> Category flow
  const genderSelect = screen.getByLabelText('Product Gender');
  fireEvent.change(genderSelect, { target: { value: '2' } });
  const categorySelect = screen.getByLabelText('Product Category');
  expect(within(categorySelect).getByRole('option', { name: 'Necklace' })).toBeInTheDocument();
  expect(within(categorySelect).queryByRole('option', { name: /Waist Chains/i })).not.toBeInTheDocument();
  expect(within(categorySelect).queryByRole('option', { name: /Anklet/i })).not.toBeInTheDocument();
});

test('excludes Waist Chains and Anklet even if returned as inactive or stale mappings', async () => {
  jest.spyOn(global, 'fetch').mockImplementation((url) => {
    const u = String(url);
    const json = (data) =>
      Promise.resolve({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => data,
      });

    if (u.endsWith('/api/genders')) {
      return json([{ genderId: 2, genderName: 'Female', isActive: true }]);
    }
    if (u.endsWith('/api/categories')) {
      return json([
        { categoryId: 1, categoryName: 'Necklace', isActive: true },
        { categoryId: 7, categoryName: 'Anklet', isActive: false },
        { categoryId: 10, categoryName: 'Waist Chains', isActive: false },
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
        {
          genderCategoryId: 11,
          genderId: 2,
          genderName: 'Female',
          categoryId: 7,
          categoryName: 'Anklet',
          isActive: true,
        },
        {
          genderCategoryId: 13,
          genderId: 2,
          genderName: 'Female',
          categoryId: 10,
          categoryName: 'Waist Chains',
          isActive: true,
        },
      ]);
    }
    if (u.endsWith('/api/metal-types')) {
      return json({ success: true, data: [{ metalTypeId: 1, metalName: 'Gold', isActive: true }] });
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
            genderCategoryId: 1,
            gender: 'Female',
            category: 'Necklace',
            primaryImage: '/uploads/1/e9fd2c59bb1641a99919d07ca20f26c0.png',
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

  expect(screen.getByRole('button', { name: 'Necklace' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Anklet/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Waist Chains/i })).not.toBeInTheDocument();
});

test('JewelleryVisual falls back through images array then to SVG when image URLs fail', () => {
  const renderSvg = jest.fn(() => <svg data-testid="fallback-svg" />);
  const piece = {
    id: 2,
    name: 'Diamond Necklace',
    primaryImageUrl: 'http://localhost:5143/uploads/WNE002/front.jpg',
    images: [
      { imageId: 11, url: 'http://localhost:5143/uploads/WNE002/front.jpg' },
      { imageId: 12, url: 'http://localhost:5143/uploads/2/backup.png' },
    ],
    renderSvg,
  };

  render(<JewelleryVisual piece={piece} />);

  const firstImg = screen.getByAltText('Diamond Necklace');
  expect(firstImg).toHaveAttribute('src', 'http://localhost:5143/uploads/WNE002/front.jpg');

  fireEvent.error(firstImg);
  const secondImg = screen.getByAltText('Diamond Necklace');
  expect(secondImg).toHaveAttribute('src', 'http://localhost:5143/uploads/2/backup.png');

  fireEvent.error(secondImg);
  expect(screen.getByTestId('fallback-svg')).toBeInTheDocument();
});

test('shows disconnected state when backend API fails without injecting hardcoded products', async () => {
  jest.spyOn(global, 'fetch').mockRejectedValue(new Error('Network offline'));
  render(<App />);

  await waitFor(() => {
    expect(screen.getByText('Disconnected')).toBeInTheDocument();
  });

  const headerNav = screen.getByRole('navigation', { name: 'Primary' });
  fireEvent.click(within(headerNav).getByRole('button', { name: "Women's" }));
  expect(screen.getByText(/Backend API Unavailable/i)).toBeInTheDocument();
  expect(screen.queryByText('Royal Heritage Necklace')).not.toBeInTheDocument();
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

test('computes 3D ring pose across all 5 fingers, left/right hands, rotations, bent fingers, and finger sizes', () => {
  const makeHand = ({ isLeftRaw = false, tiltZ = 0, bendZ = 0, spread = 1 } = {}) => {
    const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
    const s = isLeftRaw ? -1 : 1;
    lm[0] = { x: 0.5, y: 0.8, z: 0 };
    // Thumb
    lm[2] = { x: 0.5 + s * 0.12 * spread, y: 0.65, z: 0 };
    lm[3] = { x: 0.5 + s * 0.15 * spread, y: 0.55, z: bendZ };
    // Index (5->6)
    lm[5] = { x: 0.5 + s * 0.08 * spread, y: 0.55, z: -tiltZ };
    lm[6] = { x: 0.5 + s * 0.09 * spread, y: 0.42, z: -tiltZ + bendZ };
    // Middle (9->10)
    lm[9] = { x: 0.5 + s * 0.02 * spread, y: 0.52, z: 0 };
    lm[10] = { x: 0.5 + s * 0.02 * spread, y: 0.38, z: bendZ };
    // Ring (13->14)
    lm[13] = { x: 0.5 - s * 0.04 * spread, y: 0.54, z: tiltZ * 0.5 };
    lm[14] = { x: 0.5 - s * 0.04 * spread, y: 0.42, z: tiltZ * 0.5 + bendZ };
    // Pinky (17->18)
    lm[17] = { x: 0.5 - s * 0.10 * spread, y: 0.58, z: tiltZ };
    lm[18] = { x: 0.5 - s * 0.11 * spread, y: 0.48, z: tiltZ + bendZ };
    return lm;
  };

  // All 5 fingers supported with default 'ring'
  FINGER_OPTIONS.forEach((f) => {
    const pose = computeRing3DPose(makeHand(), {
      fingerId: f.id,
      handedness: 'Left',
      mirrored: true,
    });
    expect(pose.fingerId).toBe(f.id);
    expect(pose.fingerRadiusPx).toBeGreaterThan(0);
    expect(pose.dorsalNormal.z).toBeGreaterThan(0);
  });

  // Left and Right hands (mirrored & unmirrored) keep dorsal normal facing camera
  const rightHandMirrored = computeRing3DPose(makeHand({ isLeftRaw: false }), {
    fingerId: 'ring',
    handedness: 'Left',
    mirrored: true,
  });
  const leftHandMirrored = computeRing3DPose(makeHand({ isLeftRaw: true }), {
    fingerId: 'ring',
    handedness: 'Right',
    mirrored: true,
  });
  expect(rightHandMirrored.dorsalNormal.z).toBeGreaterThan(0.8);
  expect(leftHandMirrored.dorsalNormal.z).toBeGreaterThan(0.8);

  // Hand rotated left vs rotated right shifts dorsal normal X in opposite directions
  const rotatedLeft = computeRing3DPose(makeHand({ tiltZ: -0.06 }), {
    fingerId: 'ring',
    handedness: 'Left',
    mirrored: true,
  });
  const rotatedRight = computeRing3DPose(makeHand({ tiltZ: 0.06 }), {
    fingerId: 'ring',
    handedness: 'Left',
    mirrored: true,
  });
  expect(rotatedLeft.dorsalNormal.x).not.toBeCloseTo(rotatedRight.dorsalNormal.x, 1);

  // Bent finger changes 3D axis Z
  const bentPose = computeRing3DPose(makeHand({ bendZ: -0.08 }), {
    fingerId: 'ring',
    handedness: 'Left',
    mirrored: true,
  });
  expect(bentPose.axis3D.z).toBeGreaterThan(0.2);

  // Wider finger scales ring radius proportionally
  const slimFinger = computeRing3DPose(makeHand({ spread: 0.7 }), { fingerId: 'ring' });
  const thickFinger = computeRing3DPose(makeHand({ spread: 1.5 }), { fingerId: 'ring' });
  expect(thickFinger.fingerRadiusPx).toBeGreaterThan(slimFinger.fingerRadiusPx);
});

test('clicking Try On on a homepage product card opens Live Studio with selected ring and 5-finger selector', async () => {
  mockBackendFetch();
  render(<App />);

  await waitFor(() => {
    expect(screen.getByText(/Connected \(Live SQL Catalog\)/i)).toBeInTheDocument();
  });

  // Find Silver Ring product card on homepage and click its Try On button
  const silverCard = screen.getByText('Silver Ring').closest('article');
  expect(silverCard).toBeInTheDocument();
  fireEvent.click(within(silverCard).getByRole('button', { name: /Try On/i }));

  // Studio loads with Silver Ring automatically selected and 5-finger bar active
  expect(screen.getByText(/Try-On Atelier/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Back to Collection/i })).toBeInTheDocument();
  expect(screen.getByText(/Collection Pieces/i)).toBeInTheDocument();
  const fingerBar = screen.getByText('Finger:').parentElement;
  expect(within(fingerBar).getByRole('button', { name: 'Ring' })).toBeInTheDocument();
  expect(within(fingerBar).getByRole('button', { name: 'Index' })).toBeInTheDocument();
  expect(within(fingerBar).getByRole('button', { name: 'Middle' })).toBeInTheDocument();
  expect(within(fingerBar).getByRole('button', { name: 'Pinky' })).toBeInTheDocument();
  expect(within(fingerBar).getByRole('button', { name: 'Thumb' })).toBeInTheDocument();
});
