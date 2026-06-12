const fs = require("fs");
const path = require("path");
const { PNG } = require("pngjs");
const {
  EmpfGenerator,
  InkModeEnum,
  PrintBedEnum,
} = require("empf-generator");

// =========================
// 几何参数，单位：mm
// =========================

const baseLengthMm = 30;     // 3 cm
const baseWidthMm = 10;      // 1 cm
const heightMm = 5;         // 1.1 cm
const layerThicknessMm = 0.011; // 0.011 cm
const numLayers = Math.round(heightMm / layerThicknessMm); // 100

// =========================
// 图像参数
// =========================

const pxPerMm = 30; // 300 dpi 约等于 11.8 px/mm，这里用 30 更清晰
const canvasWidthPx = Math.round(baseLengthMm * pxPerMm);
const canvasHeightPx = Math.round(baseWidthMm * pxPerMm);

// 输出目录
const slicesDir = path.join(__dirname, "slices");

// 生成图片前先清理目标文件夹，避免残留旧切片
if (fs.existsSync(slicesDir)) {
  fs.rmSync(slicesDir, { recursive: true, force: true });
}
fs.mkdirSync(slicesDir, { recursive: true });

const outEmpfPath = path.join(__dirname, "stacked_wedge.empf");
const previewPath = path.join(__dirname, "preview_top_view.png");

// 是否居中缩短
// false：左侧固定，右侧缩短，更像“一个侧面为矩形”的直角三角形楔体
// true：两侧同时缩短，得到对称三角截面效果
const centered = false;

// =========================
// HSV 转 RGB
// =========================

function hsvToRgb(h, s, v) {
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);

  let r, g, b;

  switch (i % 6) {
    case 0:
      r = v; g = t; b = p;
      break;
    case 1:
      r = q; g = v; b = p;
      break;
    case 2:
      r = p; g = v; b = t;
      break;
    case 3:
      r = p; g = q; b = v;
      break;
    case 4:
      r = t; g = p; b = v;
      break;
    case 5:
      r = v; g = p; b = q;
      break;
  }

  return [
    Math.round(r * 255),
    Math.round(g * 255),
    Math.round(b * 255),
  ];
}

function layerColor(layerIndex, totalLayers) {
  // hue 从红色走到紫色，避免绕回红色
  const h = 0.8 * layerIndex / Math.max(totalLayers - 1, 1);
  return hsvToRgb(h, 1, 1);
}

// =========================
// 写一个彩色矩形 PNG
// =========================

function createSlicePng(layerIndex) {
  const png = new PNG({
    width: canvasWidthPx,
    height: canvasHeightPx,
  });

  // 透明背景
  for (let y = 0; y < canvasHeightPx; y++) {
    for (let x = 0; x < canvasWidthPx; x++) {
      const idx = (canvasWidthPx * y + x) << 2;
      png.data[idx + 0] = 255;
      png.data[idx + 1] = 255;
      png.data[idx + 2] = 255;
      png.data[idx + 3] = 0;
    }
  }

  // 当前层中心高度
  const zMm = (layerIndex + 0.5) * layerThicknessMm;

  // 当前层长度：从 30mm 线性缩短到 0
  let currentLengthMm = baseLengthMm * (1 - zMm / heightMm);
  currentLengthMm = Math.max(0, currentLengthMm);

  const currentLengthPx = Math.max(
    1,
    Math.round(currentLengthMm * pxPerMm)
  );

  let x0;
  let x1;

  if (centered) {
    x0 = Math.round((canvasWidthPx - currentLengthPx) / 2);
    x1 = x0 + currentLengthPx;
  } else {
    x0 = 0;
    x1 = currentLengthPx;
  }

  const [r, g, b] = layerColor(layerIndex, numLayers);

  // 实体区域填色
  for (let y = 0; y < canvasHeightPx; y++) {
    for (let x = x0; x < x1; x++) {
      const idx = (canvasWidthPx * y + x) << 2;
      png.data[idx + 0] = r;
      png.data[idx + 1] = g;
      png.data[idx + 2] = b;
      png.data[idx + 3] = 255;
    }
  }

  return PNG.sync.write(png);
}

// =========================
// 主流程
// =========================

(async () => {
  const generator = new EmpfGenerator({
    printBed: PrintBedEnum.standardFlatbed,
    projectName: "Rainbow Stacked Wedge",
    canvasBackground: "#ffffff",
  });

  const previewPng = new PNG({
    width: canvasWidthPx,
    height: canvasHeightPx,
  });

  // 预览图白底
  for (let y = 0; y < canvasHeightPx; y++) {
    for (let x = 0; x < canvasWidthPx; x++) {
      const idx = (canvasWidthPx * y + x) << 2;
      previewPng.data[idx + 0] = 255;
      previewPng.data[idx + 1] = 255;
      previewPng.data[idx + 2] = 255;
      previewPng.data[idx + 3] = 255;
    }
  }

  for (let i = 0; i < numLayers; i++) {
    const layerNo = i + 1;

    const pngBuffer = createSlicePng(i);

    const slicePath = path.join(
      slicesDir,
      `layer_${String(layerNo).padStart(3, "0")}.png`
    );

    fs.writeFileSync(slicePath, pngBuffer);

    // 加入 EMPF
    // 所有层放在同一个位置，尺寸都是 30mm × 10mm
    // 先加入底层，后加入顶层，后面的对象会覆盖前面的对象
    await generator.addImage(
      pngBuffer,
      0,
      0,
      baseLengthMm,
      baseWidthMm,
      {
        inkMode: InkModeEnum.cmyk,
        cmykLayers: 1,
        opacity: 1,
        layerName: `Layer ${String(layerNo).padStart(3, "0")}`,
        visible: true,
        lock: false,
      }
    );

    // 生成叠加预览图：后加入的层覆盖前面的层
    const layerPng = PNG.sync.read(pngBuffer);

    for (let y = 0; y < canvasHeightPx; y++) {
      for (let x = 0; x < canvasWidthPx; x++) {
        const idx = (canvasWidthPx * y + x) << 2;
        const alpha = layerPng.data[idx + 3];

        if (alpha > 0) {
          previewPng.data[idx + 0] = layerPng.data[idx + 0];
          previewPng.data[idx + 1] = layerPng.data[idx + 1];
          previewPng.data[idx + 2] = layerPng.data[idx + 2];
          previewPng.data[idx + 3] = 255;
        }
      }
    }
  }

  fs.writeFileSync(previewPath, PNG.sync.write(previewPng));

  await generator.export(outEmpfPath);

  console.log(`Generated ${numLayers} slice PNG files.`);
  console.log(`Preview saved to: ${previewPath}`);
  console.log(`EMPF saved to: ${outEmpfPath}`);
})();