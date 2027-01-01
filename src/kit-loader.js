// The downloadable kits embed every Python tool as text. Load them on demand.
const kits = () => import('./field-kits.js');
const lazy = name => async (...args) => (await kits())[name](...args);
export const buildFieldKit = lazy('buildFieldKit');
export const teacherZip = lazy('teacherZip');
export const gardenZip = lazy('gardenZip');
export const handoffFiles = async () => {
  const { handoffTool, handoffHelp } = await kits();
  return { handoffTool, handoffHelp };
};
export const pairZip = lazy('pairZip');
