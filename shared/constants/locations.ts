export const DEMO_LOCATIONS = [
  {
    id: 'loc_kolkata',
    name: 'Kolkata Central',
    code: 'KOL',
    address: 'Burrabazar Wholesale Hub, Strand Road, Kolkata 700001',
    isActive: true,
  },
  {
    id: 'loc_howrah',
    name: 'Howrah Hub',
    code: 'HWH',
    address: 'Salkia Industrial Estate, GT Road, Howrah 711106',
    isActive: true,
  },
  {
    id: 'loc_n24p',
    name: 'North 24 Parganas',
    code: 'N24',
    address: 'Barasat Distribution Park, Jessore Road, North 24 Parganas 700124',
    isActive: true,
  },
] as const;

export type DemoLocationId = (typeof DEMO_LOCATIONS)[number]['id'];
