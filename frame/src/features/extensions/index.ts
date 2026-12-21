export { default as ExtensionsSection } from "./components/ExtensionsSection.svelte";
export { default as PinnedExtensions } from "./components/PinnedExtensions.svelte";
export const loadToolbarPins = () => import("./components/ToolbarPins.svelte");
export { chooseFromButtonMenu } from "./lib/button-menu";
