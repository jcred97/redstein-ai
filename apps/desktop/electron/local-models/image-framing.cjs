const explicitFraming = [
  /\b(?:close ?ups?|macro|head ?shots?|portraits?|zoom(?:ed)? in|detail shot|tight (?:shot|framing))\b/,
  /\b(?:crop|cropped|cropping|cut off|out of frame|partially visible)\b/,
  /\b(?:off cent(?:er|re)|rule of thirds|edge to edge|full bleed|full frame|frame filling)\b/,
  /\b(?:on|at|near|along|in|to|positioned|placed) (?:the )?(?:far |upper |lower |top |bottom )?(?:left|right|top|bottom|edge|corner)\b/,
  /\b(?:left|right) (?:aligned|of cent(?:er|re)|third)\b/,
  /\b(?:fills?|filling) (?:the )?(?:entire |whole )?(?:frame|image|canvas)\b/,
  /\b(?:tiling|tiled|tileable|seamless|pattern|collage|mosaic|grid|panorama|panoramic)\b/,
]

function hasExplicitFraming(text) {
  const request = text.toLowerCase().replace(/[-\s]+/g, ' ')
    .replace(/\b(?:no|not|never|avoid|without|don['’]?t) (?:any |a |being )?(?:crop|cropped|cropping|cut(?:ting)? off|close ?ups?|zoom(?:ing)? in)\b/g, '')
    .replace(/\b(?:full body|full length|head to toe) portraits?\b/g, '')
  return explicitFraming.some(pattern => pattern.test(request))
}

function framePrompt(subject, size, retry = false) {
  const automatic = !hasExplicitFraming(subject)
  let positive = subject
  let negative = 'distorted, deformed, duplicate features, blurry, low quality, watermark, signature'
  if (automatic) {
    positive = subject.replace(/[.,]+$/, '') + (retry
      ? ', wide shot, zoomed out, centered composition, entire subject visible, ample background on all sides'
      : ', centered composition, entire subject visible, generous space on all sides')
    negative = 'cropped, out of frame, cut off, close-up, ' + negative
  }
  const group = /\b(?:and|multiple|several|pair|two|three|four|group|collection|collage|grid|pattern|mosaic|tiled|seamless)\b/i.test(subject)
  if (size === 1024 && !group && /^(?:(?:a |one )?single |(?:only |just )?one (?!of ))/i.test(subject)) {
    negative += ', multiple objects, repeated elements, tiled pattern, collage, grid, duplicates, collection, group'
  } else if (automatic && size === 1024 && !group) {
    negative += ', tiled pattern, collage'
  }
  return { positive, negative, automatic }
}

module.exports = { framePrompt, hasExplicitFraming }
