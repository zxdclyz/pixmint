export type Lang = 'en' | 'zh';

export interface UiStrings {
  groupScenes: string;
  groupProps: string;
  prev: string;
  next: string;
  modeScene: string;
  modeSprite: string;
  loading: string;
  loadingLive: string;
  details: string;
  loadTime: string;
  sourceMode: string;
  sourceBaked: string;
  sourceLive: string;
  cpuFrame: string;
  instances: string;
  triangles: string;
  palette: string;
  insetTitle: string;
  autoOrbit: string;
  livingAnim: string;
  density: string;
  sun: string;
  sunDefault: string;
  zoom: string;
  angles: string;
  front: string;
  side: string;
  back: string;
  top: string;
  reset: string;
  exportLabel: string;
  export1x: string;
  export4x: string;
  exportStrip: string;
  settings: string;
  outlines: string;
  groundShadow: string;
  langToggle: string;
  fpsLabel: string;
  spriteExportHint: string;
}

export const I18N: Record<Lang, UiStrings> = {
  en: {
    groupScenes: 'Diorama Scenes',
    groupProps: 'Single Props',
    prev: 'Previous',
    next: 'Next',
    modeScene: '2.5D Scene',
    modeSprite: 'Sprite Sheet',
    loading: 'Loading pre-baked scene…',
    loadingLive: 'Compiling SDF live…',
    details: 'Stats ▾',
    loadTime: 'Load',
    sourceMode: 'Source',
    sourceBaked: 'Static .pmesh.gz',
    sourceLive: 'Live SDF Compile',
    cpuFrame: 'CPU Frame',
    instances: 'Instances',
    triangles: 'Triangles',
    palette: 'Palette',
    insetTitle: '1× True Size ▾',
    autoOrbit: 'Auto-Orbit',
    livingAnim: 'Animate',
    density: 'Density',
    sun: 'Sun',
    sunDefault: 'Reset Sun',
    zoom: 'Zoom',
    angles: 'View',
    front: 'Front',
    side: 'Side',
    back: 'Back',
    top: 'Top',
    reset: 'Reset',
    exportLabel: 'Export',
    export1x: '1× PNG',
    export4x: '4× PNG',
    exportStrip: '8-Dir Sprite',
    settings: 'Settings ▾',
    outlines: 'Outlines',
    groundShadow: 'Ground Shadow',
    langToggle: '中文',
    fpsLabel: 'FPS',
    spriteExportHint: 'Select a single prop to export an 8-dir strip.',
  },
  zh: {
    groupScenes: '组合微缩场景',
    groupProps: '单个模型',
    prev: '上一个',
    next: '下一个',
    modeScene: '2.5D 场景',
    modeSprite: '透明精灵',
    loading: '正在加载预烘焙场景…',
    loadingLive: '正在实时编译 SDF…',
    details: '详情 ▾',
    loadTime: '加载耗时',
    sourceMode: '加载方式',
    sourceBaked: '静态预烘焙 .pmesh.gz',
    sourceLive: '实时编译 SDF',
    cpuFrame: 'CPU 帧耗',
    instances: '实例数',
    triangles: '三角数',
    palette: '调色板',
    insetTitle: '1× 真实大小 ▾',
    autoOrbit: '自动旋转',
    livingAnim: '场景动画',
    density: '像素密度',
    sun: '太阳',
    sunDefault: '默认光照',
    zoom: '缩放',
    angles: '视角',
    front: '正面',
    side: '侧面',
    back: '背面',
    top: '俯视',
    reset: '重置',
    exportLabel: '导出',
    export1x: '存 1× 图',
    export4x: '存 4× 图',
    exportStrip: '8 方向精灵条',
    settings: '设置 ▾',
    outlines: '外轮廓',
    groundShadow: '地面投影',
    langToggle: 'EN',
    fpsLabel: 'FPS',
    spriteExportHint: '请选择单个模型导出 8 方向精灵条。',
  },
};
