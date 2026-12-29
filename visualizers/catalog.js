// Keep IDs unique and stable. Shared links use the ID, independent of tile order and name.
export const visualizers = [
  {
    id: "cloud",
    name: "Cloud",
    thumbnail: new URL("./thumbnails/cloud.webp", import.meta.url),
    load: () => import("./particle-wave-gravity.js?v=cloud-v1"),
  },
  {
    id: "city",
    name: "City",
    thumbnail: new URL("./thumbnails/city.webp", import.meta.url),
    load: () => import("./city/index.js?v=city-v2"),
  },
];
