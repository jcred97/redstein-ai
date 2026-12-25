const side = 48
const count = side * side

function colorDistance(a, b, c) {
  // Discount 90% of the shared brightness shift so highlights and shadows carry less weight than color.
  return a ** 2 + b ** 2 + c ** 2 - 0.9 * (a + b + c) ** 2 / 3
}

function edgeContact(pixels) {
  if (pixels.length !== count * 4) return 0
  const mean = [0, 0, 0]
  for (let offset = 0; offset < pixels.length; offset += 4) {
    for (let channel = 0; channel < 3; channel++) mean[channel] += pixels[offset + channel] / count
  }
  const contrast = new Float32Array(count)
  let variance = 0
  for (let i = 0; i < count; i++) {
    const p = 4 * i
    contrast[i] = colorDistance(pixels[p] - mean[0], pixels[p + 1] - mean[1], pixels[p + 2] - mean[2])
    variance += contrast[i] / count
  }
  const threshold = Math.max(40 ** 2, 1.5 ** 2 * variance)
  const transition = Math.max(80 ** 2, threshold)

  // Look for a distinct patch extending inward, ignoring thin lines and backgrounds spanning an edge.
  function scan(start, along, inward) {
    let longest = 0
    let length = 0
    let crossings = 0
    let changing = false
    for (let i = 0; i < side; i++) {
      const at = start + i * along
      if (i >= 2) {
        const p = 4 * at
        const q = 4 * (at - 2 * along)
        const sharp = colorDistance(pixels[p] - pixels[q], pixels[p + 1] - pixels[q + 1],
          pixels[p + 2] - pixels[q + 2]) > transition
        if (sharp && !changing) crossings++
        changing = sharp
      }
      if (contrast[at] > threshold && contrast[at + inward] > threshold &&
          contrast[at + 2 * inward] > threshold && contrast[at + 3 * inward] > threshold) {
        length++
      } else {
        if (length < i && length >= 4) longest = Math.max(longest, length)
        length = 0
      }
    }
    return { longest, crossings }
  }

  const edges = [scan(0, 1, side), scan(count - side, 1, -side), scan(0, side, 1), scan(side - 1, side, -1)]
  const repeated = edges.filter(edge => edge.crossings >= 4)
  const tiling = repeated.length >= 3 ? repeated.reduce((sum, edge) => sum + edge.crossings, 0) : 0
  return Math.max(tiling, ...edges.map(edge => edge.longest))
}

function clippingRisk(nativeImage, png) {
  const image = nativeImage.createFromBuffer(png)
  const sample = image.resize({ width: side, height: side, quality: 'good' })
  return edgeContact(sample.toBitmap())
}

module.exports = { clippingRisk, edgeContact }
