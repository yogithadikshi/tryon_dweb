import { act, fireEvent, render, screen, within } from '@testing-library/react';
import TryOnStudio from './components/TryOnStudio';
import { getMaangTikkaBounds } from './services/headSurfaceService';

const earring = (id, name) => ({
  id, productId: id, name, category: 'Earrings', audience: 'womens', gender: 'Female', metal: 'Gold', images: [],
});
const pieces = [earring(1, 'Gold Jhumka'), earring(2, 'Ruby Helix')];

const renderStudio = (props = {}) =>
  render(
    <TryOnStudio
      mode="preview"
      pieces={pieces}
      selectedAudience="womens"
      selectedSubcategory="Earrings"
      metalOptions={['Gold']}
      onSelectPiece={() => {}}
      onClose={() => {}}
      {...props}
    />
  );

const setWidth = (width) => {
  window.innerWidth = width;
};
const originalWidth = window.innerWidth;
afterEach(() => setWidth(originalWidth));

const collection = () => screen.getByRole('button', { name: 'Show collection panel' });
const adjust = () => screen.getByRole('button', { name: 'Adjust' });
const isOpen = (button) => button.getAttribute('aria-expanded') === 'true';

test('the page behind cannot scroll while the studio is open', () => {
  const { unmount } = renderStudio();
  expect(document.documentElement.style.overflow).toBe('hidden');
  unmount();
  expect(document.documentElement.style.overflow).toBe('');
});

test('the collection panel can be minimized and opened again without touching the stage', () => {
  setWidth(1440);
  renderStudio();
  const stage = screen.getByLabelText('Virtual try-on stage');
  expect(isOpen(collection())).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Minimize collection panel' }));
  expect(isOpen(collection())).toBe(false);
  fireEvent.click(collection());
  expect(isOpen(collection())).toBe(true);
  expect(screen.getByLabelText('Virtual try-on stage')).toBe(stage);
  // Both panels fit beside the person
  fireEvent.click(adjust());
  expect([isOpen(collection()), isOpen(adjust())]).toEqual([true, true]);
});

test('on a phone the panels start closed and only one opens at a time', () => {
  setWidth(390);
  renderStudio();
  expect([isOpen(collection()), isOpen(adjust())]).toEqual([false, false]);
  fireEvent.click(collection());
  fireEvent.click(adjust());
  expect([isOpen(collection()), isOpen(adjust())]).toEqual([false, true]);
  fireEvent.click(collection());
  expect([isOpen(collection()), isOpen(adjust())]).toEqual([true, false]);
});

test('an earring style shows only its own products', () => {
  const onSelectEarSubcategory = jest.fn();
  const styles = {
    showEarSubcategories: true,
    earSubcategories: [{ subCategoryId: 7, subCategoryName: 'Helix' }],
    onSelectEarSubcategory,
  };
  const { rerender } = renderStudio(styles);
  const panel = within(screen.getByRole('region', { name: 'Jewellery collection' }));
  expect(panel.getByText('Gold Jhumka')).toBeInTheDocument();
  fireEvent.click(panel.getByRole('button', { name: 'Helix' }));
  expect(onSelectEarSubcategory).toHaveBeenCalledWith(7);
  act(() => {
    rerender(
      <TryOnStudio
        mode="preview" pieces={pieces} selectedAudience="womens" selectedSubcategory="Earrings"
        onSelectPiece={() => {}} {...styles} selectedEarSubcategoryId={7} subCategoryProducts={[pieces[1]]}
      />
    );
  });
  expect(panel.queryByText('Gold Jhumka')).not.toBeInTheDocument();
  expect(panel.getByText('Ruby Helix')).toBeInTheDocument();
});

test('the maang tikka canvas covers the whole jewel, also when turned', () => {
  const look = {
    chain: { width: 20, height: 200 },
    pendant: { width: 100, height: 120 },
    frame: {
      side: [1, 0, 0], up: [0, -1, 0], front: [0, 0, 1],
      hairlineAngle: 50, hairLift: 0.5, foreheadWidth: 8,
    },
    unitPx: 20,
  };
  const box = getMaangTikkaBounds(look);
  expect(box.top).toBeLessThan(-20);
  expect(box.bottom).toBeGreaterThan(20);
  expect(box.right).toBeCloseTo(-box.left, 0);
  const turned = getMaangTikkaBounds({ ...look, rotation: 0.5 });
  expect(turned.right - turned.left).toBeGreaterThan(box.right - box.left);
  Object.values(box).forEach((v) => expect(Number.isFinite(v)).toBe(true));
});
