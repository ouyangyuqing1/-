"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDropzone } from "react-dropzone";
import { jsPDF } from "jspdf";
import {
  Canvas,
  Circle,
  FabricImage,
  FabricObject,
  PencilBrush,
  Rect,
  Textbox
} from "fabric";
import { Material, ShareItem, sizeMap, useJournalStore } from "@/lib/store";
import {
  loadImageData,
  imageDataToDataURL,
  applyEdgeFeather,
  distanceTransform,
  findLocalMaxima,
  mergeCloseMarkers,
  watershed,
  morphologyErode,
  morphologyDilate,
  connectedComponents,
  extractRegionBounds,
  cropRegionsToMaterials
} from "@/lib/image-proc";

(FabricObject as typeof FabricObject & { customProperties?: string[] }).customProperties = ["name", "data"];

const historyItems = ["旅行手帐 6/22", "读书笔记 6/21", "咖啡拼贴 6/19"];
const templates = ["简约周计划", "时间轴", "习惯打卡"];
const themeDots = ["#f8f5ee", "#e9e2d8", "#f7e4e4", "#e0eef7", "#faf3e0"];
const brushColors = ["#d97070", "#f0ad4e", "#9ac76f", "#7fc7a0", "#7d9ee8", "#8b6ad7"];
const presetCustomColors = ["#c87474", "#88b78f", "#7f9dd9", "#f3d8a6", "#e9d9ed", "#f4f0df"];

type TemplateItem = {
  id: string;
  name: string;
  kind: "preset" | "blank";
};

type FavoriteCollection = {
  id: string;
  name: string;
  count: number;
};

type HistoryRecord = {
  id: string;
  title: string;
  date: string;
  json?: unknown;
};

type RenameTarget =
  | { type: "material"; id: string; value: string }
  | { type: "template"; id: string; value: string }
  | { type: "favorite"; id: string; value: string }
  | { type: "history"; id: string; value: string };

type CanvasRenameState = {
  visible: boolean;
  value: string;
  left: number;
  top: number;
  object?: FabricObject;
};

function fileToBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function makeMaterial(src: string, name: string, category: string): Material {
  return {
    id: crypto.randomUUID(),
    name,
    src,
    category,
    transparent: src.includes("image/png")
  };
}

export default function Home() {
  const {
    materials,
    categories,
    selectedCategory,
    selectedMaterialId,
    canvasSize,
    brush,
    themeColor,
    shares,
    communityItems,
    addMaterials,
    updateMaterial,
    moveMaterialToCategory,
    addCategory,
    selectCategory,
    selectMaterial,
    setCanvasSize,
    setBrush,
    setThemeColor,
    addShare,
    renameSharedTitle
  } = useJournalStore();

  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<Canvas | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bgInputRef = useRef<HTMLInputElement | null>(null);
  const brushInputRef = useRef<HTMLInputElement | null>(null);
  const fontInputRef = useRef<HTMLInputElement | null>(null);
  const referenceInputRef = useRef<HTMLInputElement | null>(null);
  const [removing, setRemoving] = useState(false);
  const [customPanel, setCustomPanel] = useState(false);
  const [hex, setHex] = useState(themeColor);
  const [cutMode, setCutMode] = useState<"erase" | "restore" | null>(null);
  const [eraserSize, setEraserSize] = useState(12);
  const [mode, setMode] = useState<"editor" | "community">("editor");
  const [drawingEnabled, setDrawingEnabled] = useState(false);
  const [eraserEnabled, setEraserEnabled] = useState(false);
  const [eraserLineStyle, setEraserLineStyle] = useState("实线");
  const [autoSplitting, setAutoSplitting] = useState(false);
  const [splitProgress, setSplitProgress] = useState("");
  const [fontFamily, setFontFamily] = useState("PingFang SC, sans-serif");
  const [fineMode, setFineMode] = useState(true);
  const [processingQuality, setProcessingQuality] = useState<"fast" | "standard" | "high">("standard");
  const [preciseSplit, setPreciseSplit] = useState(true);
  const [aiPopoverOpen, setAiPopoverOpen] = useState(false);
  const [aiLayoutLoading, setAiLayoutLoading] = useState(false);
  const [aiLayoutStatus, setAiLayoutStatus] = useState("");
  const [customFonts, setCustomFonts] = useState<string[]>([]);
  const [showTouchTip, setShowTouchTip] = useState(false);
  const [categoryPanelOpen, setCategoryPanelOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [templatePanelOpen, setTemplatePanelOpen] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState("");
  const [favoritePanelOpen, setFavoritePanelOpen] = useState(false);
  const [newFavoriteName, setNewFavoriteName] = useState("");
  const [templateItems, setTemplateItems] = useState<TemplateItem[]>(() =>
    templates.map((name) => ({ id: `preset-${name}`, name, kind: "preset" }))
  );
  const [sharedIds, setSharedIds] = useState<Set<string>>(new Set());
  const [renameTarget, setRenameTarget] = useState<RenameTarget | null>(null);
  const [renameToast, setRenameToast] = useState("");
  const [canvasRename, setCanvasRename] = useState<CanvasRenameState>({ visible: false, value: "", left: 0, top: 0 });
  const cutHistoryRef = useRef<Map<string, string[]>>(new Map());
  const cutOriginalRef = useRef<Map<string, string>>(new Map());
  const cutCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cutCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const [favoriteCollections, setFavoriteCollections] = useState<FavoriteCollection[]>([
    { id: "fav-vintage", name: "复古邮票", count: 1 },
    { id: "fav-flower", name: "花卉贴纸", count: 1 }
  ]);
  const [historyRecords, setHistoryRecords] = useState<HistoryRecord[]>(() =>
    historyItems.map((item, index) => ({
      id: `history-${index}`,
      title: item.replace(/\s\d+\/\d+$/, ""),
      date: item.match(/\d+\/\d+$/)?.[0] || "今天"
    }))
  );
  const erasingRef = useRef(false);
  const eraserStepRef = useRef(0);

  const allFonts = useMemo(() => {
    const base = ["PingFang SC, sans-serif", "楷体", "宋体", "黑体", "仿宋", "微软雅黑", "Arial", "Times New Roman", "Georgia"];
    return [...base, ...customFonts];
  }, [customFonts]);

  const selectedMaterial = materials.find((item) => item.id === selectedMaterialId);
  const visibleMaterials = materials.filter((item) => item.category === selectedCategory);
  const favoriteMaterials = materials.filter((item) => item.favorite);

  useEffect(() => {
    document.documentElement.style.setProperty("--theme", themeColor);
    document.documentElement.style.setProperty("--theme-soft", `${themeColor}88`);
  }, [themeColor]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("journal-custom-fonts");
      if (saved) setCustomFonts(JSON.parse(saved));
      const savedCategories = localStorage.getItem("journal-custom-categories");
      if (savedCategories) {
        (JSON.parse(savedCategories) as string[]).forEach((name) => addCategory(name));
      }
      const savedTemplates = localStorage.getItem("journal-template-items");
      if (savedTemplates) setTemplateItems(JSON.parse(savedTemplates));
      const savedFavorites = localStorage.getItem("journal-favorite-collections");
      if (savedFavorites) setFavoriteCollections(JSON.parse(savedFavorites));
      const savedHistory = localStorage.getItem("journal-history-records");
      if (savedHistory) setHistoryRecords(JSON.parse(savedHistory));
      const materialNames = JSON.parse(localStorage.getItem("journal-material-names") || "{}") as Record<string, string>;
      Object.entries(materialNames).forEach(([id, name]) => updateMaterial(id, { name }));
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    localStorage.setItem("journal-template-items", JSON.stringify(templateItems));
  }, [templateItems]);

  useEffect(() => {
    localStorage.setItem("journal-favorite-collections", JSON.stringify(favoriteCollections));
  }, [favoriteCollections]);

  useEffect(() => {
    localStorage.setItem("journal-history-records", JSON.stringify(historyRecords));
  }, [historyRecords]);

  useEffect(() => {
    if (!canvasElRef.current) return;
    const canvas = new Canvas(canvasElRef.current, {
      width: canvasSize.width,
      height: canvasSize.height,
      backgroundColor: "#faf5eb",
      preserveObjectStacking: true,
      selectionColor: "rgba(247, 228, 228, 0.45)",
      selectionBorderColor: "#d89b9b",
      selectionLineWidth: 2
    });
    canvas.freeDrawingBrush = new PencilBrush(canvas);
    canvasRef.current = canvas;
    addStarterHint(canvas);

    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.key === "Backspace" || event.key === "Delete") && canvas.getActiveObject()) {
        canvas.remove(canvas.getActiveObject() as FabricObject);
        canvas.requestRenderAll();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    const openCanvasRename = (target: FabricObject) => {
      const bounds = target.getBoundingRect();
      const canvasBounds = canvas.upperCanvasEl.getBoundingClientRect();
      const currentName = String(target.get("name") || (target.type === "image" ? "图片素材" : target.type === "textbox" ? "文字素材" : "画布素材"));
      setCanvasRename({
        visible: true,
        value: currentName,
        left: canvasBounds.left + bounds.left + bounds.width / 2,
        top: canvasBounds.top + bounds.top - 10,
        object: target
      });
    };

    const onCanvasDblClick = () => {
      const target = canvas.getActiveObject();
      if (target) openCanvasRename(target as FabricObject);
    };
    canvas.on("mouse:dblclick", onCanvasDblClick);

    const onContextMenu = (event: MouseEvent) => {
      const target = canvas.getActiveObject();
      if (!target) return;
      event.preventDefault();
      openCanvasRename(target as FabricObject);
    };
    canvas.upperCanvasEl.addEventListener("contextmenu", onContextMenu);

    const el = canvasElRef.current;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        const touch = e.touches[0];
        const mouseEvent = new MouseEvent("mousedown", {
          clientX: touch.clientX,
          clientY: touch.clientY,
          bubbles: true
        });
        el.dispatchEvent(mouseEvent);
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        e.preventDefault();
        const touch = e.touches[0];
        const mouseEvent = new MouseEvent("mousemove", {
          clientX: touch.clientX,
          clientY: touch.clientY,
          bubbles: true
        });
        el.dispatchEvent(mouseEvent);
      }
    };
    const onTouchEnd = (e: TouchEvent) => {
      const mouseEvent = new MouseEvent("mouseup", { bubbles: true });
      el.dispatchEvent(mouseEvent);
    };
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      canvas.off("mouse:dblclick", onCanvasDblClick);
      canvas.upperCanvasEl.removeEventListener("contextmenu", onContextMenu);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      canvas.dispose();
      canvasRef.current = null;
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setDimensions({ width: canvasSize.width, height: canvasSize.height });
    canvas.requestRenderAll();
  }, [canvasSize]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dashMap: Record<string, number[] | null> = {
      实线: null,
      虚线: [18, 10],
      点线: [2, 10],
      点划线: [16, 8, 2, 8]
    };

    const drawingBrush = new PencilBrush(canvas);
    drawingBrush.color = brush.color;
    drawingBrush.width = brush.width;
    drawingBrush.strokeLineCap = brush.type.includes("钢笔") ? "butt" : "round";
    drawingBrush.strokeLineJoin = "round";
    drawingBrush.strokeDashArray = dashMap[brush.lineStyle] ?? null;
    canvas.freeDrawingBrush = drawingBrush;
    canvas.isDrawingMode = eraserEnabled ? false : drawingEnabled;
    canvas.selection = !eraserEnabled;
    canvas.skipTargetFind = eraserEnabled;
    canvas.defaultCursor = eraserEnabled ? "crosshair" : "default";
    canvas.requestRenderAll();
  }, [brush, drawingEnabled, eraserEnabled, eraserSize, eraserLineStyle]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const shouldEraseAtStep = () => {
      eraserStepRef.current += 1;
      if (eraserLineStyle === "实线") return true;
      if (eraserLineStyle === "虚线") return eraserStepRef.current % 6 < 4;
      if (eraserLineStyle === "点线") return eraserStepRef.current % 5 === 0;
      if (eraserLineStyle === "点划线") return eraserStepRef.current % 8 < 4 || eraserStepRef.current % 8 === 6;
      return true;
    };

    const erasePathAt = (event: { e: Event }) => {
      if (!eraserEnabled || !shouldEraseAtStep()) return;
      const pointer = canvas.getPointer(event.e as never);
      const radius = eraserSize / 2;
      const removable = canvas.getObjects().filter((object) => {
        if (object.type !== "path") return false;
        const bounds = object.getBoundingRect();
        const nearestX = Math.max(bounds.left, Math.min(pointer.x, bounds.left + bounds.width));
        const nearestY = Math.max(bounds.top, Math.min(pointer.y, bounds.top + bounds.height));
        const distance = Math.hypot(pointer.x - nearestX, pointer.y - nearestY);
        return distance <= radius;
      });
      removable.forEach((object) => canvas.remove(object));
      if (removable.length) canvas.requestRenderAll();
    };

    const handleMouseDown = (event: { e: Event }) => {
      if (!eraserEnabled) return;
      erasingRef.current = true;
      eraserStepRef.current = 0;
      erasePathAt(event);
    };
    const handleMouseMove = (event: { e: Event }) => {
      if (!eraserEnabled || !erasingRef.current) return;
      erasePathAt(event);
    };
    const handleMouseUp = () => {
      erasingRef.current = false;
    };

    canvas.on("mouse:down", handleMouseDown);
    canvas.on("mouse:move", handleMouseMove);
    canvas.on("mouse:up", handleMouseUp);
    return () => {
      canvas.off("mouse:down", handleMouseDown);
      canvas.off("mouse:move", handleMouseMove);
      canvas.off("mouse:up", handleMouseUp);
      erasingRef.current = false;
    };
  }, [eraserEnabled, eraserSize, eraserLineStyle]);

  const addImageToCanvas = useCallback(async (src: string, left?: number, top?: number, materialId?: string, objectName = "图片素材") => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    removeHints();
    const image = await FabricImage.fromURL(src);
    const maxWidth = canvas.width * 0.42;
    const scale = Math.min(1, maxWidth / (image.width || maxWidth));
    image.set({
      left: left ?? canvas.width / 2 - ((image.width || 160) * scale) / 2,
      top: top ?? canvas.height / 2 - ((image.height || 110) * scale) / 2,
      scaleX: scale,
      scaleY: scale,
      cornerColor: "#f2bbbb",
      cornerStyle: "circle",
      transparentCorners: false
    });
    image.set("name", objectName);
    image.set("data", { materialId, name: objectName });
    canvas.add(image);
    canvas.setActiveObject(image);
    canvas.requestRenderAll();
  }, []);

  const applyFontToSelection = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const active = canvas.getActiveObject();
    if (active && (active.type === "textbox" || active.type === "i-text" || active.type === "text")) {
      (active as Textbox).set("fontFamily", fontFamily);
      canvas.requestRenderAll();
    }
  };

  const addText = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const text = new Textbox("写下今日小确幸", {
      left: canvas.width / 2 - 90,
      top: canvas.height / 2 - 20,
      width: 180,
      fontSize: 24,
      fontFamily,
      fill: "#6d5c4d",
      textAlign: "center"
    });
    text.set("name", "文字素材");
    canvas.add(text);
    canvas.setActiveObject(text);
    canvas.requestRenderAll();
  };

  const importFont = async (file: File) => {
    const fontName = file.name.replace(/\.[^/.]+$/, "");
    try {
      const buffer = await file.arrayBuffer();
      const fontFace = new FontFace(fontName, buffer);
      await fontFace.load();
      document.fonts.add(fontFace);
      const next = [...customFonts, fontName];
      setCustomFonts(next);
      setFontFamily(fontName);
      localStorage.setItem("journal-custom-fonts", JSON.stringify(next));
      alert(`字体「${fontName}」已导入并可用。`);
    } catch {
      alert("字体导入失败，请确保文件为有效的 .ttf 或 .otf 格式。");
    }
  };

  const addStarterHint = (canvas: Canvas) => {
    const hint = new Textbox("在此自由排版素材", {
      left: canvas.width / 2 - 82,
      top: canvas.height / 2 - 12,
      width: 164,
      fontSize: 16,
      fill: "#b5aa9e",
      selectable: false,
      evented: false,
      textAlign: "center"
    });
    hint.set("data", { hint: true });
    canvas.add(hint);
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.clear();
    canvas.backgroundColor = "#faf5eb";
    addStarterHint(canvas);
    canvas.requestRenderAll();
  };

  const removeHints = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.getObjects().forEach((obj) => {
      if ((obj as FabricObject & { data?: { hint?: boolean } }).data?.hint) canvas.remove(obj);
    });
  };

  const onDrop = useCallback(
    async (files: File[]) => {
      const valid = files.filter((file) => /image\/(png|jpeg|jpg)/.test(file.type));
      const items = await Promise.all(valid.map(async (file) => makeMaterial(await fileToBase64(file), file.name, selectedCategory)));
      if (items.length) addMaterials(items);
    },
    [addMaterials, selectedCategory]
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { "image/png": [".png"], "image/jpeg": [".jpg", ".jpeg"] },
    multiple: true
  });

  const importFiles = async (files: FileList | null) => {
    if (!files) return;
    await onDrop(Array.from(files));
  };

  const createCategory = () => {
    const name = newCategoryName.trim();
    if (!name) return;
    addCategory(name);
    const stored = JSON.parse(localStorage.getItem("journal-custom-categories") || "[]") as string[];
    const next = Array.from(new Set([...stored, name]));
    localStorage.setItem("journal-custom-categories", JSON.stringify(next));
    setNewCategoryName("");
    setCategoryPanelOpen(false);
  };

  const createBlankTemplate = () => {
    const name = newTemplateName.trim();
    if (!name) return;
    setTemplateItems((items) => [
      ...items,
      { id: crypto.randomUUID(), name, kind: "blank" }
    ]);
    setNewTemplateName("");
    setTemplatePanelOpen(false);
  };

  const createFavoriteCollection = () => {
    const name = newFavoriteName.trim();
    if (!name) return;
    setFavoriteCollections((items) => [
      ...items,
      { id: crypto.randomUUID(), name, count: 0 }
    ]);
    setNewFavoriteName("");
    setFavoritePanelOpen(false);
  };

  const showRenameToast = (message = "✓ 已改名") => {
    setRenameToast(message);
    window.setTimeout(() => setRenameToast(""), 1400);
  };

  const normalizeRenameValue = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) {
      showRenameToast("已自动命名为“未命名素材”");
      return "未命名素材";
    }
    return trimmed;
  };

  const startRename = (target: RenameTarget) => {
    setRenameTarget(target);
  };

  const cancelRename = () => {
    setRenameTarget(null);
  };

  const commitRename = (value: string) => {
    if (!renameTarget) return;
    const nextName = normalizeRenameValue(value);
    if (renameTarget.type === "material") {
      updateMaterial(renameTarget.id, { name: nextName });
      const stored = JSON.parse(localStorage.getItem("journal-material-names") || "{}") as Record<string, string>;
      stored[renameTarget.id] = nextName;
      localStorage.setItem("journal-material-names", JSON.stringify(stored));
    }
    if (renameTarget.type === "template") {
      setTemplateItems((items) => items.map((item) => item.id === renameTarget.id ? { ...item, name: nextName } : item));
    }
    if (renameTarget.type === "favorite") {
      setFavoriteCollections((items) => items.map((item) => item.id === renameTarget.id ? { ...item, name: nextName } : item));
    }
    if (renameTarget.type === "history") {
      const oldName = renameTarget.value;
      setHistoryRecords((items) => items.map((item) => item.id === renameTarget.id ? { ...item, title: nextName } : item));
      renameSharedTitle(oldName, nextName);
    }
    setRenameTarget(null);
    showRenameToast();
  };

  const commitCanvasRename = (value: string) => {
    if (!canvasRename.object) return;
    const nextName = normalizeRenameValue(value);
    canvasRename.object.set("name", nextName);
    canvasRename.object.set("data", {
      ...((canvasRename.object as FabricObject & { data?: Record<string, unknown> }).data || {}),
      name: nextName
    });
    canvasRef.current?.requestRenderAll();
    setCanvasRename({ visible: false, value: "", left: 0, top: 0 });
    showRenameToast();
  };

  const removeBackground = async () => {
    if (!selectedMaterial) return;
    setRemoving(true);
    try {
      const mod = await import("@imgly/background-removal");
      const config: Record<string, unknown> = {
        output: { format: "image/png", quality: 1.0 }
      };
      if (fineMode) {
        config.model = "medium";
        config.postProcessing = true;
      }
      const blob = await mod.removeBackground(selectedMaterial.src, config);
      let src = await fileToBase64(new File([blob], `${selectedMaterial.name}-cutout.png`, { type: "image/png" }));
      if (fineMode) {
        const imgData = await loadImageData(src);
        const feathered = applyEdgeFeather(imgData, 1);
        src = imageDataToDataURL(feathered);
      }
      updateMaterial(selectedMaterial.id, { src, transparent: true, name: `${selectedMaterial.name} 抠图` });
      const canvas = canvasRef.current;
      if (canvas) {
        const activeObjects = canvas.getActiveObjects();
        for (const object of activeObjects) {
          const data = (object as FabricObject & { data?: { materialId?: string } }).data;
          if (object.type === "image" && (!data?.materialId || data.materialId === selectedMaterial.id)) {
            const replacement = await FabricImage.fromURL(src);
            replacement.set({
              left: object.left,
              top: object.top,
              scaleX: object.scaleX,
              scaleY: object.scaleY,
              angle: object.angle,
              cornerColor: "#f2bbbb",
              cornerStyle: "circle",
              transparentCorners: false
            });
            replacement.set("data", { materialId: selectedMaterial.id });
            canvas.remove(object);
            canvas.add(replacement);
            canvas.setActiveObject(replacement);
          }
        }
        canvas.requestRenderAll();
      }
    } catch {
      alert("抠图模型加载失败，请稍后重试或继续使用原图。");
    } finally {
      setRemoving(false);
    }
  };

  const autoSplitSelectedMaterial = async () => {
    if (!selectedMaterial) return;
    setAutoSplitting(true);
    setSplitProgress("正在去除背景...");
    try {
      const mod = await import("@imgly/background-removal");
      const config: Record<string, unknown> = {
        output: { format: "image/png", quality: 1.0 }
      };
      if (fineMode) {
        config.model = "medium";
        config.postProcessing = true;
      }
      const blob = await mod.removeBackground(selectedMaterial.src, config);
      let cutoutSrc = await fileToBase64(new File([blob], `${selectedMaterial.name}-cutout.png`, { type: "image/png" }));

      setSplitProgress("正在加载图像...");
      const imgData = await loadImageData(cutoutSrc);

      const quality = processingQuality;
      const morphRadius = quality === "high" ? 3 : quality === "standard" ? 2 : 1;
      const minArea = quality === "high" ? 400 : quality === "standard" ? 400 : 225;
      const mergeThreshold = quality === "high" ? 10 : 8;
      const minRegionArea = quality === "high" ? 100 : 50;

      // 二值化
      const binary = new Uint8Array(imgData.width * imgData.height);
      for (let i = 0; i < imgData.data.length; i += 4) {
        binary[i / 4] = imgData.data[i + 3] > 30 ? 1 : 0;
      }

      // 形态学预处理
      if (quality !== "fast") {
        setSplitProgress("正在形态学预处理...");
        let morphed = morphologyErode(binary, imgData.width, imgData.height, morphRadius);
        morphed = morphologyDilate(morphed, imgData.width, imgData.height, morphRadius);
        for (let i = 0; i < binary.length; i++) binary[i] = morphed[i];
      }

      let pieces: Material[] = [];

      if (preciseSplit && quality !== "fast") {
        setSplitProgress("正在分水岭分割...");
        const dist = distanceTransform(binary, imgData.width, imgData.height);
        let markers = findLocalMaxima(dist, imgData.width, imgData.height, 2);
        markers = mergeCloseMarkers(markers, mergeThreshold);
        const labels = watershed(dist, markers, imgData.width, imgData.height);
        const bounds = extractRegionBounds(labels, imgData.width, imgData.height, minRegionArea);
        const mats = cropRegionsToMaterials(imgData, bounds, selectedMaterial.name.replace(/\s+/g, ""));
        pieces = mats.map((m) => ({ ...m, id: crypto.randomUUID(), category: "自动分割", transparent: true }));
      } else {
        setSplitProgress("正在连通区域检测...");
        const bounds = connectedComponents(binary, imgData.width, imgData.height, minArea);
        const mats = cropRegionsToMaterials(imgData, bounds, selectedMaterial.name.replace(/\s+/g, ""));
        pieces = mats.map((m) => ({ ...m, id: crypto.randomUUID(), category: "自动分割", transparent: true }));
      }

      if (!pieces.length) {
        alert("未检测到可分割的独立素材，请尝试使用透明背景更明显的图片。");
        return;
      }
      addCategory("自动分割");
      addMaterials(pieces);
      selectCategory("自动分割");
      setSplitProgress(`已分割出 ${pieces.length} 个素材`);
      setTimeout(() => setSplitProgress(""), 3000);
    } catch (e) {
      console.error(e);
      alert("自动分割失败，请确认已选择有效图片并稍后重试。");
    } finally {
      setAutoSplitting(false);
    }
  };

  const setPaper = async (type: string, file?: File) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (file) {
      const src = await fileToBase64(file);
      const image = await FabricImage.fromURL(src);
      image.scaleToWidth(canvas.width);
      canvas.backgroundImage = image;
    } else {
      canvas.backgroundImage = undefined;
      const colorMap: Record<string, string> = {
        格子: "#fbf6ec",
        点阵: "#faf5eb",
        牛皮纸: "#ead8bb",
        自定义: "#faf5eb"
      };
      canvas.backgroundColor = colorMap[type];
    }
    canvas.requestRenderAll();
  };

  const alignObject = (direction: "left" | "right" | "top" | "bottom") => {
    const canvas = canvasRef.current;
    const obj = canvas?.getActiveObject();
    if (!canvas || !obj) return;
    const bounds = obj.getBoundingRect();
    if (direction === "left") obj.set({ left: 16 });
    if (direction === "right") obj.set({ left: canvas.width - bounds.width - 16 });
    if (direction === "top") obj.set({ top: 16 });
    if (direction === "bottom") obj.set({ top: canvas.height - bounds.height - 16 });
    obj.setCoords();
    canvas.requestRenderAll();
  };

  const getLayoutObjects = () => {
    const canvas = canvasRef.current;
    if (!canvas) return [];
    removeHints();
    return canvas.getObjects().filter((obj) => !((obj as FabricObject & { data?: { hint?: boolean } }).data?.hint));
  };

  const saveLayoutHistory = (title: string) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const json = canvas.toJSON();
    const date = new Date().toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" });
    setHistoryRecords((records) => [
      { id: crypto.randomUUID(), title, date, json },
      ...records.slice(0, 8)
    ]);
  };

  const objectArea = (obj: FabricObject) => {
    const bounds = obj.getBoundingRect();
    return Math.max(1, bounds.width * bounds.height);
  };

  const applyNaturalLayering = (canvas: Canvas, objects: FabricObject[]) => {
    [...objects]
      .sort((a, b) => objectArea(b) - objectArea(a))
      .forEach((obj) => canvas.bringObjectToFront(obj));
  };

  const rectanglesOverlap = (
    a: { left: number; top: number; width: number; height: number },
    b: { left: number; top: number; width: number; height: number },
    gap: number
  ) => {
    return !(
      a.left + a.width + gap < b.left ||
      b.left + b.width + gap < a.left ||
      a.top + a.height + gap < b.top ||
      b.top + b.height + gap < a.top
    );
  };

  const placeObjectsByTargets = (
    objects: FabricObject[],
    targets: Array<{ x: number; y: number }>,
    gap = 20,
    rotationRange = 5
  ) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const placed: Array<{ left: number; top: number; width: number; height: number }> = [];
    const sorted = [...objects].sort((a, b) => objectArea(b) - objectArea(a));
    sorted.forEach((obj, index) => {
      const bounds = obj.getBoundingRect();
      const target = targets[index % targets.length];
      let left = target.x - bounds.width / 2 + (Math.random() * 30 - 15);
      let top = target.y - bounds.height / 2 + (Math.random() * 30 - 15);
      const maxLeft = Math.max(12, canvas.width - bounds.width - 12);
      const maxTop = Math.max(12, canvas.height - bounds.height - 12);
      left = Math.max(12, Math.min(maxLeft, left));
      top = Math.max(12, Math.min(maxTop, top));

      for (let attempt = 0; attempt < 60; attempt += 1) {
        const rect = { left, top, width: bounds.width, height: bounds.height };
        if (!placed.some((p) => rectanglesOverlap(rect, p, gap))) break;
        const angle = attempt * 0.72;
        left = Math.max(12, Math.min(maxLeft, left + Math.cos(angle) * (gap + attempt * 1.5)));
        top = Math.max(12, Math.min(maxTop, top + Math.sin(angle) * (gap + attempt * 1.5)));
      }

      placed.push({ left, top, width: bounds.width, height: bounds.height });
      obj.animate(
        { left, top, angle: Math.random() * rotationRange * 2 - rotationRange },
        { duration: 430, onChange: canvas.renderAll.bind(canvas) }
      );
    });
    applyNaturalLayering(canvas, objects);
    canvas.requestRenderAll();
  };

  const smartLayout = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setAiPopoverOpen(false);
    const objects = getLayoutObjects();
    if (!objects.length) {
      alert("请先添加素材到画布");
      return;
    }
    setAiLayoutLoading(true);
    setAiLayoutStatus("正在智能排版...");
    await new Promise((resolve) => setTimeout(resolve, 160));
    const columns = Math.ceil(Math.sqrt(objects.length));
    const rows = Math.ceil(objects.length / columns);
    const centralW = canvas.width * 0.74;
    const centralH = canvas.height * 0.72;
    const startX = (canvas.width - centralW) / 2;
    const startY = (canvas.height - centralH) / 2;
    const targets = objects.map((_, index) => {
      const row = Math.floor(index / columns);
      const col = index % columns;
      return {
        x: startX + ((col + 0.5) * centralW) / columns,
        y: startY + ((row + 0.5) * centralH) / rows
      };
    });
    placeObjectsByTargets(objects, targets, 20, 5);
    saveLayoutHistory("AI 自动排版");
    setAiLayoutStatus("已完成智能自动排版");
    setTimeout(() => {
      setAiLayoutLoading(false);
      setAiLayoutStatus("");
    }, 900);
  };

  const analyzeReferenceImage = async (file: File) => {
    const src = await fileToBase64(file);
    const data = await loadImageData(src);
    const { width, height } = data;
    const histogram = new Map<string, number>();
    const grid = Array.from({ length: 9 }, () => 0);
    let visible = 0;
    let warm = 0;
    let cool = 0;
    let brightness = 0;

    for (let y = 1; y < height - 1; y += 4) {
      for (let x = 1; x < width - 1; x += 4) {
        const i = (y * width + x) * 4;
        const a = data.data[i + 3];
        if (a < 40) continue;
        const r = data.data[i];
        const g = data.data[i + 1];
        const b = data.data[i + 2];
        visible += 1;
        brightness += (r + g + b) / 3;
        if (r + g > b * 1.35) warm += 1;
        if (b + g > r * 1.35) cool += 1;
        const key = `${Math.round(r / 32) * 32},${Math.round(g / 32) * 32},${Math.round(b / 32) * 32}`;
        histogram.set(key, (histogram.get(key) || 0) + 1);

        const i2 = ((y + 1) * width + x) * 4;
        const i3 = (y * width + (x + 1)) * 4;
        const edge = Math.abs(r - data.data[i2]) + Math.abs(g - data.data[i2 + 1]) + Math.abs(b - data.data[i2 + 2]) +
          Math.abs(r - data.data[i3]) + Math.abs(g - data.data[i3 + 1]) + Math.abs(b - data.data[i3 + 2]);
        const gx = Math.min(2, Math.floor((x / width) * 3));
        const gy = Math.min(2, Math.floor((y / height) * 3));
        grid[gy * 3 + gx] += edge;
      }
    }

    const colors = [...histogram.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([key]) => `rgb(${key})`);
    const density = Math.min(1, visible / Math.max(1, (width * height) / 16));
    const avgBrightness = brightness / Math.max(1, visible);
    const strongest = grid.indexOf(Math.max(...grid));
    const centerWeight = grid[4];
    const diagonalWeight = grid[0] + grid[4] + grid[8];
    const antiDiagonalWeight = grid[2] + grid[4] + grid[6];
    const totalGrid = grid.reduce((sum, v) => sum + v, 0) || 1;
    const layout =
      Math.max(diagonalWeight, antiDiagonalWeight) / totalGrid > 0.5 ? "diagonal" :
      centerWeight / totalGrid > 0.22 ? "center" :
      strongest <= 2 ? "top" :
      strongest % 3 === 0 ? "left" :
      strongest % 3 === 2 ? "right" :
      "balanced";
    return {
      colors,
      density,
      layout,
      mood: `${avgBrightness > 160 ? "明亮" : "暗调"} / ${warm >= cool ? "暖色调" : "冷色调"}`,
      mainColor: colors[0] || "rgb(247,228,228)"
    };
  };

  const referenceStyleLayout = async (file: File) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setAiPopoverOpen(false);
    const objects = getLayoutObjects();
    if (!objects.length) {
      alert("请先添加素材到画布");
      return;
    }
    setAiLayoutLoading(true);
    setAiLayoutStatus("正在分析参考图风格...");
    try {
      const style = await analyzeReferenceImage(file);
      setAiLayoutStatus(`正在应用参考图风格：${style.mood}`);
      await new Promise((resolve) => setTimeout(resolve, 160));
      canvas.backgroundColor = style.mainColor.replace("rgb", "rgba").replace(")", ",0.12)");
      objects.forEach((obj) => {
        if (obj.type === "textbox" || obj.type === "i-text" || obj.type === "text") {
          obj.set("fill", style.mainColor);
        }
      });
      const gap = 36 - Math.round(style.density * 22);
      const targets = objects.map((_, index) => {
        const t = objects.length === 1 ? 0.5 : index / (objects.length - 1);
        if (style.layout === "diagonal") return { x: canvas.width * (0.18 + t * 0.64), y: canvas.height * (0.18 + t * 0.64) };
        if (style.layout === "top") return { x: canvas.width * (0.18 + (index % 3) * 0.32), y: canvas.height * (0.18 + Math.floor(index / 3) * 0.16) };
        if (style.layout === "left") return { x: canvas.width * (0.18 + (index % 2) * 0.18), y: canvas.height * (0.16 + t * 0.68) };
        if (style.layout === "right") return { x: canvas.width * (0.64 + (index % 2) * 0.16), y: canvas.height * (0.16 + t * 0.68) };
        if (style.layout === "center") {
          const angle = (Math.PI * 2 * index) / objects.length;
          return { x: canvas.width / 2 + Math.cos(angle) * canvas.width * 0.2, y: canvas.height / 2 + Math.sin(angle) * canvas.height * 0.23 };
        }
        const columns = Math.ceil(Math.sqrt(objects.length));
        const row = Math.floor(index / columns);
        const col = index % columns;
        return { x: canvas.width * (0.22 + (col / Math.max(1, columns - 1)) * 0.56), y: canvas.height * (0.22 + (row / Math.max(1, Math.ceil(objects.length / columns) - 1)) * 0.56) };
      });
      placeObjectsByTargets(objects, targets, Math.max(8, gap), 5);
      saveLayoutHistory("参考图风格排版");
      setAiLayoutStatus(`已按照参考图风格重新排版，主色 ${style.colors.slice(0, 3).join(" / ")}`);
      setTimeout(() => {
        setAiLayoutLoading(false);
        setAiLayoutStatus("");
      }, 1400);
    } catch {
      setAiLayoutLoading(false);
      setAiLayoutStatus("");
      alert("参考图分析失败，请换一张图片重试");
    }
  };

  const loadTemplate = (template: TemplateItem | string) => {
    const name = typeof template === "string" ? template : template.name;
    const kind = typeof template === "string" ? "preset" : template.kind;
    const canvas = canvasRef.current;
    if (!canvas) return;
    setMode("editor");
    clearCanvas();
    removeHints();
    if (kind === "blank") {
      canvas.add(new Textbox(`${name}\n空模板`, {
        left: 44,
        top: 56,
        width: canvas.width - 88,
        fontSize: 22,
        fill: "#8b7a68",
        textAlign: "center"
      }));
      canvas.requestRenderAll();
      return;
    }
    const addRect = (left: number, top: number, width: number, height: number, fill: string) => {
      const rect = new Rect({ left, top, width, height, rx: 12, ry: 12, fill, stroke: "rgba(120,95,70,.18)" });
      canvas.add(rect);
      return rect;
    };
    if (name === "简约周计划") {
      ["MON", "TUE", "WED", "THU", "FRI"].forEach((day, i) => {
        addRect(34, 44 + i * 78, canvas.width - 68, 54, i % 2 ? "#e0eef7" : "#f7e4e4");
        canvas.add(new Textbox(day, { left: 50, top: 58 + i * 78, fontSize: 16, fill: "#6d5c4d" }));
      });
    } else if (name === "时间轴") {
      canvas.add(new Rect({ left: canvas.width / 2 - 2, top: 42, width: 4, height: canvas.height - 84, rx: 4, fill: "#e9e2d8" }));
      [0, 1, 2, 3].forEach((_, i) => {
        canvas.add(new Circle({ left: canvas.width / 2 - 10, top: 70 + i * 95, radius: 10, fill: "#f7e4e4" }));
        addRect(i % 2 ? canvas.width / 2 + 28 : 36, 58 + i * 95, 112, 48, "#fffaf1");
      });
    } else {
      [0, 1, 2, 3, 4, 5, 6].forEach((_, i) => {
        addRect(32 + (i % 2) * 146, 48 + Math.floor(i / 2) * 92, 112, 64, i % 3 === 0 ? "#faf3e0" : "#f7e4e4");
        canvas.add(new Circle({ left: 118 + (i % 2) * 146, top: 62 + Math.floor(i / 2) * 92, radius: 8, fill: "#fff" }));
      });
    }
    canvas.requestRenderAll();
  };

  const loadCase = (title: string, tone: string) => {
    setMode("editor");
    clearCanvas();
    setTimeout(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      removeHints();
      canvas.add(new Rect({ left: 34, top: 38, width: canvas.width - 68, height: 90, rx: 18, ry: 18, fill: tone }));
      canvas.add(new Textbox(title, { left: 54, top: 66, width: canvas.width - 108, fontSize: 28, fill: "#665648", fontWeight: "bold" }));
      canvas.add(new Rect({ left: 42, top: 160, width: 120, height: 130, rx: 16, ry: 16, fill: "#fff" }));
      canvas.add(new Rect({ left: 186, top: 170, width: 118, height: 210, rx: 16, ry: 16, fill: "#faf3e0" }));
      canvas.requestRenderAll();
    }, 0);
  };

  const loadHistory = async (recordOrTitle: HistoryRecord | string) => {
    const record = typeof recordOrTitle === "string"
      ? historyRecords.find((item) => item.title === recordOrTitle || `${item.title} ${item.date}` === recordOrTitle)
      : recordOrTitle;
    const title = record?.title || String(recordOrTitle);
    setMode("editor");
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (record?.json) {
      await canvas.loadFromJSON(record.json);
      canvas.requestRenderAll();
      return;
    }
    clearCanvas();
    setTimeout(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      removeHints();
      canvas.add(new Textbox(title, { left: 38, top: 44, width: canvas.width - 76, fontSize: 26, fill: "#675747", fontWeight: "bold" }));
      canvas.add(new Rect({ left: 34, top: 104, width: canvas.width - 68, height: 90, rx: 18, ry: 18, fill: "#faf3e0", stroke: "rgba(120,95,70,.14)" }));
      canvas.add(new Rect({ left: 52, top: 220, width: 110, height: 150, rx: 18, ry: 18, fill: "#f7e4e4" }));
      canvas.add(new Rect({ left: 188, top: 208, width: 116, height: 92, rx: 18, ry: 18, fill: "#e0eef7" }));
      canvas.requestRenderAll();
    }, 0);
  };

  const doShare = (title: string, thumbnail: string, description?: string) => {
    const item: ShareItem = {
      id: crypto.randomUUID(),
      title,
      author: "我",
      date: new Date().toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" }),
      thumbnail,
      tone: "#f7e4e4"
    };
    addShare(item);
    alert(description || `「${title}」已分享到社区！`);
  };

  const shareCategory = (category: string) => {
    const items = materials.filter((m) => m.category === category);
    if (!items.length) { alert("该分类无素材，无法分享"); return; }
    doShare(`${category}素材集`, items[0].src, `来自「${category}」分类的 ${items.length} 个素材已分享到社区`);
    setSharedIds((prev) => new Set(prev).add(`cat-${category}`));
    setTimeout(() => setSharedIds((prev) => { const n = new Set(prev); n.delete(`cat-${category}`); return n; }), 1500);
  };

  const shareTemplate = (template: TemplateItem) => {
    const canvas = canvasRef.current;
    const thumb = canvas ? canvas.toDataURL({ format: "png", multiplier: 1 }) : "";
    doShare(template.name, thumb || "", `模板「${template.name}」已分享到社区`);
    setSharedIds((prev) => new Set(prev).add(`tpl-${template.id}`));
    setTimeout(() => setSharedIds((prev) => { const n = new Set(prev); n.delete(`tpl-${template.id}`); return n; }), 1500);
  };

  const shareFavorite = (collection: FavoriteCollection) => {
    const items = materials.filter((m) => m.favorite);
    if (!items.length) { alert("收藏夹无素材，无法分享"); return; }
    doShare(`${collection.name}收藏`, items[0].src, `收藏夹「${collection.name}」已分享到社区`);
    setSharedIds((prev) => new Set(prev).add(`fav-${collection.id}`));
    setTimeout(() => setSharedIds((prev) => { const n = new Set(prev); n.delete(`fav-${collection.id}`); return n; }), 1500);
  };

  const shareHistory = (record: HistoryRecord) => {
    const canvas = canvasRef.current;
    const thumb = canvas ? canvas.toDataURL({ format: "png", multiplier: 1 }) : "";
    doShare(record.title, thumb || "", `历史记录「${record.title}」已分享到社区`);
    setSharedIds((prev) => new Set(prev).add(`hist-${record.id}`));
    setTimeout(() => setSharedIds((prev) => { const n = new Set(prev); n.delete(`hist-${record.id}`); return n; }), 1500);
  };

  const getSelectedImage = () => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const active = canvas.getActiveObject();
    if (active && active.type === "image") return active as FabricImage;
    return null;
  };

  const ensureCutCanvas = (width: number, height: number) => {
    if (!cutCanvasRef.current) {
      cutCanvasRef.current = document.createElement("canvas");
    }
    const c = cutCanvasRef.current;
    if (c.width !== width || c.height !== height) {
      c.width = width;
      c.height = height;
    }
    const ctx = c.getContext("2d")!;
    return { canvas: c, ctx };
  };

  const saveCutHistory = (obj: FabricImage) => {
    const id = (obj as FabricObject & { data?: { materialId?: string } }).data?.materialId || obj.toString();
    const stack = cutHistoryRef.current.get(id) || [];
    stack.push(obj.getSrc());
    if (stack.length > 20) stack.shift();
    cutHistoryRef.current.set(id, stack);
    if (!cutOriginalRef.current.has(id)) {
      cutOriginalRef.current.set(id, obj.getSrc());
    }
  };

  const undoCut = async () => {
    const img = getSelectedImage();
    if (!img) { alert("请先选中要恢复的图片"); return; }
    const id = (img as FabricObject & { data?: { materialId?: string } }).data?.materialId || img.toString();
    const stack = cutHistoryRef.current.get(id);
    if (!stack || !stack.length) { alert("没有可撤销的操作"); return; }
    const prevSrc = stack.pop()!;
    cutHistoryRef.current.set(id, stack);
    const replacement = await FabricImage.fromURL(prevSrc);
    replacement.set({
      left: img.left, top: img.top,
      scaleX: img.scaleX, scaleY: img.scaleY,
      angle: img.angle,
      cornerColor: "#f2bbbb", cornerStyle: "circle", transparentCorners: false
    });
    replacement.set("data", (img as FabricObject & { data?: unknown }).data);
    const canvas = canvasRef.current!;
    canvas.remove(img);
    canvas.add(replacement);
    canvas.setActiveObject(replacement);
    canvas.requestRenderAll();
  };

  const restoreCutOriginal = async () => {
    const img = getSelectedImage();
    if (!img) { alert("请先选中要恢复的图片"); return; }
    const id = (img as FabricObject & { data?: { materialId?: string } }).data?.materialId || img.toString();
    const original = cutOriginalRef.current.get(id);
    if (!original) { alert("没有原始备份，无法恢复"); return; }
    const replacement = await FabricImage.fromURL(original);
    replacement.set({
      left: img.left, top: img.top,
      scaleX: img.scaleX, scaleY: img.scaleY,
      angle: img.angle,
      cornerColor: "#f2bbbb", cornerStyle: "circle", transparentCorners: false
    });
    replacement.set("data", (img as FabricObject & { data?: unknown }).data);
    const canvas = canvasRef.current!;
    canvas.remove(img);
    canvas.add(replacement);
    canvas.setActiveObject(replacement);
    canvas.requestRenderAll();
    cutHistoryRef.current.set(id, []);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let isDrawing = false;

    const applyCutBrush = async (event: { e: Event }) => {
      const img = getSelectedImage();
      if (!img) return;
      const pointer = canvas.getPointer(event.e as never);
      const src = img.getSrc();
      const offImg = new Image();
      offImg.crossOrigin = "anonymous";
      await new Promise<void>((resolve) => { offImg.onload = () => resolve(); offImg.src = src; });

      const { ctx } = ensureCutCanvas(offImg.naturalWidth || offImg.width, offImg.naturalHeight || offImg.height);
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.drawImage(offImg, 0, 0);

      const localX = (pointer.x - (img.left || 0)) / (img.scaleX || 1);
      const localY = (pointer.y - (img.top || 0)) / (img.scaleY || 1);
      const localRadius = eraserSize / (img.scaleX || 1);

      ctx.beginPath();
      ctx.arc(localX, localY, localRadius, 0, Math.PI * 2);
      if (cutMode === "erase") {
        ctx.globalCompositeOperation = "destination-out";
        ctx.fill();
      } else if (cutMode === "restore") {
        const id = (img as FabricObject & { data?: { materialId?: string } }).data?.materialId || img.toString();
        const original = cutOriginalRef.current.get(id);
        if (original) {
          const origImg = new Image();
          origImg.crossOrigin = "anonymous";
          await new Promise<void>((resolve) => { origImg.onload = () => resolve(); origImg.src = original; });
          ctx.globalCompositeOperation = "source-over";
          ctx.save();
          ctx.clip();
          ctx.drawImage(origImg, 0, 0);
          ctx.restore();
        }
      }
      ctx.globalCompositeOperation = "source-over";

      const newSrc = ctx.canvas.toDataURL("image/png");
      const replacement = await FabricImage.fromURL(newSrc);
      replacement.set({
        left: img.left, top: img.top,
        scaleX: img.scaleX, scaleY: img.scaleY,
        angle: img.angle,
        cornerColor: "#f2bbbb", cornerStyle: "circle", transparentCorners: false
      });
      replacement.set("data", (img as FabricObject & { data?: unknown }).data);
      canvas.remove(img);
      canvas.add(replacement);
      canvas.setActiveObject(replacement);
      canvas.requestRenderAll();
    };

    const onMouseDown = (event: { e: Event }) => {
      if (!cutMode) return;
      const img = getSelectedImage();
      if (!img) { alert("请先选中要抠图的素材"); return; }
      saveCutHistory(img);
      isDrawing = true;
      applyCutBrush(event);
    };
    const onMouseMove = (event: { e: Event }) => {
      if (!cutMode || !isDrawing) return;
      applyCutBrush(event);
    };
    const onMouseUp = () => { isDrawing = false; };

    canvas.on("mouse:down", onMouseDown);
    canvas.on("mouse:move", onMouseMove);
    canvas.on("mouse:up", onMouseUp);
    return () => {
      canvas.off("mouse:down", onMouseDown);
      canvas.off("mouse:move", onMouseMove);
      canvas.off("mouse:up", onMouseUp);
    };
  }, [cutMode, eraserSize]);

  const exportPNG = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const oldBg = canvas.backgroundColor;
    canvas.backgroundColor = "";
    canvas.requestRenderAll();
    const url = canvas.toDataURL({ format: "png", multiplier: 3 });
    canvas.backgroundColor = oldBg;
    const link = document.createElement("a");
    link.href = url;
    link.download = "journal-layout.png";
    link.click();
    canvas.requestRenderAll();
  };

  const exportPDF = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const img = canvas.toDataURL({ format: "png", multiplier: 2 });
    const pdf = new jsPDF({
      orientation: canvas.width > canvas.height ? "landscape" : "portrait",
      unit: "px",
      format: [canvas.width, canvas.height]
    });
    pdf.addImage(img, "PNG", 0, 0, canvas.width, canvas.height);
    pdf.save("journal-layout.pdf");
  };

  const shareToCommunity = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const thumbnail = canvas.toDataURL({ format: "png", multiplier: 0.6 });
    addShare({
      id: crypto.randomUUID(),
      title: `分享的手帐 ${shares.length + 1}`,
      author: "我",
      date: new Date().toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" }),
      thumbnail,
      tone: "#f7e4e4"
    });
    alert("已分享到社区，并同步加入右侧「我的分享」。");
  };

  const setCustomSize = () => {
    const width = Number(prompt("请输入画布宽度（px）", String(canvasSize.width)));
    const height = Number(prompt("请输入画布高度（px）", String(canvasSize.height)));
    if (width > 100 && height > 100) setCanvasSize({ label: "自定义", width, height });
  };

  const pageScale = useMemo(() => Math.min(1, 620 / canvasSize.height, 600 / canvasSize.width), [canvasSize]);

  return (
    <main className="h-screen overflow-hidden pb-14 text-[13px]">
      <div className="grid h-full grid-cols-[240px_minmax(0,1fr)_260px] gap-4 p-3">
        <aside className="soft-card min-h-0 overflow-y-auto p-4">
          <h1 className="mb-4 text-lg font-bold">📦 我的素材库</h1>
          <div
            {...getRootProps()}
            className={`mb-3 flex h-24 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-3 text-center text-xs text-[#9b9084] ${
              isDragActive ? "border-[#d89b9b] bg-light-pink" : "border-[#d8cdbf] bg-light-yellow/60"
            }`}
          >
            <input {...getInputProps()} />
            <span>拖拽图片到此处</span>
            <span>支持批量上传 PNG / JPG</span>
          </div>

          <input ref={fileInputRef} type="file" accept="image/png,image/jpeg" multiple hidden onChange={(e) => importFiles(e.target.files)} />
          <button className="mb-2 w-full rounded-xl bg-light-brown px-3 py-2 font-semibold" onClick={() => fileInputRef.current?.click()}>
            📥 直接导入素材
          </button>
          <div className="mb-4 grid grid-cols-2 gap-2">
            <button className="rounded-xl bg-light-pink px-3 py-2 font-semibold disabled:opacity-60" disabled={!selectedMaterial || removing} onClick={removeBackground}>
              {removing ? "处理中..." : "✨ 一键抠图"}
            </button>
            <button className="rounded-xl bg-light-blue px-3 py-2 font-semibold disabled:opacity-60" disabled={!selectedMaterial || autoSplitting} onClick={autoSplitSelectedMaterial}>
              {autoSplitting ? "分割中..." : "✂️ 自动分割"}
            </button>
          </div>

          <SectionHeader title="📌 素材分类" action="+ 自定义" onAction={() => setCategoryPanelOpen(true)} />
          {categoryPanelOpen && (
            <InlineCreatePanel onClose={() => setCategoryPanelOpen(false)}>
              <input
                autoFocus
                className="w-full rounded-xl border border-[#eadfd2] px-3 py-2"
                placeholder="输入新分类，如：票根"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && createCategory()}
              />
              <button className="mt-2 w-full rounded-xl bg-light-pink px-3 py-2 font-semibold" onClick={createCategory}>添加</button>
            </InlineCreatePanel>
          )}
          <div className="mb-4 space-y-2">
            {categories.map((category) => (
              <button
                key={category}
                className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left ${
                  selectedCategory === category ? "border-[#e5aeb3] bg-light-pink" : "border-transparent bg-light-yellow/35"
                }`}
                onClick={() => selectCategory(category)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const id = e.dataTransfer.getData("material-id");
                  if (id) moveMaterialToCategory(id, category);
                }}
              >
                <span>{category === "胶带" ? "🎀" : category === "贴纸" ? "🌟" : category === "便签" ? "📋" : "🧷"} {category}</span>
                <div className="flex items-center gap-1">
                  {materials.some((m) => m.category === category && m.transparent) && <span className="rounded bg-light-blue px-1 text-[10px]">PNG</span>}
                  <span
                    className="cursor-pointer rounded px-1 text-[11px] text-[#9b9084] hover:text-[#d99fa4]"
                    onClick={(e) => { e.stopPropagation(); shareCategory(category); }}
                    title="分享到社区"
                  >
                    {sharedIds.has(`cat-${category}`) ? "✓" : "↗"}
                  </span>
                </div>
              </button>
            ))}
          </div>

          <div className="mb-4 grid grid-cols-2 gap-2">
            {visibleMaterials.map((item) => (
              <button
                key={item.id}
                draggable
                onDragStart={(e) => e.dataTransfer.setData("material-id", item.id)}
                onClick={() => selectMaterial(item.id)}
                className={`relative rounded-xl border bg-white p-1 ${selectedMaterialId === item.id ? "border-[#e5aeb3]" : "border-[#eee5db]"}`}
              >
                <img src={item.src} alt={item.name} className="h-16 w-full rounded-xl object-cover" />
                <RenameableName
                  value={item.name}
                  editing={renameTarget?.type === "material" && renameTarget.id === item.id}
                  onStart={() => startRename({ type: "material", id: item.id, value: item.name })}
                  onCommit={commitRename}
                  onCancel={cancelRename}
                  className="block truncate pt-1 text-[11px]"
                />
                {item.transparent && <span className="absolute right-2 top-2 rounded bg-light-blue px-1 text-[9px]">PNG</span>}
              </button>
            ))}
          </div>

          <SectionHeader title="🕘 历史记录" />
          <div className="mb-4 space-y-2">
            {historyRecords.map((record) => (
              <button key={record.id} className="flex w-full items-center justify-between rounded-xl bg-light-yellow/60 px-3 py-2 text-left" onClick={() => loadHistory(record)}>
                <span className="min-w-0 flex-1">
                  <RenameableName
                    value={record.title}
                    editing={renameTarget?.type === "history" && renameTarget.id === record.id}
                    onStart={() => startRename({ type: "history", id: record.id, value: record.title })}
                    onCommit={commitRename}
                    onCancel={cancelRename}
                    className="inline-block max-w-[120px] truncate align-middle"
                  />
                  <span className="ml-1 text-xs text-[#9b9084]">{record.date}</span>
                </span>
                <div className="flex items-center gap-1">
                  <span className="text-xs text-[#9b9084]">{record.json ? "恢复" : "模拟"}</span>
                  <span
                    className="cursor-pointer rounded px-1 text-[11px] text-[#9b9084] hover:text-[#d99fa4]"
                    onClick={(e) => { e.stopPropagation(); shareHistory(record); }}
                    title="分享到社区"
                  >
                    {sharedIds.has(`hist-${record.id}`) ? "✓" : "↗"}
                  </span>
                </div>
              </button>
            ))}
          </div>

          <SectionHeader title="🗂 我的模板" action="+ 自定义" onAction={() => setTemplatePanelOpen(true)} />
          <div className="mb-4 space-y-2">
            {templateItems.map((template) => (
              <div key={template.id} className="rounded-xl bg-light-blue/55 p-2">
                <div className="mb-2 flex items-center justify-between">
                  <RenameableName
                    value={template.name}
                    editing={renameTarget?.type === "template" && renameTarget.id === template.id}
                    onStart={() => startRename({ type: "template", id: template.id, value: template.name })}
                    onCommit={commitRename}
                    onCancel={cancelRename}
                    className="max-w-[110px] truncate font-semibold"
                  />
                  <div className="flex items-center gap-1">
                    <span className="rounded-xl bg-white/70 px-2 py-1 text-[10px] text-[#8f8174]">{template.kind === "blank" ? "空模板" : "预设"}</span>
                    <span
                      className="cursor-pointer rounded px-1 text-[11px] text-[#9b9084] hover:text-[#d99fa4]"
                      onClick={() => shareTemplate(template)}
                      title="分享到社区"
                    >
                      {sharedIds.has(`tpl-${template.id}`) ? "✓" : "↗"}
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button className="rounded-xl bg-white/70 px-2 py-1 text-xs" onClick={() => alert("编辑入口已创建，后续可扩展拖入元素和模板保存。")}>编辑</button>
                  <button className="rounded-xl bg-light-pink px-2 py-1 text-xs font-semibold" onClick={() => loadTemplate(template)}>使用</button>
                </div>
              </div>
            ))}
          </div>

          <SectionHeader title="⭐ 收藏夹" action="+ 自定义" onAction={() => setFavoritePanelOpen(true)} />
          {favoritePanelOpen && (
            <InlineCreatePanel onClose={() => setFavoritePanelOpen(false)}>
              <input
                autoFocus
                className="w-full rounded-xl border border-[#eadfd2] px-3 py-2"
                placeholder="输入收藏夹名称，如：我的常用贴纸"
                value={newFavoriteName}
                onChange={(e) => setNewFavoriteName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && createFavoriteCollection()}
              />
              <button className="mt-2 w-full rounded-xl bg-light-pink px-3 py-2 font-semibold" onClick={createFavoriteCollection}>添加</button>
            </InlineCreatePanel>
          )}
          <div className="mb-4 space-y-2">
            {favoriteCollections.map((collection) => (
              <div key={collection.id} className="flex items-center justify-between rounded-xl bg-light-yellow/60 px-3 py-2">
                <RenameableName
                  value={collection.name}
                  editing={renameTarget?.type === "favorite" && renameTarget.id === collection.id}
                  onStart={() => startRename({ type: "favorite", id: collection.id, value: collection.name })}
                  onCommit={commitRename}
                  onCancel={cancelRename}
                  className="max-w-[120px] truncate"
                />
                <div className="flex items-center gap-1">
                  <span className="rounded-xl bg-white/70 px-2 py-1 text-[10px] text-[#9b9084]">{collection.count} 个</span>
                  <span
                    className="cursor-pointer rounded px-1 text-[11px] text-[#9b9084] hover:text-[#d99fa4]"
                    onClick={() => shareFavorite(collection)}
                    title="分享到社区"
                  >
                    {sharedIds.has(`fav-${collection.id}`) ? "✓" : "↗"}
                  </span>
                </div>
              </div>
            ))}
            {favoriteMaterials.map((material) => (
              <button key={material.id} className="flex w-full justify-between rounded-xl bg-light-yellow/60 px-3 py-2 text-left" onClick={() => addImageToCanvas(material.src, undefined, undefined, material.id, material.name)}>
                <RenameableName
                  value={material.name}
                  editing={renameTarget?.type === "material" && renameTarget.id === material.id}
                  onStart={() => startRename({ type: "material", id: material.id, value: material.name })}
                  onCommit={commitRename}
                  onCancel={cancelRename}
                  className="max-w-[130px] truncate"
                />
                <span className="text-xs text-[#9b9084]">使用</span>
              </button>
            ))}
          </div>
        </aside>

        <section className="min-w-0 overflow-hidden rounded-xl">
          <div className={mode === "editor" ? "block" : "hidden"}>
            <div className="mb-4 flex items-center justify-center gap-5">
              <div className="soft-card flex items-center gap-2 px-3 py-2">
                {Object.keys(sizeMap).map((label) => (
                  <button
                    key={label}
                    className={`rounded-xl px-4 py-1 font-semibold ${canvasSize.label === label ? "bg-light-pink" : "bg-light-brown/70"}`}
                    onClick={() => setCanvasSize({ label: label as keyof typeof sizeMap, ...sizeMap[label as keyof typeof sizeMap] })}
                  >
                    {label}
                  </button>
                ))}
                <button className="rounded-xl bg-light-blue px-4 py-1 font-semibold" onClick={setCustomSize}>自定义 ✎</button>
              </div>
              <div className="relative">
                <input
                  ref={referenceInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) referenceStyleLayout(file);
                    e.currentTarget.value = "";
                  }}
                />
                <button
                  className={`rounded-xl px-5 py-2 font-bold shadow-soft ${aiLayoutLoading ? "bg-light-pink" : "bg-light-yellow"}`}
                  onClick={() => setAiPopoverOpen((open) => !open)}
                  disabled={aiLayoutLoading}
                >
                  {aiLayoutLoading ? "排版中..." : "🤖 AI 一键排版"}
                </button>
                {aiPopoverOpen && (
                  <div className="absolute left-1/2 top-12 z-30 w-56 -translate-x-1/2 rounded-xl border border-[#eadfd2] bg-white/95 p-2 shadow-soft backdrop-blur">
                    <button className="mb-2 w-full rounded-xl bg-light-pink px-3 py-2 text-left font-semibold" onClick={smartLayout}>
                      ✨ 智能自动排版
                    </button>
                    <button className="w-full rounded-xl bg-light-blue px-3 py-2 text-left font-semibold" onClick={() => { setAiPopoverOpen(false); referenceInputRef.current?.click(); }}>
                      🎨 上传参考图风格排版
                    </button>
                  </div>
                )}
              </div>
              <button className="rounded-xl bg-white px-4 py-2 font-semibold shadow-soft" onClick={clearCanvas}>清空画布</button>
            </div>

            <div
              className="relative flex h-[calc(100vh-130px)] items-center justify-center rounded-xl bg-white/40"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData("material-id");
                const material = materials.find((item) => item.id === id);
                const rect = (e.currentTarget.querySelector("canvas") as HTMLCanvasElement)?.getBoundingClientRect();
                if (material && rect) {
                  removeHints();
                  addImageToCanvas(material.src, (e.clientX - rect.left) / pageScale, (e.clientY - rect.top) / pageScale, material.id, material.name);
                }
              }}
            >
              <div className="rounded-xl bg-white p-5 shadow-soft" style={{ transform: `scale(${pageScale})` }}>
                <canvas ref={canvasElRef} />
              </div>
              {aiLayoutStatus && (
                <div className="absolute left-1/2 top-5 z-20 -translate-x-1/2 rounded-xl bg-white/90 px-4 py-2 text-sm font-semibold text-[#7d6d5d] shadow-soft">
                  {aiLayoutLoading ? "⏳ " : "✓ "}{aiLayoutStatus}
                </div>
              )}
            </div>
          </div>
          {mode === "community" && (
            <CommunityGallery items={communityItems} onBack={() => setMode("editor")} onCopy={(item) => loadCase(item.title, item.tone || "#f7e4e4")} />
          )}
        </section>

        <aside className="soft-card min-h-0 overflow-y-auto p-4">
          <ControlBlock title="📄 底纸切换">
            <div className="grid grid-cols-2 gap-2">
              {["格子", "点阵", "牛皮纸"].map((type) => <MiniButton key={type} onClick={() => setPaper(type)}>{type}</MiniButton>)}
              <input ref={bgInputRef} hidden type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && setPaper("自定义", e.target.files[0])} />
              <MiniButton onClick={() => bgInputRef.current?.click()}>自定义</MiniButton>
            </div>
          </ControlBlock>

          <ControlBlock title="🔤 添加文字">
            <button className="w-full rounded-xl bg-light-blue px-3 py-2 font-semibold" onClick={addText}>🔤 添加文字</button>
            <div className="mt-2 space-y-2 rounded-xl bg-light-yellow/40 p-2">
              <label className="block text-xs text-[#9b9084]">字体</label>
              <select
                className="w-full rounded-xl border border-[#eadfd2] bg-white px-2 py-1.5 text-[13px]"
                value={fontFamily}
                onChange={(e) => {
                  setFontFamily(e.target.value);
                  applyFontToSelection();
                }}
              >
                {allFonts.map((f) => <option key={f} value={f}>{f.split(",")[0]}</option>)}
              </select>
              <div className="flex gap-2">
                <input ref={fontInputRef} type="file" accept=".ttf,.otf" hidden onChange={(e) => e.target.files?.[0] && importFont(e.target.files[0])} />
                <MiniButton onClick={() => fontInputRef.current?.click()}>📤 导入字体</MiniButton>
                <MiniButton onClick={applyFontToSelection}>应用到选中文字</MiniButton>
              </div>
            </div>
          </ControlBlock>

          <ControlBlock title="📐 素材对齐">
            <div className="grid grid-cols-4 gap-2">
              <MiniButton onClick={() => alignObject("left")}>◀</MiniButton>
              <MiniButton onClick={() => alignObject("right")}>▶</MiniButton>
              <MiniButton onClick={() => alignObject("top")}>▲</MiniButton>
              <MiniButton onClick={() => alignObject("bottom")}>▼</MiniButton>
            </div>
          </ControlBlock>

          <ControlBlock title="🧽 抠图微调">
            <div className="grid grid-cols-2 gap-2">
              <MiniButton active={cutMode === "erase"} onClick={() => { setCutMode(cutMode === "erase" ? null : "erase"); }}>🧽 擦除笔</MiniButton>
              <MiniButton active={cutMode === "restore"} onClick={() => { setCutMode(cutMode === "restore" ? null : "restore"); }}>🔄 恢复笔</MiniButton>
            </div>
            <Slider label="画笔大小" value={eraserSize} min={4} max={48} onChange={setEraserSize} />
            <div className="grid grid-cols-2 gap-2">
              <MiniButton onClick={undoCut}>↩ 撤销一步</MiniButton>
              <MiniButton onClick={restoreCutOriginal}>⏮ 全部恢复</MiniButton>
            </div>
            {cutMode && (
              <p className="rounded-xl bg-light-yellow/50 p-2 text-[11px] text-[#7d6d5d]">
                {cutMode === "erase" ? "擦除模式：在选中的图片上涂抹以擦除像素。" : "恢复模式：在选中的图片上涂抹以恢复被擦除的像素。"}
              </p>
            )}
          </ControlBlock>

          <ControlBlock title="🖌️ 画笔设置">
            <div className="grid grid-cols-3 gap-2">
              {["毛笔🖌️", "铅笔✏️", "钢笔🖋️", "圆珠笔🖊️", "荧光笔🖍️"].map((type) => (
                <MiniButton
                  key={type}
                  active={brush.type === type && drawingEnabled}
                  onClick={() => { setBrush({ type }); setEraserEnabled(false); setDrawingEnabled(true); }}
                >
                  {type}
                </MiniButton>
              ))}
              <MiniButton active={!drawingEnabled && !eraserEnabled} onClick={() => { setDrawingEnabled(false); setEraserEnabled(false); }}>✋ 选择/移动</MiniButton>
              <input ref={brushInputRef} type="file" accept="image/*" hidden onChange={() => alert("已记录自定义笔刷样式，可继续扩展为纹理笔刷。")} />
              <MiniButton onClick={() => brushInputRef.current?.click()}>📤 上传</MiniButton>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {brushColors.map((color) => <button key={color} className="h-6 w-6 rounded-full border border-white shadow" style={{ background: color }} onClick={() => setBrush({ color })} />)}
              <input type="color" value={brush.color} className="h-6 w-8 rounded-xl border-0 bg-transparent" onChange={(e) => setBrush({ color: e.target.value })} />
            </div>
            <Slider label="粗细" value={brush.width} min={1} max={28} onChange={(width) => setBrush({ width })} />
            <div className="grid grid-cols-4 gap-2">
              {["实线", "虚线", "点线", "点划线"].map((lineStyle) => <MiniButton key={lineStyle} active={brush.lineStyle === lineStyle} onClick={() => setBrush({ lineStyle })}>{lineStyle}</MiniButton>)}
            </div>
            <button
              className={`mt-3 w-full rounded-xl px-3 py-2 font-semibold ${drawingEnabled ? "bg-light-pink ring-1 ring-[#e5aeb3]" : "bg-light-yellow"}`}
              onClick={() => {
                setDrawingEnabled((value) => !value);
              }}
            >
              {drawingEnabled ? "正在自由绘画，点击关闭" : "开启自由绘画"}
            </button>
            <button className="mt-2 w-full rounded-xl bg-light-blue/60 px-3 py-1.5 text-[11px] text-[#7d6d5d]" onClick={() => setShowTouchTip(!showTouchTip)}>
              {showTouchTip ? "隐藏" : "显示"} Mac 触控板绘画提示
            </button>
            {showTouchTip && (
              <div className="mt-2 rounded-xl bg-light-yellow/60 p-2 text-[11px] text-[#7d6d5d]">
                <p className="mb-1">💡 Mac 三指拖拽会触发系统手势，导致画布只出现选择框。</p>
                <p className="mb-1">建议：使用鼠标或数位板绘画；或在「系统设置 → 辅助功能 → 鼠标与触控板 → 触控板选项」中关闭三指拖拽。</p>
                <p>已自动将触控板 touch 事件转换为鼠标事件，单指触摸可尝试绘画。</p>
              </div>
            )}
          </ControlBlock>

          <ControlBlock title="🧼 橡皮擦工具">
            <button
              className={`w-full rounded-xl px-3 py-2 font-semibold ${eraserEnabled ? "bg-light-pink ring-1 ring-[#e5aeb3]" : "bg-light-yellow"}`}
              onClick={() => { setEraserEnabled((value) => !value); setDrawingEnabled(false); }}
            >
              {eraserEnabled ? "正在使用橡皮擦，点击关闭" : "启用橡皮擦"}
            </button>
            <Slider label="橡皮大小" value={eraserSize} min={4} max={64} onChange={setEraserSize} />
            <div className="grid grid-cols-4 gap-2">
              {["实线", "虚线", "点线", "点划线"].map((lineStyle) => (
                <MiniButton key={lineStyle} active={eraserLineStyle === lineStyle} onClick={() => setEraserLineStyle(lineStyle)}>
                  {lineStyle}
                </MiniButton>
              ))}
            </div>
            <p className="rounded-xl bg-light-blue/50 p-2 text-[11px] text-[#7d6d5d]">
              橡皮擦只检测并删除自由绘画生成的路径对象，不会擦除图片、文字、组合或贴纸素材。
            </p>
          </ControlBlock>

          <ControlBlock title="⚙️ 处理质量设置">
            <div className="space-y-2">
              <div className="flex items-center justify-between rounded-xl bg-light-yellow/40 px-3 py-2">
                <span className="text-[12px]">精细模式（抠图）</span>
                <button
                  className={`h-5 w-9 rounded-full transition-colors ${fineMode ? "bg-light-pink" : "bg-[#d8cdbf]"}`}
                  onClick={() => setFineMode((v) => !v)}
                >
                  <span className={`block h-4 w-4 rounded-full bg-white transition-transform ${fineMode ? "translate-x-4" : "translate-x-0.5"}`} />
                </button>
              </div>
              <div className="flex items-center justify-between rounded-xl bg-light-yellow/40 px-3 py-2">
                <span className="text-[12px]">精确分割（分水岭）</span>
                <button
                  className={`h-5 w-9 rounded-full transition-colors ${preciseSplit ? "bg-light-pink" : "bg-[#d8cdbf]"}`}
                  onClick={() => setPreciseSplit((v) => !v)}
                >
                  <span className={`block h-4 w-4 rounded-full bg-white transition-transform ${preciseSplit ? "translate-x-4" : "translate-x-0.5"}`} />
                </button>
              </div>
              <label className="block text-xs text-[#9b9084]">处理速度</label>
              <div className="grid grid-cols-3 gap-2">
                {(["fast", "standard", "high"] as const).map((q) => (
                  <MiniButton key={q} active={processingQuality === q} onClick={() => setProcessingQuality(q)}>
                    {q === "fast" ? "快速" : q === "standard" ? "标准" : "高质量"}
                  </MiniButton>
                ))}
              </div>
              {splitProgress && (
                <div className="rounded-xl bg-light-blue/40 px-3 py-2 text-[11px] text-[#7d6d5d]">
                  ⏳ {splitProgress}
                </div>
              )}
            </div>
          </ControlBlock>

          <ControlBlock title="🎨 网站主题颜色">
            <div className="flex flex-wrap gap-2">
              {themeDots.map((color) => <button key={color} className="h-7 w-7 rounded-full border border-white shadow" style={{ background: color }} onClick={() => setThemeColor(color)} />)}
              <MiniButton onClick={() => setCustomPanel(!customPanel)}>自定义</MiniButton>
            </div>
            {customPanel && (
              <div className="mt-3 rounded-xl bg-light-yellow/50 p-2">
                <div className="mb-2 flex flex-wrap gap-2">
                  {presetCustomColors.map((color) => <button key={color} className="h-6 w-6 rounded-full" style={{ background: color }} onClick={() => { setThemeColor(color); setHex(color); }} />)}
                </div>
                <div className="flex gap-2">
                  <MiniButton onClick={() => alert("吸管取色为模拟入口，可接入 EyeDropper API。")}>💧</MiniButton>
                  <input className="min-w-0 flex-1 rounded-xl border border-[#eadfd2] px-2" value={hex} onChange={(e) => setHex(e.target.value)} />
                  <MiniButton onClick={() => /^#[0-9a-f]{6}$/i.test(hex) && setThemeColor(hex)}>应用</MiniButton>
                </div>
              </div>
            )}
          </ControlBlock>

          <ControlBlock title="🌍 社区案例">
            <div className="space-y-2">
              {communityItems.slice(0, 3).map((item) => (
                <div key={item.title} className="rounded-xl p-3" style={{ background: item.tone }}>
                  <div className="font-semibold">{item.title}</div>
                  <div className="mb-2 text-xs text-[#8f8174]">by {item.author}</div>
                  <button className="text-xs font-semibold" onClick={() => loadCase(item.title, item.tone || "#f7e4e4")}>复制</button>
                </div>
              ))}
              <button className="w-full rounded-xl bg-white px-3 py-2 text-left font-semibold" onClick={() => setMode("community")}>浏览更多案例 →</button>
            </div>
          </ControlBlock>

          <ControlBlock title="📚 我的分享">
            <div className="space-y-2">
              {shares.map((item) => (
                <div key={item.id} className="flex items-center gap-2 rounded-xl bg-light-yellow/55 p-2">
                  <img src={item.thumbnail} alt={item.title} className="h-9 w-12 rounded-xl object-cover" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{item.title}</div>
                    <div className="text-xs text-[#9b9084]">{item.date}</div>
                  </div>
                  <button className="text-xs" onClick={() => addImageToCanvas(item.thumbnail, undefined, undefined, undefined, item.title)}>查看</button>
                </div>
              ))}
            </div>
          </ControlBlock>
        </aside>
      </div>

      {templatePanelOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#4b4238]/20 p-4 backdrop-blur-sm transition-opacity" onMouseDown={() => setTemplatePanelOpen(false)}>
          <div className="w-full max-w-sm translate-y-0 rounded-xl bg-white p-5 opacity-100 shadow-soft transition-all duration-200" onMouseDown={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold">创建自定义模板</h2>
              <button className="rounded-xl bg-light-brown/70 px-3 py-1 text-xs" onClick={() => setTemplatePanelOpen(false)}>关闭</button>
            </div>
            <label className="mb-2 block text-xs text-[#9b9084]">模板名称</label>
            <input
              autoFocus
              className="mb-3 w-full rounded-xl border border-[#eadfd2] px-3 py-2"
              placeholder="例如：月度计划"
              value={newTemplateName}
              onChange={(e) => setNewTemplateName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && createBlankTemplate()}
            />
            <button className="w-full rounded-xl bg-light-pink px-3 py-2 font-semibold" onClick={createBlankTemplate}>创建空白模板</button>
            <p className="mt-3 rounded-xl bg-light-yellow/60 p-2 text-xs text-[#8f8174]">创建后会加入“我的模板”列表，显示为空模板，并提供“编辑”和“使用”按钮。</p>
          </div>
        </div>
      )}

      {canvasRename.visible && (
        <div
          className="fixed z-50 -translate-x-1/2 rounded-xl bg-white p-2 shadow-soft"
          style={{ left: canvasRename.left, top: Math.max(12, canvasRename.top) }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <RenameInput
            value={canvasRename.value}
            minWidth={120}
            onCommit={commitCanvasRename}
            onCancel={() => setCanvasRename({ visible: false, value: "", left: 0, top: 0 })}
          />
        </div>
      )}

      {renameToast && (
        <div className="fixed left-1/2 top-6 z-50 -translate-x-1/2 rounded-xl bg-white/95 px-4 py-2 text-sm font-semibold text-[#7d6d5d] shadow-soft">
          {renameToast}
        </div>
      )}

      <footer className="fixed bottom-0 left-0 right-0 flex h-14 items-center justify-between border-t border-[#e9dfd2] bg-[#e9e2d8]/92 px-8 backdrop-blur">
        <div className="flex gap-3">
          <button className="rounded-xl bg-white px-5 py-2 font-semibold" onClick={shareToCommunity}>🌐 分享到社区</button>
          <button className="rounded-xl bg-light-blue px-5 py-2 font-semibold" onClick={() => setMode("community")}>👥 进入社区</button>
        </div>
        <span className="text-xs text-[#9b9084]">导出格式均保留当前画布内容，PNG 导出为透明背景</span>
        <div className="flex gap-3">
          <button className="rounded-xl bg-light-pink px-5 py-2 font-semibold" onClick={exportPDF}>📄 导出 PDF</button>
          <button className="rounded-xl bg-light-blue px-5 py-2 font-semibold" onClick={exportPNG}>🖼️ 导出高清 PNG</button>
        </div>
      </footer>
    </main>
  );
}

function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <div className="mb-2 flex items-center justify-between">
      <h2 className="font-bold">{title}</h2>
      {action && <button className="rounded-xl bg-light-blue px-2 py-1 text-[11px]" onClick={onAction}>{action}</button>}
    </div>
  );
}

function InlineCreatePanel({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="mb-3 rounded-xl border border-[#eadfd2] bg-white/90 p-3 shadow-soft transition-all duration-200 ease-out">
      <div className="mb-2 flex justify-end">
        <button className="rounded-xl bg-light-brown/70 px-2 py-1 text-[11px]" onClick={onClose}>关闭</button>
      </div>
      {children}
    </div>
  );
}

function RenameInput({
  value,
  onCommit,
  onCancel,
  minWidth = 60
}: {
  value: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
  minWidth?: number;
}) {
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  return (
    <input
      ref={inputRef}
      className="rounded-xl border border-light-blue bg-white/95 px-2 py-1 text-[12px] shadow-soft outline-none focus:border-[#9fcce7]"
      style={{ minWidth, width: Math.max(minWidth, Math.min(220, draft.length * 14 + 34)) }}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onBlur={onCancel}
      onKeyDown={(e) => {
        if (e.key === "Enter") onCommit(draft);
        if (e.key === "Escape") onCancel();
      }}
    />
  );
}

function RenameableName({
  value,
  editing,
  onStart,
  onCommit,
  onCancel,
  className = ""
}: {
  value: string;
  editing: boolean;
  onStart: () => void;
  onCommit: (value: string) => void;
  onCancel: () => void;
  className?: string;
}) {
  const timerRef = useRef<number | null>(null);
  const clearTimer = () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  if (editing) {
    return <RenameInput value={value} onCommit={onCommit} onCancel={onCancel} />;
  }

  return (
    <span
      className={className}
      title="双击或长按重命名"
      onClick={(e) => {
        e.stopPropagation();
      }}
      onDoubleClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onStart();
      }}
      onPointerDown={() => {
        clearTimer();
        timerRef.current = window.setTimeout(onStart, 500);
      }}
      onPointerUp={clearTimer}
      onPointerLeave={clearTimer}
    >
      {value}
    </span>
  );
}

function ListButtons({ items, onClick }: { items: string[]; onClick: (item: string) => void }) {
  return (
    <div className="mb-4 space-y-2">
      {items.map((item) => (
        <button key={item} className="flex w-full justify-between rounded-xl bg-light-yellow/60 px-3 py-2 text-left" onClick={() => onClick(item)}>
          <span>{item}</span>
          <span className="text-xs text-[#9b9084]">使用</span>
        </button>
      ))}
    </div>
  );
}

function CommunityGallery({ items, onBack, onCopy }: { items: ShareItem[]; onBack: () => void; onCopy: (item: ShareItem) => void }) {
  return (
    <div className="soft-card h-[calc(100vh-84px)] overflow-y-auto p-5">
      <div className="mb-5 flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold">👥 社区作品浏览</h2>
          <p className="mt-1 text-xs text-[#9b9084]">复制任意作品会回到画布，并生成可继续编辑的拼贴布局。</p>
        </div>
        <button className="rounded-xl bg-light-yellow px-4 py-2 font-semibold" onClick={onBack}>返回编辑</button>
      </div>
      <div className="grid grid-cols-3 gap-4">
        {items.map((item) => (
          <article key={item.id} className="rounded-xl border border-[#efe4da] bg-white p-3 shadow-soft">
            <img src={item.thumbnail} alt={item.title} className="h-36 w-full rounded-xl object-cover" />
            <div className="mt-3 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="truncate font-bold">{item.title}</h3>
                <p className="mt-1 text-xs text-[#9b9084]">by {item.author || "社区用户"} · {item.date}</p>
              </div>
              <button className="rounded-xl bg-light-pink px-3 py-1.5 text-xs font-semibold" onClick={() => onCopy(item)}>复制</button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

function ControlBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-4">
      <h2 className="mb-2 font-bold">{title}</h2>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

function MiniButton({ children, active, onClick }: { children: React.ReactNode; active?: boolean; onClick?: () => void }) {
  return (
    <button className={`rounded-xl px-3 py-2 text-xs font-semibold ${active ? "bg-light-pink ring-1 ring-[#e5aeb3]" : "bg-light-brown/70"}`} onClick={onClick}>
      {children}
    </button>
  );
}

function Slider({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  return (
    <label className="block">
      <div className="mb-1 flex justify-between text-xs text-[#9b9084]">
        <span>{label}</span>
        <span>{value} px</span>
      </div>
      <input className="w-full accent-[#d99fa4]" type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}
