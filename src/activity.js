// 0%、20%、40%、60% 分别为红、橙、黄、绿。浅色背景上的小字用较深的同色系。
const bright = [[251, 102, 102], [255, 145, 48], [245, 204, 23], [41, 184, 102]]
const ink = [[199, 45, 53], [180, 81, 7], [136, 109, 0], [18, 128, 66]]

export function activityStyle(value) {
  const position = Math.min(60, Math.max(0, Number(value) || 0)) / 20
  const index = Math.min(Math.floor(position), bright.length - 2)
  const fraction = position - index
  const interpolate = colors => {
    const channels = colors[index].map((from, i) =>
      Math.round(from + (colors[index + 1][i] - from) * fraction))
    return `rgb(${channels.join(', ')})`
  }
  return { '--activity-bright': interpolate(bright), '--activity-ink': interpolate(ink) }
}
