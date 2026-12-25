import json

import httpx

from app.ai.openai_client import OpenAIError, check_openai_status

IMAGE_URL = "https://api.openai.com/v1/images/generations"
IMAGE_MODEL = "gpt-image-2.5-flare"


async def generate_image(key: str, prompt: str) -> str:
    payload = {
        "model": IMAGE_MODEL, "prompt": prompt, "n": 1,
        "size": "1024x1024", "quality": "medium", "output_format": "png",
    }
    headers = {"Authorization": f"Bearer {key}"}
    try:
        async with httpx.AsyncClient(timeout=180, follow_redirects=False) as client:
            async with client.stream("POST", IMAGE_URL, headers=headers, json=payload) as response:
                if response.status_code in (401, 403, 404):
                    raise OpenAIError(403, "Check your OpenAI API key and access to GPT Image.")
                if response.status_code == 400:
                    raise OpenAIError(400, "OpenAI declined the image request. Check your prompt.")
                check_openai_status(response.status_code)
                data = bytearray()
                async for chunk in response.aiter_bytes():
                    if len(data) + len(chunk) > 9 * 1024 * 1024:
                        raise OpenAIError(502, "The OpenAI image response was too large.")
                    data.extend(chunk)
    except httpx.RequestError:
        raise OpenAIError(502, "The connection to OpenAI was interrupted. The image may still be billed.") from None
    try:
        images = json.loads(data)["data"]
        if not isinstance(images, list) or len(images) != 1 or not isinstance(images[0]["b64_json"], str):
            raise ValueError
        return images[0]["b64_json"]
    except (ValueError, KeyError, TypeError):
        raise OpenAIError(502, "OpenAI returned an unreadable image response.") from None
