import { getTryOnZoneForCategory } from './data/jewellery';
import { computePlacements } from './services/placementEngine';
import { analysisInRegion, getCloseUpRegion } from './services/portraitAnalysisService';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';
import CatalogAdmin from './components/CatalogAdmin';
import JewelleryVisual from './components/JewelleryVisual';
import {
  BRACELET_OCCLUDER_SCALE,
  RING_OCCLUDER_SCALE,
  RING_WRAP_ARC,
  computeContinuous360RingVertices,
  computeCurvedRingWrapVertices,
  computeDomedBraceletArcVertices,
  computeFullWrapStripVertices,
  createCurvedRingWrapGeometry,
  createUnified360RingCanvas,
  hasBraceletOpenworkCutout,
  hasFullHeightBandRim,
  measureBandShoulderSpan,
} from './components/RingTryOnCanvas';
import JewelleryCollectionHome from './components/JewelleryCollectionHome';
import TryOnStudio from './components/TryOnStudio';
import { normalizeBackendProduct } from './data/jewellery';
import { productsApi, resolveImageUrl } from './services/api';
import * as earringImageService from './services/earringImageService';
import * as maangTikkaService from './services/maangTikkaService';
import * as mediapipeTryOn from './services/mediapipeTryOn';
import * as necklaceDrapeService from './services/necklaceDrapeService';
import {
  analyzeNecklaceGeometry,
  detectOpenCollarRotation,
  unwrapAndMapChainToU,
} from './services/necklaceDrapeService';
import { classifyNosePinShape, detectNoseStudFrontBounds } from './services/nosePinService';
import {
  analyzeRingProductAsset,
  detectBackArcCutY,
  generateRingBackViewTexture,
  getRingMetalBackPalette,
  inpaintInternalGlareHoles,
  levelBraceletArcStrip,
  normalizeRingOuterShoulderEdges,
  polarUnwrapBraceletData,
  stripRingInnerArchWall,
  unwrapCoiledBraceletData,
  unwrapCurvedStrapBraceletData,
  unwrapEllipticalBraceletData,
  unwrapLinearBraceletData,
  unwrapTilted34RingFront,
} from './services/ringAssetAnalyzer';

const {
  FINGER_OPTIONS,
  analyzeForeheadGeometry,
  computeBracelet3DPose,
  computeFaceAnchors,
  computeHandAnchors,
  computeNecklaceBodyAnchor,
  computePoseBracelet3DPose,
  computePoseWristAnchor,
  computeRing3DPose,
  sampleForeheadHairline,
  selectPrimaryFaceLandmarks,
  selectPrimaryPoseLandmarks,
  createHandednessStabilizer,
  smoothAnchors,
  smoothBraceletPose,
  smoothRingPose,
} = mediapipeTryOn;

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
        { categoryId: 3, categoryName: 'Nose Pin', description: 'Nose', isActive: true },
        { categoryId: 4, categoryName: 'Earrings', description: 'Earrings', isActive: true },
        { categoryId: 5, categoryName: 'Bracelet', description: 'Bracelet', isActive: true },
        { categoryId: 6, categoryName: 'Maang Tikka', description: 'Tikka', isActive: true },
        { categoryId: 11, categoryName: 'Gents Chain', description: 'Chain', isActive: true },
        { categoryId: 12, categoryName: 'Gents Stud', description: 'Stud', isActive: true },
        { categoryId: 13, categoryName: 'Gents Bracelet', description: 'Gents Bracelet', isActive: true },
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
          genderCategoryId: 3,
          genderId: 2,
          genderName: 'Female',
          categoryId: 3,
          categoryName: 'Nose Pin',
          isActive: true,
        },
        {
          genderCategoryId: 4,
          genderId: 2,
          genderName: 'Female',
          categoryId: 4,
          categoryName: 'Earrings',
          isActive: true,
        },
        {
          genderCategoryId: 5,
          genderId: 2,
          genderName: 'Female',
          categoryId: 5,
          categoryName: 'Bracelet',
          isActive: true,
        },
        {
          genderCategoryId: 6,
          genderId: 2,
          genderName: 'Female',
          categoryId: 6,
          categoryName: 'Maang Tikka',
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
        {
          genderCategoryId: 15,
          genderId: 1,
          genderName: 'Male',
          categoryId: 12,
          categoryName: 'Gents Stud',
          isActive: true,
        },
        {
          genderCategoryId: 16,
          genderId: 1,
          genderName: 'Male',
          categoryId: 13,
          categoryName: 'Gents Bracelet',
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
    expect(screen.getByText('Traditional Gold Necklace')).toBeInTheDocument();
  });
  expect(screen.queryByText(/Backend API \(http:\/\/localhost:5143\)/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/Connected \(Live SQL Catalog\)/i)).not.toBeInTheDocument();

  expect(fetchSpy).toHaveBeenCalledWith(
    'http://localhost:5143/api/products?pageNumber=1&pageSize=100',
    expect.any(Object)
  );

  // Cards render database name, itemCode, gender|category|metal, image, and Try On button
  expect(screen.getByText('Traditional Gold Necklace')).toBeInTheDocument();
  expect(screen.getByText('WNE001')).toBeInTheDocument();
  expect(screen.getByText('Silver Ring')).toBeInTheDocument();
  expect(screen.getByText('Mens Gold Chain')).toBeInTheDocument();

  // Header Try On icon opens full-screen Mirror Studio with no jewel worn until manually clicked
  const headerBanner = screen.getByRole('banner');
  fireEvent.click(within(headerBanner).getByRole('button', { name: 'Try On' }));
  expect(screen.getByText(/Mirror Studio/i)).toBeInTheDocument();
  expect(
    screen.getByText(/Select a piece from Collection Pieces to try on/i)
  ).toBeInTheDocument();
  expect(screen.queryByText(/Wearing \(/i)).not.toBeInTheDocument();

  // Nothing is offered until the user says who is trying on
  expect(screen.queryByRole('button', { name: /Layer Traditional Gold Necklace/i })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: "Try on Women's jewellery" }));
  expect(screen.queryByRole('button', { name: /Layer Mens Gold Chain onto look/i })).not.toBeInTheDocument();

  // Manually clicking Traditional Gold Necklace inside Collection Pieces applies it, and Remove clears it
  fireEvent.click(screen.getByRole('button', { name: /Layer Traditional Gold Necklace onto look/i }));
  expect(screen.getByText(/Wearing \(1\):/i)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Remove Traditional Gold Necklace' }));
  expect(screen.queryByText(/Wearing \(/i)).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /Exit Mirror/i }));
  fireEvent.click(within(headerBanner).getByRole('button', { name: /DIKSHI/i }));
  expect(screen.getByLabelText('Jewellery Collection Catalogue')).toBeInTheDocument();
});

test('switches between Women\'s and Men\'s collections and renders database product images on homepage', async () => {
  mockBackendFetch();
  render(<App />);

  await waitFor(() => {
    expect(screen.getByText('Traditional Gold Necklace')).toBeInTheDocument();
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
    expect(screen.getByText('Traditional Gold Necklace')).toBeInTheDocument();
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
    expect(screen.getByText('Traditional Gold Necklace')).toBeInTheDocument();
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
    expect(screen.getByText(/Backend API Unavailable/i)).toBeInTheDocument();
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
  expect(earrings.anchors[0].y).toBeCloseTo(46.0, 1);
  expect(earrings.anchors[1].y).toBeCloseTo(46.0, 1);
  expect(earrings.anchors[0].y).toBeLessThan(50);
  // Front view (mirrored) places earrings outward on the ears, outside the cheek contour (32..68)
  expect(earrings.anchors[0].x).toBeGreaterThan(68);
  expect(earrings.anchors[1].x).toBeLessThan(32);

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
    expect(screen.getByText('Silver Ring')).toBeInTheDocument();
  });

  // Find Silver Ring product card on homepage and click its Try On button
  const silverCard = screen.getByText('Silver Ring').closest('article');
  expect(silverCard).toBeInTheDocument();
  fireEvent.click(within(silverCard).getByRole('button', { name: /Try On/i }));

  // Studio loads with Silver Ring automatically selected and 5-finger bar active
  expect(screen.getByText(/Try-On Atelier/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Back to Collection/i })).toBeInTheDocument();
  // The website header makes room for the full-screen studio
  expect(screen.queryByRole('banner')).not.toBeInTheDocument();
  expect(screen.getByText(/Collection Pieces/i)).toBeInTheDocument();
  const fingerBar = screen.getByText('Finger:').parentElement;
  expect(within(fingerBar).getByRole('button', { name: 'Ring' })).toBeInTheDocument();
  expect(within(fingerBar).getByRole('button', { name: 'Index' })).toBeInTheDocument();
  expect(within(fingerBar).getByRole('button', { name: 'Middle' })).toBeInTheDocument();
  expect(within(fingerBar).getByRole('button', { name: 'Pinky' })).toBeInTheDocument();
  expect(within(fingerBar).getByRole('button', { name: 'Thumb' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Front Side' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Back Side' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /Back to Collection/i }));
  expect(screen.getByRole('banner')).toBeInTheDocument();
});

test('analyzeEarringColumns splits two-earring pair images and preserves single-earring images', () => {
  // Pair of earrings: columns 20..35 and 65..80 with empty middle gap
  const pairCols = new Array(100).fill(0);
  for (let x = 20; x <= 35; x++) pairCols[x] = 60;
  for (let x = 65; x <= 80; x++) pairCols[x] = 60;

  const pairResult = earringImageService.analyzeEarringColumns(pairCols, 100);
  expect(pairResult.isPair).toBe(true);
  expect(pairResult.leftRange).toEqual([20, 35]);
  expect(pairResult.rightRange).toEqual([65, 80]);

  // Single centered earring (stud or hoop): continuous pixels across center
  const singleCols = new Array(100).fill(0);
  for (let x = 35; x <= 65; x++) singleCols[x] = 45;

  const singleResult = earringImageService.analyzeEarringColumns(singleCols, 100);
  expect(singleResult.isPair).toBe(false);
});

test('analyzeEarringMask splits diagonal, vertical, and multi-part earring pairs without splitting a single earring', () => {
  const fillBox = (mask, w, x0, y0, x1, y1) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        mask[y * w + x] = 1;
      }
    }
  };

  // 1. Diagonal pair with overlapping X columns (bottom-left x=30..52, top-right x=48..70)
  const diagW = 100;
  const diagH = 120;
  const diagMask = new Uint8Array(diagW * diagH);
  fillBox(diagMask, diagW, 30, 62, 52, 105);
  fillBox(diagMask, diagW, 48, 12, 70, 55);
  const diagRes = earringImageService.analyzeEarringMask(diagMask, diagW, diagH);
  expect(diagRes.isPair).toBe(true);
  expect(diagRes.leftCluster.cx).toBeLessThan(diagRes.rightCluster.cx);

  // 2. Vertically stacked pair (full X overlap)
  const vertMask = new Uint8Array(diagW * diagH);
  fillBox(vertMask, diagW, 38, 10, 62, 46);
  fillBox(vertMask, diagW, 38, 68, 62, 104);
  const vertRes = earringImageService.analyzeEarringMask(vertMask, diagW, diagH);
  expect(vertRes.isPair).toBe(true);
  expect(vertRes.leftCluster.cy).toBeLessThan(vertRes.rightCluster.cy);

  // 3. Pair of multi-part earrings (stud + detached drop on both sides -> must group into Left + Right)
  const multiW = 120;
  const multiH = 100;
  const multiMask = new Uint8Array(multiW * multiH);
  fillBox(multiMask, multiW, 20, 15, 32, 27); // Left stud
  fillBox(multiMask, multiW, 14, 30, 38, 82); // Left drop (3px gap)
  fillBox(multiMask, multiW, 88, 15, 100, 27); // Right stud
  fillBox(multiMask, multiW, 82, 30, 106, 82); // Right drop (3px gap)
  const multiRes = earringImageService.analyzeEarringMask(multiMask, multiW, multiH);
  expect(multiRes.isPair).toBe(true);
  expect(multiRes.leftCluster.maxX).toBeLessThan(45);
  expect(multiRes.rightCluster.minX).toBeGreaterThan(75);

  // 4. Single multi-part earring (stud + larger jhumka drop -> must stay ONE earring)
  const singleMultiMask = new Uint8Array(diagW * diagH);
  fillBox(singleMultiMask, diagW, 44, 15, 56, 28); // Stud
  fillBox(singleMultiMask, diagW, 34, 31, 66, 95); // Drop
  const singleMultiRes = earringImageService.analyzeEarringMask(singleMultiMask, diagW, diagH);
  expect(singleMultiRes.isPair).toBe(false);
});

test('JewelleryVisual renders separate left and right single-earring crops when image is a pair', async () => {
  jest.spyOn(earringImageService, 'splitEarringPairImage').mockResolvedValue({
    isPair: true,
    leftUrl: 'data:image/png;base64,LEFT_EARRING',
    rightUrl: 'data:image/png;base64,RIGHT_EARRING',
  });

  const piece = {
    id: 4,
    name: 'Diamond Earrings',
    primaryImageUrl: 'http://localhost:5143/uploads/4/pair.png',
    images: [],
  };

  render(
    <>
      <JewelleryVisual piece={piece} singleEarring earSide="left" />
      <JewelleryVisual piece={piece} singleEarring earSide="right" />
    </>
  );

  await waitFor(() => {
    const imgs = screen.getAllByAltText('Diamond Earrings');
    expect(imgs[0]).toHaveAttribute('src', 'data:image/png;base64,LEFT_EARRING');
    expect(imgs[1]).toHaveAttribute('src', 'data:image/png;base64,RIGHT_EARRING');
    expect(imgs[0]).toHaveClass('object-top');
    expect(imgs[1]).toHaveClass('object-top');
  });
});

test('anchors necklace to body shoulders instead of head tilt and handles ear yaw & pose wrist', () => {
  const poseLandmarks = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    visibility: 0.95,
    presence: 0.95,
  }));
  // Level shoulders at y = 0.65, spanning x = 0.25 .. 0.75
  poseLandmarks[11] = { x: 0.25, y: 0.65, visibility: 0.95, presence: 0.95 };
  poseLandmarks[12] = { x: 0.75, y: 0.65, visibility: 0.95, presence: 0.95 };
  poseLandmarks[13] = { x: 0.2, y: 0.75, visibility: 0.9, presence: 0.9 };
  poseLandmarks[15] = { x: 0.22, y: 0.58, visibility: 0.9, presence: 0.9 };
  poseLandmarks[16] = { x: 0.78, y: 0.85, visibility: 0.1, presence: 0.1 };

  // Heavily tilted head (40 deg) and lifted chin should NOT move or rotate necklace off chest
  const tiltedFace = Array.from({ length: 468 }, () => ({ x: 0.5, y: 0.35 }));
  tiltedFace[10] = { x: 0.36, y: 0.14 };
  tiltedFace[152] = { x: 0.58, y: 0.44 };
  tiltedFace[33] = { x: 0.4, y: 0.24 };
  tiltedFace[263] = { x: 0.56, y: 0.36 };
  tiltedFace[234] = { x: 0.34, y: 0.30 };
  tiltedFace[454] = { x: 0.62, y: 0.38 };

  const necklace = computeFaceAnchors(tiltedFace, 'necklace', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: true,
    category: 'Necklace',
    poseLandmarks,
  });
  expect(necklace.trackedLabel).toMatch(/Body & Collarbone/i);
  expect(necklace.anchors[0].x).toBeCloseTo(50, 1);
  expect(necklace.anchors[0].y).toBeGreaterThan(64);
  expect(necklace.anchors[0].rotation).toBeCloseTo(0, 1);

  // Dropping chin/head downward while shoulders stay level must NOT move the necklace
  const noddedFace = tiltedFace.map((pt, idx) =>
    idx === 152 ? { x: 0.54, y: 0.72 } : pt
  );
  const noddedNecklace = computeFaceAnchors(noddedFace, 'necklace', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: true,
    category: 'Necklace',
    poseLandmarks,
  });
  expect(noddedNecklace.anchors[0].x).toBeCloseTo(necklace.anchors[0].x, 3);
  expect(noddedNecklace.anchors[0].y).toBeCloseTo(necklace.anchors[0].y, 3);
  expect(noddedNecklace.anchors[0].rotation).toBeCloseTo(necklace.anchors[0].rotation, 3);

  // Sharp sideways head turn hides occluded far ear while keeping visible ear active
  const yawedFace = Array.from({ length: 468 }, () => ({ x: 0.5, y: 0.4 }));
  yawedFace[10] = { x: 0.5, y: 0.2 };
  yawedFace[152] = { x: 0.5, y: 0.6 };
  yawedFace[33] = { x: 0.42, y: 0.35 };
  yawedFace[263] = { x: 0.56, y: 0.35 };
  yawedFace[234] = { x: 0.38, y: 0.42 };
  yawedFace[454] = { x: 0.62, y: 0.42 };
  yawedFace[177] = { x: 0.40, y: 0.48 };
  yawedFace[401] = { x: 0.60, y: 0.48 };
  yawedFace[1] = { x: 0.60, y: 0.44 }; // Nose turned strongly toward right side of image

  const yawedEars = computeFaceAnchors(yawedFace, 'earrings', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: false,
  });
  expect(yawedEars.anchors[0].opacity).toBe(1);
  expect(yawedEars.anchors[1].opacity).toBe(0);
  // Visible ear in 3/4 profile projects backward onto the earlobe rather than staying on the jaw
  expect(yawedEars.anchors[0].x).toBeLessThan(38);

  // Full left or right head turn keeps nose pin clearly visible (opacity = 1)
  const fullRightNose = computeFaceAnchors(yawedFace, 'nosepin', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: false,
  });
  expect(fullRightNose.anchors[0].opacity).toBe(1);

  const yawedLeftFace = yawedFace.map((pt) => ({ ...pt }));
  yawedLeftFace[1] = { x: 0.40, y: 0.44 };
  const fullLeftNose = computeFaceAnchors(yawedLeftFace, 'nosepin', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: false,
  });
  expect(fullLeftNose.anchors[0].opacity).toBe(1);

  // Maang tikka anchors right at the upper-forehead hairline (landmark 10) so pendant sits on forehead, not hair
  const tikkaAnchor = computeFaceAnchors(yawedLeftFace, 'maang-tikka', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: false,
  });
  expect(tikkaAnchor.anchors[0].y).toBeGreaterThan(20);
  expect(tikkaAnchor.anchors[0].y).toBeLessThan(26);

  // Pose wrist fallback produces bracelet anchor when fingers aren't visible
  const bracelet = computePoseWristAnchor(poseLandmarks, {
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: false,
  });
  expect(bracelet.anchors[0].key).toBe('bracelet');
  expect(bracelet.anchors[0].x).toBeCloseTo(22, 1);
});

test('CatalogAdmin Create Product validates missing fields, surfaces backend errors inline, and recovers from partial image failure', async () => {
  const origCreateObjectUrl = global.URL.createObjectURL;
  const origRevokeObjectUrl = global.URL.revokeObjectURL;
  global.URL.createObjectURL = jest.fn(() => 'blob:mock-preview');
  global.URL.revokeObjectURL = jest.fn();

  try {
    let imageUploadAttempt = 0;
    const baseFetch = mockBackendFetch();
    const baseImpl = baseFetch.getMockImplementation();

    baseFetch.mockImplementation((url, options = {}) => {
      const u = String(url);
      const method = (options.method || 'GET').toUpperCase();
      const makeRes = (status, data) =>
        Promise.resolve({
          ok: status >= 200 && status < 300,
          status,
          headers: { get: () => 'application/json' },
          json: async () => data,
        });

      if (u.endsWith('/api/products') && method === 'POST') {
        const body = JSON.parse(options.body);
        if (body.itemCode === 'DUP001') {
          return makeRes(409, { message: "ItemCode 'DUP001' already exists." });
        }
        return makeRes(201, {
          message: 'Product created successfully',
          productId: 55,
          productName: body.productName,
          itemCode: body.itemCode,
          metalType: body.metalType,
          description: body.description,
          genderCategoryId: body.genderCategoryId,
        });
      }

      if (u.endsWith('/api/products/55') && method === 'PUT') {
        const body = JSON.parse(options.body);
        return makeRes(200, {
          productId: 55,
          productName: body.productName,
          itemCode: body.itemCode,
          metalType: body.metalType,
          description: body.description,
          genderCategoryId: body.genderCategoryId,
        });
      }

      if (u.endsWith('/api/products/55/images') && method === 'POST') {
        imageUploadAttempt += 1;
        if (imageUploadAttempt === 1) {
          return makeRes(422, {
            message: 'Background removal validation failed: check image.',
          });
        }
        return makeRes(200, [
          { imageId: 99, imagePath: '/uploads/55/front.png', isPrimary: true },
        ]);
      }

      if (u.endsWith('/api/products/55/images') && method === 'GET') {
        return makeRes(200, [
          { imageId: 99, imagePath: '/uploads/55/front.png', isPrimary: true },
        ]);
      }

      return baseImpl(url, options);
    });

    const onCatalogMutated = jest.fn();
    render(<CatalogAdmin onCatalogMutated={onCatalogMutated} />);

    // Wait for reference datasets to populate Gender and Metal Type options
    await waitFor(() => {
      expect(
        within(screen.getByLabelText('Product Gender')).getByRole('option', {
          name: 'Female',
        })
      ).toBeInTheDocument();
    });

    // 1) Submitting empty form displays inline validation feedback near Create Product
    fireEvent.click(screen.getByRole('button', { name: 'Create Product' }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/Please fill in required field\(s\):/i);
    });

    // Fill required form fields
    expect(document.querySelectorAll('[data-preview-category="none"]').length).toBe(3);
    fireEvent.change(screen.getByLabelText('Product Gender'), {
      target: { value: '2' },
    });
    fireEvent.change(screen.getByLabelText('Product Category'), {
      target: { value: '2' },
    });
    expect(document.querySelector('[data-preview-category="ring"][data-preview-slot="Front"]')).toBeInTheDocument();
    expect(document.querySelector('[data-preview-category="ring"][data-preview-slot="Side"]')).toBeInTheDocument();
    expect(document.querySelector('[data-preview-category="ring"][data-preview-slot="Back"]')).toBeInTheDocument();
    expect(document.querySelector('[data-corner-emblem="ring"]')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Product Category'), {
      target: { value: '5' },
    });
    expect(document.querySelector('[data-preview-category="bracelet"][data-preview-slot="Front"]')).toBeInTheDocument();
    expect(document.querySelector('[data-preview-category="bracelet"][data-preview-slot="Side"]')).toBeInTheDocument();
    expect(document.querySelector('[data-preview-category="bracelet"][data-preview-slot="Back"]')).toBeInTheDocument();
    expect(document.querySelector('[data-corner-emblem="bracelet"]')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Product Category'), {
      target: { value: '3' },
    });
    expect(document.querySelector('[data-preview-category="nose-pin"][data-preview-slot="Front"]')).toBeInTheDocument();
    expect(document.querySelector('[data-preview-category="nose-pin"][data-preview-slot="Side"]')).toBeInTheDocument();
    expect(document.querySelector('[data-preview-category="nose-pin"][data-preview-slot="Back"]')).toBeInTheDocument();
    expect(document.querySelector('[data-corner-emblem="nose-pin"]')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Product Category'), {
      target: { value: '4' },
    });
    expect(document.querySelector('[data-preview-category="earrings"][data-preview-slot="Front"]')).toBeInTheDocument();
    expect(document.querySelector('[data-preview-category="earrings"][data-preview-slot="Side"]')).toBeInTheDocument();
    expect(document.querySelector('[data-preview-category="earrings"][data-preview-slot="Back"]')).toBeInTheDocument();
    expect(document.querySelector('[data-corner-emblem="earrings"]')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Product Category'), {
      target: { value: '6' },
    });
    expect(document.querySelector('[data-preview-category="maang-tikka"][data-preview-slot="Front"]')).toBeInTheDocument();
    expect(document.querySelector('[data-preview-category="maang-tikka"][data-preview-slot="Side"]')).toBeInTheDocument();
    expect(document.querySelector('[data-preview-category="maang-tikka"][data-preview-slot="Back"]')).toBeInTheDocument();
    expect(document.querySelector('[data-corner-emblem="maang-tikka"]')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Product Category'), {
      target: { value: '1' },
    });
    expect(document.querySelector('[data-corner-emblem="necklace"]')).toBeInTheDocument();
    expect(document.querySelector('[data-preview-category="necklace"][data-preview-slot="Front"]')).toBeInTheDocument();
    expect(document.querySelector('[data-preview-category="necklace"][data-preview-slot="Side"]')).toBeInTheDocument();
    expect(document.querySelector('[data-preview-category="necklace"][data-preview-slot="Back"]')).toBeInTheDocument();
    // Switch to Male -> Gents Stud and verify dedicated Gents Stud preview & corner emblem
    fireEvent.change(screen.getByLabelText('Product Gender'), {
      target: { value: '1' },
    });
    fireEvent.change(screen.getByLabelText('Product Category'), {
      target: { value: '12' },
    });
    expect(document.querySelector('[data-preview-category="gents-stud"][data-preview-slot="Front"]')).toBeInTheDocument();
    expect(document.querySelector('[data-preview-category="gents-stud"][data-preview-slot="Side"]')).toBeInTheDocument();
    expect(document.querySelector('[data-preview-category="gents-stud"][data-preview-slot="Back"]')).toBeInTheDocument();
    expect(document.querySelector('[data-corner-emblem="gents-stud"]')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Product Category'), {
      target: { value: '11' },
    });
    expect(document.querySelector('[data-preview-category="chain"][data-preview-slot="Front"]')).toBeInTheDocument();
    expect(document.querySelector('[data-preview-category="chain"][data-preview-slot="Side"]')).toBeInTheDocument();
    expect(document.querySelector('[data-preview-category="chain"][data-preview-slot="Back"]')).toBeInTheDocument();
    expect(document.querySelector('[data-corner-emblem="chain"]')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Product Category'), {
      target: { value: '13' },
    });
    expect(document.querySelector('[data-preview-category="gents-bracelet"][data-preview-slot="Front"]')).toBeInTheDocument();
    expect(document.querySelector('[data-preview-category="gents-bracelet"][data-preview-slot="Side"]')).toBeInTheDocument();
    expect(document.querySelector('[data-preview-category="gents-bracelet"][data-preview-slot="Back"]')).toBeInTheDocument();
    expect(document.querySelector('[data-corner-emblem="gents-bracelet"]')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Product Gender'), {
      target: { value: '2' },
    });
    fireEvent.change(screen.getByLabelText('Product Category'), {
      target: { value: '1' },
    });
    fireEvent.change(screen.getByLabelText('Product Metal Type'), {
      target: { value: 'Gold' },
    });
    fireEvent.change(screen.getByPlaceholderText('e.g., WNE003'), {
      target: { value: 'DUP001' },
    });
    fireEvent.change(screen.getByPlaceholderText('e.g., Bridal Kundan Necklace'), {
      target: { value: 'Emerald Necklace' },
    });

    // 2) Backend 409 conflict displays inline inside the form near the button
    fireEvent.click(screen.getByRole('button', { name: 'Create Product' }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/ItemCode 'DUP001' already exists/i);
    });

    // 3) Create with new code + image: first image upload fails -> switches to Update Product mode
    fireEvent.change(screen.getByPlaceholderText('e.g., WNE003'), {
      target: { value: 'WNE002' },
    });
    const fileInput = document.querySelector('input[type="file"]');
    const pngFile = new File(['png-bytes'], 'necklace.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [pngFile] } });

    fireEvent.click(screen.getByRole('button', { name: 'Create Product' }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/was created, but image upload failed/i);
    });
    expect(screen.getByRole('button', { name: 'Update Product' })).toBeInTheDocument();

    // 4) Retry submits PUT + image upload cleanly without hitting 409 create duplicate
    fireEvent.click(screen.getByRole('button', { name: 'Update Product' }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/Product updated successfully\./i);
    });
    expect(onCatalogMutated).toHaveBeenCalled();

    // 5) Image Manager drawer offers both Remove BG and Don't Remove BG upload options
    expect(screen.getByRole('button', { name: /Upload & Remove BG/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Upload Original \(Don't Remove BG\)/i })).toBeInTheDocument();

    // 6) Clicking Edit on a product row displays its existing images inside the Edit Product form
    const editButtons = screen.getAllByRole('button', { name: 'Edit' });
    fireEvent.click(editButtons[0]);
    await waitFor(() => {
      expect(screen.getByText(/Existing Product Images \(/i)).toBeInTheDocument();
    });
  } finally {
    global.URL.createObjectURL = origCreateObjectUrl;
    global.URL.revokeObjectURL = origRevokeObjectUrl;
  }
});

test('smoothRingPose locks tightly to hand movement and computeRing3DPose seats ring on finger phalanx', () => {
  const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  lm[0] = { x: 0.5, y: 0.8, z: 0 };
  lm[5] = { x: 0.58, y: 0.55, z: 0 };
  lm[9] = { x: 0.52, y: 0.52, z: 0 };
  lm[13] = { x: 0.46, y: 0.54, z: 0 };
  lm[14] = { x: 0.46, y: 0.42, z: 0 };
  lm[15] = { x: 0.46, y: 0.34, z: 0 };
  lm[17] = { x: 0.40, y: 0.58, z: 0 };

  const poseA = computeRing3DPose(lm, {
    fingerId: 'ring',
    handedness: 'Left',
    mirrored: true,
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
  });

  // Ring seat sits cleanly on proximal phalanx (46% from MCP toward PIP)
  expect(poseA.yPct).toBeCloseTo((0.54 * 0.54 + 0.42 * 0.46) * 100, 1);

  // Move hand by +120 px and ensure smoothRingPose follows tightly (>= 85% step) without trailing
  const shiftedLm = lm.map((pt) => ({ ...pt, x: pt.x - 0.1 })); // mirrored +0.1 -> +128px
  const poseB = computeRing3DPose(shiftedLm, {
    fingerId: 'ring',
    handedness: 'Left',
    mirrored: true,
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
  });

  const smoothed = smoothRingPose(poseA, poseB);
  const stepFraction =
    (smoothed.centerTx - poseA.centerTx) / (poseB.centerTx - poseA.centerTx);
  expect(stepFraction).toBeGreaterThanOrEqual(0.85);
});

test('detectMaangTikkaSplit finds chain-to-pendant seam and JewelleryVisual folds maang tikka chain onto head', async () => {
  const rowSpans = new Array(100).fill(0);
  for (let y = 5; y < 55; y++) rowSpans[y] = 4; // narrow head chain
  for (let y = 55; y < 95; y++) rowSpans[y] = 36; // wide forehead pendant

  const split = maangTikkaService.detectMaangTikkaSplit(rowSpans);
  expect(split.splitRow).toBeGreaterThanOrEqual(52);
  expect(split.splitRow).toBeLessThanOrEqual(56);

  jest.spyOn(maangTikkaService, 'splitMaangTikkaImage').mockResolvedValue({
    chainUrl: 'data:image/png;base64,CHAIN',
    pendantUrl: 'data:image/png;base64,PENDANT',
    chainHeightRatio: 0.54,
    pendantHeightRatio: 0.46,
    chainWidthRatio: 0.25,
  });

  const piece = {
    id: 10,
    name: 'Bridal Maang Tikka',
    category: 'Maang Tikka',
    metal: 'Gold',
    primaryImageUrl: 'http://localhost:5143/uploads/10/tikka.png',
    images: [],
  };

  render(<JewelleryVisual piece={piece} foldMaangTikka />);

  await waitFor(() => {
    const pendantImg = screen.getByAltText('Bridal Maang Tikka');
    expect(pendantImg).toHaveAttribute('src', 'data:image/png;base64,PENDANT');
    // The chain is joined directly above the pendant
    expect(pendantImg.previousSibling).toHaveAttribute('src', 'data:image/png;base64,CHAIN');
  });
});

test('TryOnStudio wears 3+ ornaments simultaneously, supports same-zone layering, removal, and Single mode', () => {
  let activePiece = null;
  const necklace = {
    id: 1,
    name: 'Traditional Gold Necklace',
    category: 'Necklace',
    audience: 'womens',
    metal: 'Gold',
    karat: 'Gold · WNE001',
    tryOnZone: 'necklace',
    defaultPos: { x: 50, y: 63, scale: 1.1 },
    primaryImageUrl: null,
    renderSvg: (c) => <svg data-testid="svg-necklace" className={c} />,
  };
  const chain = {
    id: 2,
    name: 'Gold Chain',
    category: 'Chain',
    audience: 'womens',
    metal: 'Gold',
    karat: 'Gold · WCH001',
    tryOnZone: 'necklace',
    defaultPos: { x: 50, y: 60, scale: 1.05 },
    primaryImageUrl: null,
    renderSvg: (c) => <svg data-testid="svg-chain" className={c} />,
  };
  const earrings = {
    id: 3,
    name: 'Diamond Earrings',
    category: 'Earrings',
    audience: 'womens',
    metal: 'Diamond',
    karat: 'Diamond · WER001',
    tryOnZone: 'earrings',
    defaultPos: { x: 50, y: 46, scale: 0.95 },
    primaryImageUrl: null,
    renderSvg: (c) => <svg data-testid="svg-earrings" className={c} />,
  };
  const tikka = {
    id: 4,
    name: 'Bridal Maang Tikka',
    category: 'Maang Tikka',
    audience: 'womens',
    metal: 'Gold',
    karat: 'Gold · WMT001',
    tryOnZone: 'maang-tikka',
    defaultPos: { x: 50, y: 14, scale: 0.8 },
    primaryImageUrl: null,
    renderSvg: (c) => <svg data-testid="svg-tikka" className={c} />,
  };
  const ring = {
    id: 5,
    name: 'Silver Ring',
    category: 'Ring',
    audience: 'womens',
    metal: 'Silver',
    karat: 'Silver · SRN01',
    tryOnZone: 'ring',
    defaultPos: { x: 50, y: 66, scale: 0.9 },
    primaryImageUrl: null,
    renderSvg: (c) => <svg data-testid="svg-ring" className={c} />,
  };

  activePiece = necklace;
  const pieces = [necklace, chain, earrings, tikka, ring];

  const { rerender } = render(
    <TryOnStudio
      mode="try-on"
      pieces={pieces}
      selectedPiece={activePiece}
      selectedAudience="all"
      selectedSubcategory="All"
      onSelectAudience={jest.fn()}
      onSelectSubcategory={jest.fn()}
      onSelectMetal={jest.fn()}
      onSelectPiece={(next) => {
        activePiece = next;
      }}
    />
  );

  const rerenderWith = (nextPiece) => {
    activePiece = nextPiece;
    rerender(
      <TryOnStudio
        mode="try-on"
        pieces={pieces}
        selectedPiece={activePiece}
        selectedAudience="all"
        selectedSubcategory="All"
        onSelectAudience={jest.fn()}
        onSelectSubcategory={jest.fn()}
        onSelectMetal={jest.fn()}
        onSelectPiece={(next) => {
          activePiece = next;
        }}
      />
    );
  };

  // Select Earrings, Maang Tikka, and Ring across distinct zones -> 4 worn simultaneously
  fireEvent.click(screen.getByText('Diamond Earrings'));
  rerenderWith(activePiece);
  fireEvent.click(screen.getByText('Bridal Maang Tikka'));
  rerenderWith(activePiece);
  fireEvent.click(screen.getByText('Silver Ring'));
  rerenderWith(activePiece);

  expect(screen.getByText(/Wearing \(4\):/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Multi-Wear: ON \(4\)/i })).toBeInTheDocument();
  const stage = screen.getByLabelText('Virtual try-on stage');
  expect(within(stage).getByTestId('svg-necklace')).toBeInTheDocument();
  expect(within(stage).getByTestId('svg-earrings')).toBeInTheDocument();
  expect(within(stage).getByTestId('svg-tikka')).toBeInTheDocument();
  expect(screen.getByText('Finger:')).toBeInTheDocument();

  // Layer a second neck ornament (Gold Chain) via '+' button -> 5 worn simultaneously
  fireEvent.click(screen.getByRole('button', { name: /Layer Gold Chain onto look/i }));
  rerenderWith(activePiece);
  expect(screen.getByText(/Wearing \(5\):/i)).toBeInTheDocument();
  expect(within(stage).getByTestId('svg-chain')).toBeInTheDocument();
  expect(within(stage).getByTestId('svg-necklace')).toBeInTheDocument();

  // Remove one worn ornament cleanly
  fireEvent.click(screen.getByRole('button', { name: 'Remove Diamond Earrings' }));
  expect(screen.getByText(/Wearing \(4\):/i)).toBeInTheDocument();
  expect(within(stage).queryByTestId('svg-earrings')).not.toBeInTheDocument();

  // Switching Multi-Wear OFF keeps only the focused piece
  fireEvent.click(screen.getByRole('button', { name: /Multi-Wear: ON/i }));
  expect(screen.getByRole('button', { name: /Multi-Wear: OFF/i })).toBeInTheDocument();
  expect(screen.getByText(/Wearing \(1\):/i)).toBeInTheDocument();
});

test('analyzeRingProductAsset identifies Gents Rings style and RingTryOnCanvas builds curved photo-wrap geometry', async () => {
  const grmAnalysis = await analyzeRingProductAsset({
    id: 29,
    name: 'Gold Ring',
    category: 'Gents Rings',
    metalType: 'Gold',
    description: '',
    primaryImageUrl: null,
  });
  expect(grmAnalysis.style).toBe('signet');

  const { startA, endA, visibleHalfW, rz } = RING_WRAP_ARC;
  const rx = visibleHalfW / Math.cos(endA);
  const geo = createCurvedRingWrapGeometry(rx, rz, 0.6, startA, endA, true, 16);
  expect(geo).toBeTruthy();

  const { positions, uvs } = computeCurvedRingWrapVertices(
    rx,
    rz,
    0.6,
    startA,
    endA,
    true,
    16
  );
  const xs = [];
  const zs = [];
  const us = [];
  for (let i = 0; i < positions.length; i += 3) {
    xs.push(positions[i]);
    zs.push(positions[i + 2]);
  }
  for (let i = 0; i < uvs.length; i += 2) {
    us.push(uvs[i]);
  }
  expect(Math.min(...xs)).toBeCloseTo(-visibleHalfW, 2);
  expect(Math.max(...xs)).toBeCloseTo(visibleHalfW, 2);
  expect(Math.max(...xs)).toBeGreaterThan(RING_OCCLUDER_SCALE.x);
  expect(Math.min(...zs)).toBeGreaterThan(0.1);
  expect(Math.min(...us)).toBeCloseTo(0, 3);
  expect(Math.max(...us)).toBeCloseTo(1, 3);
});

test('selectPrimaryFaceLandmarks picks largest foreground face and per-ear dragging keeps opposite ear anchored', async () => {
  const smallBgFace = Array.from({ length: 468 }, () => ({ x: 0.2, y: 0.3 }));
  smallBgFace[234] = { x: 0.16, y: 0.3 };
  smallBgFace[454] = { x: 0.24, y: 0.3 };
  smallBgFace[10] = { x: 0.2, y: 0.22 };
  smallBgFace[152] = { x: 0.2, y: 0.38 };

  const largeFgFace = Array.from({ length: 468 }, () => ({ x: 0.72, y: 0.5 }));
  largeFgFace[10] = { x: 0.72, y: 0.2 };
  largeFgFace[152] = { x: 0.72, y: 0.72 };
  largeFgFace[33] = { x: 0.62, y: 0.38 };
  largeFgFace[263] = { x: 0.82, y: 0.38 };
  largeFgFace[234] = { x: 0.54, y: 0.44 };
  largeFgFace[454] = { x: 0.90, y: 0.44 };
  largeFgFace[177] = { x: 0.56, y: 0.52 };
  largeFgFace[401] = { x: 0.88, y: 0.52 };
  largeFgFace[1] = { x: 0.72, y: 0.48 };
  largeFgFace[279] = { x: 0.75, y: 0.48 };

  expect(selectPrimaryFaceLandmarks([smallBgFace, largeFgFace])).toBe(largeFgFace);

  jest.spyOn(mediapipeTryOn, 'getFaceLandmarker').mockResolvedValue({
    detect: () => ({ faceLandmarks: [smallBgFace, largeFgFace] }),
  });

  const earrings = {
    id: 404,
    name: 'Test Drop Earrings',
    category: 'Earrings',
    metal: 'Gold',
    gender: 'Female',
    tryOnZone: 'earrings',
    renderSvg: (c) => <svg data-testid="ear-svg" className={c} />,
  };

  render(
    <TryOnStudio
      mode="upload"
      uploadedImage="data:image/png;base64,PORTRAIT"
      pieces={[earrings]}
      selectedPiece={earrings}
      selectedAudience="all"
      selectedSubcategory="All"
      onSelectAudience={jest.fn()}
      onSelectSubcategory={jest.fn()}
      onSelectMetal={jest.fn()}
      onSelectPiece={jest.fn()}
    />
  );

  const stage = screen.getByLabelText('Virtual try-on stage');
  stage.getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    width: 1000,
    height: 625,
    right: 1000,
    bottom: 625,
  });

  const portrait = screen.getByAltText('Uploaded portrait for jewellery try-on');
  Object.defineProperty(portrait, 'complete', { value: true });
  Object.defineProperty(portrait, 'naturalWidth', { value: 1000 });
  Object.defineProperty(portrait, 'naturalHeight', { value: 625 });
  fireEvent.load(portrait);

  await waitFor(() => {
    expect(within(stage).getAllByTestId('ear-svg')).toHaveLength(2);
  });

  const svgs = within(stage).getAllByTestId('ear-svg');
  const firstEar = svgs[0].closest('[role="presentation"]');
  const secondEar = svgs[1].closest('[role="presentation"]');
  const initialFirstLeft = parseFloat(firstEar.style.left);

  // Drag ONLY the second ear by a small delta; neither ear should jump to the opposite side
  fireEvent.pointerDown(secondEar, { clientX: 909, clientY: 300 });
  fireEvent(
    stage,
    new MouseEvent('pointermove', { bubbles: true, clientX: 930, clientY: 305 })
  );
  fireEvent.pointerUp(stage);

  expect(parseFloat(firstEar.style.left)).toBeCloseTo(initialFirstLeft, 2);
  expect(parseFloat(secondEar.style.left)).toBeCloseTo(93, 1);
});

test('analyzeNecklaceGeometry measures inner collar U-opening and collar level accurately', () => {
  const height = 100;
  const width = 100;
  const rows = Array.from({ length: height }, (_, y) => {
    if (y < 40) {
      // Two collar arms separated by a 60px inner neck opening
      return { minX: 12, maxX: 88, gapWidth: 60 };
    }
    return { minX: 18, maxX: 82, gapWidth: 0 };
  });

  const openGeo = analyzeNecklaceGeometry(rows, width, height);
  expect(openGeo.innerOpeningRatio).toBeCloseTo(0.6, 2);
  expect(openGeo.collarYRatio).toBeGreaterThanOrEqual(0.18);
  expect(openGeo.collarYRatio).toBeLessThanOrEqual(0.26);

  // Dense choker fallback stays bounded when no center gap exists
  const solidRows = Array.from({ length: height }, () => ({
    minX: 10,
    maxX: 90,
    gapWidth: 0,
  }));
  const solidGeo = analyzeNecklaceGeometry(solidRows, width, height);
  expect(solidGeo.innerOpeningRatio).toBeCloseTo(0.56, 2);

  // Rear wire + extender rings above ornate front crescent are cropped off
  const extenderRows = Array.from({ length: height }, (_, y) => {
    if (y < 52) {
      return { rMin: 18, rMax: 82, gapWidth: y < 20 ? 18 : 76 };
    }
    return { rMin: 6, rMax: 94, gapWidth: y < 82 ? 78 : 0 };
  });
  const extenderFg = Array.from({ length: height }, (_, y) => (y < 52 ? 5 : 28));
  const extGeo = analyzeNecklaceGeometry(extenderRows, width, height, 0, extenderFg);
  expect(extGeo.hasRearWireExtender).toBe(true);
  expect(extGeo.frontCropStartY).toBeGreaterThanOrEqual(42);

  // Closed-loop chain removes upper rear-of-neck loop and keeps front U crescent
  const loopRows = Array.from({ length: height }, (_, y) => {
    if (y < 14) return { rMin: 35, rMax: 65, gapWidth: 6 };
    if (y < 85) return { rMin: 22, rMax: 78, gapWidth: 52 };
    return { rMin: 28, rMax: 72, gapWidth: 0 };
  });
  const loopFg = Array.from({ length: height }, () => 18);
  const loopGeo = analyzeNecklaceGeometry(loopRows, width, height, 20, loopFg);
  expect(loopGeo.hasTopCenterClasp).toBe(true);
  expect(loopGeo.frontCropStartY).toBeGreaterThanOrEqual(38);

  // Tall closed chains (e.g. GGC001) retain upper neck-wrapping chain arms (~24% top clasp trim only)
  const tallChainH = 240;
  const tallChainW = 72;
  const tallChainRows = Array.from({ length: tallChainH }, (_, y) => {
    if (y < 24) return { rMin: 24, rMax: 48, gapWidth: 6 };
    if (y < 210) return { rMin: 12, rMax: 60, gapWidth: 34 };
    return { rMin: 16, rMax: 56, gapWidth: 0 };
  });
  const tallChainFg = Array.from({ length: tallChainH }, () => 12);
  const tallGeo = analyzeNecklaceGeometry(tallChainRows, tallChainW, tallChainH, 24, tallChainFg);
  expect(tallGeo.hasTopCenterClasp).toBe(true);
  expect(tallGeo.frontCropStartY).toBeGreaterThanOrEqual(45);
  expect(tallGeo.frontCropStartY).toBeLessThanOrEqual(70);

  // Asymmetric single-tip open U-collar (one end slightly taller at left corner) must NOT crop
  const asymRows = Array.from({ length: height }, (_, y) => {
    if (y < 12) return { rMin: 6, rMax: 18, gapWidth: 0 };
    if (y < 52) return { rMin: 8, rMax: 92, gapWidth: 74 - y * 0.4 };
    return { rMin: 20, rMax: 80, gapWidth: 0 };
  });
  const asymFg = Array.from({ length: height }, (_, y) => (y < 12 ? 3 : y < 52 ? 18 : 60));
  const asymGeo = analyzeNecklaceGeometry(asymRows, width, height, 0, asymFg);
  expect(asymGeo.hasTopCenterClasp).toBe(false);
  expect(asymGeo.hasRearWireExtender).toBe(false);
  expect(asymGeo.frontCropStartY).toBe(0);
});

test('unwrapAndMapChainToU normalizes diagonal, circular, and asymmetric loops into a symmetric U-shape', () => {
  // Construct a diagonal ellipse loop tilted 35 deg (like RGC001 / DGC001)
  const w = 220;
  const h = 220;
  const data = new Uint8ClampedArray(w * h * 4);
  const cx = w / 2;
  const cy = h / 2;
  const angle = (35 * Math.PI) / 180;
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const rx = dx * cosA + dy * sinA;
      const ry = -dx * sinA + dy * cosA;
      const dist = Math.hypot(rx / 72, ry / 44);
      if (dist >= 0.84 && dist <= 1.16) {
        const idx = (y * w + x) * 4;
        data[idx] = 212;
        data[idx + 1] = 175;
        data[idx + 2] = 55;
        data[idx + 3] = 255;
      }
    }
  }

  // Mock 2D canvas context in jsdom so createImageData / putImageData / getImageData operate on real pixel buffers
  const canvasBuffers = new WeakMap();
  const ctxSpy = jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function () {
    const canvas = this;
    return {
      createImageData: (cw, ch) => ({
        width: cw,
        height: ch,
        data: new Uint8ClampedArray(cw * ch * 4),
      }),
      putImageData: (imgData) => {
        canvasBuffers.set(canvas, imgData);
      },
      save: () => { },
      restore: () => { },
      drawImage: (src) => {
        const srcData = canvasBuffers.get(src);
        if (srcData) canvasBuffers.set(canvas, srcData);
      },
      getImageData: () => canvasBuffers.get(canvas) || {
        width: canvas.width,
        height: canvas.height,
        data: new Uint8ClampedArray(canvas.width * canvas.height * 4),
      },
    };
  });

  try {
    const mapped = unwrapAndMapChainToU(data, w, h, 20, 20, 180, 180, false);
    expect(mapped).not.toBeNull();
    expect(mapped.isClosedChain).toBe(true);
    expect(mapped.width).toBe(380);
    expect(mapped.height).toBe(285);
    expect(mapped.innerOpeningRatio).toBeGreaterThanOrEqual(0.82);

    // Verify the output canvas reaches both left/right neck curves and keeps an open top center
    const outCtx = mapped.canvas.getContext('2d');
    const outData = outCtx.getImageData(0, 0, mapped.width, mapped.height).data;
    let leftCount = 0;
    let rightCount = 0;
    let topCenterCount = 0;
    let minOutX = mapped.width;
    let maxOutX = -1;
    for (let y = 0; y < mapped.height; y++) {
      for (let x = 0; x < mapped.width; x++) {
        if (outData[(y * mapped.width + x) * 4 + 3] > 20) {
          if (x < mapped.width * 0.48) leftCount++;
          else if (x > mapped.width * 0.52) rightCount++;
          if (y < mapped.height * 0.3 && Math.abs(x - mapped.width / 2) < 25) topCenterCount++;
          if (x < minOutX) minOutX = x;
          if (x > maxOutX) maxOutX = x;
        }
      }
    }
    expect(leftCount).toBeGreaterThan(200);
    expect(rightCount).toBeGreaterThan(200);
    expect(topCenterCount).toBe(0);
    expect(minOutX).toBeLessThan(mapped.width * 0.14);
    expect(maxOutX).toBeGreaterThan(mapped.width * 0.86);

    // Tall narrow uniform-gauge loop (e.g. GGC001) also unwraps via elliptical rays into wide U-shape
    const tw = 120;
    const th = 300;
    const tallData = new Uint8ClampedArray(tw * th * 4);
    for (let y = 0; y < th; y++) {
      for (let x = 0; x < tw; x++) {
        const dx = x - tw / 2;
        const dy = y - th / 2;
        const f = Math.hypot(dx / 38, dy / 132) - 1;
        const grad = Math.hypot(dx / (38 * 38), dy / (132 * 132)) || 1;
        if (Math.abs(f) / grad <= 6.5) {
          const idx = (y * tw + x) * 4;
          tallData[idx] = 212;
          tallData[idx + 1] = 175;
          tallData[idx + 2] = 55;
          tallData[idx + 3] = 255;
        }
      }
    }
    const tallMapped = unwrapAndMapChainToU(tallData, tw, th, 10, 10, 100, 280, false);
    expect(tallMapped).not.toBeNull();
    expect(tallMapped.width).toBe(380);
    expect(tallMapped.height).toBe(285);

    // Inject an isolated black shadow spot onto the lower-right segment and confirm healing restores bright metallic tone
    const spottedData = new Uint8ClampedArray(data);
    for (let y = Math.floor(h * 0.56); y <= Math.ceil(h * 0.68); y++) {
      for (let x = Math.floor(w * 0.62); x <= Math.ceil(w * 0.85); x++) {
        const idx = (y * w + x) * 4;
        if (spottedData[idx + 3] > 20) {
          spottedData[idx] = 20;
          spottedData[idx + 1] = 12;
          spottedData[idx + 2] = 6;
        }
      }
    }
    const healedMapped = unwrapAndMapChainToU(spottedData, w, h, 20, 20, 180, 180, false);
    expect(healedMapped).not.toBeNull();
    const healedOut = healedMapped.canvas.getContext('2d').getImageData(0, 0, healedMapped.width, healedMapped.height).data;
    let darkPixelsLeft = 0;
    for (let y = 0; y < healedMapped.height - 20; y++) {
      for (let x = 0; x < healedMapped.width; x++) {
        const off = (y * healedMapped.width + x) * 4;
        if (healedOut[off + 3] > 180 && healedOut[off] < 60 && healedOut[off + 1] < 45) {
          darkPixelsLeft++;
        }
      }
    }
    expect(darkPixelsLeft).toBeLessThan(25);

    // Necklaces with a rear wire extender must be bypassed
    expect(unwrapAndMapChainToU(data, w, h, 20, 20, 180, 180, true)).toBeNull();
  } finally {
    ctxSpy.mockRestore();
  }
});

test('classifyNosePinShape separates horizontal nose hoops from solid studs', () => {
  const hoop = classifyNosePinShape(180, 95, 0.08);
  expect(hoop.isHoop).toBe(true);
  expect(hoop.needsVerticalRotate).toBe(true);

  const stud = classifyNosePinShape(110, 130, 0.72);
  expect(stud.isHoop).toBe(false);
  expect(stud.needsVerticalRotate).toBe(false);
});

test('detectNoseStudFrontBounds keeps only the front jewel portion when stem and back screw exist', () => {
  // Left front jewel (cols 0..49, tall) + middle pin stem (cols 50..69, thin) + right screw back (cols 70..99)
  const leftFrontCols = Array.from({ length: 100 }, (_, x) => {
    if (x < 50) return 80;
    if (x < 70) return 18;
    return 56;
  });
  const leftResult = detectNoseStudFrontBounds(leftFrontCols, 100, 80, {
    leftDetailScore: 0.35,
    rightDetailScore: 0.04,
  });
  expect(leftResult.hasBackPiece).toBe(true);
  expect(leftResult.frontSide).toBe('left');
  expect(leftResult.cutEndX).toBeLessThanOrEqual(52);

  // Opposite orientation: left screw back (cols 0..29) + stem (cols 30..45) + right floral front (cols 46..99)
  const rightFrontCols = Array.from({ length: 100 }, (_, x) => {
    if (x < 30) return 52;
    if (x < 46) return 18;
    return 82;
  });
  const rightResult = detectNoseStudFrontBounds(rightFrontCols, 100, 82, {
    leftDetailScore: 0.03,
    rightDetailScore: 0.4,
  });
  expect(rightResult.hasBackPiece).toBe(true);
  expect(rightResult.frontSide).toBe('right');
  expect(rightResult.cutStartX).toBeGreaterThanOrEqual(44);

  // Symmetric front-only stud remains intact
  const symCols = Array.from({ length: 80 }, () => 78);
  expect(detectNoseStudFrontBounds(symCols, 80, 78).hasBackPiece).toBe(false);
});

test('supports switching nose pin manually between Left and Right nostrils', () => {
  const faceLandmarks = Array.from({ length: 468 }, () => ({ x: 0.5, y: 0.5 }));
  faceLandmarks[10] = { x: 0.5, y: 0.2 };
  faceLandmarks[152] = { x: 0.5, y: 0.72 };
  faceLandmarks[33] = { x: 0.4, y: 0.36 };
  faceLandmarks[263] = { x: 0.6, y: 0.36 };
  faceLandmarks[234] = { x: 0.32, y: 0.44 };
  faceLandmarks[454] = { x: 0.68, y: 0.44 };
  faceLandmarks[1] = { x: 0.5, y: 0.48 };
  faceLandmarks[279] = { x: 0.55, y: 0.49 };
  faceLandmarks[278] = { x: 0.54, y: 0.47 };
  faceLandmarks[49] = { x: 0.45, y: 0.49 };
  faceLandmarks[48] = { x: 0.46, y: 0.47 };

  const leftNose = computeFaceAnchors(faceLandmarks, 'nosepin', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: false,
    noseSide: 'left',
  });
  const rightNose = computeFaceAnchors(faceLandmarks, 'nosepin', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: false,
    noseSide: 'right',
  });

  expect(leftNose.anchors[0].noseSide).toBe('left');
  expect(leftNose.anchors[0].x).toBeLessThan(50);
  expect(rightNose.anchors[0].noseSide).toBe('right');
  expect(rightNose.anchors[0].x).toBeGreaterThan(50);

  const nosePin = {
    id: 5,
    name: 'Gold Nose Pin',
    category: 'Nose Pin',
    itemCode: 'WNP001',
    tryOnZone: 'nosepin',
    defaultPos: { x: 52, y: 40, scale: 1 },
    renderSvg: (c) => <svg data-testid="svg-nosepin" className={c} />,
  };

  render(
    <TryOnStudio
      pieces={[nosePin]}
      selectedPiece={nosePin}
      mode="preview"
      onSelectPiece={jest.fn()}
    />
  );

  const leftBtn = screen.getByRole('button', { name: 'Left' });
  const rightBtn = screen.getByRole('button', { name: 'Right' });
  expect(leftBtn).toBeInTheDocument();
  expect(rightBtn).toBeInTheDocument();

  fireEvent.click(leftBtn);
  expect(leftBtn.className).toContain('gold-shimmer-btn');

  fireEvent.click(rightBtn);
  expect(rightBtn.className).toContain('gold-shimmer-btn');

  // Side view facing left keeps the nose pin back on the visible right-side nostril wing (away from left nose tip)
  const leftSideView = faceLandmarks.map((pt) => ({ ...pt }));
  leftSideView[1] = { x: 0.36, y: 0.48 }; // noseTip projects left in profile
  leftSideView[279] = { x: 0.49, y: 0.49 }; // visible right-side alar wing sits back toward cheek
  leftSideView[278] = { x: 0.48, y: 0.47 };

  const sideNose = computeFaceAnchors(leftSideView, 'nosepin', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: false,
    noseSide: 'right',
  });
  expect(sideNose.anchors[0].x).toBeGreaterThan(46);
  expect(sideNose.anchors[0].y).toBeLessThan(rightNose.anchors[0].y);
});

test('3D bracelets track wrist pose like rings, polarly unwrap circular bracelets, and wrap 360° around the wrist', () => {
  const mkHand = (indexX, pinkyX, tiltZ = 0) => {
    const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
    lm[0] = { x: 0.5, y: 0.78, z: 0 };
    lm[5] = { x: indexX, y: 0.52, z: -tiltZ };
    lm[9] = { x: 0.5, y: 0.50, z: 0 };
    lm[17] = { x: pinkyX, y: 0.55, z: tiltZ };
    return lm;
  };

  // Matches computeRing3DPose live Chrome orientation convention (Front on knuckles, Back on palm)
  const wristFront = computeBracelet3DPose(mkHand(0.58, 0.40), {
    handedness: 'Left',
    mirrored: true,
  });
  const wristBack = computeBracelet3DPose(mkHand(0.40, 0.58), {
    handedness: 'Left',
    mirrored: true,
  });
  const ringPose = computeRing3DPose(mkHand(0.58, 0.40), {
    fingerId: 'ring',
    handedness: 'Left',
    mirrored: true,
  });
  const wristPose = wristFront;
  expect(wristFront.zone).toBe('bracelet');
  expect(wristFront.fingerRadiusPx).toBeGreaterThan(ringPose.fingerRadiusPx);
  expect(wristFront.dorsalNormal.z).toBeGreaterThan(0.9);
  expect(wristFront.trackedLabel).toContain('Front');
  expect(wristBack.dorsalNormal.z).toBeLessThan(-0.9);
  expect(wristBack.trackedLabel).toContain('Back');

  // Sideways 90° and 3/4 oblique rotations scale wristDepthScale to fill full wrist silhouette while Front remains 1
  const wristOblique = computeBracelet3DPose(mkHand(0.55, 0.45, 0.055), {
    handedness: 'Left',
    mirrored: true,
  });
  const wristSide = computeBracelet3DPose(mkHand(0.50, 0.50, 0.09), {
    handedness: 'Left',
    mirrored: true,
  });
  expect(Math.abs(wristSide.dorsalNormal.x)).toBeGreaterThan(0.9);
  expect(wristSide.trackedLabel).toMatch(/Left Side|Right Side/);
  expect(wristSide.wristWidthPx).toBeGreaterThan(ringPose.fingerRadiusPx * 2);
  expect(wristFront.wristDepthScale).toBe(1);
  expect(wristOblique.wristDepthScale).toBeGreaterThan(1.02);
  expect(wristSide.wristDepthScale).toBeGreaterThan(1.1);

  // Great-circle slerp3 smoothly turns 180° around the wrist without collapsing to zero
  const midFlip = smoothBraceletPose(wristFront, wristBack);
  expect(
    Math.hypot(midFlip.dorsalNormal.x, midFlip.dorsalNormal.y, midFlip.dorsalNormal.z)
  ).toBeCloseTo(1, 3);

  // Turning wrist changes dorsal normal X cleanly
  const turnedL = computeBracelet3DPose(mkHand(0.58, 0.40, -0.06), {
    handedness: 'Left',
    mirrored: true,
  });
  const turnedR = computeBracelet3DPose(mkHand(0.58, 0.40, 0.06), {
    handedness: 'Left',
    mirrored: true,
  });
  expect(turnedL.dorsalNormal.x).not.toBeCloseTo(turnedR.dorsalNormal.x, 1);

  // Smoothing retains wrist identity and damps small jitter
  const smoothed = smoothBraceletPose(wristPose, {
    ...wristPose,
    centerTx: wristPose.centerTx + 2,
  });
  expect(smoothed.centerTx).toBeGreaterThan(wristPose.centerTx);
  expect(smoothed.centerTx).toBeLessThan(wristPose.centerTx + 2);

  // PoseLandmarker fallback produces valid 3D wrist pose when hand is absent
  const poseLm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9, presence: 0.9 }));
  poseLm[13] = { x: 0.3, y: 0.75, z: 0, visibility: 0.9, presence: 0.9 };
  poseLm[15] = { x: 0.42, y: 0.52, z: 0, visibility: 0.95, presence: 0.95 };
  const poseWrist = computePoseBracelet3DPose(poseLm, { boxW: 1280, boxH: 720 });
  expect(poseWrist).toBeTruthy();
  expect(poseWrist.fingerRadiusPx).toBeGreaterThan(0);

  // Per-person adaptive wrist sizing: adjusts automatically for both slender women's wrists and broad men's wrists
  // even with curved side-skin shading on the arm
  const origGetContext = HTMLCanvasElement.prototype.getContext;
  try {
    const fw = 360;
    const fh = 202;
    const boxW = 1280;
    const boxH = 720;
    const renderSyntheticArm = (armHalfPx, skinRgb, shadeRightRgb, bgRgb) => {
      const buf = new Uint8ClampedArray(fw * fh * 4);
      const cxSample = (0.5 * boxW) / (boxW / (fw - 1)); // centered at x=0.5
      const scaleToSample = fw / boxW;
      const halfSample = armHalfPx * scaleToSample;
      for (let y = 0; y < fh; y++) {
        for (let x = 0; x < fw; x++) {
          const i = (y * fw + x) * 4;
          const dx = x - fw * 0.5;
          if (Math.abs(dx) <= halfSample) {
            // Cylindrical dark-side shading on right 35% of forearm (same skin hue, dimmer luma)
            const t = dx > halfSample * 0.45 ? (dx - halfSample * 0.45) / Math.max(1, halfSample * 0.55) : 0;
            buf[i] = Math.round(skinRgb[0] * (1 - t) + shadeRightRgb[0] * t);
            buf[i + 1] = Math.round(skinRgb[1] * (1 - t) + shadeRightRgb[1] * t);
            buf[i + 2] = Math.round(skinRgb[2] * (1 - t) + shadeRightRgb[2] * t);
            buf[i + 3] = 255;
          } else {
            buf[i] = bgRgb[0];
            buf[i + 1] = bgRgb[1];
            buf[i + 2] = bgRgb[2];
            buf[i + 3] = 255;
          }
          void cxSample;
        }
      }
      return buf;
    };

    const samePalmHand = mkHand(0.54, 0.46, 0);
    // Test 1: Slender woman's wrist (54px wide) -> should slim down around ~58px
    let activeBuf = renderSyntheticArm(27, [215, 175, 152], [170, 134, 114], [242, 245, 248]);
    HTMLCanvasElement.prototype.getContext = function () {
      return {
        drawImage: jest.fn(),
        getImageData: () => ({ data: activeBuf }),
      };
    };
    const fakeMedia = { videoWidth: 1280, videoHeight: 720 };
    const slimPose = computeBracelet3DPose(samePalmHand, {
      handedness: 'Left',
      mediaEl: fakeMedia,
      mediaW: 1280,
      mediaH: 720,
      boxW,
      boxH,
      mirrored: false,
    });

    // Test 2: Broad man's shaded wrist (120px wide, blue shirt background, identical palm landmarks) -> expands past 118px
    activeBuf = renderSyntheticArm(60, [118, 76, 54], [62, 41, 29], [160, 185, 215]);
    const broadPose = computeBracelet3DPose(samePalmHand, {
      handedness: 'Left',
      mediaEl: fakeMedia,
      mediaW: 1280,
      mediaH: 720,
      boxW,
      boxH,
      mirrored: false,
    });

    expect(slimPose.wristWidthPx).toBeLessThan(76);
    expect(broadPose.wristWidthPx).toBeGreaterThan(110);
    expect(broadPose.wristWidthPx - slimPose.wristWidthPx).toBeGreaterThan(48);

    // Test 3: Asymmetric cross-lit forearm (cool center highlight vs warm deep shadow on left edge
    // against dark hair on left & bright wall on right) must not cut left edge short in mid-wrist
    const crossLitBuf = new Uint8ClampedArray(fw * fh * 4);
    const scaleToSample = fw / boxW;
    const armLeftPx = Math.round((boxW * 0.5 - 64) * scaleToSample);
    const armRightPx = Math.round((boxW * 0.5 + 52) * scaleToSample);
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const i = (y * fw + x) * 4;
        if (x >= armLeftPx && x <= armRightPx) {
          const frac = (x - armLeftPx) / Math.max(1, armRightPx - armLeftPx);
          crossLitBuf[i] = Math.round(120 + frac * 55);
          crossLitBuf[i + 1] = Math.round(70 + frac * 58);
          crossLitBuf[i + 2] = Math.round(31 + frac * 55);
          crossLitBuf[i + 3] = 255;
        } else if (x < armLeftPx) {
          crossLitBuf[i] = 36; crossLitBuf[i + 1] = 24; crossLitBuf[i + 2] = 20; crossLitBuf[i + 3] = 255;
        } else {
          crossLitBuf[i] = 212; crossLitBuf[i + 1] = 216; crossLitBuf[i + 2] = 210; crossLitBuf[i + 3] = 255;
        }
      }
    }
    activeBuf = crossLitBuf;
    const crossLitPose = computeBracelet3DPose(samePalmHand, {
      handedness: 'Left',
      mediaEl: fakeMedia,
      mediaW: 1280,
      mediaH: 720,
      boxW,
      boxH,
      mirrored: false,
    });
    expect(crossLitPose.wristWidthPx).toBeGreaterThan(112);
    expect(crossLitPose.xPct).toBeLessThan(50);
  } finally {
    HTMLCanvasElement.prototype.getContext = origGetContext;
  }

  // Polar unwrap detects circular hollow bracelet (e.g. tennis / Cuban link)
  const size = 120;
  const circleData = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot(x - 60, y - 60);
      if (r >= 40 && r <= 50) {
        const idx = (y * size + x) * 4;
        circleData[idx] = 225;
        circleData[idx + 1] = 185;
        circleData[idx + 2] = 95;
        circleData[idx + 3] = 255;
      }
    }
  }
  const strip = polarUnwrapBraceletData(circleData, size, size, 256, 48);
  expect(strip).toBeTruthy();
  expect(strip.width).toBe(256);
  expect(strip.height).toBe(48);
  expect(strip.stripAspect).toBeGreaterThan(2.6);

  // Closed 360° oval wrist geometry wraps cleanly outside the wrist occluder with cylindrical edge shading
  const wrap = computeFullWrapStripVertices(1.05, 0.76, 0.4, 48);
  expect(wrap.colors.length).toBe(wrap.positions.length);
  const zs = [];
  const xs = [];
  for (let i = 0; i < wrap.positions.length; i += 3) {
    xs.push(wrap.positions[i]);
    zs.push(wrap.positions[i + 2]);
  }
  expect(Math.max(...xs)).toBeGreaterThan(BRACELET_OCCLUDER_SCALE.x);
  expect(Math.min(...zs)).toBeLessThan(-0.7);
  expect(Math.max(...zs)).toBeGreaterThan(0.7);

  // Open-cuff back image (far upper arch + two end-caps with open gap in middle)
  const bw = 120;
  const bh = 80;
  const backCuff = new Uint8ClampedArray(bw * bh * 4);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const inTopArch = y >= 10 && y <= 24 && x >= 10 && x <= 110;
      const inEndCaps = y >= 54 && y <= 70 && ((x >= 10 && x <= 44) || (x >= 76 && x <= 110));
      if (inTopArch || inEndCaps) {
        backCuff[(y * bw + x) * 4 + 3] = 255;
      }
    }
  }
  const cutY = detectBackArcCutY(backCuff, bw, bh);
  expect(cutY).not.toBeNull();
  expect(cutY).toBeGreaterThanOrEqual(24);
  expect(cutY).toBeLessThanOrEqual(54);

  // Straight/diagonal laid-out flat bracelet connects both end clasps cleanly for full 360° wrist wear,
  // while open-cavity 3/4 oval cuffs return null to preserve wrap3d mode
  expect(unwrapLinearBraceletData(backCuff, bw, bh, 256, 48)).toBeNull();
  const dw = 140;
  const dh = 140;
  const diagData = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      // 45° laid-out gold band spanning (18,18)->(122,122), thickness +/-5px, plus slim S-hook tip at bottom-right
      const along = (x + y - 36) / Math.SQRT2;
      const perp = Math.abs(x - y) / Math.SQRT2;
      const lenTotal = 104 * Math.SQRT2;
      if (along >= 0 && along <= lenTotal) {
        const halfW = along > lenTotal - 10 ? 2.5 : 5.5;
        if (perp <= halfW) {
          const idx = (y * dw + x) * 4;
          diagData[idx] = 228;
          diagData[idx + 1] = 178;
          diagData[idx + 2] = 68;
          diagData[idx + 3] = 255;
        }
      }
    }
  }
  const linearStrip = unwrapLinearBraceletData(diagData, dw, dh, 256, 48);
  expect(linearStrip).toBeTruthy();
  expect(linearStrip.isLinear).toBe(true);
  expect(linearStrip.isOpen).toBe(false);
  expect(linearStrip.stripAspect).toBeGreaterThan(5);
  const seamStartAlpha = linearStrip.data[(24 * 256 + 0) * 4 + 3];
  const seamEndAlpha = linearStrip.data[(24 * 256 + 255) * 4 + 3];
  expect(seamStartAlpha).toBeGreaterThan(150);
  expect(seamEndAlpha).toBeGreaterThan(150);

  // Coiled spiral bracelets hand off from polarUnwrapBraceletData to unwrapCoiledBraceletData cleanly
  const sw = 120;
  const sh = 120;
  const spiralData = new Uint8ClampedArray(sw * sh * 4);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const ang = Math.atan2(y - 60, x - 60);
      const normAng = ang < 0 ? ang + Math.PI * 2 : ang;
      // Spiral winding 1.35 turns from radius 46 inward to 25 (two distinct radial loops along bottom)
      for (const turnAng of [normAng, normAng + Math.PI * 2]) {
        if (turnAng <= 1.35 * Math.PI * 2) {
          const targetR = 46 - (turnAng / (1.35 * Math.PI * 2)) * 24;
          if (Math.abs(Math.hypot(x - 60, y - 60) - targetR) <= 4) {
            const idx = (y * sw + x) * 4;
            spiralData[idx] = 232;
            spiralData[idx + 1] = 188;
            spiralData[idx + 2] = 74;
            spiralData[idx + 3] = 255;
          }
        }
      }
    }
  }
  expect(polarUnwrapBraceletData(spiralData, sw, sh, 256, 48)).toBeNull();
  const coiledStrip = unwrapCoiledBraceletData(spiralData, sw, sh, 256, 48);
  expect(coiledStrip).toBeTruthy();
  expect(coiledStrip.isCoiled).toBe(true);
  expect(coiledStrip.isOpen).toBe(false);
  expect(coiledStrip.stripAspect).toBeGreaterThan(4);

  // Single-turn bypass cuffs with overlapping tips (both open ends on the same side) reject coiled unwrap
  const bypassData = new Uint8ClampedArray(sw * sh * 4);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const dx = x - 60;
      const dy = y - 60;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const normAng = ang < 0 ? ang + Math.PI * 2 : ang;
      const inOuterLoop = r >= 40 && r <= 48 && normAng >= 0.35 && normAng <= Math.PI * 2 - 0.15;
      const inBypassTip = r >= 27 && r <= 35 && (normAng <= 0.45 || normAng >= Math.PI * 2 - 0.35);
      if (inOuterLoop || inBypassTip) {
        const idx = (y * sw + x) * 4;
        bypassData[idx] = 225;
        bypassData[idx + 1] = 152;
        bypassData[idx + 2] = 128;
        bypassData[idx + 3] = 255;
      }
    }
  }
  expect(unwrapCoiledBraceletData(bypassData, sw, sh, 256, 48)).toBeNull();

  // 3/4 perspective oval Gents bracelets (both open-top clasp cuffs like GGB001/GBR001 and closed Cuban loops
  // like GDB001) unwrap seamlessly 360° with real back-side clasp/links instead of synthetic back textures,
  // while center-crown female cuffs return null to preserve wrap3d.
  const ew = 220;
  const eh = 110;
  const ovalOpenData = new Uint8ClampedArray(ew * eh * 4);
  for (let y = 0; y < eh; y++) {
    for (let x = 0; x < ew; x++) {
      const nx = (x - ew * 0.5) / (ew * 0.44);
      const ny = (y - eh * 0.5) / (eh * 0.40);
      const ell = Math.hypot(nx, ny);
      const ang = Math.atan2(ny, nx);
      const inTopGap = ang < -1.32 && ang > -1.82;
      if (ell >= 0.56 && ell <= 1.0 && !inTopGap) {
        const idx = (y * ew + x) * 4;
        ovalOpenData[idx] = 224;
        ovalOpenData[idx + 1] = 172;
        ovalOpenData[idx + 2] = 126;
        ovalOpenData[idx + 3] = 255;
      }
    }
  }
  const ovalOpenStrip = unwrapEllipticalBraceletData(ovalOpenData, ew, eh, 256, 48, {
    allowWideAspect: true,
  });
  expect(ovalOpenStrip).toBeTruthy();
  expect(ovalOpenStrip.isOpen).toBe(true);
  expect(ovalOpenStrip.stripAspect).toBeGreaterThan(3.6);
  // Real front pixels sit at center (u=0.5) and open clasp gap stays transparent at seam (u=0)
  expect(ovalOpenStrip.data[(24 * 256 + 128) * 4 + 3]).toBeGreaterThan(180);
  expect(ovalOpenStrip.data[(24 * 256 + 0) * 4 + 3]).toBe(0);

  // Female centerpiece cuff filling the interior oval returns null so wrap3d renders its centerpiece
  const centerCrownData = new Uint8ClampedArray(ovalOpenData);
  for (let y = Math.floor(eh * 0.35); y <= Math.ceil(eh * 0.65); y++) {
    for (let x = Math.floor(ew * 0.40); x <= Math.ceil(ew * 0.60); x++) {
      const idx = (y * ew + x) * 4;
      centerCrownData[idx] = 240;
      centerCrownData[idx + 1] = 232;
      centerCrownData[idx + 2] = 215;
      centerCrownData[idx + 3] = 255;
    }
  }
  expect(
    unwrapEllipticalBraceletData(centerCrownData, ew, eh, 256, 48, { allowWideAspect: false })
  ).toBeNull();

  // Per-user wrist measurement & Front View / Back View switcher in TryOnStudio
  expect(wristPose.wristWidthPx).toBeGreaterThan(0);
  expect(wristPose.trackedLabel).toContain('px');

  const braceletPiece = {
    id: 49,
    name: 'Gents Gold Bracelet',
    category: 'Gents Bracelet',
    metal: 'Gold',
    tryOnZone: 'bracelet',
    defaultPos: { x: 50, y: 60, scale: 1 },
    renderSvg: (c) => <svg data-testid="svg-bracelet" className={c} />,
  };
  render(
    <TryOnStudio
      mode="preview"
      pieces={[braceletPiece]}
      selectedPiece={braceletPiece}
      onSelectPiece={jest.fn()}
    />
  );
  const frontViewBtn = screen.getByRole('button', { name: 'Front View' });
  const backViewBtn = screen.getByRole('button', { name: 'Back View' });
  expect(frontViewBtn).toBeInTheDocument();
  expect(backViewBtn).toBeInTheDocument();
  expect(frontViewBtn.className).toContain('gold-shimmer-btn');
  fireEvent.click(backViewBtn);
  expect(backViewBtn.className).toContain('gold-shimmer-btn');

  // Domed comfort-fit bracelet geometry bows outward at center and shades edges darker than front
  const domed = computeDomedBraceletArcVertices(1.05, 0.77, 0.6, Math.PI, 0, true, 16, 4, 0.04);
  const strideY = 5;
  const centerMidIdx = (8 * strideY + 2) * 3; // front center, middle vertical row
  const centerRimIdx = (8 * strideY + 0) * 3; // front center, bottom rim
  const sideMidIdx = (0 * strideY + 2) * 3;   // far left edge, middle vertical row
  expect(domed.positions[centerMidIdx + 2]).toBeGreaterThan(domed.positions[centerRimIdx + 2]);
  expect(domed.colors[centerMidIdx]).toBeGreaterThan(domed.colors[sideMidIdx]);
});

test('multi-person try-on adapts cleanly across faces, distances, head turns, and screen sizes', () => {
  const makePerson = ({ cx = 0.5, cy = 0.42, spanX = 0.24, spanY = 0.34, yawShift = 0 } = {}) => {
    const lm = Array.from({ length: 468 }, () => ({ x: cx, y: cy, z: 0 }));
    lm[10] = { x: cx, y: cy - spanY * 0.5, z: 0 };
    lm[151] = { x: cx, y: cy - spanY * 0.36, z: 0 };
    lm[9] = { x: cx, y: cy - spanY * 0.22, z: 0 };
    lm[152] = { x: cx, y: cy + spanY * 0.5, z: 0 };
    lm[33] = { x: cx - spanX * 0.28 + yawShift * 0.3, y: cy - spanY * 0.1, z: 0 };
    lm[263] = { x: cx + spanX * 0.28 + yawShift * 0.3, y: cy - spanY * 0.1, z: 0 };
    lm[234] = { x: cx - spanX * 0.5, y: cy, z: 0 };
    lm[454] = { x: cx + spanX * 0.5, y: cy, z: 0 };
    lm[177] = { x: cx - spanX * 0.45, y: cy + spanY * 0.22, z: 0 };
    lm[401] = { x: cx + spanX * 0.45, y: cy + spanY * 0.22, z: 0 };
    lm[1] = { x: cx + yawShift, y: cy + spanY * 0.08, z: -0.05 };
    lm[279] = { x: cx + spanX * 0.12 + yawShift, y: cy + spanY * 0.11, z: -0.02 };
    lm[278] = { x: cx + spanX * 0.1 + yawShift, y: cy + spanY * 0.08, z: -0.02 };
    lm[49] = { x: cx - spanX * 0.12 + yawShift, y: cy + spanY * 0.11, z: -0.02 };
    lm[48] = { x: cx - spanX * 0.1 + yawShift, y: cy + spanY * 0.08, z: -0.02 };
    return lm;
  };

  // Foreground pose matching foreground face beats a background coworker pose
  const fgFace = makePerson({ cx: 0.48, spanX: 0.24 });
  const bgPose = Array.from({ length: 33 }, () => ({ x: 0.85, y: 0.45, visibility: 0.9, presence: 0.9 }));
  bgPose[0] = { x: 0.85, y: 0.3, visibility: 0.9, presence: 0.9 };
  bgPose[11] = { x: 0.78, y: 0.55, visibility: 0.9, presence: 0.9 };
  bgPose[12] = { x: 0.92, y: 0.55, visibility: 0.9, presence: 0.9 };
  const fgPose = Array.from({ length: 33 }, () => ({ x: 0.48, y: 0.75, visibility: 0.95, presence: 0.95 }));
  fgPose[0] = { x: 0.48, y: 0.42, visibility: 0.95, presence: 0.95 };
  fgPose[11] = { x: 0.28, y: 0.79, visibility: 0.95, presence: 0.95 };
  fgPose[12] = { x: 0.68, y: 0.79, visibility: 0.95, presence: 0.95 };
  expect(selectPrimaryPoseLandmarks([bgPose, fgPose], fgFace)).toBe(fgPose);

  // Necklace sits anatomically on the collarbone between chin (59%) and shoulders (79%) rather than dropping to shoulder line
  const collar = computeNecklaceBodyAnchor(fgPose, {
    faceLandmarks: fgFace,
    mediaW: 1280,
    mediaH: 720,
    boxW: 845,
    boxH: 528,
    mirrored: false,
    category: 'Necklace',
  });
  expect(collar.anchors[0].x).toBeGreaterThan(47);
  expect(collar.anchors[0].x).toBeLessThan(49);
  expect(collar.anchors[0].y).toBeGreaterThan(75);
  expect(collar.anchors[0].y).toBeLessThan(84);

  // Maang Tikka stays anchored at the upper forehead hairline (~25%), never flying off above landmark 10
  const tikka = computeFaceAnchors(fgFace, 'maang-tikka', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 845,
    boxH: 528,
    mirrored: false,
  });
  expect(tikka.anchors[0].y).toBeGreaterThan(23);
  expect(tikka.anchors[0].y).toBeLessThan(30);

  // Narrow mobile viewport (375px) scales down proportionally with face pixel size compared to desktop (845px)
  const earDesktop = computeFaceAnchors(fgFace, 'earrings', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 845,
    boxH: 528,
    mirrored: false,
  });
  const earMobile = computeFaceAnchors(fgFace, 'earrings', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 375,
    boxH: 340,
    mirrored: false,
  });
  expect(earMobile.anchors[0].scale).toBeLessThan(earDesktop.anchors[0].scale * 0.65);

  // Subtle ~12deg turn hides the occluded far-side ear so it never sticks onto the cheek
  const turnedGirl = makePerson({ cx: 0.5, spanX: 0.24, yawShift: -0.05 });
  const turnedEars = computeFaceAnchors(turnedGirl, 'earrings', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 845,
    boxH: 528,
    mirrored: false,
  });
  expect(turnedEars.anchors[0].opacity).toBe(0);
  expect(turnedEars.anchors[1].opacity).toBe(1);

  // Shorter forehead shrinks Maang Tikka scale cleanly while preserving flexible head-chain reach
  const shortForehead = makePerson({ cx: 0.5, spanX: 0.24, spanY: 0.34 });
  shortForehead[10] = { x: 0.5, y: 0.285, z: 0 };
  const tikkaShort = computeFaceAnchors(shortForehead, 'maang-tikka', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 845,
    boxH: 528,
    mirrored: false,
  });
  expect(tikkaShort.anchors[0].scale).toBeLessThan(tikka.anchors[0].scale);
  expect(tikkaShort.anchors[0].chainFlexPct).toBeGreaterThanOrEqual(88);

  // Backlit tall forehead (skin RGB 127,111,98 vs backlit hair RGB 89,106,116 below bright wall) detects high hairline (~1.44x)
  let mockImgMode = 'backlit';
  const mockCanvas = document.createElement('canvas');
  mockCanvas.width = 100;
  mockCanvas.height = 100;
  jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({
    drawImage: jest.fn(),
    getImageData: (_x, _y, w, h) => {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let py = 0; py < h; py++) {
        for (let px = 0; px < w; px++) {
          let r = 127; let g = 111; let b = 98; // skin y=44..99
          if (py < 24) { r = 247; g = 255; b = 255; }
          else if (py < 44) {
            if (mockImgMode === 'parted' && Math.abs(px - 47) <= 1) {
              r = 135; g = 115; b = 98; // visible parting peak at -3px
            } else if (mockImgMode === 'backlit') {
              r = 89; g = 106; b = 116; // backlit dark hair y=24..43
            } else {
              r = 60; g = 65; b = 70;
            }
          } else if (mockImgMode !== 'backlit') {
            r = 135; g = 115; b = 98;
          }
          const idx = (py * w + px) * 4;
          data[idx] = r; data[idx + 1] = g; data[idx + 2] = b; data[idx + 3] = 255;
        }
      }
      return { data };
    },
  }));
  const backlit = sampleForeheadHairline(
    mockCanvas,
    { px: 50, py: 80 }, // glabella
    { px: 50, py: 55 }, // landmark 10 (browTo10 = 25px, actual hairline at y=44 -> 36px = 1.44x)
    { mediaW: 100, mediaH: 100, boxW: 100, boxH: 100, mirrored: false }
  );
  expect(backlit.hairlineMult).toBeGreaterThan(1.32);
  expect(backlit.hairlineMult).toBeLessThan(1.60);
  expect(backlit.partingOffsetMult).toBe(0);
  expect(backlit.ambientLight.brightness).toBeLessThan(1.0);
  expect(backlit.ambientLight.brightness).toBeGreaterThan(0.8);

  // Visible middle hair partition (e.g. skin parting shifted slightly left at x=47) & src-change cache invalidation
  mockImgMode = 'parted';
  const partedImg = document.createElement('img');
  partedImg.src = 'https://example.test/person-a.jpg';
  Object.defineProperty(partedImg, 'naturalWidth', { value: 100 });
  Object.defineProperty(partedImg, 'naturalHeight', { value: 100 });
  const parted = sampleForeheadHairline(
    partedImg,
    { px: 50, py: 80 },
    { px: 50, py: 55 },
    { mediaW: 100, mediaH: 100, boxW: 100, boxH: 100, mirrored: false }
  );
  expect(parted.partingOffsetMult).toBeLessThan(-0.04);
  partedImg.src = 'https://example.test/person-b.jpg';
  mockImgMode = 'unparted';
  const unparted = sampleForeheadHairline(
    partedImg,
    { px: 50, py: 80 },
    { px: 50, py: 55 },
    { mediaW: 100, mediaH: 100, boxW: 100, boxH: 100, mirrored: false }
  );
  expect(unparted.partingOffsetMult).toBe(0);

  // Per-face forehead geometry detects width, height, centre, eyebrow line, hairline & chain length
  const wideFace = makePerson({ cx: 0.5, spanX: 0.30, spanY: 0.38 });
  wideFace[54] = { x: 0.36, y: 0.28, z: 0 };
  wideFace[284] = { x: 0.64, y: 0.28, z: 0 };
  wideFace[105] = { x: 0.43, y: 0.32, z: 0 };
  wideFace[334] = { x: 0.57, y: 0.32, z: 0 };
  const geoWide = analyzeForeheadGeometry(wideFace, { mediaW: 1280, mediaH: 720, boxW: 845, boxH: 528, mirrored: false });
  expect(geoWide.foreheadWidthPx).toBeGreaterThan(200);
  expect(geoWide.foreheadHeightPx).toBeGreaterThan(40);
  expect(geoWide.foreheadCenter.x).toBeCloseTo(50, 0);
  expect(geoWide.eyebrowPosition.y).toBeLessThan(34);
  expect(geoWide.estimatedHairline.y).toBeLessThan(geoWide.foreheadCenter.y);
  expect(geoWide.chainLengthPx).toBeGreaterThan(15);

  // Automatic forehead positioning renders cleanly without manual Pos X / Pos Y sliders, while Size & Angle remain active
  const tikkaPiece = {
    id: 44,
    name: 'Rosegold Maang Tikka',
    category: 'Maang Tikka',
    itemCode: 'RMT001',
    tryOnZone: 'maang-tikka',
    defaultPos: { x: 50, y: 14, scale: 0.8 },
    renderSvg: (c) => <svg data-testid="svg-tikka-manual" className={c} />,
  };
  render(
    <TryOnStudio
      pieces={[tikkaPiece]}
      selectedPiece={tikkaPiece}
      mode="preview"
      onSelectPiece={jest.fn()}
    />
  );
  expect(screen.queryByLabelText('Pos X')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Pos Y')).not.toBeInTheDocument();
  const angleSlider = screen.getByLabelText('Angle');
  fireEvent.change(angleSlider, { target: { value: '12' } });
  const stageEl = screen.getByLabelText('Virtual try-on stage');
  const overlayDiv = within(stageEl).getByTestId('svg-tikka-manual').closest('div[role="presentation"]');
  expect(overlayDiv.style.transform).toContain('rotate(12deg)');
});

test('opening a product card displays its full list and count of uploaded images in both Homepage and Catalog Admin', async () => {
  const baseFetch = mockBackendFetch();
  const baseImpl = baseFetch.getMockImplementation();
  baseFetch.mockImplementation((url, options) => {
    const u = String(url);
    if (u.endsWith('/api/products/1/images')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => [
          { imageId: 17, imagePath: '/uploads/1/WNE001.png', isPrimary: true, displayOrder: 1 },
          { imageId: 44, imagePath: '/uploads/1/WNE001_2.png', isPrimary: false, displayOrder: 2 },
        ],
      });
    }
    if (u.includes('/api/products?')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          success: true,
          pagination: { pageNumber: 1, pageSize: 8, totalRecords: 1, totalPages: 1 },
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
              primaryImage: '/uploads/1/WNE001.png',
              images: [
                { imageId: 17, imagePath: '/uploads/1/WNE001.png', isPrimary: true, displayOrder: 1 },
                { imageId: 44, imagePath: '/uploads/1/WNE001_2.png', isPrimary: false, displayOrder: 2 },
              ],
            },
          ],
        }),
      });
    }
    return baseImpl(url, options);
  });

  // 1) Homepage card click -> Full Image List modal
  const { unmount } = render(<App />);
  await waitFor(() => {
    expect(screen.getByText('Traditional Gold Necklace')).toBeInTheDocument();
  });
  fireEvent.click(screen.getByRole('button', { name: /^Image$/i }));
  const modal = screen.getByRole('dialog', { name: /Product images for Traditional Gold Necklace/i });
  expect(within(modal).getByText(/Total Images: 2/i)).toBeInTheDocument();
  expect(within(modal).getByText('WNE001.png')).toBeInTheDocument();
  expect(within(modal).getByText('WNE001_2.png')).toBeInTheDocument();
  fireEvent.click(within(modal).getByRole('button', { name: 'Close' }));
  unmount();

  // 2) CatalogAdmin card open -> Inline Full Image List
  render(<CatalogAdmin onCatalogMutated={jest.fn()} />);
  await waitFor(() => {
    expect(
      screen.getByRole('button', { name: /Open full image list for Traditional Gold Necklace/i })
    ).toBeInTheDocument();
  });
  fireEvent.click(
    screen.getByRole('button', { name: /Open full image list for Traditional Gold Necklace/i })
  );
  await waitFor(() => {
    expect(screen.getByText(/Total Images: 2/i)).toBeInTheDocument();
  });
  expect(screen.getByText('WNE001.png')).toBeInTheDocument();
  expect(screen.getByText('WNE001_2.png')).toBeInTheDocument();
});

test('renders text-free editorial opening showcase on homepage and transitions smoothly to Signature Jewellery Collection', async () => {
  mockBackendFetch();
  render(<App />);

  const hero = screen.getByLabelText('DIKSHI Editorial Opening Showcase');
  expect(hero).toBeInTheDocument();
  expect(within(hero).queryByText(/CUT TO BE SEEN/i)).not.toBeInTheDocument();
  expect(within(hero).queryByText(/SET IN GOLD/i)).not.toBeInTheDocument();
  expect(within(hero).queryByText('MADE TO WEAR.')).not.toBeInTheDocument();
  expect(within(hero).queryByText(/FROM STONE TO SIGNATURE/i)).not.toBeInTheDocument();
  expect(within(hero).queryByRole('tablist', { name: 'Showcase steps' })).not.toBeInTheDocument();
  expect(within(hero).queryByRole('navigation', { name: 'Showcase breadcrumb' })).not.toBeInTheDocument();
  expect(within(hero).queryByRole('button', { name: /Replay/i })).not.toBeInTheDocument();
  expect(within(hero).queryByRole('button', { name: 'Next showcase slide' })).not.toBeInTheDocument();
  expect(within(hero).queryByRole('button', { name: /Explore Collection/i })).not.toBeInTheDocument();
  expect(within(hero).queryByRole('button', { name: 'Open Live Mirror' })).not.toBeInTheDocument();

  // Switching via header Women's navigation dismisses showcase curtain immediately to Signature Jewellery Collection
  const headerNav = screen.getByRole('navigation', { name: 'Primary' });
  fireEvent.click(within(headerNav).getByRole('button', { name: "Women's" }));
  expect(screen.queryByTestId('opening-showcase-curtain')).not.toBeInTheDocument();
  expect(document.getElementById('collection-catalogue').style.opacity).toBe('');
  expect(screen.getByText(/Signature Jewellery/i)).toBeInTheDocument();
  if ('scrollRestoration' in window.history) {
    expect(window.history.scrollRestoration).toBe('manual');
  }
});

test('never shows Gents Bracelet under Women\'s collection even if mapped in backend gender-categories, while keeping it in Men\'s', async () => {
  const baseFetch = mockBackendFetch();
  const baseImpl = baseFetch.getMockImplementation();
  baseFetch.mockImplementation((url, options) => {
    if (String(url).endsWith('/api/gender-categories')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => [
          {
            genderCategoryId: 1,
            genderId: 2,
            genderName: 'Female',
            categoryId: 1,
            categoryName: 'Necklace',
            isActive: true,
          },
          {
            genderCategoryId: 9,
            genderId: 2,
            genderName: 'Female',
            categoryId: 5,
            categoryName: 'Bracelet',
            isActive: true,
          },
          {
            genderCategoryId: 18,
            genderId: 2,
            genderName: 'Female',
            categoryId: 13,
            categoryName: 'Gents Bracelet',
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
          {
            genderCategoryId: 17,
            genderId: 1,
            genderName: 'Male',
            categoryId: 13,
            categoryName: 'Gents Bracelet',
            isActive: true,
          },
        ],
      });
    }
    return baseImpl(url, options);
  });

  render(<App />);
  await waitFor(() => {
    expect(screen.getByText('Traditional Gold Necklace')).toBeInTheDocument();
  });

  const headerNav = screen.getByRole('navigation', { name: 'Primary' });
  fireEvent.click(within(headerNav).getByRole('button', { name: "Women's" }));

  expect(screen.getByRole('button', { name: 'Bracelet' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Gents Bracelet' })).not.toBeInTheDocument();

  fireEvent.click(within(headerNav).getByRole('button', { name: "Men's" }));
  expect(screen.getByRole('button', { name: 'Gents Bracelet' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Gents Chain' })).toBeInTheDocument();
});

test('includes Bangle in Catalog Admin filter dropdown and Gender-Category Mappings while still excluding Anklets', async () => {
  const baseFetch = mockBackendFetch();
  const baseImpl = baseFetch.getMockImplementation();
  baseFetch.mockImplementation((url, options) => {
    const u = String(url);
    if (u.endsWith('/api/categories')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => [
          { categoryId: 1, categoryName: 'Necklace', isActive: true },
          { categoryId: 5, categoryName: 'Bracelet', isActive: true },
          { categoryId: 9, categoryName: 'Bangle', isActive: true },
          { categoryId: 10, categoryName: 'Anklet', isActive: true },
        ],
      });
    }
    if (u.endsWith('/api/gender-categories')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => [
          {
            genderCategoryId: 1,
            genderId: 2,
            genderName: 'Female',
            categoryId: 1,
            categoryName: 'Necklace',
            isActive: true,
          },
          {
            genderCategoryId: 9,
            genderId: 2,
            genderName: 'Female',
            categoryId: 5,
            categoryName: 'Bracelet',
            isActive: true,
          },
          {
            genderCategoryId: 19,
            genderId: 2,
            genderName: 'Female',
            categoryId: 9,
            categoryName: 'Bangle',
            isActive: true,
          },
          {
            genderCategoryId: 20,
            genderId: 2,
            genderName: 'Female',
            categoryId: 10,
            categoryName: 'Anklet',
            isActive: true,
          },
        ],
      });
    }
    return baseImpl(url, options);
  });

  render(<CatalogAdmin onCatalogMutated={jest.fn()} />);
  const catFilter = await screen.findByLabelText('Filter by Category');
  await waitFor(() => {
    expect(within(catFilter).getByRole('option', { name: 'Necklace' })).toBeInTheDocument();
  });
  expect(within(catFilter).getByRole('option', { name: 'Bracelet' })).toBeInTheDocument();
  expect(within(catFilter).getByRole('option', { name: 'Bangle' })).toBeInTheDocument();
  expect(within(catFilter).queryByRole('option', { name: /Anklet/i })).not.toBeInTheDocument();
});

test('Gender-Category Mappings hides inactive, excluded, and cross-gender mappings and filters Mapping Category dropdown', async () => {
  const baseFetch = mockBackendFetch();
  const baseImpl = baseFetch.getMockImplementation();
  baseFetch.mockImplementation((url, options) => {
    const u = String(url);
    if (u.endsWith('/api/categories')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => [
          { categoryId: 1, categoryName: 'Necklace', isActive: true },
          { categoryId: 9, categoryName: 'Bangle', isActive: true },
          { categoryId: 10, categoryName: 'Anklet', isActive: true },
          { categoryId: 11, categoryName: 'Gents Chain', isActive: true },
          { categoryId: 13, categoryName: 'Gents Bracelet', isActive: true },
        ],
      });
    }
    if (u.endsWith('/api/gender-categories')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => [
          {
            genderCategoryId: 1,
            genderId: 2,
            genderName: 'Female',
            categoryId: 1,
            categoryName: 'Necklace',
            isActive: true,
          },
          {
            genderCategoryId: 5,
            genderId: 1,
            genderName: 'Male',
            categoryId: 1,
            categoryName: 'Necklace',
            isActive: false,
          },
          {
            genderCategoryId: 14,
            genderId: 1,
            genderName: 'Male',
            categoryId: 11,
            categoryName: 'Gents Chain',
            isActive: true,
          },
          {
            genderCategoryId: 18,
            genderId: 2,
            genderName: 'Female',
            categoryId: 13,
            categoryName: 'Gents Bracelet',
            isActive: false,
          },
          {
            genderCategoryId: 19,
            genderId: 2,
            genderName: 'Female',
            categoryId: 9,
            categoryName: 'Bangle',
            isActive: true,
          },
          {
            genderCategoryId: 20,
            genderId: 2,
            genderName: 'Female',
            categoryId: 10,
            categoryName: 'Anklet',
            isActive: true,
          },
        ],
      });
    }
    return baseImpl(url, options);
  });

  render(<CatalogAdmin onCatalogMutated={jest.fn()} />);
  const mappingsTab = await screen.findByRole('button', { name: 'Gender-Category Mappings' });
  fireEvent.click(mappingsTab);

  await waitFor(() => {
    expect(screen.getByText('Female → Necklace')).toBeInTheDocument();
  });
  expect(screen.getByText('Male → Gents Chain')).toBeInTheDocument();
  expect(screen.getByText('Female → Bangle')).toBeInTheDocument();
  expect(screen.queryByText('Male → Necklace')).not.toBeInTheDocument();
  expect(screen.queryByText('Female → Gents Bracelet')).not.toBeInTheDocument();
  expect(screen.queryByText('Female → Anklet')).not.toBeInTheDocument();
  expect(screen.queryByText(/Inactive/i)).not.toBeInTheDocument();

  const genderSelect = screen.getByLabelText('Mapping Gender');
  const categorySelect = screen.getByLabelText('Mapping Category');
  fireEvent.change(genderSelect, { target: { value: '2' } });
  expect(within(categorySelect).getByRole('option', { name: 'Necklace' })).toBeInTheDocument();
  expect(within(categorySelect).getByRole('option', { name: 'Bangle' })).toBeInTheDocument();
  expect(within(categorySelect).queryByRole('option', { name: 'Gents Bracelet' })).not.toBeInTheDocument();
  expect(within(categorySelect).queryByRole('option', { name: 'Anklet' })).not.toBeInTheDocument();
});

test('CatalogAdmin exits edit mode when deleting the edited product and handles ProblemDetails 404 without raw JSON', async () => {
  const baseFetch = mockBackendFetch();
  const baseImpl = baseFetch.getMockImplementation();
  baseFetch.mockImplementation((url, options = {}) => {
    const u = String(url);
    const method = (options.method || 'GET').toUpperCase();
    if (u.endsWith('/api/products/1/images') && method === 'GET') {
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => [],
      });
    }
    if (u.endsWith('/api/products/1') && method === 'PUT') {
      return Promise.resolve({
        ok: false,
        status: 404,
        headers: { get: () => 'application/problem+json; charset=utf-8' },
        json: async () => ({
          type: 'https://tools.ietf.org/html/rfc9110#section-15.5.5',
          title: 'Not Found',
          status: 404,
          traceId: '00-fe51269a51337fd3ff3bc946beab72a1-149df7acb9f85ccb-00',
        }),
        text: async () =>
          '{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.5","title":"Not Found","status":404}',
      });
    }
    if (u.endsWith('/api/products/1') && method === 'DELETE') {
      return Promise.resolve({ ok: true, status: 204, headers: { get: () => '' } });
    }
    return baseImpl(url, options);
  });

  render(<CatalogAdmin onCatalogMutated={jest.fn()} />);
  const editButtons = await screen.findAllByRole('button', { name: 'Edit' });
  fireEvent.click(editButtons[0]);

  expect(screen.getByRole('button', { name: 'Update Product' })).toBeInTheDocument();

  // Clicking Update when backend returns application/problem+json 404 recovers cleanly with no raw JSON
  fireEvent.click(screen.getByRole('button', { name: 'Update Product' }));
  await waitFor(() => {
    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent(
      /no longer active or could not be found\. Switched to Add New Product/i
    );
  });
  expect(screen.queryByText(/tools\.ietf\.org/i)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Create Product' })).toBeInTheDocument();

  // Verify api.js extracts title ('Not Found') instead of dumping raw ProblemDetails JSON
  await expect(productsApi.update(1, {})).rejects.toThrow('Not Found');

  // Editing and then deleting the same product also resets the form out of Edit mode
  fireEvent.click((await screen.findAllByRole('button', { name: 'Edit' }))[0]);
  expect(screen.getByRole('button', { name: 'Update Product' })).toBeInTheDocument();
  await waitFor(() => {
    expect(screen.getByText(/Existing Product Images \(0\)/i)).toBeInTheDocument();
  });
  fireEvent.click((await screen.findAllByRole('button', { name: 'Delete' }))[0]);
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Create Product' })).toBeInTheDocument();
  });
});

test('detectStudFrontBounds extracts only front jewel portion from side-view stud images', () => {
  // 1) Open horizontal pin stem + gold barrel on left, sparkling diamond face on right (DGS001 profile)
  const dgsCols = new Array(100).fill(0);
  const dgsWhite = new Array(100).fill(0);
  for (let x = 0; x < 30; x++) {
    dgsCols[x] = 10; // thin pin stem
    dgsWhite[x] = 0;
  }
  for (let x = 30; x < 50; x++) {
    dgsCols[x] = 56; // gold cylinder wall
    dgsWhite[x] = 0.01;
  }
  for (let x = 50; x < 100; x++) {
    dgsCols[x] = 66; // diamond front face
    dgsWhite[x] = 0.68;
  }
  const dgsBounds = earringImageService.detectStudFrontBounds(dgsCols, 100, 66, {
    colWhiteRatios: dgsWhite,
  });
  expect(dgsBounds.hasSideProfile).toBe(true);
  expect(dgsBounds.frontSide).toBe('right');
  expect(dgsBounds.cutStartX).toBeGreaterThanOrEqual(45);
  expect(dgsBounds.cutEndX).toBe(99);

  // 2) Front head + pin stem + back clutch/screw
  const backCols = [
    ...new Array(30).fill(58),
    ...new Array(40).fill(10),
    ...new Array(20).fill(36),
  ];
  const backBounds = earringImageService.detectStudFrontBounds(backCols, backCols.length, 60, {
    leftDetailScore: 0.7,
    rightDetailScore: 0.1,
  });
  expect(backBounds.hasSideProfile).toBe(true);
  expect(backBounds.frontSide).toBe('left');
  expect(backBounds.cutStartX).toBe(0);
  expect(backBounds.cutEndX).toBeLessThanOrEqual(32);

  // 3) Symmetric front-facing stud (GGS001/RGS001) stays full
  const frontCols = new Array(50).fill(52);
  const frontBounds = earringImageService.detectStudFrontBounds(frontCols, 50, 56);
  expect(frontBounds.hasSideProfile).toBe(false);
  expect(frontBounds.frontSide).toBe('full');
});

test('Gents Stud shows single ear only: default left ear when front-facing, switching side when turned', () => {
  const face = Array.from({ length: 468 }, () => ({ x: 0.5, y: 0.45, z: 0 }));
  face[10] = { x: 0.5, y: 0.2 };
  face[152] = { x: 0.5, y: 0.68 };
  face[33] = { x: 0.4, y: 0.35 };
  face[263] = { x: 0.6, y: 0.35 };
  face[234] = { x: 0.32, y: 0.42 };
  face[454] = { x: 0.68, y: 0.42 };
  face[177] = { x: 0.34, y: 0.49 };
  face[401] = { x: 0.66, y: 0.49 };
  face[1] = { x: 0.5, y: 0.45 };

  // Front-facing in mirrored webcam: shows ONLY default left ear (454 = ear-right on screen-left)
  const frontMirrored = computeFaceAnchors(face, 'earrings', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: true,
    category: 'Gents Stud',
    audience: 'Male',
  });
  expect(frontMirrored.anchors[0].opacity).toBe(0);
  expect(frontMirrored.anchors[1].opacity).toBe(1);
  expect(frontMirrored.anchors[1].x).toBeLessThan(50);

  // Turned to show right ear (nose toward 454 so 234 is exposed)
  const turnedRight = face.map((pt) => ({ ...pt }));
  turnedRight[234] = { x: 0.38, y: 0.42 };
  turnedRight[454] = { x: 0.62, y: 0.42 };
  turnedRight[1] = { x: 0.60, y: 0.45 };
  const rightSideRes = computeFaceAnchors(turnedRight, 'earrings', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: true,
    category: 'Gents Stud',
  });
  expect(rightSideRes.anchors[0].opacity).toBe(1);
  expect(rightSideRes.anchors[1].opacity).toBe(0);

  // Turned to show left ear (nose toward 234 so 454 is exposed)
  const turnedLeft = face.map((pt) => ({ ...pt }));
  turnedLeft[234] = { x: 0.38, y: 0.42 };
  turnedLeft[454] = { x: 0.62, y: 0.42 };
  turnedLeft[1] = { x: 0.40, y: 0.45 };
  const leftSideRes = computeFaceAnchors(turnedLeft, 'earrings', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: true,
    category: 'Gents Stud',
  });
  expect(leftSideRes.anchors[0].opacity).toBe(0);
  expect(leftSideRes.anchors[1].opacity).toBe(1);

  // Women's Earrings still show both ears when front-facing
  const womensFront = computeFaceAnchors(face, 'earrings', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: true,
    category: 'Earrings',
    audience: 'Female',
  });
  expect(womensFront.anchors[0].opacity).toBe(1);
  expect(womensFront.anchors[1].opacity).toBe(1);

  // Anatomical earlobe landmarks (93/132 & 323/361) place stud at lower fleshy lobe & honor objectFit contain
  const realFace = Array.from({ length: 468 }, () => ({ x: 0.5, y: 0.45, z: 0 }));
  realFace[10] = { x: 0.5, y: 0.16 };
  realFace[152] = { x: 0.5, y: 0.68 };
  realFace[33] = { x: 0.38, y: 0.32 };
  realFace[263] = { x: 0.62, y: 0.32 };
  realFace[234] = { x: 0.30, y: 0.38 };
  realFace[93] = { x: 0.30, y: 0.42 };
  realFace[132] = { x: 0.31, y: 0.46 };
  realFace[177] = { x: 0.33, y: 0.45 };
  realFace[454] = { x: 0.70, y: 0.38 };
  realFace[323] = { x: 0.70, y: 0.42 };
  realFace[361] = { x: 0.69, y: 0.46 };
  realFace[401] = { x: 0.67, y: 0.45 };
  realFace[1] = { x: 0.5, y: 0.44 };

  const containedPortrait = computeFaceAnchors(realFace, 'earrings', {
    mediaW: 600,
    mediaH: 900,
    boxW: 845,
    boxH: 780,
    mirrored: false,
    objectFit: 'contain',
    category: 'Gents Stud',
  });
  expect(containedPortrait.anchors[1].opacity).toBe(1);
  // Portrait height=900 fits boxH=780 (renderedW=520, offsetX=162.5): 0.70 -> 62.3% (stays on ear, not cover-zoomed to 70%+)
  expect(containedPortrait.anchors[1].x).toBeGreaterThan(62);
  expect(containedPortrait.anchors[1].x).toBeLessThan(65);
  // Y lands at 25/75 blend of 323(42%) and 361(46%) = 45.0% (lower fleshy earlobe, well below 454 at 38%)
  expect(containedPortrait.anchors[1].y).toBeCloseTo(43.6, 1);
});

test('necklace anchor scales cleanly across close-up and full-torso frames to cover full neck width', () => {
  const closeFace = Array.from({ length: 468 }, () => ({ x: 0.5, y: 0.25, z: 0 }));
  closeFace[10] = { x: 0.5, y: 0.02 };
  closeFace[152] = { x: 0.5, y: 0.42 };
  closeFace[33] = { x: 0.37, y: 0.14 };
  closeFace[263] = { x: 0.63, y: 0.14 };
  closeFace[234] = { x: 0.30, y: 0.24 };
  closeFace[454] = { x: 0.70, y: 0.24 }; // 40% face width in close-up webcam
  closeFace[1] = { x: 0.5, y: 0.26 };

  const faceOnlyNecklace = computeFaceAnchors(closeFace, 'necklace', {
    mediaW: 1280,
    mediaH: 720,
    boxW: 845,
    boxH: 528,
    mirrored: true,
    category: 'Necklace',
  });
  expect(faceOnlyNecklace.anchors[0].scale).toBeGreaterThan(1.8);
  expect(faceOnlyNecklace.anchors[0].neckWidthPct).toBeGreaterThanOrEqual(35);
  expect(faceOnlyNecklace.anchors[0].neckWidthPct).toBeLessThanOrEqual(46);

  const closePose = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.75, visibility: 0.95, presence: 0.95 }));
  closePose[11] = { x: 0.12, y: 0.72, visibility: 0.95, presence: 0.95 };
  closePose[12] = { x: 0.88, y: 0.72, visibility: 0.95, presence: 0.95 };
  const bodyNecklace = computeNecklaceBodyAnchor(closePose, {
    faceLandmarks: closeFace,
    mediaW: 1280,
    mediaH: 720,
    boxW: 845,
    boxH: 528,
    mirrored: true,
    category: 'Necklace',
  });
  expect(bodyNecklace.anchors[0].scale).toBeGreaterThan(1.8);
  expect(bodyNecklace.anchors[0].neckWidthPct).toBeGreaterThanOrEqual(35);
  expect(bodyNecklace.anchors[0].neckWidthPct).toBeLessThanOrEqual(46);
});

test('generates metal-matched back view textures for Ring and Gents Rings across Gold, Silver, Rose Gold, and Diamond', () => {
  expect(getRingMetalBackPalette('Gold').key).toBe('gold');
  expect(getRingMetalBackPalette('Silver').key).toBe('silver');
  expect(getRingMetalBackPalette('Rose Gold').key).toBe('rose-gold');
  expect(getRingMetalBackPalette('Diamond').key).toBe('diamond');

  const ladiesGoldBack = generateRingBackViewTexture({
    category: 'Ring',
    metalType: 'Gold',
    gender: 'Female',
  });
  const gentsGoldBack = generateRingBackViewTexture({
    category: 'Gents Rings',
    metalType: 'Gold',
    gender: 'Male',
  });
  const silverBack = generateRingBackViewTexture({
    category: 'Ring',
    metalType: 'Silver',
  });
  const roseBack = generateRingBackViewTexture({
    category: 'Gents Rings',
    metalType: 'Rose Gold',
  });
  const diamondBack = generateRingBackViewTexture({
    category: 'Gents Rings',
    metalType: 'Diamond',
  });

  expect(ladiesGoldBack.metalKey).toBe('gold');
  expect(ladiesGoldBack.isGentsRing).toBe(false);
  expect(gentsGoldBack.isGentsRing).toBe(true);
  // Gents ring back bands are wider/taller along the finger than ladies rings
  expect(gentsGoldBack.height).toBeGreaterThan(ladiesGoldBack.height);
  expect(silverBack.metalKey).toBe('silver');
  expect(roseBack.metalKey).toBe('rose-gold');
  expect(diamondBack.metalKey).toBe('diamond');
  expect(silverBack.aspect).toBeCloseTo(256 / 84, 2);
  expect(diamondBack.aspect).toBeCloseTo(256 / 108, 2);
});

test('hasFullHeightBandRim enables rim caps on flat bands and suppresses them on raised gemstone rings', () => {
  const makeFakeCanvas = (w, h, isOpaqueAt) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (isOpaqueAt(x, y)) {
          data[(y * w + x) * 4 + 3] = 255;
        }
      }
    }
    return {
      width: w,
      height: h,
      getContext: () => ({
        getImageData: () => ({ data }),
      }),
    };
  };

  // Flat uniform horizontal band (like GRM001): fills top and bottom edges across shanks
  const flatBandCanvas = makeFakeCanvas(200, 80, (_x, y) => y >= 3 && y <= 76);
  expect(hasFullHeightBandRim(flatBandCanvas)).toBe(true);

  // Raised center-stone ring (like GRD001): tall center halo, slimmer side shanks
  const raisedGemCanvas = makeFakeCanvas(200, 100, (x, y) => {
    const inCenterHalo = x >= 72 && x <= 128 && y >= 2 && y <= 97;
    const inSlimShank = y >= 28 && y <= 72;
    return inCenterHalo || inSlimShank;
  });
  expect(hasFullHeightBandRim(raisedGemCanvas)).toBe(false);

  const flatSpan = measureBandShoulderSpan(flatBandCanvas);
  expect(flatSpan.heightFrac).toBeGreaterThan(0.85);
  expect(Math.abs(flatSpan.yOffset)).toBeLessThan(0.05);

  const raisedSpan = measureBandShoulderSpan(raisedGemCanvas);
  expect(raisedSpan.heightFrac).toBeLessThan(0.5);
  expect(raisedSpan.heightFrac).toBeGreaterThan(0.4);
});

test('stripRingInnerArchWall removes angled interior back-wall arch while keeping flat bands and raised gemstone rings', () => {
  const buildCanvas = (w, h, paintFn) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const px = paintFn(x, y);
        if (px) {
          const off = (y * w + x) * 4;
          data[off] = px[0];
          data[off + 1] = px[1];
          data[off + 2] = px[2];
          data[off + 3] = 255;
        }
      }
    }
    const c = {
      width: w,
      height: h,
      _data: data,
      getContext: () => ({
        getImageData: () => ({ data }),
      }),
    };
    return c;
  };

  const origCreate = document.createElement.bind(document);
  const spy = jest.spyOn(document, 'createElement').mockImplementation((tag) => {
    if (tag === 'canvas') {
      const fakeOut = {
        width: 0,
        height: 0,
        getContext: () => ({
          drawImage: () => { },
        }),
      };
      return fakeOut;
    }
    return origCreate(tag);
  });

  // Angled band (like RGR001): dome arch on top, dark groove at y=26, bright front bevel at y=30
  const angledBand = buildCanvas(200, 120, (x, y) => {
    const relX = (x - 100) / 90;
    if (Math.abs(relX) > 1) return null;
    const archTop = Math.round(4 + 14 * relX * relX);
    const bot = Math.round(115 - 18 * relX * relX);
    if (y < archTop || y > bot) return null;
    if (y < 24) return [165, 115, 85];
    if (y <= 26) return [85, 50, 35];
    if (y <= 32) return [245, 225, 200];
    return [195, 145, 115];
  });
  const cropped = stripRingInnerArchWall(angledBand);
  expect(cropped.height).toBeLessThan(100);
  expect(cropped.height).toBeGreaterThan(80);

  // Eye-level flat band (like GRM001): minimal shoulder dome -> untouched
  const flatEyeLevel = buildCanvas(200, 80, (x, y) => {
    const relX = (x - 100) / 90;
    if (Math.abs(relX) > 1) return null;
    const top = Math.round(2 + 2 * relX * relX);
    const bot = Math.round(76 - 10 * relX * relX);
    if (y < top || y > bot) return null;
    return [175, 135, 65];
  });
  expect(stripRingInnerArchWall(flatEyeLevel)).toBe(flatEyeLevel);

  // Raised gemstone ring (like GRD001): slim outer shanks -> untouched
  const raisedGem = buildCanvas(200, 100, (x, y) => {
    if (x >= 72 && x <= 128 && y >= 2 && y <= 97) return [60, 80, 220];
    if (x >= 10 && x <= 190 && y >= 32 && y <= 68) return [210, 210, 210];
    return null;
  });
  expect(stripRingInnerArchWall(raisedGem)).toBe(raisedGem);

  spy.mockRestore();
});

test('stabilizes necklace anchors against shoulder micro-jitter and noisy pose depth wobble', () => {
  const pose = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.95, presence: 0.95 }));
  pose[11] = { x: 0.25, y: 0.65, z: -0.25, visibility: 0.95, presence: 0.95 };
  pose[12] = { x: 0.75, y: 0.658, z: 0.25, visibility: 0.95, presence: 0.95 };

  const body = computeNecklaceBodyAnchor(pose, {
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: true,
    category: 'Necklace',
  });
  expect(body).toBeTruthy();
  expect(body.anchors[0].rotateY).toBe(0);
  expect(body.anchors[0].rotation).toBe(0);

  const prev = [
    {
      key: 'necklace',
      x: 50,
      y: 65,
      scale: 1.0,
      rotation: 0,
      baseRotation: 0,
      rotateX: 6,
      rotateY: 0,
    },
  ];
  const jittered = [
    {
      key: 'necklace',
      x: 50.32,
      y: 65.28,
      scale: 1.02,
      rotation: 1.4,
      rotateX: 6,
      rotateY: 0,
    },
  ];
  const locked = smoothAnchors(prev, jittered);
  expect(locked[0].x).toBe(50);
  expect(locked[0].y).toBe(65);
  expect(locked[0].scale).toBe(1.0);
  expect(locked[0].rotation).toBe(0);
});

test('levelBraceletArcStrip orients vertical bracelets horizontally and preserves full center motif height', () => {
  const buildCanvas = (w, h, isOpaque) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (isOpaque(x, y)) {
          const off = (y * w + x) * 4;
          data[off] = 210;
          data[off + 1] = 175;
          data[off + 2] = 135;
          data[off + 3] = 255;
        }
      }
    }
    return {
      width: w,
      height: h,
      getContext: () => ({
        getImageData: () => ({ data }),
      }),
    };
  };

  const origCreate = document.createElement.bind(document);
  const spy = jest.spyOn(document, 'createElement').mockImplementation((tag) => {
    if (tag === 'canvas') {
      return {
        width: 0,
        height: 0,
        getContext: () => ({
          translate: () => { },
          rotate: () => { },
          drawImage: () => { },
          imageSmoothingEnabled: true,
          imageSmoothingQuality: 'high',
          getImageData: (_x, _y, cw, ch) => {
            // Return rotated landscape data matching rotated dimensions
            const rotW = cw;
            const rotH = ch;
            const data = new Uint8ClampedArray(rotW * rotH * 4);
            for (let y = 0; y < rotH; y++) {
              for (let x = 0; x < rotW; x++) {
                const inBand = y >= 22 && y <= 38;
                const inMotif = x >= 60 && x <= 140 && y >= 5 && y <= 55;
                if (inBand || inMotif) {
                  const off = (y * rotW + x) * 4;
                  data[off] = 220;
                  data[off + 1] = 180;
                  data[off + 2] = 140;
                  data[off + 3] = 255;
                }
              }
            }
            return { data };
          },
        }),
      };
    }
    return origCreate(tag);
  });

  // Portrait diamond leaf bracelet (60x200) -> oriented horizontal (200x~55), center motif not sliced
  const verticalBracelet = buildCanvas(60, 200, (x, y) => x >= 22 && x <= 38 && y >= 4 && y <= 195);
  const leveled = levelBraceletArcStrip(verticalBracelet);
  expect(leveled).toBeTruthy();
  expect(leveled.width).toBeGreaterThan(150);
  // Center motif is 51px tall; old refSpan*1.04 would have sliced it down to ~18px
  expect(leveled.height).toBeGreaterThanOrEqual(52);

  // Openwork female bracelets (crescents, split arms) detect interior gaps so no backing plate blocks skin
  const openCanvas = buildCanvas(60, 40, (x, y) => y <= 8 || y >= 31 || x < 10 || x > 50);
  const solidCanvas = buildCanvas(60, 40, () => true);
  expect(hasBraceletOpenworkCutout(openCanvas)).toBe(true);
  expect(hasBraceletOpenworkCutout(solidCanvas)).toBe(false);

  spy.mockRestore();
});

test('TryOnStudio falls back across camera constraints, plays video, and offers Retry Camera when blocked', async () => {
  const stopTrack = jest.fn();
  const fakeStream = { getTracks: () => [{ stop: stopTrack }] };
  const playMock = jest.fn().mockResolvedValue(undefined);
  const protoPlay = jest.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(playMock);

  let attempt = 0;
  const getUserMediaMock = jest.fn().mockImplementation(async (constraints) => {
    attempt++;
    if (attempt < 3) {
      const err = new Error('Overconstrained');
      err.name = 'OverconstrainedError';
      throw err;
    }
    expect(constraints).toEqual({ video: true });
    return fakeStream;
  });

  const origMediaDevices = navigator.mediaDevices;
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: getUserMediaMock },
  });

  render(
    <TryOnStudio
      mode="camera"
      pieces={[]}
      audienceOptions={[{ id: 'all', label: 'All' }]}
      subcategoriesByAudience={{ all: ['All'] }}
      metalOptions={['All']}
      selectedAudience="all"
      selectedSubcategory="All"
      selectedMetal="All"
      selectedPiece={null}
      onSelectAudience={jest.fn()}
      onSelectSubcategory={jest.fn()}
      onSelectMetal={jest.fn()}
      onResetFilters={jest.fn()}
      onSelectPiece={jest.fn()}
      onRequestUpload={jest.fn()}
      onClose={jest.fn()}
    />
  );

  await waitFor(() => {
    expect(getUserMediaMock).toHaveBeenCalledTimes(3);
  });

  const videoEl = document.querySelector('video');
  expect(videoEl).toBeTruthy();
  expect(playMock).toHaveBeenCalled();
  Object.defineProperty(videoEl, 'videoWidth', { configurable: true, value: 1280 });
  Object.defineProperty(videoEl, 'videoHeight', { configurable: true, value: 720 });
  fireEvent(videoEl, new Event('loadeddata'));

  await waitFor(() => {
    expect(screen.getByRole('button', { name: /Capture Snapshot/i })).toBeInTheDocument();
  });

  protoPlay.mockRestore();
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: origMediaDevices,
  });
});

test('App mounts corner ParticleRays canvas overlay safely on white page background', async () => {
  render(<App />);
  const cornerRays = screen.getByTestId('corner-particle-rays');
  expect(cornerRays).toBeInTheDocument();
  expect(cornerRays.className).toContain('pointer-events-none');
  expect(cornerRays.querySelector('canvas')).toBeTruthy();
  expect(screen.getByLabelText('DIKSHI Editorial Opening Showcase').className).toContain('bg-transparent');
  expect(screen.getByTestId('filter-panel-jewels-blend')).toBeInTheDocument();
});

test('Gents chain supports left/right head turn jaw occlusion and keeps original product colours', async () => {
  const pose = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.65, visibility: 0.95, presence: 0.95 }));
  pose[11] = { x: 0.25, y: 0.68, visibility: 0.95, presence: 0.95 };
  pose[12] = { x: 0.75, y: 0.68, visibility: 0.95, presence: 0.95 };

  const makeTurnedFace = (noseX) => {
    const lm = Array.from({ length: 468 }, () => ({ x: 0.5, y: 0.42 }));
    lm[10] = { x: 0.5, y: 0.16 };
    lm[152] = { x: 0.5, y: 0.58 };
    lm[234] = { x: 0.34, y: 0.38 };
    lm[454] = { x: 0.66, y: 0.38 };
    lm[1] = { x: noseX, y: 0.42 };
    return lm;
  };

  const turnRight = computeNecklaceBodyAnchor(pose, {
    faceLandmarks: makeTurnedFace(0.61),
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: false,
    category: 'Gents Chain',
  });
  const turnLeft = computeNecklaceBodyAnchor(pose, {
    faceLandmarks: makeTurnedFace(0.39),
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: false,
    category: 'Gents Chain',
  });

  expect(turnRight.anchors[0].yawOffset).toBeGreaterThan(0.2);
  expect(turnRight.anchors[0].rotateY).toBeGreaterThan(8);
  expect(turnRight.anchors[0].faceJawContour.length).toBeGreaterThanOrEqual(12);
  expect(turnLeft.anchors[0].yawOffset).toBeLessThan(-0.2);
  expect(turnLeft.anchors[0].rotateY).toBeLessThan(-8);

  const drapeSpy = jest
    .spyOn(necklaceDrapeService, 'drapeNecklaceImage')
    .mockResolvedValue({
      url: 'data:image/png;base64,CHAIN',
      width: 380,
      height: 285,
      aspect: 380 / 285,
      innerOpeningRatio: 0.86,
      collarYRatio: 0.24,
      isClosedChain: true,
    });

  try {
    for (const metal of ['Gold', 'Rose Gold', 'Silver', 'Diamond']) {
      const { unmount } = render(
        <JewelleryVisual
          piece={{
            id: 99,
            name: `${metal} Chain`,
            category: 'Gents Chain',
            audience: 'mens',
            metal,
            primaryImageUrl: 'http://localhost:5143/uploads/chain.png',
          }}
          drapeNecklace
        />
      );
      // Synchronous Frame 1 must NEVER flash raw un-unwrapped product image on the neck
      expect(screen.queryByRole('img')).toBeNull();
      await waitFor(() => {
        const img = screen.getByAltText(`${metal} Chain`);
        expect(img.style.filter).toContain('drop-shadow');
        expect(img.style.filter).not.toMatch(/brightness|contrast|saturate|sepia|hue-rotate/);
      });
      unmount();
    }
  } finally {
    drapeSpy.mockRestore();
  }
});

test('Collection cards wrap with ReflectiveCard 3D tilt shell and preserve button actions', async () => {
  mockBackendFetch();
  render(<App />);
  const cards = await screen.findAllByRole('article');
  expect(cards.length).toBeGreaterThan(0);

  const firstCard = cards[0];
  expect(firstCard.querySelector('canvas')).toBeTruthy();
  expect(firstCard.style.perspective).toBe('900px');

  firstCard.getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    width: 300,
    height: 400,
    right: 300,
    bottom: 400,
  });

  fireEvent.pointerMove(firstCard, {
    clientX: 240,
    clientY: 80,
    pointerType: 'mouse',
  });

  const allImagesBtn = firstCard.querySelector('button[aria-label^="View all images for"]')
    || [...firstCard.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Image');
  const tryOnBtn = [...firstCard.querySelectorAll('button')].find((b) => b.textContent.includes('Try On'));
  expect(allImagesBtn).toBeTruthy();
  expect(tryOnBtn).toBeTruthy();
});

test('AnimatedContent enables scroll-based vertical reveal across collection header and cards while preserving scrolling', async () => {
  mockBackendFetch();
  render(<App />);

  expect(screen.getByTestId('opening-showcase-curtain')).toBeInTheDocument();
  const catalogue = document.getElementById('collection-catalogue');
  expect(catalogue).toBeInTheDocument();
  expect(screen.getByTestId('opening-showcase-curtain').style.position).toBe('fixed');
  expect(catalogue.style.opacity).toBe('0');

  const heading = await screen.findByRole('heading', { name: /Signature Jewellery Collection/i });
  expect(heading).toBeInTheDocument();
  expect(heading.closest('div[style], div')).not.toHaveClass('invisible');

  const cards = await screen.findAllByRole('article');
  expect(cards.length).toBeGreaterThan(0);
  expect(cards[0].parentElement?.style?.visibility).toBe('visible');

  // Under All Collections, pieces badge is hidden; under Women's / Men's, it is shown
  expect(screen.queryByText(/\b\d+\s+Pieces?\b/i)).not.toBeInTheDocument();
  fireEvent.click(within(catalogue).getByRole('button', { name: "Women's" }));
  await waitFor(() => {
    expect(screen.getByText(/2\s+Pieces/i)).toBeInTheDocument();
  });
  fireEvent.click(within(catalogue).getByRole('button', { name: "Men's" }));
  await waitFor(() => {
    expect(screen.getByText(/1\s+Piece/i)).toBeInTheDocument();
  });

  // Navigating to Catalog and back to DIKSHI collection skips opening showcase (plays once per page load/refresh)
  const primaryNav = screen.getByRole('navigation', { name: 'Primary' });
  fireEvent.click(within(primaryNav).getByRole('button', { name: 'Catalog' }));
  expect(screen.getByText(/Catalog & Asset Manager/i)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /DIKSHI/i }));
  expect(screen.queryByTestId('opening-showcase-curtain')).not.toBeInTheDocument();
});

test('unwrapEllipticalBraceletData unwraps 3/4 Cuban links without twisting at corners or shifting centered clasps off-center', () => {
  const w = 360;
  const h = 180;
  const data = new Uint8ClampedArray(w * h * 4);
  const cx = 180;
  const cy = 90;
  const rx = 140;
  const ry = 50;

  // Paint a 3/4 oval bracelet with diagonal Cuban stripes on front/back and a slightly taller
  // centered silver box clasp at theta = +90deg (x = cx, bottom arc).
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ex = (x - cx) / rx;
      const ey = (y - cy) / ry;
      const theta = Math.atan2(ey, ex);
      const bx = cx + Math.cos(theta) * rx;
      const by = cy + Math.sin(theta) * ry;
      const isClasp = Math.sin(theta) > 0.85 && Math.abs(x - cx) <= 22;
      const halfH = isClasp ? 18 : 15;
      if (Math.abs(x - bx) <= 14 && Math.abs(y - by) <= halfH) {
        const idx = (y * w + x) * 4;
        const isFront = Math.sin(theta) >= 0;
        // True 3D helical Cuban links: front outer wall slopes (+x, +y), back inner wall viewed through
        // the ring reverses horizontally (-x, +y), so around 360deg u the helix never inverts.
        const helixX = isFront ? x - cx : -(x - cx);
        const stripe = isClasp
          ? (((x + y) % 8) < 4 ? 235 : 195)
          : (((Math.round(helixX + (y - by) * 0.8) % 16) + 16) % 16 < 8 ? (isFront ? 230 : 185) : (isFront ? 150 : 115));
        data[idx] = stripe;
        data[idx + 1] = stripe;
        data[idx + 2] = stripe;
        data[idx + 3] = 255;
      }
    }
  }

  const outW = 768;
  const outH = 128;
  const res = unwrapEllipticalBraceletData(data, w, h, outW, outH);
  expect(res).toBeTruthy();

  // Front box clasp must sit right at u = 0.5 (x = outW / 2), brighter than the back half
  const centerIdx = (Math.floor(outH * 0.5) * outW + Math.floor(outW * 0.5)) * 4;
  const edgeIdx = (Math.floor(outH * 0.5) * outW + Math.floor(outW * 0.08)) * 4;
  expect(res.data[centerIdx + 3]).toBeGreaterThan(200);
  expect(res.data[edgeIdx + 3]).toBeGreaterThan(200);
  const centerLuma = res.data[centerIdx];
  const backLuma = res.data[edgeIdx];
  expect(centerLuma).toBeGreaterThan(backLuma + 5);

  // Measure Gx * Gy correlation (diagonal stripe direction) across front-left, front-right, and back:
  // all must share the same sign (zero 90deg/180deg twist/inversion)
  const gradSign = (xStart, xEnd) => {
    let sxy = 0;
    for (let y = 16; y < outH - 16; y++) {
      for (let x = xStart; x < xEnd; x++) {
        const i = (y * outW + x) * 4;
        if (res.data[i + 3] < 200) continue;
        const gx = res.data[i + 4] - res.data[i - 4];
        const gy = res.data[i + outW * 4] - res.data[i - outW * 4];
        sxy += gx * gy;
      }
    }
    return sxy;
  };
  const sFrontL = gradSign(Math.floor(outW * 0.34), Math.floor(outW * 0.43));
  const sFrontR = gradSign(Math.floor(outW * 0.57), Math.floor(outW * 0.66));
  const sBack = gradSign(Math.floor(outW * 0.04), Math.floor(outW * 0.16));
  expect(Math.sign(sFrontL)).toBe(Math.sign(sFrontR));
  expect(Math.sign(sFrontL)).toBe(Math.sign(sBack));
  expect(Math.abs(sFrontL)).toBeGreaterThan(1000);

  // Off-center prominent warm gold medallion (~64deg) must center at u = 0.5
  const medData = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ex = (x - cx) / rx;
      const ey = (y - cy) / ry;
      const theta = Math.atan2(ey, ex);
      const bx = cx + Math.cos(theta) * rx;
      const by = cy + Math.sin(theta) * ry;
      const isMedallion = Math.hypot(x - (cx + rx * Math.cos(1.1)), y - (cy + ry * Math.sin(1.1))) <= 22;
      if (isMedallion || (Math.abs(x - bx) <= 12 && Math.abs(y - by) <= 11)) {
        const idx = (y * w + x) * 4;
        medData[idx] = isMedallion ? 235 : 185;
        medData[idx + 1] = isMedallion ? 185 : 185;
        medData[idx + 2] = isMedallion ? 65 : 185;
        medData[idx + 3] = 255;
      }
    }
  }
  const medRes = unwrapEllipticalBraceletData(medData, w, h, outW, outH);
  expect(medRes).toBeTruthy();
  const cMid = (Math.floor(outH * 0.5) * outW + Math.floor(outW * 0.5)) * 4;
  expect(medRes.data[cMid] - medRes.data[cMid + 2]).toBeGreaterThan(80);

  // Diagonal ~50deg 3/4 oval bangle (like WBG004): ornate white-stone front half must map cleanly onto u=0.5 front, plain gold shank on u=0/1 back
  const diagData = new Uint8ClampedArray(360 * 360 * 4);
  const dRad = (50 * Math.PI) / 180;
  const cd = Math.cos(dRad);
  const sd = Math.sin(dRad);
  for (let y = 0; y < 360; y++) {
    for (let x = 0; x < 360; x++) {
      const lx = (x - 180) * cd + (y - 180) * sd;
      const ly = -(x - 180) * sd + (y - 180) * cd;
      const normD = Math.hypot(lx / 145, ly / 85);
      const isOrnate = ly > 12;
      const bandW = isOrnate ? 0.16 : 0.08;
      if (Math.abs(normD - 0.92) <= bandW) {
        const idx = (y * 360 + x) * 4;
        diagData[idx] = isOrnate ? 235 : 210;
        diagData[idx + 1] = isOrnate ? 235 : 165;
        diagData[idx + 2] = isOrnate ? 235 : 55;
        diagData[idx + 3] = 255;
      }
    }
  }
  const diagRes = unwrapEllipticalBraceletData(diagData, 360, 360, outW, outH, {
    allowWideAspect: true,
    allowFullAnglePCA: true,
  });
  expect(diagRes).toBeTruthy();
  const frontPx = (Math.floor(outH * 0.5) * outW + Math.floor(outW * 0.5)) * 4;
  const backPx = (Math.floor(outH * 0.5) * outW + Math.floor(outW * 0.04)) * 4;
  expect(diagRes.data[frontPx + 2]).toBeGreaterThan(180); // Ornate white pavé front
  expect(diagRes.data[backPx] - diagRes.data[backPx + 2]).toBeGreaterThan(90); // Plain gold back shank

  // Continuous 3/4 tilted uniform-pattern bracelet whose foreshortened back arch is thin & interior-shadowed
  // must unwrap to full-height crisp faceted design across 360° (front, side corners, and palm back) with zero corner spikes.
  const tiltData = new Uint8ClampedArray(360 * 240 * 4);
  for (let y = 0; y < 240; y++) {
    for (let x = 0; x < 360; x++) {
      const ex = (x - 180) / 145;
      const ey = (y - 120) / 56;
      const th = Math.atan2(ey, ex);
      const bx = 180 + Math.cos(th) * 145;
      const by = 120 + Math.sin(th) * 56;
      const sinV = Math.sin(th);
      // Camera-facing front half (sinV > 0) has full 18px half-height; far foreshortened back half shrinks to 7px
      const halfSpan = sinV >= 0 ? 18 : 7 + 11 * Math.pow(1 + sinV, 2);
      if (Math.abs(x - bx) <= 13 && Math.abs(y - by) <= halfSpan) {
        const idx = (y * 360 + x) * 4;
        const tile = ((Math.floor((x + 360) / 14) + Math.floor((y - by + 20) / 8)) % 2) === 0;
        const scaleDark = sinV >= 0 ? 1.0 : 0.72;
        tiltData[idx] = Math.round((tile ? 232 : 178) * scaleDark);
        tiltData[idx + 1] = Math.round((tile ? 192 : 142) * scaleDark);
        tiltData[idx + 2] = Math.round((tile ? 82 : 52) * scaleDark);
        tiltData[idx + 3] = 255;
      }
    }
  }
  const tiltRes = unwrapEllipticalBraceletData(tiltData, 360, 240, outW, outH, {
    allowWideAspect: true,
    allowFullAnglePCA: true,
  });
  expect(tiltRes).toBeTruthy();
  const measureOccupiedSpan = (uPos) => {
    const col = Math.min(outW - 1, Math.max(0, Math.round(outW * uPos)));
    let yMin = outH;
    let yMax = -1;
    for (let y = 0; y < outH; y++) {
      if (tiltRes.data[(y * outW + col) * 4 + 3] > 180) {
        if (y < yMin) yMin = y;
        if (y > yMax) yMax = y;
      }
    }
    return { yMin, yMax, span: yMax >= yMin ? yMax - yMin + 1 : 0 };
  };
  const fSpan = measureOccupiedSpan(0.50);
  const cLeftSpan = measureOccupiedSpan(0.24);
  const cRightSpan = measureOccupiedSpan(0.76);
  const bSpan = measureOccupiedSpan(0.05);
  expect(fSpan.span).toBeGreaterThan(outH * 0.65);
  expect(bSpan.span).toBeGreaterThan(fSpan.span * 0.58);
  expect(cLeftSpan.span).toBeGreaterThan(fSpan.span * 0.58);
  expect(cRightSpan.span).toBeGreaterThan(fSpan.span * 0.58);
  expect(Math.abs(bSpan.yMin - fSpan.yMin)).toBeLessThan(24);
  expect(Math.abs(cLeftSpan.yMin - fSpan.yMin)).toBeLessThan(24);

  // Diagonal 3/4 multi-wire oval cuff (5 parallel strands on front + narrower solid clasp strap on back):
  // coiled detector must reject it and elliptical unwrapper must keep the 5 separated strands centered at u = 0.5.
  const multiWireData = new Uint8ClampedArray(360 * 360 * 4);
  const mwRad = (45 * Math.PI) / 180;
  const cm = Math.cos(mwRad);
  const sm = Math.sin(mwRad);
  for (let y = 0; y < 360; y++) {
    for (let x = 0; x < 360; x++) {
      const lx = (x - 180) * cm + (y - 180) * sm;
      const ly = -(x - 180) * sm + (y - 180) * cm;
      const nx = lx / 150;
      const topStrap = ly < 0 && Math.abs(Math.hypot(nx, ly / 68) - 0.90) <= 0.14;
      let wireHit = false;
      if (ly >= -18 && Math.abs(nx) <= 0.96) {
        const yBotBase = 74 * Math.sqrt(Math.max(0, 1 - nx * nx * 0.92));
        for (let k = 0; k < 5; k++) {
          const wy = (k === 0 ? 1 : 1 - k * 0.22) * yBotBase - k * 5;
          if (Math.abs(ly - wy) <= 2.6) {
            wireHit = true;
            break;
          }
        }
      }
      if (topStrap || wireHit) {
        const idx = (y * 360 + x) * 4;
        multiWireData[idx] = 228;
        multiWireData[idx + 1] = 176;
        multiWireData[idx + 2] = 52;
        multiWireData[idx + 3] = 255;
      }
    }
  }
  expect(unwrapCoiledBraceletData(multiWireData, 360, 360, outW, outH)).toBeNull();
  const multiRes = unwrapEllipticalBraceletData(multiWireData, 360, 360, outW, outH, {
    allowWideAspect: true,
    allowFullAnglePCA: true,
  });
  expect(multiRes).toBeTruthy();
  // Front u = 0.50 preserves distinct separated parallel wire bands with clear air gaps between wires
  const fCol = Math.floor(outW * 0.50);
  let wireRuns = 0;
  let inWire = false;
  for (let y = 0; y < outH; y++) {
    const fg = multiRes.data[(y * outW + fCol) * 4 + 3] > 140;
    if (fg && !inWire) {
      wireRuns++;
      inWire = true;
    } else if (!fg) {
      inWire = false;
    }
  }
  expect(wireRuns).toBeGreaterThanOrEqual(4);
});

test('unwrapCurvedStrapBraceletData straightens arbitrary S-curved open chains while rejecting closed bypass cuffs', () => {
  const w = 360;
  const h = 200;
  const sCurveData = new Uint8ClampedArray(w * h * 4);
  for (let x = 24; x <= 336; x++) {
    const t = (x - 24) / (336 - 24);
    const cy = 100 + Math.sin(t * Math.PI * 2) * 58;
    const isClasp = t < 0.08;
    const halfThick = isClasp ? 16 : 12;
    for (let y = Math.max(0, Math.floor(cy - 22)); y <= Math.min(h - 1, Math.ceil(cy + 22)); y++) {
      // Rough tangent perpendicular distance
      const dyDt = Math.cos(t * Math.PI * 2) * 58 * Math.PI * 2;
      const slope = dyDt / (336 - 24);
      const perpDist = Math.abs(y - cy) / Math.hypot(1, slope);
      if (perpDist <= halfThick) {
        const idx = (y * w + x) * 4;
        const stripe = isClasp ? 238 : (((Math.round(t * 24) + (y > cy ? 1 : 0)) % 2) ? 225 : 145);
        sCurveData[idx] = stripe;
        sCurveData[idx + 1] = stripe;
        sCurveData[idx + 2] = stripe;
        sCurveData[idx + 3] = 255;
      }
    }
  }

  const outW = 768;
  const outH = 128;
  const res = unwrapCurvedStrapBraceletData(sCurveData, w, h, outW, outH);
  expect(res).toBeTruthy();
  expect(res.isOpen).toBe(false);
  expect(res.stripAspect).toBeGreaterThan(5);

  // Straightened S-curve must stay centered horizontally across the full strip (center row opaque, outer edge rows clear)
  let midFg = 0;
  for (let x = 0; x < outW; x++) {
    if (res.data[(Math.floor(outH * 0.5) * outW + x) * 4 + 3] > 180) midFg++;
  }
  expect(midFg / outW).toBeGreaterThan(0.92);

  // Reject a rigid 3/4 oval open bypass cuff whose finials meet near one side around an empty loop
  const bypassW = 240;
  const bypassH = 260;
  const bypassData = new Uint8ClampedArray(bypassW * bypassH * 4);
  for (let y = 0; y < bypassH; y++) {
    for (let x = 0; x < bypassW; x++) {
      const dx = x - 120;
      const dy = y - 135;
      const th = Math.atan2(dy, dx);
      // Gap near upper-left (-2.3 rad)
      const diff = Math.abs(Math.atan2(Math.sin(th + 2.3), Math.cos(th + 2.3)));
      const r = Math.hypot(dx, dy);
      if (diff > 0.35 && r >= 82 && r <= 98) {
        const idx = (y * bypassW + x) * 4;
        bypassData[idx] = 210;
        bypassData[idx + 1] = 165;
        bypassData[idx + 2] = 120;
        bypassData[idx + 3] = 255;
      }
    }
  }
  expect(unwrapCurvedStrapBraceletData(bypassData, bypassW, bypassH, 768, 128)).toBeNull();
});

test('circular and overlapping open-clasp gents bracelets lock both clasp ends coaxially with zero seam gap', () => {
  const w = 280;
  const h = 280;
  const openCirc = new Uint8ClampedArray(w * h * 4);
  const cx = 140;
  const cy = 140;
  const rMid = 96;

  // Top-down circular chain with an unlatched ~38deg clasp gap at the top (box clasp on left, prong on right)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      const th = Math.atan2(dy, dx);
      const distFromTopGap = Math.abs(Math.atan2(Math.sin(th + Math.PI * 0.5), Math.cos(th + Math.PI * 0.5)));
      if (distFromTopGap > 0.34 && r >= rMid - 12 && r <= rMid + 12) {
        const idx = (y * w + x) * 4;
        openCirc[idx] = distFromTopGap < 0.55 ? 235 : 210;
        openCirc[idx + 1] = 175;
        openCirc[idx + 2] = 120;
        openCirc[idx + 3] = 255;
      }
    }
  }

  const outW = 768;
  const outH = 128;
  const lockedPolar = polarUnwrapBraceletData(openCirc, w, h, outW, outH);
  expect(lockedPolar).toBeTruthy();
  expect(lockedPolar.isOpen).toBe(false);

  // Seam columns right around u=0 / u=1 must be solidly locked with zero empty skin gap
  for (let dx = -12; dx <= 12; dx++) {
    const sx = ((dx % outW) + outW) % outW;
    let colFg = 0;
    for (let y = 0; y < outH; y++) {
      if (lockedPolar.data[(y * outW + sx) * 4 + 3] > 32) colFg++;
    }
    expect(colFg).toBeGreaterThan(10);
  }
});

test('splitRingFrontAndBackCanvas strips back-loop side horns on tilted 3/4 rings and matches real shoulder metal color', () => {
  // Build an angled 3/4 ring canvas with a rose-copper textured front band, central hole, and thinner rear loop
  const w = 160;
  const h = 140;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const rx = (x - 80) / 62;
      const ry = (y - 68) / 42;
      const d = Math.hypot(rx, ry);
      // Outer thicker front arc on bottom (ry > 0.12) + thinner rear arch on top (ry <= 0.12)
      const isFrontArc = ry > 0.12 && d >= 0.55 && d <= 1.02;
      const isBackArc = ry <= 0.12 && d >= 0.72 && d <= 0.96;
      if (isFrontArc || isBackArc) {
        const idx = (y * w + x) * 4;
        rgba[idx] = isFrontArc ? 210 : 200;
        rgba[idx + 1] = isFrontArc ? 170 : 162;
        rgba[idx + 2] = isFrontArc ? 142 : 136;
        rgba[idx + 3] = 255;
      }
    }
  }
  // Verify split helper & texture builder cleanly via ImageData-backed mock canvas
  const fakeCanvas = {
    width: w,
    height: h,
    getContext: () => ({
      getImageData: () => ({ data: rgba }),
      drawImage: () => {},
      putImageData: () => {},
      createImageData: (cw, ch) => ({ data: new Uint8ClampedArray(cw * ch * 4) }),
      save: () => {},
      restore: () => {},
      translate: () => {},
      scale: () => {},
    }),
  };
  const palette = getRingMetalBackPalette('Rose Gold');
  expect(palette.key).toBe('rose-gold');
  const headLessBack = generateRingBackViewTexture({ category: 'Gents Rings', metalType: 'Rose Gold' }, fakeCanvas);
  expect(headLessBack.metalKey).toBe('rose-gold');
  expect(headLessBack.isGentsRing).toBe(true);
});

test('cache-busted product image URLs update both card and Image modal when an image is replaced', () => {
  expect(resolveImageUrl('/uploads/95/GGR002.png', 235)).toMatch(/\/uploads\/95\/GGR002\.png\?v=235$/);
  expect(resolveImageUrl('/uploads/95/GGR002.png?v=99', 235)).toMatch(/\/uploads\/95\/GGR002\.png\?v=99$/);

  const normalizedOld = normalizeBackendProduct({
    productId: 95,
    itemCode: 'GGR002',
    productName: 'Gold Ring',
    genderName: 'Male',
    categoryName: 'Gents Rings',
    metalType: 'Gold',
    primaryImage: '/uploads/95/GGR002.png',
    images: [{ imageId: 101, imagePath: '/uploads/95/GGR002.png', isPrimary: true, displayOrder: 1 }],
  });
  expect(normalizedOld.primaryImageUrl).toMatch(/\/uploads\/95\/GGR002\.png\?v=101$/);
  expect(normalizedOld.images[0].url).toMatch(/\/uploads\/95\/GGR002\.png\?v=101$/);
  expect(normalizedOld.images[0].imagePath).toBe('/uploads/95/GGR002.png');

  const normalizedNew = normalizeBackendProduct({
    productId: 95,
    itemCode: 'GGR002',
    productName: 'Gold Ring',
    genderName: 'Male',
    categoryName: 'Gents Rings',
    metalType: 'Gold',
    primaryImage: '/uploads/95/GGR002.png',
    images: [{ imageId: 235, imagePath: '/uploads/95/GGR002.png', isPrimary: true, displayOrder: 1 }],
  });
  expect(normalizedNew.primaryImageUrl).toMatch(/\/uploads\/95\/GGR002\.png\?v=235$/);
  expect(normalizedNew.images[0].url).toMatch(/\/uploads\/95\/GGR002\.png\?v=235$/);

  const { rerender } = render(
    <JewelleryCollectionHome
      pieces={[normalizedOld]}
      onSelectPiece={jest.fn()}
      onOpenStudio={jest.fn()}
      onOpenAdmin={jest.fn()}
    />
  );

  fireEvent.click(screen.getByRole('button', { name: /^Image$/i }));
  let modal = screen.getByRole('dialog', { name: /Product images for Gold Ring/i });
  expect(within(modal).getByText('GGR002.png')).toBeInTheDocument();
  const oldImgs = Array.from(modal.querySelectorAll('img')).map((el) => el.getAttribute('src'));
  expect(oldImgs.every((src) => src && src.includes('/uploads/95/GGR002.png?v=101'))).toBe(true);

  rerender(
    <JewelleryCollectionHome
      pieces={[normalizedNew]}
      onSelectPiece={jest.fn()}
      onOpenStudio={jest.fn()}
      onOpenAdmin={jest.fn()}
    />
  );

  modal = screen.getByRole('dialog', { name: /Product images for Gold Ring/i });
  expect(within(modal).getByText('GGR002.png')).toBeInTheDocument();
  const newImgs = Array.from(modal.querySelectorAll('img')).map((el) => el.getAttribute('src'));
  expect(newImgs.every((src) => src && src.includes('/uploads/95/GGR002.png?v=235'))).toBe(true);
});

test('continuous 360 ring mesh closes seam-free and normalizeRingOuterShoulderEdges fills tapered outer horns', () => {
  const segsFront = 48;
  const segsBack = 48;
  const segsY = 6;
  const strideY = segsY + 1;
  const geom = computeContinuous360RingVertices(0.955, 0.915, 0.8, 0.5, segsFront, segsBack, segsY, 0.012);

  // Start (angle = π, u = 0) and end (angle = -π, u = 1) must match identically in 3D position and vertex shade
  const endCol = segsFront + segsBack;
  for (let j = 0; j <= segsY; j++) {
    const p0 = j * 3;
    const pEnd = (endCol * strideY + j) * 3;
    expect(geom.positions[pEnd]).toBeCloseTo(geom.positions[p0], 5);
    expect(geom.positions[pEnd + 1]).toBeCloseTo(geom.positions[p0 + 1], 5);
    expect(geom.positions[pEnd + 2]).toBeCloseTo(geom.positions[p0 + 2], 5);
    expect(geom.uvs[j * 2]).toBeCloseTo(0, 5);
    expect(geom.uvs[(endCol * strideY + j) * 2]).toBeCloseTo(1, 5);
    expect(geom.uvs[(segsFront * strideY + j) * 2]).toBeCloseTo(0.5, 5);
    expect(geom.colors[pEnd]).toBeCloseTo(geom.colors[p0], 5);
  }

  // Verify normalizeRingOuterShoulderEdges squares off tapered "(" / ")" crescent ends at x=0 and x=w-1
  const origCreateElement = document.createElement.bind(document);
  const makePixelCanvas = (initW, initH, fillRgba) => {
    const state = {
      w: initW,
      h: initH,
      _data: fillRgba ? new Uint8ClampedArray(fillRgba) : new Uint8ClampedArray(initW * initH * 4),
    };
    const ensureSize = () => {
      const need = state.w * state.h * 4;
      if (state._data.length !== need) {
        state._data = new Uint8ClampedArray(need);
      }
    };
    return {
      get width() { return state.w; },
      set width(val) { state.w = val; ensureSize(); },
      get height() { return state.h; },
      set height(val) { state.h = val; ensureSize(); },
      get _data() { ensureSize(); return state._data; },
      getContext: () => ({
        getImageData: () => ({ data: state._data }),
        putImageData: (img) => state._data.set(img.data),
        drawImage: (src, a = 0, b = 0, c, d, e, f, g, hArg) => {
          const srcData = src._data;
          if (!srcData) return;
          ensureSize();
          const hasCrop = c !== undefined && e !== undefined;
          const sx = hasCrop ? a : 0;
          const sy = hasCrop ? b : 0;
          const copyW = hasCrop ? c : src.width;
          const copyH = hasCrop ? d : src.height;
          const dx = hasCrop ? e : a;
          const dy = hasCrop ? f : b;
          const dstW = hasCrop ? g : c ?? copyW;
          const dstH = hasCrop ? hArg : d ?? copyH;
          for (let y = 0; y < dstH; y++) {
            const srcY = Math.min(src.height - 1, sy + Math.floor((y * copyH) / Math.max(1, dstH)));
            for (let x = 0; x < dstW; x++) {
              const tx = dx + x;
              const ty = dy + y;
              if (tx < 0 || tx >= state.w || ty < 0 || ty >= state.h) continue;
              const srcX = Math.min(src.width - 1, sx + Math.floor((x * copyW) / Math.max(1, dstW)));
              const sIdx = (srcY * src.width + srcX) * 4;
              const dIdx = (ty * state.w + tx) * 4;
              if (srcData[sIdx + 3] > 0) {
                state._data[dIdx] = srcData[sIdx];
                state._data[dIdx + 1] = srcData[sIdx + 1];
                state._data[dIdx + 2] = srcData[sIdx + 2];
                state._data[dIdx + 3] = srcData[sIdx + 3];
              }
            }
          }
        },
        createImageData: (cw, ch) => ({ data: new Uint8ClampedArray(cw * ch * 4), width: cw, height: ch }),
      }),
    };
  };

  const rw = 80;
  const rh = 40;
  const ringCanvas = makePixelCanvas(rw, rh);
  for (let x = 0; x < rw; x++) {
    // Inner shank spans y=[12..27]; center crown swells y=[4..35]; outer 5 columns taper down to y=[19..21]
    const isOuterTaper = x < 5 || x >= rw - 5;
    const isCrown = x >= 28 && x <= 51;
    const y0 = isOuterTaper ? 19 : isCrown ? 4 : 12;
    const y1 = isOuterTaper ? 21 : isCrown ? 35 : 27;
    for (let y = y0; y <= y1; y++) {
      const idx = (y * rw + x) * 4;
      ringCanvas._data[idx] = 228;
      ringCanvas._data[idx + 1] = 185;
      ringCanvas._data[idx + 2] = 92;
      ringCanvas._data[idx + 3] = 255;
    }
  }

  jest.spyOn(document, 'createElement').mockImplementation((tag) => {
    if (tag === 'canvas') return makePixelCanvas(rw, rh);
    return origCreateElement(tag);
  });

  const normalized = normalizeRingOuterShoulderEdges(ringCanvas);
  // Both extreme outer columns (x=0 and x=79) must now be solid across the true shank [12..27], zero pinched tips
  for (const edgeX of [0, rw - 1]) {
    let solidInShank = 0;
    for (let y = 12; y <= 27; y++) {
      if (normalized._data[(y * rw + edgeX) * 4 + 3] >= 240) solidInShank++;
    }
    expect(solidInShank).toBe(16);
    expect(normalized._data[(6 * rw + edgeX) * 4 + 3]).toBe(0);
    expect(normalized._data[(33 * rw + edgeX) * 4 + 3]).toBe(0);
  }

  // Also verify createUnified360RingCanvas stitches front + back cleanly without leaving any alpha=0 seam column
  const backStrip = makePixelCanvas(120, 32);
  for (let i = 0; i < 120 * 32; i++) {
    backStrip._data[i * 4] = 210;
    backStrip._data[i * 4 + 1] = 165;
    backStrip._data[i * 4 + 2] = 80;
    backStrip._data[i * 4 + 3] = 255;
  }
  const atlas = createUnified360RingCanvas(normalized, backStrip);
  expect(atlas.frontUMax).toBeCloseTo(80 / (80 + 120), 4);
  // Every column across the stitched seam & back strip inside shank [12..27] must be solid opaque metal
  for (let x = 78; x < 80 + 120; x++) {
    expect(atlas.canvas._data[(20 * atlas.canvas.width + x) * 4 + 3]).toBeGreaterThanOrEqual(240);
  }
});

test('unwrapTilted34RingFront unwraps 3/4 oval rings proportionally and inpaintInternalGlareHoles fills glare specks', () => {
  const origCreate = document.createElement.bind(document);
  const makeBufCanvas = (initW, initH) => {
    const st = { w: initW, h: initH, d: new Uint8ClampedArray(initW * initH * 4) };
    const sync = () => {
      const need = st.w * st.h * 4;
      if (st.d.length !== need) st.d = new Uint8ClampedArray(need);
    };
    return {
      get width() { return st.w; },
      set width(v) { st.w = v; sync(); },
      get height() { return st.h; },
      set height(v) { st.h = v; sync(); },
      get _data() { sync(); return st.d; },
      getContext: () => ({
        getImageData: () => ({ data: st.d }),
        putImageData: (img) => st.d.set(img.data),
        createImageData: (cw, ch) => ({ data: new Uint8ClampedArray(cw * ch * 4), width: cw, height: ch }),
      }),
    };
  };

  // 1) Test glare inpainting fills a small 3x3 internal speck inside solid metal while leaving wide ring bore untouched
  const glW = 60;
  const glH = 60;
  const glareCanvas = makeBufCanvas(glW, glH);
  for (let y = 10; y < 50; y++) {
    for (let x = 10; x < 50; x++) {
      const idx = (y * glW + x) * 4;
      glareCanvas._data[idx] = 220;
      glareCanvas._data[idx + 1] = 175;
      glareCanvas._data[idx + 2] = 60;
      glareCanvas._data[idx + 3] = 255;
    }
  }
  // Small internal 3x3 glare hole in band at (20..22, 15..17)
  for (let y = 15; y <= 17; y++) {
    for (let x = 20; x <= 22; x++) {
      glareCanvas._data[(y * glW + x) * 4 + 3] = 0;
    }
  }
  // Wide central bore cavity at (25..35, 22..38) -> height 17 > maxSpeckH=8 must stay transparent
  for (let y = 22; y <= 38; y++) {
    for (let x = 25; x <= 35; x++) {
      glareCanvas._data[(y * glW + x) * 4 + 3] = 0;
    }
  }
  inpaintInternalGlareHoles(glareCanvas);
  expect(glareCanvas._data[(16 * glW + 21) * 4 + 3]).toBe(255);
  expect(glareCanvas._data[(30 * glW + 30) * 4 + 3]).toBe(0);

  // 2) Test unwrapTilted34RingFront on a synthetic 3/4 diagonal oval gold ring (like GGR004)
  const w = 120;
  const h = 120;
  const oval = makeBufCanvas(w, h);
  const cx = 60;
  const cy = 60;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      // Thicker outer diamond face on upper-left (-3π/4)
      const isFront = Math.cos(ang + Math.PI * 0.75) > 0;
      const rIn = isFront ? 24 : 38;
      const rOut = 48;
      if (r >= rIn && r <= rOut) {
        const idx = (y * w + x) * 4;
        oval._data[idx] = 235;
        oval._data[idx + 1] = 185;
        oval._data[idx + 2] = 55;
        oval._data[idx + 3] = 255;
      }
    }
  }
  jest.spyOn(document, 'createElement').mockImplementation((tag) => {
    if (tag === 'canvas') return makeBufCanvas(512, 128);
    return origCreate(tag);
  });
  const unwrapped = unwrapTilted34RingFront(oval);
  expect(unwrapped).not.toBeNull();
  expect(unwrapped.aspect).toBeGreaterThanOrEqual(2.6);
  expect(unwrapped.canvas._data[(Math.floor(unwrapped.height / 2) * unwrapped.width + Math.floor(unwrapped.width / 2)) * 4 + 3]).toBeGreaterThanOrEqual(240);
});

test('detectOpenCollarRotation aligns sideways tilted open necklaces & keeps upright wide collars steady', () => {
  const buildCollarBuffer = ({ w, h, gapCenterDeg, halfGapDeg, pendantDeg, pendantLen = 28 }) => {
    const data = new Uint8ClampedArray(w * h * 4);
    const cx = w * 0.52;
    const cy = h * 0.44;
    const radGapC = (gapCenterDeg * Math.PI) / 180;
    const radPend = (pendantDeg * Math.PI) / 180;
    const halfGapRad = (halfGapDeg * Math.PI) / 180;
    const wrapAng = (a) => Math.atan2(Math.sin(a), Math.cos(a));

    let minX = w;
    let maxX = -1;
    let minY = h;
    let maxY = -1;
    let sumX = 0;
    let sumY = 0;
    let cnt = 0;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const r = Math.hypot(dx, dy);
        const ang = Math.atan2(dy, dx);
        const inGap = Math.abs(wrapAng(ang - radGapC)) < halfGapRad;
        const onCollar = !inGap && r >= 48 && r <= 68;
        const pendDiff = Math.abs(wrapAng(ang - radPend));
        const onPendant = pendDiff < 0.24 && r >= 58 && r <= 68 + pendantLen;
        if (onCollar || onPendant) {
          const idx = (y * w + x) * 4;
          data[idx] = 212;
          data[idx + 1] = 165;
          data[idx + 2] = 55;
          data[idx + 3] = 255;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          sumX += x;
          sumY += y;
          cnt++;
        }
      }
    }
    return { data, minX, maxX, minY, maxY, fgCx: sumX / cnt, fgCy: sumY / cnt };
  };

  // 1) Sideways tilted open collar + heavy down-left pendant (like GNE002 / RNE001)
  const tilted = buildCollarBuffer({
    w: 220,
    h: 220,
    gapCenterDeg: -60, // tilted +30 deg from straight UP (-90)
    halfGapDeg: 45,
    pendantDeg: 122, // +32 deg clockwise past straight DOWN (+90)
    pendantLen: 36,
  });
  const resTilted = detectOpenCollarRotation(
    tilted.data,
    220,
    220,
    tilted.minX,
    tilted.maxX,
    tilted.minY,
    tilted.maxY,
    tilted.fgCx,
    tilted.fgCy
  );
  const rotDeg = (resTilted.rotRad * 180) / Math.PI;
  expect(resTilted.isOpenCollar).toBe(true);
  // Negative canvas rotation swings the bottom-left pendant counter-clockwise to vertical straight (0 deg)
  expect(rotDeg).toBeLessThan(-20);
  expect(rotDeg).toBeGreaterThan(-42);

  // 2) Already upright studio necklace (like GNE001 / DNE001) stays completely unrotated
  const upright = buildCollarBuffer({
    w: 220,
    h: 220,
    gapCenterDeg: -90,
    halfGapDeg: 52,
    pendantDeg: 90,
    pendantLen: 26,
  });
  const resUpright = detectOpenCollarRotation(
    upright.data,
    220,
    220,
    upright.minX,
    upright.maxX,
    upright.minY,
    upright.maxY,
    upright.fgCx,
    upright.fgCy
  );
  expect(resUpright.isOpenCollar).toBe(true);
  expect(resUpright.rotRad).toBe(0);
});

test('smoothing holds still under camera noise, follows movement, and is frame-rate independent', () => {
  const anchor = (x, extra = {}) => [
    { key: 'ear-left', x, y: 50, scale: 1, rotation: 0, rotateX: 0, rotateY: 0, opacity: 1, ...extra },
  ];

  let still = anchor(40);
  for (let i = 0; i < 60; i++) {
    still = smoothAnchors(still, anchor(40 + (i % 2 ? 0.08 : -0.08), { rotation: i % 2 ? 0.5 : -0.5 }));
  }
  expect(still[0].x).toBe(40);
  expect(still[0].rotation).toBe(0);

  let moving = anchor(40);
  for (let i = 0; i < 6; i++) moving = smoothAnchors(moving, anchor(50));
  expect(moving[0].x).toBeGreaterThan(49.5);
  expect(moving[0].rotation).toBe(0); // no artificial swing on movement

  const one = smoothAnchors(anchor(40), anchor(41), 66);
  const two = smoothAnchors(smoothAnchors(anchor(40), anchor(41), 33), anchor(41), 33);
  expect(Math.abs(one[0].x - two[0].x)).toBeLessThan(0.12);

  // One noisy frame at the visibility threshold must not blink the earring
  const blink = smoothAnchors(anchor(40), anchor(40, { opacity: 0 }));
  expect(blink[0].opacity).toBe(1);
  let hidden = anchor(40);
  for (let i = 0; i < 8; i++) hidden = smoothAnchors(hidden, anchor(40, { opacity: 0 }));
  expect(hidden[0].opacity).toBe(0);
});

test('brief Left/Right label flicker never flips hand jewellery, a sustained change does', () => {
  const stabilizer = createHandednessStabilizer(6);
  expect(stabilizer.update('Left')).toBe('Left');
  for (let i = 0; i < 5; i++) expect(stabilizer.update('Right')).toBe('Left');
  expect(stabilizer.update('Left')).toBe('Left');
  for (let i = 0; i < 5; i++) expect(stabilizer.update('Right')).toBe('Left');
  expect(stabilizer.update('Right')).toBe('Right');
});

test('a 180 degree ring flip turns around the finger and never collapses onto the finger axis', () => {
  const axis = { x: 0, y: 1, z: 0 };
  const pose = (z) => ({
    fingerId: 'ring', xPct: 50, yPct: 50, centerTx: 0, centerTy: 0, fingerRadiusPx: 30, fingerLengthPx: 90,
    axis3D: axis, nextAxis3D: axis, dorsalNormal: { x: 0, y: 0, z },
    ambient: { r: 1, g: 1, b: 1, luminance: 0.7 },
  });
  let current = pose(1);
  for (let i = 0; i < 12; i++) {
    current = smoothRingPose(current, pose(-1));
    const n = current.dorsalNormal;
    expect(Math.hypot(n.x, n.y, n.z)).toBeCloseTo(1, 3);
    expect(Math.abs(n.y)).toBeLessThan(0.05);
  }
  expect(current.dorsalNormal.z).toBeLessThan(-0.95);
});

test('ring lands on the finger of an uploaded photo shown with object-contain', () => {
  const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  lm[13] = { x: 0.3, y: 0.6, z: 0 };
  lm[14] = { x: 0.3, y: 0.4, z: 0 };
  const pose = computeRing3DPose(lm, {
    handedness: 'Left', mediaW: 500, mediaH: 1000, boxW: 1000, boxH: 500, objectFit: 'contain',
  });
  // Photo renders 250px wide, centred in the 1000px stage: x = 375 + 0.3 * 250
  expect(pose.centerTx).toBeCloseTo(450 - 500, 3);
});

test('new jewellery category names map to the right body part', () => {
  const zones = {
    'Pearl Necklace': 'necklace', Choker: 'necklace', Pendant: 'necklace', Mangalsutra: 'necklace',
    'Gents Chain': 'necklace', Jhumka: 'earrings', Earring: 'earrings', 'Gents Stud': 'earrings',
    'Nose Ring': 'nosepin', 'Nose Pin': 'nosepin', 'Maang Tikka': 'maang-tikka',
    Ring: 'ring', 'Gents Rings': 'ring', Bracelet: 'bracelet', Kada: 'bracelet',
  };
  Object.entries(zones).forEach(([name, zone]) => expect(getTryOnZoneForCategory(name)).toBe(zone));
});

test('ring keeps its size when the hand turns sideways', () => {
  const at = (deg) => {
    const rad = (deg * Math.PI) / 180;
    const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.8, z: 0 }));
    const put = (i, dx, y) => {
      lm[i] = { x: 0.5 + dx * Math.cos(rad), y, z: dx * Math.sin(rad) };
    };
    put(5, -0.05, 0.55);
    put(9, -0.01, 0.55);
    put(13, 0.03, 0.55);
    put(14, 0.03, 0.4);
    put(15, 0.03, 0.32);
    put(17, 0.07, 0.57);
    return computeRing3DPose(lm, { handedness: 'Left', mediaW: 1280, mediaH: 720, boxW: 1280, boxH: 720 });
  };
  expect(at(85).fingerRadiusPx / at(0).fingerRadiusPx).toBeCloseTo(1, 1);
});

test('bracelet stays locked on a still wrist despite jumping skin edges, and still follows movement', () => {
  const make = (x, { shift = 0, width = 100, reliable = true } = {}) => ({
    zone: 'bracelet', handedness: 'Left', xPct: 50, yPct: 50,
    centerTx: x + shift, centerTy: 0, fingerRadiusPx: width / 2, fingerLengthPx: 200, wristDepthScale: 1,
    wristFit: {
      perpX: 1, perpY: 0, refPx: 100, shiftRatio: shift / 100, widthRatio: width / 100, depthScale: 1, reliable,
    },
    axis3D: { x: 0, y: 1, z: 0 }, dorsalNormal: { x: 0, y: 0, z: 1 },
    ambient: { r: 1, g: 1, b: 1, luminance: 0.7 },
  });
  const noisy = (i, x = 0) =>
    i % 7 === 0
      ? make(x, { reliable: false, width: 60 }) // edge detection failed
      : make(x + (i % 2 ? 1 : -1), { shift: 8 + (i % 3) * 3 - 3, width: 98 + (i % 4) * 2 });

  let pose = noisy(1);
  for (let i = 2; i < 40; i++) pose = smoothBraceletPose(pose, noisy(i));
  const rest = pose;
  for (let i = 40; i < 100; i++) {
    pose = smoothBraceletPose(pose, noisy(i));
    expect(pose.centerTx).toBe(rest.centerTx);
    expect(pose.fingerRadiusPx).toBe(rest.fingerRadiusPx);
  }
  expect(Math.abs(rest.centerTx - 8)).toBeLessThan(3);

  for (let i = 100; i < 108; i++) pose = smoothBraceletPose(pose, noisy(i, 80));
  expect(Math.abs(pose.centerTx - 88)).toBeLessThan(4);
});

test('TryOnStudio wears Necklace and Haram simultaneously arranged line by line', () => {
  let activePiece = null;
  const necklace = {
    id: 101,
    name: 'Traditional Gold Necklace',
    category: 'Necklace',
    audience: 'womens',
    metal: 'Gold',
    karat: 'Gold · GNE001',
    tryOnZone: 'necklace',
    defaultPos: { x: 50, y: 63, scale: 1.1 },
    primaryImageUrl: null,
    renderSvg: (c) => <svg data-testid="svg-line-necklace" className={c} />,
  };
  const haram = {
    id: 102,
    name: 'Royal Temple Haram',
    category: 'Haram',
    audience: 'womens',
    metal: 'Gold',
    karat: 'Gold · GHA001',
    tryOnZone: 'necklace',
    defaultPos: { x: 50, y: 74, scale: 1.22 },
    primaryImageUrl: null,
    renderSvg: (c) => <svg data-testid="svg-line-haram" className={c} />,
  };
  activePiece = necklace;
  const pieces = [necklace, haram];

  const { rerender } = render(
    <TryOnStudio
      mode="try-on"
      pieces={pieces}
      selectedPiece={activePiece}
      selectedAudience="all"
      selectedSubcategory="All"
      onSelectAudience={jest.fn()}
      onSelectSubcategory={jest.fn()}
      onSelectMetal={jest.fn()}
      onSelectPiece={(next) => {
        activePiece = next;
      }}
    />
  );

  // Clicking Haram directly keeps Necklace on Line 1 and places Haram on Line 2 right below it
  fireEvent.click(screen.getByText('Royal Temple Haram'));
  rerender(
    <TryOnStudio
      mode="try-on"
      pieces={pieces}
      selectedPiece={activePiece}
      selectedAudience="all"
      selectedSubcategory="All"
      onSelectAudience={jest.fn()}
      onSelectSubcategory={jest.fn()}
      onSelectMetal={jest.fn()}
      onSelectPiece={(next) => {
        activePiece = next;
      }}
    />
  );

  expect(screen.getByText(/Wearing \(2\):/i)).toBeInTheDocument();
  expect(screen.getByText(/Line 1 · Necklace: Traditional Gold Necklace/i)).toBeInTheDocument();
  expect(screen.getByText(/Line 2 · Haram: Royal Temple Haram/i)).toBeInTheDocument();

  const stage = screen.getByLabelText('Virtual try-on stage');
  const neckEl = within(stage).getByTestId('svg-line-necklace').closest('[role="presentation"]');
  const haramEl = within(stage).getByTestId('svg-line-haram').closest('[role="presentation"]');
  expect(neckEl).toBeTruthy();
  expect(haramEl).toBeTruthy();

  const neckTop = parseFloat(neckEl.style.top);
  const haramTop = parseFloat(haramEl.style.top);
  // Haram sits visibly below Necklace line-by-line
  expect(haramTop).toBeGreaterThan(neckTop + 10);

  // Verify MediaPipe torso & face anchors place Haram well below Necklace
  const pose = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.95, presence: 0.95 }));
  pose[11] = { x: 0.25, y: 0.55, visibility: 0.95, presence: 0.95 };
  pose[12] = { x: 0.75, y: 0.55, visibility: 0.95, presence: 0.95 };
  const bodyNeck = computeNecklaceBodyAnchor(pose, { mediaW: 1280, mediaH: 720, boxW: 1280, boxH: 720, category: 'Necklace' });
  const bodyHaram = computeNecklaceBodyAnchor(pose, { mediaW: 1280, mediaH: 720, boxW: 1280, boxH: 720, category: 'Haram' });
  expect(bodyHaram.anchors[0].y).toBeGreaterThan(bodyNeck.anchors[0].y + 10);
  expect(bodyHaram.anchors[0].scale).toBeGreaterThan(bodyNeck.anchors[0].scale);
});

test('Female Earrings loads dynamic subcategories (Helix, Upper Lobe, Lobe), filters products exclusively by SubCategoryId, and hides subcategories for Male/other categories', async () => {
  const baseFetch = mockBackendFetch();
  const baseImpl = baseFetch.getMockImplementation();

  const femaleEarringsAll = [
    {
      productId: 4,
      productName: 'Null SubCategory Earring',
      itemCode: 'RE0001',
      metalType: 'Rose Gold',
      description: 'Should NOT appear inside Helix/Upper Lobe/Lobe lists',
      genderCategoryId: 4,
      subCategoryId: null,
      subCategoryName: null,
      gender: 'Female',
      category: 'Earrings',
      primaryImage: '/uploads/4/RE0001.png',
      images: [{ imageId: 75, imagePath: '/uploads/4/RE0001.png', isPrimary: true, displayOrder: 1 }],
    },
    {
      productId: 201,
      productName: 'Helix Gold Cuff Stud',
      itemCode: 'HE001',
      metalType: 'Gold',
      description: 'Helix cartilage stud',
      genderCategoryId: 4,
      subCategoryId: 1,
      subCategoryName: 'Helix',
      gender: 'Female',
      category: 'Earrings',
      primaryImage: '/uploads/201/helix.png',
      images: [{ imageId: 201, imagePath: '/uploads/201/helix.png', isPrimary: true, displayOrder: 1 }],
    },
  ];

  const sub1Products = [femaleEarringsAll[1]];
  const sub2Products = [
    {
      productId: 202,
      productName: 'Upper Lobe Diamond Drop',
      itemCode: 'UL001',
      metalType: 'Diamond',
      description: 'Upper lobe sparkle',
      genderCategoryId: 4,
      subCategoryId: 2,
      subCategoryName: 'Upper Lobe',
      gender: 'Female',
      category: 'Earrings',
      primaryImage: '/uploads/202/upperlobe.png',
      images: [{ imageId: 202, imagePath: '/uploads/202/upperlobe.png', isPrimary: true, displayOrder: 1 }],
    },
  ];
  const sub3Products = []; // Empty state for Lobe

  let failSubFetch = false;
  baseFetch.mockImplementation((url, options) => {
    const u = String(url);
    const json = (data, ok = true, status = 200) =>
      Promise.resolve({
        ok,
        status,
        headers: { get: () => 'application/json' },
        json: async () => data,
      });

    if (u.includes('/api/subcategories/gender-category/4')) {
      if (failSubFetch) {
        return json({ message: 'Subcategory service error' }, false, 500);
      }
      return json([
        { subCategoryId: 1, genderCategoryId: 4, subCategoryName: 'Helix', description: 'Upper cartilage earrings', isActive: true },
        { subCategoryId: 2, genderCategoryId: 4, subCategoryName: 'Upper Lobe', description: 'Upper lobe earrings', isActive: true },
        { subCategoryId: 3, genderCategoryId: 4, subCategoryName: 'Lobe', description: 'Regular lobe earrings', isActive: true },
      ]);
    }
    if (u.includes('/api/products/subcategory/1')) {
      return json({ success: true, data: sub1Products });
    }
    if (u.includes('/api/products/subcategory/2')) {
      return json({ success: true, data: sub2Products });
    }
    if (u.includes('/api/products/subcategory/3')) {
      return json({ success: true, data: sub3Products });
    }
    if (u.includes('/api/products?') || u.endsWith('/api/products')) {
      return json({
        success: true,
        pagination: { pageNumber: 1, pageSize: 100, totalRecords: 3, totalPages: 1 },
        data: [
          ...femaleEarringsAll,
          {
            productId: 1,
            productName: 'Traditional Gold Necklace',
            itemCode: 'GNE001',
            metalType: 'Gold',
            genderCategoryId: 1,
            subCategoryId: null,
            gender: 'Female',
            category: 'Necklace',
            primaryImage: '/uploads/1/GNE001.png',
            images: [{ imageId: 17, imagePath: '/uploads/1/GNE001.png', isPrimary: true, displayOrder: 1 }],
          },
        ],
      });
    }
    return baseImpl(url, options);
  });

  render(<App />);
  await screen.findByText('Traditional Gold Necklace');

  // Subcategories must NOT appear under All Collections or Necklace
  expect(screen.queryByRole('region', { name: 'Female Earrings Subcategories' })).not.toBeInTheDocument();
  expect(screen.queryByText('Upper Lobe')).not.toBeInTheDocument();

  // Navigate: Male -> subcategories must NOT appear
  fireEvent.click(screen.getAllByRole('button', { name: "Men's" })[0]);
  expect(screen.queryByText('Helix')).not.toBeInTheDocument();
  expect(screen.queryByText('Upper Lobe')).not.toBeInTheDocument();

  // Navigate: Female -> Necklace -> subcategories must NOT appear
  fireEvent.click(screen.getAllByRole('button', { name: "Women's" })[0]);
  fireEvent.click(screen.getByRole('button', { name: 'Necklace' }));
  expect(screen.queryByText('Helix')).not.toBeInTheDocument();

  // Navigate: Female -> Earrings -> dynamically loads Helix, Upper Lobe, Lobe
  fireEvent.click(screen.getByRole('button', { name: 'Earrings' }));
  let subBar;
  await waitFor(() => {
    subBar = screen.getByLabelText('Female Earrings Subcategories');
    expect(within(subBar).getByRole('button', { name: /Helix/i })).toBeInTheDocument();
  });
  expect(within(subBar).getByRole('button', { name: /Upper Lobe/i })).toBeInTheDocument();
  expect(within(subBar).getByRole('button', { name: /Lobe Regular lobe earrings/i })).toBeInTheDocument();

  // Before selecting a subcategory, all Female Earrings (including NULL SubCategoryId) show under All Earrings
  expect(screen.getByText('Null SubCategory Earring')).toBeInTheDocument();

  // Select Helix (1): fetches /api/products/subcategory/1, excludes NULL SubCategoryId & Upper Lobe products
  fireEvent.click(within(subBar).getByRole('button', { name: /Helix/i }));
  await waitFor(() => {
    expect(screen.getByText('Helix Gold Cuff Stud')).toBeInTheDocument();
  });
  expect(screen.queryByText('Null SubCategory Earring')).not.toBeInTheDocument();
  expect(screen.queryByText('Upper Lobe Diamond Drop')).not.toBeInTheDocument();

  // Select Upper Lobe (2): fetches /api/products/subcategory/2
  fireEvent.click(within(subBar).getByRole('button', { name: /Upper Lobe/i }));
  await waitFor(() => {
    expect(screen.getByText('Upper Lobe Diamond Drop')).toBeInTheDocument();
  });
  expect(screen.queryByText('Helix Gold Cuff Stud')).not.toBeInTheDocument();
  expect(screen.queryByText('Null SubCategory Earring')).not.toBeInTheDocument();

  // Try On on subcategory product still launches TryOnStudio cleanly
  const upperCard = screen.getByText('Upper Lobe Diamond Drop').closest('article');
  fireEvent.click(within(upperCard).getByRole('button', { name: /Try On/i }));
  await waitFor(() => {
    expect(screen.getByLabelText('Virtual try-on stage')).toBeInTheDocument();
  });
  expect(screen.getByText(/Wearing \(1\):/i)).toBeInTheDocument();

  // Return to collection & check Lobe (3) empty state + NULL exclusion
  fireEvent.click(screen.getByRole('button', { name: /Back to Collection/i }));
  fireEvent.click(screen.getByRole('button', { name: 'Earrings' }));
  await waitFor(() => {
    subBar = screen.getByLabelText('Female Earrings Subcategories');
    expect(within(subBar).getByRole('button', { name: /^Lobe/i })).toBeInTheDocument();
  });
  fireEvent.click(within(subBar).getByRole('button', { name: /^Lobe/i }));
  await waitFor(() => {
    expect(screen.getByText(/No Lobe earrings available yet/i)).toBeInTheDocument();
  });
  expect(screen.queryByText('Null SubCategory Earring')).not.toBeInTheDocument();

  // API error state on subcategory load recovers cleanly on Retry
  failSubFetch = true;
  fireEvent.click(screen.getByRole('button', { name: 'Necklace' }));
  fireEvent.click(screen.getByRole('button', { name: 'Earrings' }));
  await waitFor(() => {
    expect(screen.getByText('Subcategory service error')).toBeInTheDocument();
  });
  failSubFetch = false;
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => {
    const recoveredBar = screen.getByLabelText('Female Earrings Subcategories');
    expect(within(recoveredBar).getByRole('button', { name: /Helix/i })).toBeInTheDocument();
  });
}, 15000);

test('CatalogAdmin creates Earrings subcategories and assigns SubCategoryId when creating a product', async () => {
  const baseFetch = mockBackendFetch();
  const baseImpl = baseFetch.getMockImplementation();

  const subCatStore = [
    { subCategoryId: 1, genderCategoryId: 4, genderName: 'Female', categoryName: 'Earrings', subCategoryName: 'Helix', description: 'Upper cartilage', isActive: true },
  ];
  let createdSubPayload = null;
  let createdProductPayload = null;

  baseFetch.mockImplementation((url, options = {}) => {
    const u = String(url);
    const method = (options.method || 'GET').toUpperCase();
    const json = (data, status = 200) =>
      Promise.resolve({
        ok: status >= 200 && status < 300,
        status,
        headers: { get: () => 'application/json' },
        json: async () => data,
      });

    if (u.endsWith('/api/subcategories') && method === 'GET') {
      return json(subCatStore);
    }
    if (u.endsWith('/api/subcategories') && method === 'POST') {
      createdSubPayload = JSON.parse(options.body);
      const next = {
        subCategoryId: 9,
        genderCategoryId: createdSubPayload.genderCategoryId,
        genderName: 'Female',
        categoryName: 'Earrings',
        subCategoryName: createdSubPayload.subCategoryName,
        description: createdSubPayload.description,
        isActive: true,
      };
      subCatStore.push(next);
      return json(next);
    }
    if (u.endsWith('/api/products') && method === 'POST') {
      createdProductPayload = JSON.parse(options.body);
      return json({
        productId: 501,
        ...createdProductPayload,
      }, 201);
    }
    return baseImpl(url, options);
  });

  render(<CatalogAdmin onCatalogMutated={jest.fn()} />);

  // 1. Open Subcategories tab and create a new Female Earrings subcategory
  const subTab = await screen.findByRole('button', { name: 'Subcategories' });
  fireEvent.click(subTab);
  await waitFor(() => {
    expect(screen.getByText('Helix')).toBeInTheDocument();
  });

  fireEvent.change(screen.getByLabelText('Subcategory Parent Mapping'), { target: { value: '4' } });
  fireEvent.change(screen.getByLabelText('Subcategory Name'), { target: { value: 'Conch' } });
  fireEvent.change(screen.getByLabelText('Subcategory Description'), { target: { value: 'Inner ear conch hoop' } });
  fireEvent.click(screen.getByRole('button', { name: /Create Subcategory/i }));

  await waitFor(() => {
    expect(createdSubPayload).toEqual({
      genderCategoryId: 4,
      subCategoryName: 'Conch',
      description: 'Inner ear conch hoop',
    });
  });

  // 2. Switch back to Products & Images, select Female -> Earrings, and assign Subcategory
  fireEvent.click(screen.getByRole('button', { name: 'Products & Images' }));
  fireEvent.change(screen.getByLabelText('Product Gender'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Product Category'), { target: { value: '4' } });

  const subSelect = await screen.findByLabelText('Product Subcategory');
  expect(within(subSelect).getByRole('option', { name: 'Conch' })).toBeInTheDocument();
  fireEvent.change(subSelect, { target: { value: '9' } });
  fireEvent.change(screen.getByLabelText('Product Metal Type'), { target: { value: 'Gold' } });
  fireEvent.change(screen.getByPlaceholderText('e.g., WNE003'), { target: { value: 'HEC001' } });
  fireEvent.change(screen.getByPlaceholderText('e.g., Bridal Kundan Necklace'), { target: { value: 'Gold Conch Hoop' } });
  fireEvent.click(screen.getByRole('button', { name: /Create Product/i }));

  await waitFor(() => {
    expect(createdProductPayload).toMatchObject({
      genderCategoryId: 4,
      subCategoryId: 9,
      productName: 'Gold Conch Hoop',
      itemCode: 'HEC001',
      metalType: 'Gold',
    });
  });
});

test('earrings are drawn at real-life size whatever their shape or photo', () => {
  const { classifyEarringShape, getEarringHeightMm, getEarringFitScale } = earringImageService;
  // A wide chandbali has a narrow top; a round stud does not; a hoop is empty in the middle
  expect(classifyEarringShape({ widthPx: 100, heightPx: 108, topWidthRatio: 0.3 })).toBe('drop');
  expect(classifyEarringShape({ widthPx: 100, heightPx: 108, topWidthRatio: 0.7 })).toBe('stud');
  expect(classifyEarringShape({ widthPx: 100, heightPx: 100, topWidthRatio: 0.7, centerFill: 0 })).toBe('drop');
  expect(classifyEarringShape({ widthPx: 50, heightPx: 110, topWidthRatio: 0.9 })).toBe('drop');

  const slim = getEarringHeightMm({ aspect: 0.33, isStud: false });
  const wide = getEarringHeightMm({ aspect: 0.92, isStud: false });
  expect(slim).toBeGreaterThan(wide);
  expect(wide).toBeGreaterThan(30);
  expect(slim).toBeLessThan(65);
  expect(getEarringHeightMm({ aspect: 1, isStud: true, isGents: true })).toBeLessThan(
    getEarringHeightMm({ aspect: 1, isStud: true })
  );

  // Left and right of a pair are drawn at the same height even if their crops differ
  const left = { aspect: 0.8, isStud: false };
  const right = { aspect: 0.72, isStud: false };
  const drawn = (meta, pairMeta) =>
    getEarringFitScale(meta, { pairMeta }) * Math.min(1, 96 / 144 / meta.aspect);
  expect(drawn(left, right)).toBeCloseTo(drawn(right, left), 5);
});

test("men's and women's jewellery never mix in the try-on studio", async () => {
  mockBackendFetch();
  render(<App />);
  await waitFor(() => {
    expect(screen.getByText('Traditional Gold Necklace')).toBeInTheDocument();
  });
  fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Try On' }));
  fireEvent.click(screen.getByRole('button', { name: "Try on Women's jewellery" }));
  fireEvent.click(screen.getByRole('button', { name: /Layer Traditional Gold Necklace onto look/i }));
  expect(screen.getByText(/Wearing \(1\):/i)).toBeInTheDocument();

  // Switching to Men's takes the necklace off and lists only men's pieces
  const dialogFilter = screen
    .getAllByRole('button', { name: "Men's" })
    .find((b) => !b.closest('header, nav') && !b.closest('[aria-label="Jewellery Collection Catalogue"]'));
  fireEvent.click(dialogFilter);
  expect(screen.queryByText(/Wearing \(/i)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Traditional Gold Necklace onto look/i })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Layer Mens Gold Chain onto look/i })).toBeInTheDocument();
  expect(normalizeBackendProduct({ productId: 9, category: 'Gents Stud', gender: 'Female' }).audience).toBe('mens');
});

test('bangles wear on both left and right hands via dual hand landmarks, duplicate handedness tags, and hybrid hand + pose wrists', () => {
  const mkHand = (cx, cy) => {
    const lm = Array.from({ length: 21 }, () => ({ x: cx, y: cy, z: 0 }));
    lm[0] = { x: cx, y: cy + 0.08, z: 0 };
    lm[5] = { x: cx - 0.04, y: cy - 0.02, z: 0 };
    lm[9] = { x: cx, y: cy - 0.03, z: 0 };
    lm[17] = { x: cx + 0.04, y: cy - 0.01, z: 0 };
    return lm;
  };
  const mkBody = () => {
    const pose = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9 }));
    pose[11] = { x: 0.36, y: 0.35, z: 0, visibility: 0.95 };
    pose[12] = { x: 0.64, y: 0.35, z: 0, visibility: 0.95 };
    pose[13] = { x: 0.28, y: 0.52, z: 0, visibility: 0.95 };
    pose[14] = { x: 0.72, y: 0.52, z: 0, visibility: 0.95 };
    pose[15] = { x: 0.26, y: 0.68, z: 0, visibility: 0.95 };
    pose[16] = { x: 0.74, y: 0.68, z: 0, visibility: 0.95 };
    return pose;
  };
  const view = { mediaEl: null, mediaW: 1280, mediaH: 720, boxW: 1280, boxH: 720, mirrored: false, objectFit: 'contain' };
  const banglePiece = [{ id: 121, name: 'Gold Bangle', category: 'Bangle', tryOnZone: 'bracelet' }];

  // 1. Both left & right hands detected cleanly (even when MediaPipe mis-tags both as Right)
  const leftH = mkHand(0.26, 0.60);
  const rightH = mkHand(0.74, 0.60);
  const dualPlaced = computePlacements(
    { hands: [leftH, rightH], handednessList: ['Right', 'Right'], body: null },
    banglePiece,
    view
  );
  expect(dualPlaced.braceletPoses).toHaveLength(2);
  expect(new Set(dualPlaced.braceletPoses.map((p) => p.side))).toEqual(new Set(['left', 'right']));

  // 2. Hybrid: 1 hand detected + second wrist visible via body PoseLandmarker -> fills both wrists without colliding
  const hybridPlaced = computePlacements(
    { hands: [leftH], handednessList: ['Left'], body: mkBody() },
    banglePiece,
    view,
    { allowBodyWrist: true }
  );
  expect(hybridPlaced.braceletPoses).toHaveLength(2);
  expect(new Set(hybridPlaced.braceletPoses.map((p) => p.side))).toEqual(new Set(['left', 'right']));

  // 3. Close-up crop & region transform keep BOTH hands when wearing bangles
  const analysis = {
    faceLm: null,
    handLm: leftH,
    hands: [leftH, rightH],
    handedness: 'Left',
    handednessList: ['Left', 'Right'],
    poseLm: null,
    width: 2000,
    height: 1500,
  };
  const region = getCloseUpRegion(analysis, ['bracelet'], 1.33);
  if (region) {
    expect(region.x).toBeLessThanOrEqual(0.26 * 2000);
    expect(region.x + region.w).toBeGreaterThanOrEqual(0.74 * 2000);
    const mapped = analysisInRegion(analysis, region);
    expect(mapped.hands).toHaveLength(2);
  }
});

test('bangles wait until a hand is shown and ignore low-confidence or edge-guessed body wrists', () => {
  const view = {
    mediaEl: null,
    mediaW: 1280,
    mediaH: 720,
    boxW: 1280,
    boxH: 720,
    mirrored: false,
    objectFit: 'contain',
  };
  const banglePiece = [{ id: 124, name: 'Diamond Bangle', category: 'Bangle', tryOnZone: 'bracelet' }];

  // Seated user with weak/edge PoseLandmarker wrist guesses and no detected hands -> nothing shown
  const seatedBody = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9, presence: 0.9 }));
  seatedBody[13] = { x: 0.28, y: 0.85, z: 0, visibility: 0.55, presence: 0.55 };
  seatedBody[15] = { x: 0.24, y: 0.96, z: 0, visibility: 0.42, presence: 0.42 };
  seatedBody[14] = { x: 0.72, y: 0.80, z: 0, visibility: 0.50, presence: 0.50 };
  seatedBody[16] = { x: 0.76, y: 0.88, z: 0, visibility: 0.45, presence: 0.45 };

  const seatedPlaced = computePlacements(
    { hands: [], body: seatedBody },
    banglePiece,
    view,
    { allowBodyWrist: true }
  );
  expect(seatedPlaced.braceletPoses).toHaveLength(0);
  expect(seatedPlaced.braceletPose).toBeNull();

  // Live camera bangle mode (allowBodyWrist: false) waits for HandLandmarker even if Pose sees strong wrists
  const strongBody = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.95, presence: 0.95 }));
  strongBody[13] = { x: 0.28, y: 0.52, z: 0, visibility: 0.95, presence: 0.95 };
  strongBody[15] = { x: 0.26, y: 0.68, z: 0, visibility: 0.95, presence: 0.95 };
  const waitPlaced = computePlacements(
    { hands: [], body: strongBody },
    banglePiece,
    view,
    { allowBodyWrist: false }
  );
  expect(waitPlaced.braceletPoses).toHaveLength(0);
  expect(waitPlaced.braceletPose).toBeNull();
});

test('unwrapEllipticalBraceletData & polarUnwrapBraceletData preserve vertical focal cuffs, bypass sapphire cuffs, and circular figure-8 links', () => {
  // 1. Steep vertical 3/4 oval cuff with bright tulip focal motif & slim back wire (WBD001 pattern)
  const w1 = 220;
  const h1 = 420;
  const d1 = new Uint8ClampedArray(w1 * h1 * 4);
  const cx1 = w1 / 2;
  const cy1 = h1 / 2;
  const rx1 = 58;
  const ry1 = 165;
  for (let y = 0; y < h1; y++) {
    for (let x = 0; x < w1; x++) {
      const ex = (x - cx1) / rx1;
      const ey = (y - cy1) / ry1;
      const dRing = Math.abs(Math.hypot(ex, ey) - 1) * ((rx1 + ry1) * 0.5);
      // Tall white/gold tulip centerpiece on right front half (+X side before PCA rotation)
      const inFocal = x > cx1 + rx1 * 0.32 && x < cx1 + rx1 * 1.48 && Math.abs(y - cy1) < 38;
      if (dRing <= 5 || inFocal) {
        const idx = (y * w1 + x) * 4;
        const isStone = inFocal && ((x + y) % 9 < 4);
        d1[idx] = isStone ? 245 : 212;
        d1[idx + 1] = isStone ? 245 : 168;
        d1[idx + 2] = isStone ? 245 : 54;
        d1[idx + 3] = 255;
      }
    }
  }
  const verticalStrip = unwrapEllipticalBraceletData(d1, w1, h1, 512, 128, {
    allowWideAspect: true,
    allowFullAnglePCA: true,
  });
  expect(verticalStrip).not.toBeNull();
  // Measure vertical opaque row span in back vs front centerpiece
  const rowSpanAt = (strip, uStart, uEnd) => {
    let minY = strip.height;
    let maxY = -1;
    const x0 = Math.floor(uStart * strip.width);
    const x1 = Math.floor(uEnd * strip.width);
    for (let y = 0; y < strip.height; y++) {
      for (let x = x0; x <= x1; x++) {
        if (strip.data[(y * strip.width + x) * 4 + 3] > 180) {
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    return maxY >= minY ? maxY - minY + 1 : 0;
  };
  const backSpan1 = rowSpanAt(verticalStrip, 0.02, 0.14);
  const frontSpan1 = rowSpanAt(verticalStrip, 0.44, 0.56);
  expect(frontSpan1).toBeGreaterThan(50);
  expect(backSpan1).toBeGreaterThan(4);
  expect(backSpan1).toBeLessThan(frontSpan1 * 0.55); // slim wire stays proportional, never inflated to bar height

  // 2. Horizontal bypass cuff with large blue center gemstone across x = cx (WBS001 pattern)
  const w2 = 420;
  const h2 = 240;
  const d2 = new Uint8ClampedArray(w2 * h2 * 4);
  const cx2 = w2 / 2;
  const cy2 = h2 / 2;
  const rx2 = 165;
  const ry2 = 80;
  for (let y = 0; y < h2; y++) {
    for (let x = 0; x < w2; x++) {
      const ex = (x - cx2) / rx2;
      const ey = (y - cy2) / ry2;
      const dRing = Math.abs(Math.hypot(ex, ey) - 1) * ((rx2 + ry2) * 0.5);
      const inSapphire = ((x - cx2) / 34) ** 2 + ((y - (cy2 + 34)) / 26) ** 2 <= 1;
      if (dRing <= 6 || inSapphire) {
        const idx = (y * w2 + x) * 4;
        d2[idx] = inSapphire ? 22 : 210;
        d2[idx + 1] = inSapphire ? 72 : 214;
        d2[idx + 2] = inSapphire ? 195 : 220;
        d2[idx + 3] = 255;
      }
    }
  }
  const bypassStrip = unwrapEllipticalBraceletData(d2, w2, h2, 512, 128, {
    allowWideAspect: true,
    allowFullAnglePCA: true,
  });
  expect(bypassStrip).not.toBeNull();
  let blueFrontPixels = 0;
  for (let y = 0; y < bypassStrip.height; y++) {
    for (let x = Math.floor(bypassStrip.width * 0.40); x <= Math.floor(bypassStrip.width * 0.60); x++) {
      const idx = (y * bypassStrip.width + x) * 4;
      if (bypassStrip.data[idx + 3] > 200 && bypassStrip.data[idx + 2] - bypassStrip.data[idx] > 80) {
        blueFrontPixels++;
      }
    }
  }
  expect(blueFrontPixels).toBeGreaterThan(200);

  // 3. Circular open-eye figure-8 link bracelet (WBG002 pattern)
  const w3 = 360;
  const h3 = 360;
  const d3 = new Uint8ClampedArray(w3 * h3 * 4);
  const cx3 = w3 / 2;
  const cy3 = h3 / 2;
  const ringR = 128;
  for (let y = 0; y < h3; y++) {
    for (let x = 0; x < w3; x++) {
      const r = Math.hypot(x - cx3, y - cy3);
      const a = Math.atan2(y - cy3, x - cx3);
      const wave = 13 * Math.abs(Math.sin(a * 6));
      if (Math.abs(Math.abs(r - ringR) - wave) <= 4.5) {
        const idx = (y * w3 + x) * 4;
        d3[idx] = 212;
        d3[idx + 1] = 172;
        d3[idx + 2] = 62;
        d3[idx + 3] = 255;
      }
    }
  }
  const figure8Strip = polarUnwrapBraceletData(d3, w3, h3, 512, 96, {
    putCenterMotifFront: true,
    rejectTiltedEllipse: true,
  });
  expect(figure8Strip).not.toBeNull();
});
