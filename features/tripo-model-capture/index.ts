import type { FeatureDefinition } from '@/features/types';
import { createTripoCaptureRuntime } from './runtime';

/**
 * Tripo model capture: keep the 3D model files a Tripo page actually loaded so
 * they can be saved one by one or as a ZIP.
 *
 * The `fetch` / XHR hooks live in a MAIN-world content script
 * (`entrypoints/tripo-page.content.ts`); this definition only wires up the
 * floating panel in the isolated world.
 */
const tripoModelCapture: FeatureDefinition = {
  id: 'tripo-model-capture',
  name: {
    en: 'Tripo model capture',
    zh: 'Tripo 模型抓取',
  },
  icon: '🧊',
  description: {
    en: 'Captures the 3D model files a Tripo page actually loads, so you can save them individually or as a ZIP.',
    zh: '捕获 Tripo 页面实际加载的 3D 模型文件，可逐个下载或打包成 ZIP。',
  },
  details: [
    {
      en: 'Only runs on `studio.tripo3d.com` and `tripo3d.ai`; a floating capsule opens the list of files that were captured.',
      zh: '只在 `studio.tripo3d.com` 与 `tripo3d.ai` 生效；点击页面右下角的浮动按钮即可查看已捕获的文件。',
    },
    {
      en: 'Only responses the page has already requested are inspected — the feature never asks for a model on its own and does not bypass login or download permissions.',
      zh: '只检查页面已经请求过的响应：不会主动请求模型，也不会绕过登录或下载权限。',
    },
    {
      en: 'Recognises GLB, glTF, FBX, OBJ, STL, USDZ, PLY, 3MF and ZIP files, plus the `.bin`, `.ktx2` and `.mtl` resources they may reference. Files are stored in this tab only: 384 MB per file, 768 MB in total, up to 120 files.',
      zh: '识别 GLB、glTF、FBX、OBJ、STL、USDZ、PLY、3MF、ZIP，以及它们可能引用的 `.bin`、`.ktx2`、`.mtl` 资源。文件只暂存在当前标签页：单文件 384 MB、总计 768 MB、最多 120 个。',
    },
    {
      en: 'Download each file separately, or pack everything into a ZIP (stored without compression). Download before reloading the page — the list is kept in memory only.',
      zh: '可以逐个下载，也可以打包成 ZIP（无压缩存储）。列表只保存在内存里，刷新页面前请先下载。',
    },
    {
      en: 'glTF and OBJ files may reference textures, materials and buffers outside the model itself; a captured model is not guaranteed to be a complete asset pack.',
      zh: 'glTF 与 OBJ 可能引用模型之外的纹理、材质与缓冲区；单独捕获的模型不保证是可独立使用的完整资源包。',
    },
    {
      en: 'Turning the feature off releases everything held in the tab.',
      zh: '关闭该功能会释放当前标签页暂存的所有文件。',
    },
  ],
  // 首次安装时所有开关都是关闭的，由用户主动开启。
  defaultEnabled: false,
  createRuntime: createTripoCaptureRuntime,
};

export default tripoModelCapture;
