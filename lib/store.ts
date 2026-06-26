"use client";

import { create } from "zustand";

export type MaterialCategory = "胶带" | "贴纸" | "便签" | string;
export type JournalSize = "A5" | "A4" | "A7" | "B5" | "B7" | "A6" | "B6" | "自定义";

export type Material = {
  id: string;
  name: string;
  src: string;
  category: MaterialCategory;
  transparent?: boolean;
  favorite?: boolean;
};

export type BrushSettings = {
  type: string;
  color: string;
  width: number;
  lineStyle: string;
};

export type CanvasSize = {
  label: JournalSize;
  width: number;
  height: number;
};

export type ShareItem = {
  id: string;
  title: string;
  author?: string;
  date: string;
  thumbnail: string;
  tone?: string;
};

type AppState = {
  materials: Material[];
  categories: MaterialCategory[];
  selectedCategory: MaterialCategory;
  selectedMaterialId?: string;
  canvasSize: CanvasSize;
  brush: BrushSettings;
  themeColor: string;
  shares: ShareItem[];
  communityItems: ShareItem[];
  addMaterials: (items: Material[]) => void;
  updateMaterial: (id: string, patch: Partial<Material>) => void;
  moveMaterialToCategory: (id: string, category: MaterialCategory) => void;
  addCategory: (name: string) => void;
  selectCategory: (name: MaterialCategory) => void;
  selectMaterial: (id?: string) => void;
  setCanvasSize: (size: CanvasSize) => void;
  setBrush: (patch: Partial<BrushSettings>) => void;
  setThemeColor: (color: string) => void;
  addShare: (item: ShareItem) => void;
  renameSharedTitle: (oldTitle: string, newTitle: string) => void;
};

const svgData = (label: string, fill: string, stroke = "#d6c5ad") =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`
  <svg xmlns="http://www.w3.org/2000/svg" width="220" height="140" viewBox="0 0 220 140">
    <rect x="10" y="10" width="200" height="120" rx="24" fill="${fill}" stroke="${stroke}" stroke-width="3"/>
    <text x="110" y="78" text-anchor="middle" font-family="Arial" font-size="22" fill="#7d6d5d">${label}</text>
  </svg>`)}`;

export const sizeMap: Record<Exclude<JournalSize, "自定义">, { width: number; height: number }> = {
  A5: { width: 350, height: 496 },
  A4: { width: 420, height: 594 },
  A7: { width: 260, height: 370 },
  B5: { width: 390, height: 552 },
  B7: { width: 250, height: 354 },
  A6: { width: 300, height: 424 },
  B6: { width: 320, height: 453 }
};

export const useJournalStore = create<AppState>((set) => ({
  materials: [
    { id: "m1", name: "粉色胶带", src: svgData("WASHI", "#f7e4e4"), category: "胶带", transparent: true, favorite: true },
    { id: "m2", name: "复古邮票", src: svgData("STAMP", "#faf3e0"), category: "贴纸", transparent: true, favorite: true },
    { id: "m3", name: "蓝色便签", src: svgData("NOTE", "#e0eef7"), category: "便签" },
    { id: "m4", name: "花卉贴纸", src: svgData("FLOWER", "#f3ead9"), category: "贴纸", transparent: true, favorite: true }
  ],
  categories: ["胶带", "贴纸", "便签"],
  selectedCategory: "胶带",
  selectedMaterialId: "m1",
  canvasSize: { label: "A5", ...sizeMap.A5 },
  brush: { type: "铅笔✏️", color: "#c96f6f", width: 5, lineStyle: "实线" },
  themeColor: "#f8f5ee",
  shares: [
    { id: "s1", title: "我的旅行手帐", author: "我", date: "6/21", thumbnail: svgData("TRAVEL", "#faf3e0"), tone: "#faf3e0" }
  ],
  communityItems: [
    { id: "c1", title: "复古拼贴", author: "用户A", date: "6/20", thumbnail: svgData("VINTAGE", "#f7e4e4"), tone: "#f7e4e4" },
    { id: "c2", title: "极简日程", author: "用户B", date: "6/19", thumbnail: svgData("PLAN", "#e0eef7"), tone: "#e0eef7" },
    { id: "c3", title: "美食日记", author: "用户C", date: "6/18", thumbnail: svgData("FOOD", "#faf3e0"), tone: "#faf3e0" }
  ],
  addMaterials: (items) => set((state) => ({ materials: [...items, ...state.materials], selectedMaterialId: items[0]?.id ?? state.selectedMaterialId })),
  updateMaterial: (id, patch) => set((state) => ({ materials: state.materials.map((item) => (item.id === id ? { ...item, ...patch } : item)) })),
  moveMaterialToCategory: (id, category) => set((state) => ({
    materials: state.materials.map((item) => (item.id === id ? { ...item, category } : item)),
    selectedCategory: category,
    selectedMaterialId: id
  })),
  addCategory: (name) => set((state) => {
    const trimmed = name.trim();
    return trimmed && !state.categories.includes(trimmed) ? { categories: [...state.categories, trimmed], selectedCategory: trimmed } : state;
  }),
  selectCategory: (name) => set({ selectedCategory: name }),
  selectMaterial: (id) => set({ selectedMaterialId: id }),
  setCanvasSize: (canvasSize) => set({ canvasSize }),
  setBrush: (patch) => set((state) => ({ brush: { ...state.brush, ...patch } })),
  setThemeColor: (themeColor) => set({ themeColor }),
  addShare: (item) => set((state) => ({ shares: [item, ...state.shares], communityItems: [item, ...state.communityItems] })),
  renameSharedTitle: (oldTitle, newTitle) => set((state) => ({
    shares: state.shares.map((item) => (item.title === oldTitle ? { ...item, title: newTitle } : item)),
    communityItems: state.communityItems.map((item) => (item.title === oldTitle ? { ...item, title: newTitle } : item))
  }))
}));
