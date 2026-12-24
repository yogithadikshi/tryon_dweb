// jest-dom adds custom jest matchers for asserting on DOM nodes.
// allows you to do things like:
// expect(element).toHaveTextContent(/react/i)
// learn more: https://github.com/testing-library/jest-dom
import '@testing-library/jest-dom';

if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
}

// JSDOM has no WebGL context and CRA 5 Jest does not transform ESM three.module.js.
// Use plain functions/classes (not jest.fn) so jest.restoreAllMocks() does not clear them.
jest.mock('three', () => {
  const noop = () => {};
  const vec3 = () => ({
    x: 0,
    y: 0,
    z: 0,
    set() { return this; },
    normalize() { return this; },
    crossVectors() { return this; },
    clone() { return vec3(); },
    sub() { return this; },
    add() { return this; },
    multiplyScalar() { return this; },
    applyQuaternion() { return this; },
  });
  const quat = () => ({
    setFromRotationMatrix() { return this; },
    setFromUnitVectors() { return this; },
    copy() { return this; },
    invert() { return this; },
    multiply() { return this; },
  });
  const obj3d = () => ({
    add: noop,
    remove: noop,
    clear: noop,
    position: vec3(),
    rotation: { set: noop, x: 0, y: 0, z: 0 },
    scale: { set: noop, setScalar: noop },
    quaternion: quat(),
    renderOrder: 0,
    visible: true,
    children: [],
  });
  const disposable = () => ({
    dispose: noop,
    setAttribute: noop,
    setIndex: noop,
    computeVertexNormals: noop,
  });
  return {
    ACESFilmicToneMapping: 4,
    SRGBColorSpace: 'srgb',
    EquirectangularReflectionMapping: 303,
    DoubleSide: 2,
    MathUtils: { degToRad: (d) => (d * Math.PI) / 180 },
    Color: function () { return { set: noop, setRGB: noop, multiplyScalar() { return this; } }; },
    Vector3: function () { return vec3(); },
    Quaternion: function () { return quat(); },
    Matrix4: function () { return { makeBasis: noop }; },
    Scene: function () { return { ...obj3d(), background: null, environment: null }; },
    Group: function () { return obj3d(); },
    Mesh: function () { return obj3d(); },
    PerspectiveCamera: function () {
      return { fov: 34, aspect: 1, position: vec3(), lookAt: noop, updateProjectionMatrix: noop };
    },
    HemisphereLight: function () { return { color: { setRGB: noop }, intensity: 1 }; },
    DirectionalLight: function () { return { position: vec3(), intensity: 1 }; },
    PMREMGenerator: function () {
      return {
        compileEquirectangularShader: noop,
        fromScene: () => ({ texture: {}, dispose: noop }),
        fromEquirectangular: () => ({ texture: {}, dispose: noop }),
        dispose: noop,
      };
    },
    WebGLRenderer: function () {
      throw new Error('No WebGL in JSDOM');
    },
    CanvasTexture: function () {
      return { ...disposable(), colorSpace: '', mapping: null, needsUpdate: false };
    },
    BufferGeometry: function () { return disposable(); },
    Float32BufferAttribute: function () { return {}; },
    CatmullRomCurve3: function () { return {}; },
    TubeGeometry: function () { return disposable(); },
    PlaneGeometry: function () { return disposable(); },
    CylinderGeometry: function () { return disposable(); },
    TorusGeometry: function () { return disposable(); },
    SphereGeometry: function () { return disposable(); },
    OctahedronGeometry: function () { return disposable(); },
    MeshBasicMaterial: function () { return { ...disposable(), map: null, opacity: 1, needsUpdate: false }; },
    MeshPhysicalMaterial: function () { return { ...disposable(), color: { set: noop } }; },
  };
});
