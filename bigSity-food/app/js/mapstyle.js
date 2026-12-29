// Bistro-colored base map, built on OpenFreeMap's "Positron" style
// (free, no key, OpenStreetMap data). We load their style and recolor it.

const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

// Layer id → paint changes. Anything not listed keeps Positron's look.
const C = {
  land: "#F6EFE3", residential: "#F2E9DB", park: "#DDE5C4", wood: "#D2DCB6",
  water: "#BCD5D8", waterLine: "#A6C6CA", building: "#ECE1CF", buildingLine: "#E0D2BC",
  minor: "#FFFFFF", path: "#EBDFCB", majorInner: "#FFFFFF", majorCasing: "#E5D5BE",
  motorInner: "#F7DDBF", motorCasing: "#E8C59C", rail: "#D8C9B3",
  label: "#5A4A3D", place: "#2A211B", halo: "#F6EFE3", waterLabel: "#4D7A82",
};

const PAINT = {
  background: { "background-color": C.land },
  park: { "fill-color": C.park, "fill-opacity": 1 },
  landcover_wood: { "fill-color": C.wood, "fill-opacity": 0.8 },
  landuse_residential: { "fill-color": C.residential },
  water: { "fill-color": C.water },
  waterway: { "line-color": C.waterLine },
  building: { "fill-color": C.building, "fill-outline-color": C.buildingLine },
  road_area_pier: { "fill-color": C.land },
  road_pier: { "line-color": C.land },
  highway_path: { "line-color": C.path },
  highway_minor: { "line-color": C.minor },
  highway_major_casing: { "line-color": C.majorCasing },
  highway_major_inner: { "line-color": C.majorInner },
  highway_major_subtle: { "line-color": C.majorCasing },
  highway_motorway_casing: { "line-color": C.motorCasing },
  highway_motorway_inner: { "line-color": C.motorInner },
  highway_motorway_subtle: { "line-color": C.motorCasing },
  highway_motorway_bridge_casing: { "line-color": C.motorCasing },
  highway_motorway_bridge_inner: { "line-color": C.motorInner },
  tunnel_motorway_casing: { "line-color": C.majorCasing },
  tunnel_motorway_inner: { "line-color": C.minor },
  railway: { "line-color": C.rail }, railway_transit: { "line-color": C.rail }, railway_service: { "line-color": C.rail },
  railway_dashline: { "line-color": C.land }, railway_transit_dashline: { "line-color": C.land }, railway_service_dashline: { "line-color": C.land },
  water_name_point_label: { "text-color": C.waterLabel, "text-halo-color": C.halo },
  water_name_line_label: { "text-color": C.waterLabel, "text-halo-color": C.halo },
  waterway_line_label: { "text-color": C.waterLabel, "text-halo-color": C.halo },
  "highway-name-path": { "text-color": C.label, "text-halo-color": C.halo },
  "highway-name-minor": { "text-color": C.label, "text-halo-color": C.halo },
  "highway-name-major": { "text-color": C.label, "text-halo-color": C.halo },
  airport: { "text-color": C.label, "text-halo-color": C.halo },
};

export async function bistroStyle() {
  const res = await fetch(STYLE_URL, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error("style " + res.status);
  const style = await res.json();
  for (const layer of style.layers) {
    const p = PAINT[layer.id] || (layer.id.startsWith("label_") ? { "text-color": C.place, "text-halo-color": C.halo } : null);
    if (p) layer.paint = { ...layer.paint, ...p };
  }
  return style;
}
