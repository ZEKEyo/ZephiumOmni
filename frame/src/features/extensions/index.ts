export { default as ExtensionsSection } from "./components/ExtensionsSection.svelte";
export { default as PinnedExtensions } from "./components/PinnedExtensions.svelte";
export const loadExtensionsMenu = () => import("./components/ExtensionsMenu.svelte");
export { chooseFromButtonMenu } from "./lib/button-menu";
