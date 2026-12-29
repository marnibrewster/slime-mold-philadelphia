import type { LonLat } from './geo';

export type Bridge = { name: string; west: LonLat; east: LonLat };

// Street bridges over the Schuylkill, north to south. The end points are where
// each street enters and leaves the river, worked out from two City of
// Philadelphia datasets: Street_Centerline and Hydrographic_Features_Poly.
// Left out for now: expressways (I-76, I-676, I-95), rail bridges, trail
// bridges, and Martin Luther King Drive, which passes under Spring Garden Street
// and can't be separated from it on a flat map.
export const bridges: Bridge[] = [
  { name: 'Green Lane', west: [-75.22816, 40.02601], east: [-75.22771, 40.02643] },
  { name: 'City Avenue', west: [-75.20642, 40.01125], east: [-75.20515, 40.0119] },
  { name: 'Falls Bridge', west: [-75.19781, 40.00776], east: [-75.19706, 40.00898] },
  { name: 'Roosevelt Boulevard', west: [-75.19346, 40.00662], east: [-75.19236, 40.00721] },
  { name: 'Strawberry Mansion', west: [-75.19501, 39.99582], east: [-75.19263, 39.99478] },
  { name: 'Girard Avenue', west: [-75.19394, 39.97527], east: [-75.19229, 39.97545] },
  { name: 'Spring Garden Street', west: [-75.18392, 39.96424], east: [-75.18287, 39.96445] },
  { name: 'JFK Boulevard', west: [-75.18062, 39.95556], east: [-75.17941, 39.9554] },
  { name: 'Market Street', west: [-75.18097, 39.95457], east: [-75.17974, 39.95442] },
  { name: 'Chestnut Street', west: [-75.18165, 39.95309], east: [-75.18048, 39.95294] },
  { name: 'Walnut Street', west: [-75.18239, 39.95161], east: [-75.18124, 39.95147] },
  { name: 'South Street', west: [-75.18739, 39.9473], east: [-75.18637, 39.94656] },
  { name: 'University Avenue', west: [-75.19657, 39.94328], east: [-75.1972, 39.94216] },
  { name: 'Grays Ferry Avenue', west: [-75.20585, 39.94119], east: [-75.20451, 39.94103] },
  { name: 'Passyunk Avenue', west: [-75.20248, 39.9197], east: [-75.2011, 39.91995] },
  { name: 'Platt Bridge', west: [-75.21265, 39.89735], east: [-75.21066, 39.89826] },
];
