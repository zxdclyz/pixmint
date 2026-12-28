export type Lang = 'en' | 'zh';

export interface UiStrings {
  groupScenes: string;
  groupProps: string;
  prev: string;
  next: string;
  modeScene: string;
  modeSprite: string;
  modeSceneShort: string;
  modeSpriteShort: string;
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
  insetToggle: string;
  autoOrbit: string;
  livingAnim: string;
  density: string;
  densityHint: string;
  sun: string;
  sunDefault: string;
  zoom: string;
  zoomAuto: string;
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
  tools: string;
  controls: string;
  outlines: string;
  groundShadow: string;
  langToggle: string;
  fpsLabel: string;
  spriteExportHint: string;
  themeToLight: string;
  themeToDark: string;
  githubLabel: string;
  hintDesktop: string;
  hintTouch: string;
  sheetMode: string;
  sheetLighting: string;
  sheetCamera: string;
  sheetDisplay: string;
  sheetExport: string;
  sheetStats: string;
  playPause: string;
  close: string;
}

export const I18N: Record<Lang, UiStrings> = {
  en: {
    groupScenes: 'Diorama Scenes',
    groupProps: 'Single Props',
    prev: 'Previous',
    next: 'Next',
    modeScene: '2.5D Scene',
    modeSprite: 'Sprite Sheet',
    modeSceneShort: '2.5D',
    modeSpriteShort: 'Sprite',
    loading: 'Loading pre-baked scene…',
    loadingLive: 'Compiling SDF live…',
    details: 'Stats',
    loadTime: 'Load',
    sourceMode: 'Source',
    sourceBaked: 'Static .pmesh.gz',
    sourceLive: 'Live SDF Compile',
    cpuFrame: 'CPU Frame',
    instances: 'Instances',
    triangles: 'Triangles',
    palette: 'Palette',
    insetTitle: '1× True Size',
    insetToggle: '1× Inset',
    autoOrbit: 'Orbit',
    livingAnim: 'Animate',
    density: 'Pixel Density',
    densityHint: 'Pixel density — finer pixels at the same display size',
    sun: 'Sun',
    sunDefault: 'Reset sun',
    zoom: 'Zoom',
    zoomAuto: 'Auto',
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
    tools: 'Tools',
    controls: 'Controls',
    outlines: 'Outlines',
    groundShadow: 'Ground Shadow',
    langToggle: '中文',
    fpsLabel: 'FPS',
    spriteExportHint: 'Select a single prop to export an 8-dir strip.',
    themeToLight: 'Switch to light theme',
    themeToDark: 'Switch to dark theme',
    githubLabel: 'View on GitHub',
    hintDesktop: 'Drag to orbit · Scroll to zoom · Double-click to reset',
    hintTouch: 'Drag to orbit · Pinch to zoom · Double-tap to reset',
    sheetMode: 'Mode',
    sheetLighting: 'Lighting & Motion',
    sheetCamera: 'Camera & Zoom',
    sheetDisplay: 'Display',
    sheetExport: 'Export',
    sheetStats: 'Scene Stats',
    playPause: 'Toggle motion',
    close: 'Close',
  },
  zh: {
    groupScenes: '组合微缩场景',
    groupProps: '单个模型',
    prev: '上一个',
    next: '下一个',
    modeScene: '2.5D 场景',
    modeSprite: '透明精灵',
    modeSceneShort: '2.5D',
    modeSpriteShort: '精灵',
    loading: '正在加载预烘焙场景…',
    loadingLive: '正在实时编译 SDF…',
    details: '详情',
    loadTime: '加载耗时',
    sourceMode: '加载方式',
    sourceBaked: '静态预烘焙 .pmesh.gz',
    sourceLive: '实时编译 SDF',
    cpuFrame: 'CPU 帧耗',
    instances: '实例数',
    triangles: '三角数',
    palette: '调色板',
    insetTitle: '1× 原大',
    insetToggle: '1× 小窗',
    autoOrbit: '旋转',
    livingAnim: '动画',
    density: '像素密度',
    densityHint: '像素密度——显示大小不变，像素更精细',
    sun: '太阳',
    sunDefault: '默认光照',
    zoom: '缩放',
    zoomAuto: '自动',
    angles: '视角',
    front: '正面',
    side: '侧面',
    back: '背面',
    top: '俯视',
    reset: '重置',
    exportLabel: '导出',
    export1x: '1× PNG',
    export4x: '4× PNG',
    exportStrip: '8 方向精灵',
    tools: '工具',
    controls: '控制',
    outlines: '外轮廓',
    groundShadow: '地面投影',
    langToggle: 'EN',
    fpsLabel: 'FPS',
    spriteExportHint: '请选择单个模型导出 8 方向精灵条。',
    themeToLight: '切换到浅色主题',
    themeToDark: '切换到深色主题',
    githubLabel: '在 GitHub 查看',
    hintDesktop: '拖动旋转 · 滚轮缩放 · 双击重置',
    hintTouch: '单指旋转 · 双指缩放 · 双击重置',
    sheetMode: '模式',
    sheetLighting: '光照与动态',
    sheetCamera: '视角与缩放',
    sheetDisplay: '显示选项',
    sheetExport: '导出',
    sheetStats: '场景信息',
    playPause: '切换动态',
    close: '关闭',
  },
};
