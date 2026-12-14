// All plan coordinates are in centimetres, y axis pointing down (screen space).
export type Pt = [number, number];

export interface Wall {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  t: number; // thickness (cm)
  color?: string;
}

export interface Room {
  id: string;
  name: string;
  points: Pt[];
  color: string;
}

export interface Item {
  id: string;
  type: string;
  x: number; // centre
  y: number;
  w: number;
  h: number;
  rot: number; // degrees
  color: string;
  label?: string;
}

export interface Plan {
  version: 1;
  name: string;
  walls: Wall[];
  rooms: Room[];
  items: Item[];
  wallColor: string;
  bgColor: string;
}

export interface BgImage {
  url: string;
  w: number; // cm
  h: number; // cm
}

export type Tool = 'select' | 'wall' | 'room';

export type Selection = { kind: 'item' | 'wall' | 'room'; id: string } | null;
