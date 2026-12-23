/** Measured panel bounds in canvas fractions, after each template is contained in the square design. */
export interface Region { x: number; y: number; w: number; h: number }
export interface WrapMap {
  left: Region
  right: Region
  front: Region
  rear: Region
  roof: Region
  /** Side panels are upright with the nose at the top, or flat with the nose at the left. */
  sideNose: 'top' | 'left'
}

const MAPS: Record<string, WrapMap> = {
  'cybertruck': {
    left: { x: 0.001, y: 0.125, w: 0.9971, h: 0.249 },
    right: { x: 0.001, y: 0.626, w: 0.9971, h: 0.248 },
    front: { x: 0.0254, y: 0.3301, w: 0.0625, h: 0.3389 },
    rear: { x: 0.8975, y: 0.334, w: 0.0947, h: 0.3311 },
    roof: { x: 0.124, y: 0.3301, w: 0.1338, h: 0.3389 },
    sideNose: 'left',
  },
  'model3-2024-base': {
    left: { x: 0.0107, y: 0.0371, w: 0.3584, h: 0.8984 },
    right: { x: 0.6318, y: 0.0352, w: 0.3604, h: 0.9014 },
    front: { x: 0.2354, y: 0.0234, w: 0.5342, h: 0.1289 },
    rear: { x: 0.248, y: 0.8262, w: 0.5029, h: 0.1602 },
    roof: { x: 0.3555, y: 0.1572, w: 0.29, h: 0.6572 },
    sideNose: 'top',
  },
  'model3-2024-performance': {
    left: { x: 0.0098, y: 0.0361, w: 0.3594, h: 0.9004 },
    right: { x: 0.6309, y: 0.0352, w: 0.3613, h: 0.9014 },
    front: { x: 0.2461, y: 0.0186, w: 0.5078, h: 0.123 },
    rear: { x: 0.2471, y: 0.8252, w: 0.5049, h: 0.1621 },
    roof: { x: 0.3545, y: 0.1572, w: 0.291, h: 0.6572 },
    sideNose: 'top',
  },
  'model3': {
    left: { x: 0.0146, y: 0.1289, w: 0.3594, h: 0.8408 },
    right: { x: 0.623, y: 0.1279, w: 0.3662, h: 0.8398 },
    front: { x: 0.2695, y: 0.0244, w: 0.46, h: 0.1367 },
    rear: { x: 0.2646, y: 0.8584, w: 0.4717, h: 0.1348 },
    roof: { x: 0.3584, y: 0.1719, w: 0.2803, h: 0.7021 },
    sideNose: 'top',
  },
  'models-2021': {
    left: { x: 0.0732, y: 0.0928, w: 0.3096, h: 0.7705 },
    right: { x: 0.6162, y: 0.0928, w: 0.3145, h: 0.7705 },
    front: { x: 0.2598, y: 0.0176, w: 0.4775, h: 0.1211 },
    rear: { x: 0.2754, y: 0.8926, w: 0.4482, h: 0.1006 },
    roof: { x: 0.3584, y: 0.127, w: 0.2822, h: 0.7695 },
    sideNose: 'top',
  },
  'models-2025-plaid': {
    left: { x: 0.0723, y: 0.0928, w: 0.3105, h: 0.7705 },
    right: { x: 0.6162, y: 0.0928, w: 0.3154, h: 0.7705 },
    front: { x: 0.2803, y: 0.0068, w: 0.4355, h: 0.1318 },
    rear: { x: 0.2744, y: 0.8877, w: 0.4492, h: 0.0938 },
    roof: { x: 0.3584, y: 0.127, w: 0.2822, h: 0.7695 },
    sideNose: 'top',
  },
  'modelx-2021': {
    left: { x: 0.168, y: 0.1426, w: 0.2363, h: 0.6992 },
    right: { x: 0.5898, y: 0.1436, w: 0.2402, h: 0.6963 },
    front: { x: 0.2891, y: 0.0039, w: 0.4189, h: 0.1182 },
    rear: { x: 0.2959, y: 0.8838, w: 0.4072, h: 0.1064 },
    roof: { x: 0.3691, y: 0.0947, w: 0.2607, h: 0.7822 },
    sideNose: 'top',
  },
  'modely-2025-base': {
    left: { x: 0.1357, y: 0.1016, w: 0.2725, h: 0.8389 },
    right: { x: 0.5938, y: 0.1035, w: 0.2686, h: 0.8447 },
    front: { x: 0.2627, y: 0.0059, w: 0.4688, h: 0.0869 },
    rear: { x: 0.3975, y: 0.9189, w: 0.209, h: 0.0742 },
    roof: { x: 0.3281, y: 0.1006, w: 0.3477, h: 0.8115 },
    sideNose: 'top',
  },
  'modely-2025-performance': {
    left: { x: 0.0293, y: 0.1113, w: 0.3486, h: 0.8809 },
    right: { x: 0.6162, y: 0.1113, w: 0.3525, h: 0.8809 },
    front: { x: 0.2158, y: 0.0029, w: 0.5654, h: 0.1201 },
    rear: { x: 0.3857, y: 0.917, w: 0.2285, h: 0.0713 },
    roof: { x: 0.3486, y: 0.1074, w: 0.2979, h: 0.7988 },
    sideNose: 'top',
  },
  'modely-2025-premium': {
    left: { x: 0.0547, y: 0.1113, w: 0.3232, h: 0.8779 },
    right: { x: 0.6172, y: 0.1113, w: 0.3271, h: 0.8799 },
    front: { x: 0.2393, y: 0.0088, w: 0.5186, h: 0.1055 },
    rear: { x: 0.3867, y: 0.917, w: 0.2275, h: 0.0723 },
    roof: { x: 0.3486, y: 0.1084, w: 0.2979, h: 0.7979 },
    sideNose: 'top',
  },
  'modely-l': {
    left: { x: 0.0215, y: 0.0146, w: 0.3496, h: 0.9756 },
    right: { x: 0.6338, y: 0.0156, w: 0.3496, h: 0.9756 },
    front: { x: 0.2344, y: 0.0215, w: 0.5342, h: 0.1045 },
    rear: { x: 0.3848, y: 0.8896, w: 0.2383, h: 0.084 },
    roof: { x: 0.3555, y: 0.1465, w: 0.291, h: 0.7207 },
    sideNose: 'top',
  },
  'modely': {
    left: { x: 0.0264, y: 0.0088, w: 0.3203, h: 0.915 },
    right: { x: 0.6514, y: 0.0088, w: 0.3232, h: 0.9141 },
    front: { x: 0.248, y: 0.0088, w: 0.5039, h: 0.1357 },
    rear: { x: 0.2461, y: 0.8691, w: 0.5049, h: 0.123 },
    roof: { x: 0.2959, y: 0.1475, w: 0.4072, h: 0.7705 },
    sideNose: 'top',
  },
}

const FALLBACK = MAPS.model3

export function mapForVehicle(vehicleId?: string): WrapMap {
  if (vehicleId && MAPS[vehicleId]) return MAPS[vehicleId]
  return FALLBACK
}
