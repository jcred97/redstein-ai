const imageCatalog = {
  comfy: {
    name: 'ComfyUI 0.50.0 (Windows NVIDIA)',
    filename: 'ComfyUI_windows_portable_nvidia.7z',
    url: 'https://github.com/Comfy-Org/ComfyUI/releases/download/v0.50.0/ComfyUI_windows_portable_nvidia.7z',
    bytes: 1970315900,
    sha256: 'ee186ed7678eba4ce4afde6c1d4c0ff8eff708043fa7bf926c2bdb28e7b59f1d',
  },
  sdxl: {
    name: 'SDXL Base 1.0',
    filename: 'sd_xl_base_1.0.safetensors',
    url: 'https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0/resolve/462165984030d82259a11f4367a4eed129e94a7b/sd_xl_base_1.0.safetensors',
    bytes: 6938078334,
    sha256: '31e35c80fc4829d14f90153f4c74cd59c90b779f6afe05a74cd6120b893f7e5b',
  },
  sd15: {
    name: 'Stable Diffusion 1.5',
    filename: 'v1-5-pruned-emaonly.safetensors',
    url: 'https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-v1-5/resolve/451f4fe16113bff5a5d2269ed5ad43b0592e9a14/v1-5-pruned-emaonly.safetensors',
    bytes: 4265146304,
    sha256: '6ce0161689b3853acaa03779ec93eafe75a02f4ced659bee03f50797806fa2fa',
  },
}

module.exports = { imageCatalog }
