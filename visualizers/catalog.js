// One entry per tile. Load the renderer only when its tile is selected.
export const visualizers = [
  {
    name: "Cloud",
    thumbnail: new URL("./thumbnails/cloud.webp", import.meta.url),
    load: () => import("./particle-wave-gravity.js?v=cloud-v1"),
  },
  {
    name: "City",
    thumbnail: new URL("./thumbnails/city.webp", import.meta.url),
    load: () => import("./city/index.js?v=city-v2"),
  },
];
