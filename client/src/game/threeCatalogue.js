/**
 * The three.js classes the 3D scene uses as JSX elements (<group>, <fog>, ...). React
 * Three Fiber's <Canvas> registers everything its `three` import holds; in builds that one
 * import is pointed here (vite.config.js, threeCatalogue plugin), so the rest of three.js -
 * whatever the game never uses - can be left out of the bundle. Everything else is
 * `<primitive object={...} />`, which needs no registering.
 *
 * test/threeCatalogue.test.js fails if the scene starts using an element missing here.
 */
export { DirectionalLight, Fog, Group, HemisphereLight } from 'three'
