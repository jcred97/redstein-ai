const chatCatalog = {
  standard: {
    name: 'Redstein Standard',
    modelName: 'Gemma 4 12B',
    filename: 'gemma-4-12b-it-qat-q4_0.gguf',
    url: 'https://huggingface.co/google/gemma-4-12B-it-qat-q4_0-gguf/resolve/29d097773436b69ff9feafd636ab4cf873786537/gemma-4-12b-it-qat-q4_0.gguf',
    bytes: 6975879296,
    sha256: '93567e57a8fe10b23569b9d9ec38cd005deedf71e29477c421a4b83f418a538b',
  },
  uncensored: {
    name: 'Redstein Uncensored',
    modelName: 'Qwen 3.5 9B Uncensored',
    filename: 'Qwen3.5-9B-Uncensored-HauhauCS-Aggressive-Q4_K_M.gguf',
    url: 'https://huggingface.co/HauhauCS/Qwen3.5-9B-Uncensored-HauhauCS-Aggressive/resolve/0a41c68809d375475f954be12ba7c40efa56c2a9/Qwen3.5-9B-Uncensored-HauhauCS-Aggressive-Q4_K_M.gguf',
    bytes: 5627044224,
    sha256: '2ca636d9e81d3d23ca9b60c234fe185d30ec082eeba69ce770fdb0c76559a4f5',
  },
}

function modelIdentity(model) {
  const match = Object.values(chatCatalog).find(entry =>
    entry.bytes === model.size && entry.sha256 === model.sha256)
  if (match) return match.modelName
  return /^sha256-[a-f0-9]{64}$/i.test(model.name) ? 'unknown' : model.name
}

module.exports = { chatCatalog, modelIdentity }
