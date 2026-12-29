const chatCatalog = {
  standard: {
    name: 'Redstein Standard',
    modelName: 'Gemma 4 12B',
    imageMaxTokens: { cuda: 512 },
    contextWindows: {
      cuda: [
        { tokens: 16384, ramGiB: 12, vramGiB: 9 },
        { tokens: 8192, ramGiB: 11, vramGiB: 8.75 },
      ],
      cpu: [{ tokens: 8192, ramGiB: 16 }],
    },
    askGuidance: 'When asked what the user said, read the conversation from the beginning. ' +
      "Extract the answer directly from the user's words, including any correction. " +
      "Trust the user's own words over any earlier claims that their message was missing. " +
      'Other chats and saved memories are unavailable. Ask for a reminder only if the detail is missing here. ' +
      'Omit optional whitespace in compact JSON.',
    filename: 'gemma-4-12b-it-qat-q4_0.gguf',
    url: 'https://huggingface.co/google/gemma-4-12B-it-qat-q4_0-gguf/resolve/29d097773436b69ff9feafd636ab4cf873786537/gemma-4-12b-it-qat-q4_0.gguf',
    bytes: 6975879296,
    sha256: '93567e57a8fe10b23569b9d9ec38cd005deedf71e29477c421a4b83f418a538b',
    projector: {
      name: 'Gemma 4 12B vision projector',
      filename: 'mmproj-gemma-4-12b-it-qat-q4_0.gguf',
      url: 'https://huggingface.co/google/gemma-4-12B-it-qat-q4_0-gguf/resolve/29d097773436b69ff9feafd636ab4cf873786537/mmproj-gemma-4-12b-it-qat-q4_0.gguf',
      bytes: 175115616,
      sha256: 'cb018338a7538a9814d994bfe54644c71eb7ed54e31eae2f721e45fd3c260da7',
    },
  },
  uncensored: {
    name: 'Redstein Uncensored',
    modelName: 'Qwen 3.5 9B Uncensored',
    contextWindows: {
      cuda: [
        { tokens: 16384, ramGiB: 11, vramGiB: 8 },
        { tokens: 8192, ramGiB: 10, vramGiB: 7.5 },
      ],
      cpu: [{ tokens: 8192, ramGiB: 11 }],
    },
    filename: 'Qwen3.5-9B-Uncensored-HauhauCS-Aggressive-Q4_K_M.gguf',
    url: 'https://huggingface.co/HauhauCS/Qwen3.5-9B-Uncensored-HauhauCS-Aggressive/resolve/0a41c68809d375475f954be12ba7c40efa56c2a9/Qwen3.5-9B-Uncensored-HauhauCS-Aggressive-Q4_K_M.gguf',
    bytes: 5627044224,
    sha256: '2ca636d9e81d3d23ca9b60c234fe185d30ec082eeba69ce770fdb0c76559a4f5',
    projector: {
      name: 'Qwen 3.5 9B Uncensored vision projector',
      filename: 'mmproj-Qwen3.5-9B-Uncensored-HauhauCS-Aggressive-BF16.gguf',
      url: 'https://huggingface.co/HauhauCS/Qwen3.5-9B-Uncensored-HauhauCS-Aggressive/resolve/0a41c68809d375475f954be12ba7c40efa56c2a9/mmproj-Qwen3.5-9B-Uncensored-HauhauCS-Aggressive-BF16.gguf',
      bytes: 921704448,
      sha256: '05f662501f8bd45607b079723a3e238a4e888fd085a10a53f4057a0e250f6934',
    },
  },
}

function catalogEntry(model) {
  return Object.values(chatCatalog).find(entry =>
    entry.bytes === model.size && entry.sha256 === model.sha256)
}

function modelIdentity(model) {
  const match = catalogEntry(model)
  if (match) return match.modelName
  return /^sha256-[a-f0-9]{64}$/i.test(model.name) ? 'unknown' : model.name
}

module.exports = { chatCatalog, catalogEntry, modelIdentity }
